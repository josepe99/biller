/** Sends the queue to the server and keeps enough invoice numbers reserved. */
import type { NumberBlock } from '@/lib/sync/number-blocks'
import type { Command, CommandResult } from '@/lib/sync/push'
import type { OfflineStore } from './store'

export interface Transport {
  push(commands: Command[]): Promise<CommandResult[]>
  reserveBlock(checkoutId: string, size: number): Promise<NumberBlock>
}

export interface SyncStatus {
  online: boolean
  pending: number
  rejected: number
  error?: unknown
}

const BATCH = 200 // protocol limit
const BLOCK_SIZE = 200
const LOW_WATER = 50

const running = new WeakMap<OfflineStore, Promise<SyncStatus>>()

/** Sends in order. A command leaves the queue only once the server answered for it. */
async function upload(store: OfflineStore, transport: Transport) {
  for (;;) {
    const batch = await store.transaction((state) => state.outbox.slice(0, BATCH))
    if (batch.length === 0) return
    // Resending a command the server already has is safe: it answers with the stored result
    const results = await transport.push(batch)
    const answered = new Map(results.map((result) => [result.id, result]))
    await store.transaction((state) => {
      state.outbox = state.outbox.filter((command) => {
        const result = answered.get(command.id)
        if (result?.status === 'REJECTED') {
          state.rejected.push({ command, code: result.code, message: result.message })
        }
        return !result
      })
    })
    if (answered.size === 0) throw new Error('The server did not answer any command')
  }
}

async function refill(store: OfflineStore, transport: Transport, checkoutIds: string[]) {
  for (const checkoutId of checkoutIds) {
    const left = await store.transaction((state) => {
      state.blocks = state.blocks.filter((block) => block.next <= block.toSeq)
      return state.blocks
        .filter((block) => block.checkoutId === checkoutId)
        .reduce((sum, block) => sum + block.toSeq - block.next + 1, 0)
    })
    if (left >= LOW_WATER) continue
    const { prefix, middle, fromSeq, toSeq } = await transport.reserveBlock(checkoutId, BLOCK_SIZE)
    await store.transaction((state) => {
      state.blocks.push({ checkoutId, prefix, middle, toSeq, next: fromSeq })
    })
  }
}

async function run(store: OfflineStore, transport: Transport, checkoutIds: string[]): Promise<SyncStatus> {
  let failure: unknown
  try {
    await upload(store, transport)
    await refill(store, transport, checkoutIds)
  } catch (error) {
    failure = error // nothing is lost: the next run takes over
  }
  const counts = await store.transaction((state) => ({ pending: state.outbox.length, rejected: state.rejected.length }))
  // Outside the store: what goes through it is cloned, and an error would lose its class
  return { ...counts, online: failure === undefined, ...(failure === undefined ? {} : { error: failure }) }
}

/** Calls that overlap share one run, so nothing is sent by two at once. */
export function syncDevice(store: OfflineStore, transport: Transport, checkoutIds: string[]): Promise<SyncStatus> {
  const current = running.get(store)
  if (current) return current
  const next = run(store, transport, checkoutIds).finally(() => running.delete(store))
  running.set(store, next)
  return next
}

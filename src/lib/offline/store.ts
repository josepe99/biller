/**
 * What a till keeps on the device. Runs in the browser: no server imports here.
 * The browser implementation (IndexedDB) must give the same guarantee as `memoryStore`:
 * `transaction` is atomic, and a `work` that throws changes nothing.
 */
import type { Command } from '@/lib/sync/push'

/** Invoice numbers reserved for this device (see docs/offline/02-sync-protocol.md §8). */
export interface DeviceBlock {
  checkoutId: string
  prefix: string
  middle: string
  toSeq: number
  /** next unused sequence; above `toSeq` when the block is used up */
  next: number
}

export interface RejectedCommand {
  command: Command
  code: string | null
  message: string | null
}

export interface LocalSale {
  saleNumber: string
  total: number
  createdAt: string
  payments: { method: string; amount: number }[]
}

/** The open cash register, with its sales, to count the money when closing without a server. */
export interface OpenRegister {
  ref: { cloudId: string } | { clientId: string }
  openedAt: string
  initialCash: number
  sales: LocalSale[]
}

export interface DeviceState {
  register: OpenRegister | null
  blocks: DeviceBlock[]
  /** commands not yet accepted by the server, oldest first */
  outbox: Command[]
  /** commands the server refused: someone has to look at them */
  rejected: RejectedCommand[]
}

export interface OfflineStore {
  transaction<T>(work: (state: DeviceState) => T): Promise<T>
}

export const emptyState = (): DeviceState => ({ register: null, blocks: [], outbox: [], rejected: [] })

export function memoryStore(initial: DeviceState = emptyState()): OfflineStore {
  let state = structuredClone(initial)
  return {
    async transaction(work) {
      const draft = structuredClone(state)
      const result = work(draft)
      state = draft
      return structuredClone(result)
    },
  }
}

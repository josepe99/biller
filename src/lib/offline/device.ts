/** A browser till talking to the cloud: pairing, who sells, and synchronization. Runs in the browser. */
import type { NumberBlock } from '@/lib/sync/number-blocks'
import type { CommandResult } from '@/lib/sync/push'
import type { CatalogueStore, Credentials, DeviceDb, PageChanges } from './device-db'
import { syncDevice, type SyncStatus, type Transport } from './sync'

/** The server answered, and the answer was no (being offline is any other error). */
export class DeviceRefused extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string
  ) {
    super(message)
    this.name = 'DeviceRefused'
  }
}

interface Page {
  items: Record<string, any>[]
  nextCursor: string | null
  hasMore: boolean
}

const VERSION = 'browser-1'
const TIMEOUT_MS = 20_000
const CATALOGUE = ['products', 'customers', 'settings', 'tombstones'] as const

/** Key no longer valid, or device revoked: selling must stop. */
const losesAccess = (error: unknown) =>
  error instanceof DeviceRefused && (error.code === 'UNAUTHORIZED' || error.code === 'EDGE_REVOKED')

export function createDevice(db: DeviceDb, fetchApi: typeof fetch = (...args) => fetch(...args)) {
  async function request<T>(path: string, init: { body?: unknown; key?: Credentials } = {}): Promise<T> {
    const { body, key } = init
    const response = await fetchApi(`/api/sync/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(key ? { authorization: `Bearer ${key.apiKey}`, 'x-edge-id': key.edgeId } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    if (response.ok) return response.json()
    // A proxy in between may answer HTML: that is a failed connection, not a refusal
    const { code, message } = await response.json()
    throw new DeviceRefused(response.status, code, message)
  }

  const credentials = async () => {
    const key = await db.getMeta('credentials')
    if (!key) throw new Error('This browser is not paired')
    return key
  }

  function changesOf(entity: string, page: Page): PageChanges {
    const changes: PageChanges = { entity, cursor: page.nextCursor, put: [], remove: [] }
    for (const row of page.items) {
      if (entity === 'tombstones') {
        if (row.entity === 'products' || row.entity === 'customers') changes.remove.push({ store: row.entity, id: row.entityId })
      } else if (entity === 'products' || entity === 'customers') {
        const store: CatalogueStore = entity
        if (row.deletedAt) changes.remove.push({ store, id: row.id })
        else changes.put.push({ store, row: row as { id: string } })
      }
    }
    return changes
  }

  async function pull(key: Credentials) {
    for (const entity of CATALOGUE) {
      for (let more = true; more; ) {
        const cursor = await db.cursor(entity)
        const query = new URLSearchParams({ entity, limit: '500', ...(cursor ? { cursor } : {}) })
        const page = await request<Page>(`pull?${query}`, { key })
        await db.applyPage(changesOf(entity, page))
        const business = entity === 'settings' && page.items.find((row) => row.name === 'business_setting')
        if (business) await db.setMeta('business', { name: business.values?.name })
        more = page.hasMore
      }
    }
  }

  /** A register opened in the cloud before the till was assigned to this device goes on here. */
  async function adoptRegister(key: Credentials) {
    if (await db.cursor('cash_registers')) return
    const page = await request<Page>('pull?entity=cash_registers', { key })
    const [open] = page.items
    if (open) {
      await db.store.transaction((state) => {
        state.register ??= { ref: { cloudId: open.id }, openedAt: open.openedAt, initialCash: open.initialCash, sales: [] }
      })
    }
    await db.applyPage({ entity: 'cash_registers', cursor: page.nextCursor, put: [], remove: [] })
  }

  /** The cashier may have been dismissed since: then someone has to sign in again. */
  async function recheckOperator(key: Credentials) {
    const operator = await db.getMeta('operator')
    if (!operator) return
    try {
      await request('operator', { key, body: { operatorId: operator.id } })
    } catch (error) {
      if (!(error instanceof DeviceRefused && error.code === 'OPERATOR_NOT_ALLOWED')) throw error
      await db.deleteMeta('operator')
    }
  }

  return {
    async pair(code: string) {
      const body = { code: code.trim().toUpperCase(), name: 'Navegador', version: VERSION }
      const answer = await request<{ edgeId: string; apiKey: string; checkouts: { id: string; name: string }[] }>('pair', { body })
      const previous = await db.getMeta('credentials')
      if (previous && previous.edgeId !== answer.edgeId) {
        const unsent = await db.store.transaction((state) => state.outbox.length)
        if (unsent) {
          throw new Error(`Este equipo tiene ${unsent} operaciones sin enviar de la caja «${previous.checkout.name}». Vinculalo de nuevo a esa caja.`)
        }
        await db.reset()
      }
      const [{ id, name }] = answer.checkouts
      await db.setMeta('credentials', { edgeId: answer.edgeId, apiKey: answer.apiKey, checkout: { id, name } })
      await db.setMeta('blocked', false)
    },

    /** The user signed in on this browser becomes its cashier. Needs a connection. */
    async enrollOperator() {
      const operator = await request<{ id: string; name: string }>('operator', { key: await credentials(), body: {} })
      await db.setMeta('operator', operator)
      return operator
    },

    /** Sends what is pending, reserves invoice numbers and updates the catalogue. Never throws for being offline. */
    async sync(): Promise<SyncStatus> {
      const key = await credentials()
      const transport: Transport = {
        push: async (commands) => (await request<{ results: CommandResult[] }>('push', { key, body: { commands } })).results,
        reserveBlock: (checkoutId, size) => request<NumberBlock>('number-blocks', { key, body: { checkoutId, size } }),
      }
      let status = await syncDevice(db.store, transport, [key.checkout.id])
      if (status.online) {
        try {
          await adoptRegister(key)
          await pull(key)
          await recheckOperator(key)
        } catch (error) {
          status = { ...status, online: false, error }
        }
      }
      if (losesAccess(status.error)) {
        await db.setMeta('blocked', true)
        await db.clearCatalogue()
      } else if (status.online) {
        await db.setMeta('blocked', false)
      }
      return status
    },
  }
}

export type Device = ReturnType<typeof createDevice>

/**
 * Everything a browser till keeps, in IndexedDB: its key, the catalogue and the till state (queue,
 * invoice numbers, open register). Runs in the browser: no server imports here.
 */
import { emptyState, type DeviceState, type OfflineStore } from './store'

export interface TillProduct {
  id: string
  name: string
  barcode: string | null
  price: number
  iva: number
  discount: number
  unity: string
}

export interface TillCustomer {
  id: string
  name: string
  ruc: string | null
}

export interface Credentials {
  edgeId: string
  apiKey: string
  checkout: { id: string; name: string }
}

export interface Meta {
  credentials: Credentials
  operator: { id: string; name: string }
  /** the server refuses this device: nothing can be sold until an admin allows it again */
  blocked: boolean
  business: { name?: string }
}

export type CatalogueStore = 'products' | 'customers'

/** Rows of one downloaded page and the cursor to continue from, stored together. */
export interface PageChanges {
  entity: string
  cursor: string | null
  put: { store: CatalogueStore; row: { id: string } }[]
  remove: { store: CatalogueStore; id: string }[]
}

export interface DeviceDb {
  store: OfflineStore
  getMeta<K extends keyof Meta>(key: K): Promise<Meta[K] | undefined>
  setMeta<K extends keyof Meta>(key: K, value: Meta[K]): Promise<void>
  deleteMeta(key: keyof Meta): Promise<void>
  products(): Promise<TillProduct[]>
  customers(): Promise<TillCustomer[]>
  cursor(entity: string): Promise<string | null>
  applyPage(changes: PageChanges): Promise<void>
  /** Forgets products, customers and how far they were downloaded. */
  clearCatalogue(): Promise<void>
  /** Starts over as another device. */
  reset(): Promise<void>
  close(): void
}

const STATE = 'state'
const cursorKey = (entity: string) => `cursor:${entity}`

const answer = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

export async function openDeviceDb(name = 'biller-till', factory: IDBFactory = indexedDB): Promise<DeviceDb> {
  const opening = factory.open(name, 1)
  opening.onupgradeneeded = () => {
    opening.result.createObjectStore('kv')
    opening.result.createObjectStore('products', { keyPath: 'id' })
    opening.result.createObjectStore('customers', { keyPath: 'id' })
  }
  const db = await answer(opening)
  // Another tab with a newer version must not wait for this one
  db.onversionchange = () => db.close()

  /** All or nothing. Resolves once the browser has the changes on disk, not when they were asked for. */
  function write<T>(stores: string[], work: (tx: IDBTransaction, attempt: (run: () => T | void) => void) => void): Promise<T> {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(stores, 'readwrite', { durability: 'strict' })
      let value: T | void
      let failure: unknown
      const attempt = (run: () => T | void) => {
        try {
          value = run()
        } catch (error) {
          failure = error
          tx.abort()
        }
      }
      tx.oncomplete = () => resolve(value as T)
      tx.onabort = () => reject(failure ?? tx.error)
      work(tx, attempt)
    })
  }

  const get = (key: string) => answer(db.transaction('kv').objectStore('kv').get(key))
  const put = (key: string, value: unknown) => write<void>(['kv'], (tx) => void tx.objectStore('kv').put(value, key))
  const clearCursors = (tx: IDBTransaction) =>
    void tx.objectStore('kv').delete(IDBKeyRange.bound(cursorKey(''), cursorKey('\uffff')))

  const store: OfflineStore = {
    transaction: <T,>(work: (state: DeviceState) => T) =>
      write<T>(['kv'], (tx, attempt) => {
        const kv = tx.objectStore('kv')
        const reading = kv.get(STATE)
        reading.onsuccess = () =>
          attempt(() => {
            const state: DeviceState = { ...emptyState(), ...reading.result }
            const value = structuredClone(work(state))
            kv.put(state, STATE)
            return value
          })
      }),
  }

  return {
    store,
    getMeta: (key) => get(key),
    setMeta: (key, value) => put(key, value),
    deleteMeta: (key) => write<void>(['kv'], (tx) => void tx.objectStore('kv').delete(key)),
    products: () => answer(db.transaction('products').objectStore('products').getAll()),
    customers: () => answer(db.transaction('customers').objectStore('customers').getAll()),
    cursor: async (entity) => (await get(cursorKey(entity))) ?? null,
    applyPage: ({ entity, cursor, put: rows, remove }) =>
      write<void>(['kv', 'products', 'customers'], (tx) => {
        for (const { store: target, row } of rows) tx.objectStore(target).put(row)
        for (const { store: target, id } of remove) tx.objectStore(target).delete(id)
        tx.objectStore('kv').put(cursor, cursorKey(entity))
      }),
    clearCatalogue: () =>
      write<void>(['kv', 'products', 'customers'], (tx) => {
        tx.objectStore('products').clear()
        tx.objectStore('customers').clear()
        clearCursors(tx)
      }),
    reset: () =>
      write<void>(['kv', 'products', 'customers'], (tx) => {
        for (const target of ['kv', 'products', 'customers']) tx.objectStore(target).clear()
      }),
    close: () => db.close(),
  }
}

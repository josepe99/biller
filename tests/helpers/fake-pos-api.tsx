import type { ReactNode } from 'react'
import { vi } from 'vitest'
import type { DraftView, PosApi, Product, Result } from '@biller/pos-core'
import { PosApiProvider } from '@biller/pos-core/react'

export const product = (over: Partial<Product> = {}): Product => ({
  id: 'p1',
  barcode: '7790001',
  name: 'Yerba Mate 1kg',
  price: 10000,
  stock: 5,
  category: '',
  iva: 10,
  discount: 0,
  unity: 'UN',
  ...over,
})

export const draftView = (lines: { product: Product; quantity: number }[], over: Partial<DraftView> = {}): DraftView => ({
  id: 'draft-1',
  customer: null,
  items: lines.map((l) => ({ productId: l.product.id, quantity: l.quantity, product: l.product })),
  ...over,
})

export const ok = <T,>(data: T): Result<T> => ({ ok: true, data })
export const fail = (code: string, message: string): Result<never> => ({ ok: false, code, message })

/** PosApi where every method is a vi.fn() with a harmless default; override what a test cares about. */
export function fakePosApi(over: {
  draft?: Partial<PosApi['draft']>
  catalog?: Partial<PosApi['catalog']>
  sales?: Partial<PosApi['sales']>
  settings?: Partial<PosApi['settings']>
} = {}): PosApi {
  return {
    draft: {
      get: vi.fn(async () => ok(null)),
      addItem: vi.fn(async () => ok(draftView([]))),
      setQuantity: vi.fn(async () => ok(draftView([]))),
      removeItem: vi.fn(async () => ok(draftView([]))),
      setCustomer: vi.fn(async () => ok(draftView([]))),
      charge: vi.fn(async () => ok({ saleNumber: '001-001-0000001' })),
      ...over.draft,
    },
    catalog: {
      productByBarcode: vi.fn(async () => null),
      searchProducts: vi.fn(async () => ({ items: [], totalCount: 0, page: 1, pageSize: 10, totalPages: 1 })),
      suggestCustomers: vi.fn(async () => []),
      customerByRuc: vi.fn(async () => null),
      ...over.catalog,
    },
    sales: { view: vi.fn(async () => null), ...over.sales },
    settings: {
      invoiceEmailConfigured: vi.fn(async () => false),
      posTerminal: vi.fn(async () => null),
      chargeWithTerminal: vi.fn(async () => ({ status: 'error' as const, message: 'no terminal' })),
      ...over.settings,
    },
  }
}

export const withApi = (api: PosApi) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return <PosApiProvider api={api}>{children}</PosApiProvider>
  }

/** A promise you resolve by hand, to control the order in which server calls finish. */
export function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}

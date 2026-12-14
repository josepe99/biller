import type { PosApi, ProductSearch } from './pos-api'
import type { CustomerRecord, CustomerSuggestion, DraftView, Paginated, Product, Result, SaleView } from './types'

export interface HttpPosApiOptions {
  /** '' = same origin (the SPA is served by the edge itself). */
  baseUrl?: string
  /** Defaults to the global fetch. Tests in Node pass one that keeps the session cookie. */
  fetch?: typeof fetch
}

/** Error thrown by reads when the server answers with an error or cannot be reached. */
export class PosApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 0,
  ) {
    super(message)
  }
}

const NETWORK = { code: 'NETWORK_ERROR', message: 'No se pudo conectar con el servidor local.' }

/**
 * `PosApi` over the REST API of the local (edge) server. Same contract as the Server Actions adapter:
 * cart operations return a `Result` (never throw), reads return the value or throw `PosApiError`.
 * The session travels in an HttpOnly cookie, so nothing here ever handles a user id.
 */
export function createHttpPosApi(options: HttpPosApiOptions = {}): PosApi {
  const base = (options.baseUrl ?? '').replace(/\/$/, '')
  const doFetch = options.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a))

  async function send(method: string, path: string, body?: unknown): Promise<{ status: number; json: any }> {
    const res = await doFetch(base + path, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'include',
      cache: 'no-store',
    })
    let json: any = null
    try {
      json = await res.json()
    } catch {
      // empty or non-JSON body
    }
    return { status: res.status, json }
  }

  /** Mutations: never throw, the cashier must see the real message. */
  async function result<T>(method: string, path: string, body?: unknown): Promise<Result<T>> {
    try {
      const { status, json } = await send(method, path, body)
      if (status >= 200 && status < 300) return { ok: true, data: json as T }
      return { ok: false, code: json?.code ?? 'UNEXPECTED', message: json?.message ?? 'No se pudo completar la operación.' }
    } catch {
      return { ok: false, ...NETWORK }
    }
  }

  /** Reads: the value, or a thrown `PosApiError`. */
  async function read<T>(path: string): Promise<T> {
    let res
    try {
      res = await send('GET', path)
    } catch {
      throw new PosApiError(NETWORK.code, NETWORK.message)
    }
    if (res.status >= 200 && res.status < 300) return res.json as T
    throw new PosApiError(res.json?.code ?? 'UNEXPECTED', res.json?.message ?? `HTTP ${res.status}`, res.status)
  }

  const enc = encodeURIComponent
  return {
    draft: {
      get: () => result<DraftView | null>('GET', '/v1/draft'),
      addItem: (productId, quantity = 1) => result<DraftView>('POST', '/v1/draft/items', { productId, quantity }),
      setQuantity: (productId, quantity, adminPassword) =>
        result<DraftView>('PATCH', `/v1/draft/items/${enc(productId)}`, { quantity, adminPassword }),
      removeItem: (productId, adminPassword) => result<DraftView>('DELETE', `/v1/draft/items/${enc(productId)}`, { adminPassword }),
      setCustomer: (customerId) => result<DraftView>('PUT', '/v1/draft/customer', { customerId }),
      charge: (payments) => result<{ saleNumber: string }>('POST', '/v1/draft/charge', { payments }),
    },
    catalog: {
      productByBarcode: (code) => read<Product | null>(`/v1/products/by-barcode/${enc(code.trim())}`),
      searchProducts: (query: ProductSearch) => {
        const q = new URLSearchParams()
        if (query.search) q.set('search', query.search)
        if (query.page) q.set('page', String(query.page))
        if (query.pageSize) q.set('pageSize', String(query.pageSize))
        return read<Paginated<Product>>(`/v1/products?${q}`)
      },
      suggestCustomers: (query) => read<CustomerSuggestion[]>(`/v1/customers/suggest?q=${enc(query)}`),
      customerByRuc: (ruc) => read<CustomerRecord | null>(`/v1/customers/by-ruc/${enc(ruc.trim())}`),
    },
    sales: {
      view: (saleNumber) => read<SaleView | null>(saleNumber ? `/v1/sales/${enc(saleNumber)}` : '/v1/sales/latest'),
    },
    settings: {
      invoiceEmailConfigured: async () => Boolean((await read<{ invoiceEmailConfigured?: boolean }>('/v1/settings/public')).invoiceEmailConfigured),
      // The card terminal needs the cloud; offline there is none.
      posTerminal: async () => null,
      chargeWithTerminal: async () => ({ status: 'error', message: 'El terminal de tarjetas no está disponible en modo local.' }),
    },
  }
}
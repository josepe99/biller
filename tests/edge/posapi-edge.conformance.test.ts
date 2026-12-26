/**
 * The PosApi conformance suite, run against the REAL Rust edge server through `HttpPosApi`.
 * The same suite runs against the cloud controllers in tests/integration/pos-api.direct.test.ts:
 * if both pass, the cashier sees the same behaviour online and offline.
 */
import { createHttpPosApi } from '@biller/pos-core'
import { runPosApiConformance, type ConformanceDriver } from '../conformance/posapi.suite'
import { cookieFetch, requireEdge, testGet, testPost } from './edge-client'

interface NewStore {
  email: string
  password: string
  adminPassword: string
  checkout: { prefix: string; middle: string; lastSequence: number }
}

// HttpPosApi has no login call (the SPA's login screen does that); the test logs in with the same fetch.
async function session(openRegister: boolean) {
  const base = requireEdge()
  const store = await testPost<NewStore>('/__test/new-store', { openRegister })
  const jar = cookieFetch()
  const res = await jar(base + '/v1/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: store.email, password: store.password }),
  })
  if (!res.ok) throw new Error(`login failed: ${res.status} ${await res.text()}`)
  return { store, api: createHttpPosApi({ baseUrl: base, fetch: jar }) }
}

const driver: ConformanceDriver = {
  async newStore() {
    const { store, api } = await session(true)
    return { api, adminPassword: store.adminPassword, checkout: store.checkout }
  },
  async newStoreWithoutRegister() {
    const { api } = await session(false)
    return { api }
  },
  newProduct: (over) => testPost('/__test/product', over ?? {}),
  newCustomer: (over) => testPost('/__test/customer', over ?? {}),
  setProductPrice: async (productId, price) => {
    await testPost(`/__test/product/${productId}/price`, { price })
  },
  decrementsStock: false,
  stockOf: async (productId) => (await testGet<{ stock: number }>(`/__test/product/${productId}/stock`)).stock,
}

runPosApiConformance('Rust edge server (HttpPosApi)', driver)
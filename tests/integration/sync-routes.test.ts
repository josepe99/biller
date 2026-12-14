// IMPORTANT: test-db must be the first import (it sets DATABASE_URL before Prisma is created).
import { testDb } from '../helpers/test-db'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/lib/prisma'
import { syncApi } from '@/lib/sync/api'
import { createEdgeNode, issuePairingCode, revokeEdge } from '@/lib/sync/edge-auth'
import { MAX_BODY_BYTES, resetRateLimits } from '@/lib/sync/http'
import { expectValid } from '../helpers/schema'
import { makeCheckout, makeCustomer, makeProduct, makeUser } from '../helpers/factories'

// The invoice email must be sent once per applied sale, and never really leave the machine.
const sendInvoiceEmail = vi.fn(async () => ({ status: 'sent' as const }))
vi.mock('@/lib/services/invoice-email-sender.service', () => ({ sendInvoiceEmail: (...a: any[]) => (sendInvoiceEmail as any)(...a) }))

beforeAll(() => testDb.setup())
afterAll(() => testDb.teardown())
beforeEach(() => {
  resetRateLimits()
  sendInvoiceEmail.mockClear()
})

const BASE = 'http://localhost/api/sync'
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`${BASE}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) })
const get = (path: string, headers: Record<string, string> = {}) => new Request(`${BASE}/${path}`, { headers })
const auth = (p: { edgeId: string; apiKey: string }) => ({ authorization: `Bearer ${p.apiKey}`, 'x-edge-id': p.edgeId })

let n = 0
async function pairedEdge() {
  const checkout = await makeCheckout()
  const edge = await createEdgeNode({ name: `Ruta ${++n}`, checkoutIds: [checkout.id] })
  const { code } = await issuePairingCode(edge.id)
  const res = await syncApi.pair(post('pair', { code, name: edge.name, version: '0.1.0' }))
  const body = await res.json()
  return { edge, checkout, res, body, creds: { edgeId: body.edgeId as string, apiKey: body.apiKey as string } }
}

describe('POST /pair', () => {
  it('returns the API key and the checkouts, in the shape of the shared schema', async () => {
    const { res, body, edge, checkout } = await pairedEdge()
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expectValid('PairResponse', body)
    expect(body.edgeId).toBe(edge.id)
    expect(body.checkouts.map((c: any) => c.id)).toEqual([checkout.id])
  })

  it('400 for an invalid or used code, with a code the edge can show', async () => {
    const { creds, edge } = await pairedEdge()
    const bad = await syncApi.pair(post('pair', { code: 'ZZZZ-9999', name: 'x', version: '1' }))
    expect(bad.status).toBe(400)
    expect(await bad.json()).toMatchObject({ code: 'INVALID_PAIRING_CODE' })
    expect(creds.edgeId).toBe(edge.id)
  })

  it('400 for a malformed body and for bad JSON', async () => {
    expect((await syncApi.pair(post('pair', { code: 'abc' }))).status).toBe(400)
    const broken = await syncApi.pair(post('pair', '{not json'))
    expect(broken.status).toBe(400)
    expect(await broken.json()).toMatchObject({ code: 'INVALID_JSON' })
  })

  it('429 after too many attempts from the same address', async () => {
    const attempt = () => syncApi.pair(post('pair', { code: 'ABCD-EFGH', name: 'x', version: '1' }, { 'x-forwarded-for': '10.9.9.9' } as any))
    const statuses: number[] = []
    for (let i = 0; i < 12; i++) statuses.push((await attempt()).status)
    expect(statuses.slice(0, 10).every((s) => s === 400)).toBe(true)
    expect(statuses.slice(10)).toEqual([429, 429])
  })
})

describe('authentication of every other endpoint', () => {
  const endpoints: [string, () => Request][] = [
    ['GET /time', () => get('time')],
    ['GET /pull', () => get('pull?entity=products')],
    ['POST /number-blocks', () => post('number-blocks', {})],
    ['POST /push', () => post('push', {})],
  ]
  const call = (name: string, req: Request) =>
    name.endsWith('/time') ? syncApi.time(req) : name.endsWith('/pull') ? syncApi.pull(req) : name.endsWith('/number-blocks') ? syncApi.numberBlocks(req) : syncApi.push(req)

  it.each(endpoints)('%s answers 401 without a key', async (name, make) => {
    const res = await call(name, make())
    expect(res.status).toBe(401)
    expect(await res.json()).toMatchObject({ code: 'UNAUTHORIZED' })
  })

  it.each(endpoints)('%s answers 403 to a revoked edge', async (name, make) => {
    const { creds, edge } = await pairedEdge()
    await revokeEdge(edge.id)
    const base = make()
    const req = new Request(base.url, { method: base.method, headers: { ...Object.fromEntries(base.headers), ...auth(creds) }, body: base.method === 'POST' ? '{}' : undefined })
    const res = await call(name, req)
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ code: 'EDGE_REVOKED' })
  })
})

describe('GET /time and /pull', () => {
  it('time returns the server time', async () => {
    const { creds } = await pairedEdge()
    const res = await syncApi.time(get('time', auth(creds)))
    expect(res.status).toBe(200)
    const body = await res.json()
    expectValid('TimeResponse', body)
    expect(Math.abs(Date.parse(body.serverTime) - Date.now())).toBeLessThan(5000)
  })

  it('pull returns a schema-valid page and records lastPullAt', async () => {
    const { creds, edge } = await pairedEdge()
    await makeProduct()
    const res = await syncApi.pull(get('pull?entity=products&limit=1', auth(creds)))
    expect(res.status).toBe(200)
    const body = await res.json()
    expectValid('PullResponse', body)
    expect(body.items).toHaveLength(1)
    expect((await prisma.edgeNode.findUniqueOrThrow({ where: { id: edge.id } })).lastPullAt).not.toBeNull()
  })

  it('pull answers 400 for an unknown entity and for a bad cursor', async () => {
    const { creds } = await pairedEdge()
    const unknown = await syncApi.pull(get('pull?entity=connections', auth(creds)))
    expect(unknown.status).toBe(400)
    expect(await unknown.json()).toMatchObject({ code: 'UNKNOWN_ENTITY' })
    const bad = await syncApi.pull(get('pull?entity=products&cursor=garbage', auth(creds)))
    expect(bad.status).toBe(400)
    expect(await bad.json()).toMatchObject({ code: 'INVALID_CURSOR' })
    expect((await syncApi.pull(get('pull', auth(creds)))).status).toBe(400) // no entity
  })

  it('a customer created in the cloud shows up in the next pull', async () => {
    const { creds } = await pairedEdge()
    const first = await (await syncApi.pull(get('pull?entity=customers&limit=500', auth(creds)))).json()
    await makeCustomer({ name: 'Nuevo en la nube' })
    const delta = await (await syncApi.pull(get(`pull?entity=customers&cursor=${first.nextCursor ?? ''}`, auth(creds)))).json()
    expect(delta.items.map((c: any) => c.name)).toContain('Nuevo en la nube')
  })
})

describe('POST /number-blocks', () => {
  it('reserves a block for the edge', async () => {
    const { creds, checkout } = await pairedEdge()
    const res = await syncApi.numberBlocks(post('number-blocks', { checkoutId: checkout.id, size: 50 }, auth(creds)))
    expect(res.status).toBe(200)
    const body = await res.json()
    expectValid('NumberBlockResponse', body)
    expect(body.toSeq - body.fromSeq + 1).toBe(50)
  })

  it('400 for a size over the limit, 403 for a checkout that is not the edge\'s', async () => {
    const { creds, checkout } = await pairedEdge()
    expect((await syncApi.numberBlocks(post('number-blocks', { checkoutId: checkout.id, size: 5000 }, auth(creds)))).status).toBe(400)
    const foreign = await makeCheckout()
    const res = await syncApi.numberBlocks(post('number-blocks', { checkoutId: foreign.id, size: 10 }, auth(creds)))
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ code: 'CHECKOUT_NOT_OWNED' })
  })
})

describe('POST /push', () => {
  it('applies a batch end to end and emails the invoice of each applied sale', async () => {
    const { creds, checkout } = await pairedEdge()
    const cashier = await makeUser()
    const block = await (await syncApi.numberBlocks(post('number-blocks', { checkoutId: checkout.id, size: 10 }, auth(creds)))).json()
    const product = await makeProduct({ price: 10000, iva: 10 })
    const n = (seq: number) => `${block.prefix}-${block.middle}-${String(seq).padStart(7, '0')}`
    const now = new Date().toISOString()

    const batch = {
      commands: [
        { id: '018f4a6e-1c2d-7b3a-8e5f-0a1b2c3d4f01', type: 'cashRegister.open', occurredAt: now,
          payload: { clientId: '018f4a6e-1c2d-7b3a-8e5f-0a1b2c3d4f91', checkoutId: checkout.id, openedById: cashier.id, initialCash: 0, openedAt: now } },
        { id: '018f4a6e-1c2d-7b3a-8e5f-0a1b2c3d4f02', type: 'sale.complete', occurredAt: now,
          payload: {
            clientId: '018f4a6e-1c2d-7b3a-8e5f-0a1b2c3d4f92', saleNumber: n(block.fromSeq), checkoutId: checkout.id,
            cashRegisterRef: { clientId: '018f4a6e-1c2d-7b3a-8e5f-0a1b2c3d4f91' }, userId: cashier.id, customerRef: null, createdAt: now,
            items: [{ productId: product.id, quantity: 1, unitPrice: 10000, total: 10000, listPrice: 10000, discountPercent: 0, removed: false }],
            payments: [{ method: 'CASH', amount: 10000 }], totals: { total: 10000, subtotal: 9090.909090909091, tax: 909.0909090909091, discount: 0 },
          } },
      ],
    }
    const res = await syncApi.push(post('push', batch, auth(creds)))
    expect(res.status).toBe(200)
    const body = await res.json()
    expectValid('PushResponse', body)
    expect(body.results.map((r: any) => r.status)).toEqual(['APPLIED', 'APPLIED'])
    expect(await prisma.sale.count({ where: { saleNumber: n(block.fromSeq) } })).toBe(1)

    await vi.waitFor(() => expect(sendInvoiceEmail).toHaveBeenCalledTimes(1))
    expect(sendInvoiceEmail).toHaveBeenCalledWith(n(block.fromSeq))

    // replay: same answer, no second email
    const again = await (await syncApi.push(post('push', batch, auth(creds)))).json()
    expect(again).toEqual(body)
    await new Promise((r) => setTimeout(r, 50))
    expect(sendInvoiceEmail).toHaveBeenCalledTimes(1)
  })

  it('a failing email never fails the sync', async () => {
    sendInvoiceEmail.mockRejectedValueOnce(new Error('smtp down'))
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { creds, checkout } = await pairedEdge()
    const cashier = await makeUser()
    const block = await (await syncApi.numberBlocks(post('number-blocks', { checkoutId: checkout.id, size: 5 }, auth(creds)))).json()
    const product = await makeProduct({ price: 10000, iva: 10 })
    const now = new Date().toISOString()
    const res = await syncApi.push(post('push', { commands: [
      { id: '018f4a6e-1c2d-7b3a-8e5f-0a1b2c3d4f11', type: 'cashRegister.open', occurredAt: now, payload: { clientId: '018f4a6e-1c2d-7b3a-8e5f-0a1b2c3d4fa1', checkoutId: checkout.id, openedById: cashier.id, initialCash: 0, openedAt: now } },
      { id: '018f4a6e-1c2d-7b3a-8e5f-0a1b2c3d4f12', type: 'sale.complete', occurredAt: now, payload: {
        clientId: '018f4a6e-1c2d-7b3a-8e5f-0a1b2c3d4fa2', saleNumber: `${block.prefix}-${block.middle}-${String(block.fromSeq).padStart(7, '0')}`, checkoutId: checkout.id,
        cashRegisterRef: { clientId: '018f4a6e-1c2d-7b3a-8e5f-0a1b2c3d4fa1' }, userId: cashier.id, customerRef: null, createdAt: now,
        items: [{ productId: product.id, quantity: 1, unitPrice: 10000, total: 10000, listPrice: 10000, discountPercent: 0, removed: false }],
        payments: [{ method: 'CASH', amount: 10000 }], totals: { total: 10000, subtotal: 9090.909090909091, tax: 909.0909090909091, discount: 0 } } },
    ] }, auth(creds)))
    expect(res.status).toBe(200)
    expect((await res.json()).results.map((r: any) => r.status)).toEqual(['APPLIED', 'APPLIED'])
    await new Promise((r) => setTimeout(r, 50))
    spy.mockRestore()
  })

  it('400 for a batch that does not match the schema (nothing is processed)', async () => {
    const { creds } = await pairedEdge()
    const before = await prisma.syncReceipt.count()
    for (const body of [{}, { commands: [] }, { commands: [{ id: 'x', type: 'sale.complete' }] }, { commands: [{ id: '018f4a6e-1c2d-7b3a-8e5f-0a1b2c3d4f01', type: 'product.delete', occurredAt: new Date().toISOString(), payload: {} }] }]) {
      const res = await syncApi.push(post('push', body, auth(creds)))
      expect(res.status).toBe(400)
      expect(await res.json()).toMatchObject({ code: 'INVALID_PAYLOAD' })
    }
    expect(await prisma.syncReceipt.count()).toBe(before)
  })

  it('413 for a body over the limit', async () => {
    const { creds } = await pairedEdge()
    const huge = new Request(`${BASE}/push`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': String(MAX_BODY_BYTES + 1), ...auth(creds) },
      body: '{}',
    })
    const res = await syncApi.push(huge)
    expect(res.status).toBe(413)
  })
})

describe('the middleware lets the sync API through (it does its own authentication)', () => {
  it('does not redirect /api/sync/* to /login', async () => {
    const { middleware } = await import('@/middleware')
    const { NextRequest } = await import('next/server')
    const res = await middleware(new NextRequest('http://localhost/api/sync/pull?entity=products'))
    expect(res.status).toBe(200) // NextResponse.next(): no redirect
    expect(res.headers.get('location')).toBeNull()
    const page = await middleware(new NextRequest('http://localhost/customers'))
    expect(page.headers.get('location')).toContain('/login') // pages still need a session
  })
})

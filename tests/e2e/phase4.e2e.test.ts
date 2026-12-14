/**
 * Phase 4 gate: the REAL Rust edge against the REAL cloud (S1, S2, S4, S10, S11 of docs/offline/05-testing.md).
 * Nothing is mocked: pairing, pull, number blocks, push, idempotency and rejection all go over HTTP between containers.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { applyCommands, type Command } from '@/lib/sync/push'
import { makeCustomer, openRegister } from '../helpers/factories'
import { cutLink, edgeOutbox, linkIsUp, makeUser, newStore, pairTheEdge, prisma, restoreLink, sell, syncNow, waitFor, EDGE_URL } from './world'

beforeAll(async () => {
  if (!(await fetch(`${EDGE_URL}/v1/health`).then((r) => r.ok).catch(() => false))) {
    throw new Error('The e2e stack is not running. Start it: bash scripts/e2e-stack.sh up')
  }
  await pairTheEdge()
})

// Whatever a scenario does to the link, the next one starts with it restored.
afterAll(() => {
  if (!linkIsUp()) restoreLink()
})

const saleInCloud = (saleNumber: string) => prisma.sale.findUnique({ where: { saleNumber }, include: { saleItems: true, transactions: true } })

describe('S1 - complete online flow', () => {
  it('a sale made on the edge reaches the cloud in under 10 seconds, with the same number and totals', async () => {
    const store = await newStore()
    const started = Date.now()
    const saleNumber = await sell(store, 2)

    const sale = await waitFor('the sale in the cloud', () => saleInCloud(saleNumber), 10_000, 200)
    expect(Date.now() - started).toBeLessThan(10_000)

    expect(sale.saleNumber).toBe(saleNumber)
    expect(sale.total).toBe(22000)
    expect(sale.userId).toBe(store.cashier.id)
    expect(sale.checkoutId).toBe(store.checkout.id)
    expect(sale.status).toBe('COMPLETED')
    expect(sale.saleItems).toHaveLength(1)
    expect(sale.saleItems[0]).toMatchObject({ productId: store.products[0].id, quantity: 2, unitPrice: 11000 })
    expect(sale.transactions.map((t) => [t.paymentMethod, t.amount])).toEqual([['CASH', 22000]])
    // the numbering is the cloud's own: it knows which block the number came from
    expect(await prisma.invoiceNumberBlock.count({ where: { checkoutId: store.checkout.id } })).toBeGreaterThan(0)

    // the register opened on the edge exists in the cloud, open, with the edge's initial cash
    const reg = await prisma.cashRegister.findFirst({ where: { checkoutId: store.checkout.id, status: 'OPEN' } })
    expect(reg).toMatchObject({ openedById: store.cashier.id, initialCash: 1000 })

    // and the edge knows everything was delivered
    const status = (await store.session.call('GET', '/v1/sync/status')).body
    await waitFor('empty outbox', async () => ((await store.session.call('GET', '/v1/sync/status')).body.pending === 0 ? true : null), 10_000)
    expect(status.online).toBe(true)
    expect(status.rejected).toBe(0)
  })

  it('closing the register on the edge reaches the cloud with the same expected and missing money', async () => {
    const store = await newStore()
    await sell(store, 1, 0)
    await sell(store, 1, 1)
    const reg = (await store.session.call('GET', '/v1/cash-registers/active')).body
    const closed = await store.session.call('POST', `/v1/cash-registers/${reg.id}/close`, { finalAmounts: { cash: 20000 }, closingNotes: 'ok' })
    expect(closed.status).toBe(200)
    // expected cash = 1000 (initial) + 11000 + 10500 = 22500, counted 20000 -> 2500 missing
    expect(closed.body.expectedMoney).toEqual({ cash: 22500 })
    expect(closed.body.missingMoney).toEqual({ cash: 2500 })

    const cloud = await waitFor('the closed register in the cloud', () =>
      prisma.cashRegister.findFirst({ where: { checkoutId: store.checkout.id, status: 'CLOSED' } }), 15_000)
    expect(cloud.expectedMoney).toEqual({ cash: 22500 })
    expect(cloud.missingMoney).toEqual({ cash: 2500 })
    expect(cloud.closedById).toBe(store.cashier.id)
  })
})

describe('S2 - sell offline and reconnect', () => {
  it('N offline sales arrive once each, with the same numbers, after the link comes back', async () => {
    const store = await newStore()
    const N = 6
    cutLink()
    const numbers: string[] = []
    try {
      for (let i = 0; i < N; i++) numbers.push(await sell(store, 1, i % 2))
    } catch (e) {
      restoreLink()
      throw e
    }
    expect(new Set(numbers).size).toBe(N)

    // offline: the edge keeps working, the cloud knows nothing
    await new Promise((r) => setTimeout(r, 3000))
    expect(await prisma.sale.count({ where: { saleNumber: { in: numbers } } })).toBe(0)
    // the edge notices it cannot reach the cloud (a connection attempt takes a few seconds to give up)
    const offline = await waitFor('the edge to report it is offline', async () => {
      const s = (await store.session.call('GET', '/v1/sync/status')).body
      return s.online === false ? s : null
    }, 40_000, 500)
    expect(offline.pending).toBeGreaterThanOrEqual(N)

    restoreLink()
    await syncNow(store.session)
    await waitFor('every offline sale in the cloud', async () => (await prisma.sale.count({ where: { saleNumber: { in: numbers } } })) === N, 60_000, 500)

    const sales = await prisma.sale.findMany({ where: { saleNumber: { in: numbers } }, orderBy: { saleNumber: 'asc' } })
    expect(sales.map((s) => s.saleNumber)).toEqual([...numbers].sort())
    expect(sales.every((s) => s.checkoutId === store.checkout.id && s.userId === store.cashier.id)).toBe(true)
    // consecutive numbers of the edge's block, none repeated
    const seqs = numbers.map((n) => Number(n.slice(-7)))
    expect(seqs.slice(1).every((n, i) => n === seqs[i] + 1)).toBe(true)

    await waitFor('empty outbox', async () => ((await store.session.call('GET', '/v1/sync/status')).body.pending === 0 ? true : null), 20_000)
    // a second sync round changes nothing (no duplicates)
    await syncNow(store.session)
    await new Promise((r) => setTimeout(r, 2000))
    expect(await prisma.sale.count({ where: { saleNumber: { in: numbers } } })).toBe(N)
  })
})

describe('S4 - the same batch sent again', () => {
  it('replaying the exact commands the edge produced duplicates nothing and answers the same', async () => {
    const store = await newStore()
    const number = await sell(store, 1)
    await waitFor('the sale in the cloud', () => saleInCloud(number), 15_000)
    await waitFor('empty outbox', async () => ((await store.session.call('GET', '/v1/sync/status')).body.pending === 0 ? true : null), 10_000)

    // the response was "lost": the same commands (same ids) are sent again
    const mine = edgeOutbox().filter((r) => r.payload?.checkoutId === store.checkout.id || r.payload?.saleNumber === number)
    expect(mine.length).toBeGreaterThanOrEqual(2)
    const commands = mine.map((r) => ({ id: r.id, type: r.type, occurredAt: r.occurred_at, payload: r.payload })) as Command[]
    const edge = await prisma.edgeNode.findFirstOrThrow({ where: { checkoutIds: { has: store.checkout.id } } })

    const before = { sales: await prisma.sale.count(), tx: await prisma.transaction.count(), registers: await prisma.cashRegister.count() }
    const results = await applyCommands(edge, commands)
    expect(results.map((r) => r.status)).toEqual(commands.map(() => 'APPLIED'))
    expect(results.map((r) => r.cloudId)).toEqual(mine.map((r) => r.cloud_id)) // the very same records
    expect({ sales: await prisma.sale.count(), tx: await prisma.transaction.count(), registers: await prisma.cashRegister.count() }).toEqual(before)
  })
})

describe('S10 - customer created offline with a RUC the cloud already has', () => {
  it('merges into the existing customer and the sale points to it', async () => {
    const RUC = `${Math.floor(7_000_000 + Math.random() * 2_000_000)}-0` // unique per run
    const store = await newStore()
    cutLink()
    // created in the cloud while the edge cannot hear about it
    const existing = await makeCustomer({ name: 'Ya existia en la nube', ruc: RUC })
    const created = await store.session.call('POST', '/v1/customers', { name: 'Cliente creado offline', ruc: RUC })
    expect(created.status).toBe(200)
    const number = await sell(store, 1, 0, created.body.id)

    restoreLink()
    await syncNow(store.session)
    const sale = await waitFor('the sale in the cloud', () => saleInCloud(number), 60_000, 500)

    expect(await prisma.customer.count({ where: { ruc: RUC } })).toBe(1)
    expect(sale.customerId).toBe(existing.id)
    // the edge ends with ONE customer for that RUC too
    await waitFor('empty outbox', async () => ((await store.session.call('GET', '/v1/sync/status')).body.pending === 0 ? true : null), 20_000)
    const local = await store.session.call('GET', `/v1/customers/by-ruc/${RUC}`)
    expect(local.body).toMatchObject({ id: created.body.id })
    expect((await store.session.call('GET', `/v1/customers/suggest?q=${RUC.slice(0, 7)}`)).body).toHaveLength(1)
  })
})

describe('S11 - a rejected command', () => {
  it('is listed on the edge and in the cloud, its dependants are marked, and the edge keeps selling', async () => {
    const store = await newStore({ openRegister: false })
    cutLink()
    // meanwhile someone left an OPEN register on that checkout in the cloud
    const other = await makeUser()
    await openRegister(store.checkout.id, other.id)

    const open = await store.session.call('POST', '/v1/cash-registers/open', { checkoutId: store.checkout.id, initialCash: 500 })
    expect(open.status).toBe(200)
    const number = await sell(store, 1, 0)

    restoreLink()
    await syncNow(store.session)
    const rejected = await waitFor('two rejected commands on the edge', async () => {
      const r = (await store.session.call('GET', '/v1/sync/rejected')).body as { type: string; code: string; message: string }[]
      return r.length >= 2 ? r : null
    }, 60_000, 500)

    const byType = Object.fromEntries(rejected.map((r) => [r.type, r.code]))
    expect(byType['cashRegister.open']).toBe('CASH_REGISTER_CONFLICT')
    expect(byType['sale.complete']).toBe('DEPENDENCY_REJECTED')
    expect(rejected.every((r) => r.message)).toBe(true)
    expect(await saleInCloud(number)).toBeNull()

    // the cloud lists them for the admin ("Rechazados")
    const edge = await prisma.edgeNode.findFirstOrThrow({ where: { checkoutIds: { has: store.checkout.id } } })
    const receipts = await prisma.syncReceipt.findMany({ where: { edgeId: edge.id, status: 'REJECTED', type: { in: ['cashRegister.open', 'sale.complete'] } } })
    expect(receipts.map((r) => r.code).sort()).toEqual(expect.arrayContaining(['CASH_REGISTER_CONFLICT', 'DEPENDENCY_REJECTED']))

    // the cashier is not stuck: the edge still sells (the sale just cannot reach the cloud until someone fixes it)
    expect(await sell(store, 1, 1)).toMatch(/^\d{3}-\d{3}-\d{7}$/)
    const status = (await store.session.call('GET', '/v1/sync/status')).body
    expect(status.rejected).toBeGreaterThanOrEqual(2)
  })
})
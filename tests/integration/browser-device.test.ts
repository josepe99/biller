/**
 * A phone or tablet as a till: pairing, what it may download, who may sell on it, and the data kept
 * in IndexedDB. The browser code talks to the real sync API; only the network is simulated.
 */
// IMPORTANT: test-db must be the first import (it sets DATABASE_URL before Prisma is created).
import { testDb } from '../helpers/test-db'
import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const jar = new Map<string, string>()
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
  }),
}))
vi.mock('@/lib/services/invoice-email-sender.service', () => ({ sendInvoiceEmail: async () => ({ status: 'skipped' }) }))

import { prisma, unscopedPrisma } from '@/lib/prisma'
import { openDeviceDb } from '@/lib/offline/device-db'
import { createDevice, DeviceRefused } from '@/lib/offline/device'
import { closeRegister, openRegister, recordSale } from '@/lib/offline/till'
import { syncApi } from '@/lib/sync/api'
import { createEdgeNode, deleteEdge, issuePairingCode, revokeEdge, setEdgeCheckouts } from '@/lib/sync/edge-auth'
import { deleteWithTombstone } from '@/lib/sync/tombstones'
import { resetRateLimits } from '@/lib/sync/http'
import { currentCompanyId } from '@/lib/prisma'
import { makeCheckout, makeCustomer, makeProduct, makeUser } from '../helpers/factories'

const ROUTES: Record<string, (request: Request) => Promise<Response>> = {
  pair: syncApi.pair, pull: syncApi.pull, push: syncApi.push, 'number-blocks': syncApi.numberBlocks, operator: syncApi.operator,
}
const network = { down: false, answers: [] as string[] }
const fetchApi = (async (input: string, init?: RequestInit) => {
  if (network.down) throw new TypeError('Failed to fetch')
  const url = new URL(input, 'https://biller.test')
  const response = await ROUTES[url.pathname.replace('/api/sync/', '')](new Request(url, init))
  network.answers.push(await response.clone().text())
  return response
}) as typeof fetch

async function loginAs(userId: string) {
  const inOneHour = new Date(Date.now() + 3_600_000)
  const session = await prisma.session.create({ data: { userId, expiresAt: inOneHour, refreshBefore: inOneHour } })
  jar.set('sessionId', session.id)
}

/** A cashier: a user whose role may sell. */
async function makeCashier(permission = 'sales:create') {
  const user = await makeUser()
  const role = await prisma.role.create({ data: { name: `r${Math.random()}` } })
  const [resource, action] = permission.split(':')
  const stored = await prisma.permission.upsert({
    where: { name: permission }, update: {}, create: { name: permission, resource, action },
  })
  await prisma.userRoleAssignment.create({ data: { userId: user.id, roleId: role.id, deletedAt: null } })
  await prisma.rolePermission.create({ data: { roleId: role.id, permissionId: stored.id, deletedAt: null } })
  return user
}

let count = 0

async function makePhone() {
  const checkout = await makeCheckout()
  const node = await createEdgeNode({ name: `Celular ${++count}`, checkoutIds: [checkout.id], kind: 'BROWSER' })
  const db = await openDeviceDb(`till-${count}`, new IDBFactory())
  const device = createDevice(db, fetchApi)
  await device.pair((await issuePairingCode(node.id)).code)
  return { checkout, node, db, device }
}

/** A phone ready to sell. */
async function makeTill() {
  const phone = await makePhone()
  const cashier = await makeCashier()
  const product = await makeProduct({ price: 11_000, iva: 10 })
  await loginAs(cashier.id)
  await phone.device.enrollOperator()
  await phone.device.sync()
  const open = () =>
    openRegister(phone.db.store, { checkoutId: phone.checkout.id, openedById: cashier.id, initialCash: 50_000 })
  const sell = (ref: { clientId: string } | { cloudId: string }, userId = cashier.id) =>
    recordSale(phone.db.store, {
      checkoutId: phone.checkout.id, userId, cashRegisterRef: ref,
      lines: [{ product: { id: product.id, price: 11_000, iva: 10 }, quantity: 1 }],
      payments: [{ method: 'CASH', amount: 11_000 }],
    })
  return { ...phone, cashier, product, open, sell }
}

beforeAll(() => testDb.setup(), 180_000)
afterAll(() => testDb.teardown())
beforeEach(() => {
  jar.clear()
  resetRateLimits()
  network.down = false
  network.answers = []
})

describe('registering a phone', () => {
  it('pairs with a one-time code and remembers its till', async () => {
    const { db, checkout, node } = await makePhone()
    expect(await db.getMeta('credentials')).toMatchObject({ edgeId: node.id, checkout: { id: checkout.id, name: checkout.name } })
  })

  it('runs exactly one till', async () => {
    const [a, b] = [await makeCheckout(), await makeCheckout()]
    await expect(createEdgeNode({ name: 'dos cajas', checkoutIds: [a.id, b.id], kind: 'BROWSER' })).rejects.toThrow(/una caja/)
    const node = await createEdgeNode({ name: 'una caja', checkoutIds: [a.id], kind: 'BROWSER' })
    await expect(setEdgeCheckouts(node.id, [a.id, b.id])).rejects.toThrow(/una caja/)
  })

  it('refuses to lose unsent sales by pairing as another device', async () => {
    const till = await makeTill()
    network.down = true
    await till.sell(await till.open())
    network.down = false
    const other = await createEdgeNode({ name: 'otro', checkoutIds: [(await makeCheckout()).id], kind: 'BROWSER' })

    await expect(till.device.pair((await issuePairingCode(other.id)).code)).rejects.toThrow(/sin enviar/)
    expect(await till.db.getMeta('credentials')).toMatchObject({ edgeId: till.node.id })
  })
})

describe('what a phone may download', () => {
  it('never gets users, passwords, permissions, costs nor contact details', async () => {
    const till = await makeTill()
    const admin = await makeUser({ role: 'ADMIN' })
    await prisma.product.update({ where: { id: till.product.id }, data: { cost: 7_777 } })
    await makeCustomer({ name: 'Ana', email: 'ana@private.test' })
    await till.device.sync()

    const everything = network.answers.join('\n')
    expect(everything).toContain('Ana')
    for (const secret of [admin.password, admin.email, 'ana@private.test', '7777']) expect(everything).not.toContain(secret)
  })

  it.each(['users', 'user_roles', 'roles', 'permissions', 'role_permissions'])('is refused %s even with its own key', async (entity) => {
    const { db } = await makePhone()
    const { edgeId, apiKey } = (await db.getMeta('credentials'))!
    const response = await fetchApi(`/api/sync/pull?entity=${entity}`, {
      headers: { authorization: `Bearer ${apiKey}`, 'x-edge-id': edgeId },
    })
    expect(response.status).toBe(403)
  })

  it('keeps products up to date, deleted ones included', async () => {
    const till = await makeTill()
    const other = await makeProduct({ name: 'Se borra' })
    await till.device.sync()
    expect((await till.db.products()).map((p) => p.id)).toEqual(expect.arrayContaining([till.product.id, other.id]))

    await prisma.product.update({ where: { id: till.product.id }, data: { price: 12_000 } })
    await deleteWithTombstone('product', other.id)
    await till.device.sync()

    const products = await till.db.products()
    expect(products.find((p) => p.id === till.product.id)?.price).toBe(12_000)
    expect(products.some((p) => p.id === other.id)).toBe(false)
  })
})

describe('who may sell on it', () => {
  it('needs a session, the permission to sell, and the same company', async () => {
    const { device } = await makePhone()
    await expect(device.enrollOperator()).rejects.toMatchObject({ status: 401 })

    await loginAs((await makeCashier('products:read')).id)
    await expect(device.enrollOperator()).rejects.toMatchObject({ status: 403 })

    const { id: companyId } = await unscopedPrisma.company.create({ data: { name: 'Otra', planCode: 'NEGOCIO_PRO' } })
    const stranger = await unscopedPrisma.user.create({
      data: { companyId, email: 'x@other.test', name: 'X', lastname: 'X', password: 'x', deletedAt: null },
    })
    const inOneHour = new Date(Date.now() + 3_600_000)
    const session = await unscopedPrisma.session.create({
      data: { companyId, userId: stranger.id, expiresAt: inOneHour, refreshBefore: inOneHour },
    })
    jar.set('sessionId', session.id)
    await expect(device.enrollOperator()).rejects.toMatchObject({ status: 403 })
  })

  it('rejects a sale in the name of someone who never signed in there', async () => {
    const till = await makeTill()
    const absent = await makeCashier()
    const ref = await till.open()
    await till.sell(ref, absent.id)

    expect(await till.device.sync()).toMatchObject({ rejected: 1, pending: 0 })
    expect(await prisma.sale.count({ where: { checkoutId: till.checkout.id } })).toBe(0)
  })
})

describe('a cashier who is dismissed', () => {
  it('stops selling there, but what was already charged still arrives', async () => {
    const till = await makeTill()
    network.down = true
    await till.sell(await till.open())
    network.down = false
    await prisma.user.update({ where: { id: till.cashier.id }, data: { deletedAt: new Date() } })

    expect(await till.device.sync()).toMatchObject({ pending: 0, rejected: 0 })
    expect(await prisma.sale.count({ where: { checkoutId: till.checkout.id } })).toBe(1)
    expect(await till.db.getMeta('operator')).toBeUndefined()
  })
})

describe('a day without internet', () => {
  it('sells, survives closing the browser, and sends everything once', async () => {
    const factory = new IDBFactory()
    const checkout = await makeCheckout()
    const node = await createEdgeNode({ name: 'reinicio', checkoutIds: [checkout.id], kind: 'BROWSER' })
    let db = await openDeviceDb('restart', factory)
    let device = createDevice(db, fetchApi)
    await device.pair((await issuePairingCode(node.id)).code)
    const cashier = await makeCashier()
    const product = await makeProduct({ price: 11_000, iva: 10 })
    await loginAs(cashier.id)
    await device.enrollOperator()
    await device.sync()

    network.down = true
    const ref = await openRegister(db.store, { checkoutId: checkout.id, openedById: cashier.id, initialCash: 0 })
    const sale = await recordSale(db.store, {
      checkoutId: checkout.id, userId: cashier.id, cashRegisterRef: ref,
      lines: [{ product: { id: product.id, price: 11_000, iva: 10 }, quantity: 2 }],
      payments: [{ method: 'CASH', amount: 22_000 }],
    })
    expect(await device.sync()).toMatchObject({ online: false, pending: 2 })

    db.close()
    db = await openDeviceDb('restart', factory)
    device = createDevice(db, fetchApi)
    const register = await db.store.transaction((state) => state.register)
    expect(register).toMatchObject({ ref, sales: [{ saleNumber: sale.saleNumber, total: 22_000 }] })
    expect((await db.products()).map((p) => p.id)).toContain(product.id)

    network.down = false
    await device.sync()
    await device.sync()
    expect(await prisma.sale.findMany({ where: { checkoutId: checkout.id }, select: { saleNumber: true } })).toEqual([
      { saleNumber: sale.saleNumber },
    ])
  })

  it('closes the register and leaves it ready for the next opening', async () => {
    const till = await makeTill()
    const ref = await till.open()
    await till.sell(ref)
    await closeRegister(till.db.store, { cashRegisterRef: ref, closedById: till.cashier.id, finalAmounts: { cash: 61_000 } })
    expect(await till.db.store.transaction((state) => state.register)).toBeNull()
    await till.device.sync()

    const stored = await prisma.cashRegister.findFirstOrThrow({ where: { checkoutId: till.checkout.id } })
    expect(stored).toMatchObject({ status: 'CLOSED', missingMoney: expect.objectContaining({ cash: 0 }) })
  })

  it('continues with a register that was already open in the cloud', async () => {
    const cashier = await makeCashier()
    const checkout = await makeCheckout()
    const open = await prisma.cashRegister.create({
      data: { checkoutId: checkout.id, openedById: cashier.id, initialCash: 5_000, status: 'OPEN', deletedAt: null },
    })
    const node = await createEdgeNode({ name: 'ya abierta', checkoutIds: [checkout.id], kind: 'BROWSER' })
    const db = await openDeviceDb('already-open', new IDBFactory())
    const device = createDevice(db, fetchApi)
    await device.pair((await issuePairingCode(node.id)).code)
    await device.sync()

    expect(await db.store.transaction((state) => state.register)).toMatchObject({ ref: { cloudId: open.id }, initialCash: 5_000 })
  })
})

describe('losing access', () => {
  it('a revoked phone is told so, forgets the catalogue and keeps its unsent sales', async () => {
    const till = await makeTill()
    await till.sell(await till.open())
    await revokeEdge(till.node.id)

    const status = await till.device.sync()
    expect(status.error).toBeInstanceOf(DeviceRefused)
    expect(status).toMatchObject({ pending: 2, error: { code: 'EDGE_REVOKED' } })
    expect(await till.db.products()).toEqual([])
    expect(await till.db.getMeta('blocked')).toBe(true)

    await prisma.edgeNode.update({ where: { id: till.node.id }, data: { status: 'ACTIVE' } })
    expect(await till.device.sync()).toMatchObject({ online: true, pending: 0 })
    expect(await till.db.getMeta('blocked')).toBe(false)
    expect((await till.db.products()).length).toBeGreaterThan(0)
  })

  it('a deleted phone stops working', async () => {
    const till = await makeTill()
    await deleteEdge(till.node.id)
    expect((await till.device.sync()).error).toMatchObject({ status: 401 })
    expect(await till.db.getMeta('blocked')).toBe(true)
  })

  it('a cancelled company still delivers its sales but gets no more invoice numbers', async () => {
    const till = await makeTill()
    await till.sell(await till.open())
    await till.db.store.transaction((state) => { state.blocks = [] })
    const companyId = await currentCompanyId()
    await unscopedPrisma.company.update({ where: { id: companyId }, data: { subscriptionStatus: 'CANCELLED' } })
    try {
      const status = await till.device.sync()
      expect(status).toMatchObject({ pending: 0, error: { code: 'SUBSCRIPTION_CANCELLED' } })
      expect(await till.db.store.transaction((state) => state.blocks)).toEqual([])
    } finally {
      await unscopedPrisma.company.update({ where: { id: companyId }, data: { subscriptionStatus: 'ACTIVE' } })
    }
  })
})

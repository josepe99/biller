// IMPORTANT: test-db must be the first import (it sets DATABASE_URL before Prisma is created).
import { testDb } from '../helpers/test-db'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/lib/prisma'
import { CashRegisterController } from '@/lib/controllers/cashRegister.controller'
import { SaleDraftController } from '@/lib/controllers/saleDraft.controller'
import { closeCheckout } from '@/lib/actions/cashRegisterActions'
import { closeOpenRegistersForUser, sweepInactivity } from '@/lib/services/inactivity.service'
import { createEdgeNode, deleteEdge } from '@/lib/sync/edge-auth'
import { CHECKOUT_OWNED_BY_EDGE } from '@/lib/sync/ownership'
import { makeCheckout, makeProduct, makeUser, openRegister } from '../helpers/factories'

// the close action resolves the caller from the session cookie
const jar = new Map<string, string>()
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { value: jar.get(name)! } : undefined) }),
}))

async function loginAsCloser(userId: string) {
  const permission = await prisma.permission.upsert({
    where: { name: 'cashRegister:create' },
    update: {},
    create: { name: 'cashRegister:create', resource: 'cashRegister', action: 'create', deletedAt: null },
  })
  const role = await prisma.role.create({ data: { name: `closer-${userId}`, deletedAt: null } })
  await prisma.rolePermission.create({ data: { roleId: role.id, permissionId: permission.id, deletedAt: null } })
  await prisma.userRoleAssignment.create({ data: { userId, roleId: role.id, deletedAt: null } })
  const later = new Date(Date.now() + 3_600_000)
  const session = await prisma.session.create({ data: { userId, expiresAt: later, refreshBefore: later } })
  jar.set('sessionId', session.id)
}

beforeAll(() => testDb.setup())
afterAll(() => testDb.teardown())

let n = 0
/** A checkout that a local edge server runs, and one the cloud runs. */
async function stores() {
  const edgeCheckout = await makeCheckout()
  const cloudCheckout = await makeCheckout()
  const edge = await createEdgeNode({ name: `Dueño ${++n}`, checkoutIds: [edgeCheckout.id] })
  return { edgeCheckout, cloudCheckout, edge }
}

describe('opening a register', () => {
  it('is refused on a checkout run by a local edge server, with a code the UI can show', async () => {
    const { edgeCheckout } = await stores()
    const cashier = await makeUser()
    await expect(
      new CashRegisterController().openCheckout({ checkoutId: edgeCheckout.id, openedById: cashier.id, initialCash: 0 }),
    ).rejects.toMatchObject({ code: CHECKOUT_OWNED_BY_EDGE })
    expect(await prisma.cashRegister.count({ where: { checkoutId: edgeCheckout.id } })).toBe(0)
  })

  it('still works on a checkout run by the cloud', async () => {
    const { cloudCheckout } = await stores()
    const cashier = await makeUser()
    const register = await new CashRegisterController().openCheckout({ checkoutId: cloudCheckout.id, openedById: cashier.id, initialCash: 1000 })
    expect(register.status).toBe('OPEN')
  })

  it('works again once the edge is deleted (the checkout goes back to the cloud)', async () => {
    const { edgeCheckout, edge } = await stores()
    const cashier = await makeUser()
    await deleteEdge(edge.id)
    await expect(
      new CashRegisterController().openCheckout({ checkoutId: edgeCheckout.id, openedById: cashier.id, initialCash: 0 }),
    ).resolves.toMatchObject({ status: 'OPEN' })
  })
})

describe('selling from the cloud', () => {
  it('is refused for a register of an edge-run checkout (get, add and charge)', async () => {
    const { edgeCheckout } = await stores()
    const cashier = await makeUser()
    await openRegister(edgeCheckout.id, cashier.id) // e.g. it was opened by a sync command
    const product = await makeProduct()
    const cart = new SaleDraftController(cashier.id)
    await expect(cart.get()).rejects.toMatchObject({ code: CHECKOUT_OWNED_BY_EDGE })
    await expect(cart.addItem(product.id)).rejects.toMatchObject({ code: CHECKOUT_OWNED_BY_EDGE })
    await expect(cart.charge([{ method: 'CASH', amount: 1 }])).rejects.toMatchObject({ code: CHECKOUT_OWNED_BY_EDGE })
    expect(await prisma.sale.count({ where: { checkoutId: edgeCheckout.id } })).toBe(0)
  })

  it('is untouched for a cloud checkout', async () => {
    const { cloudCheckout } = await stores()
    const cashier = await makeUser()
    await openRegister(cloudCheckout.id, cashier.id)
    const product = await makeProduct()
    const cart = new SaleDraftController(cashier.id)
    await cart.addItem(product.id)
    await expect(cart.charge([{ method: 'CASH', amount: 10000 }])).resolves.toMatchObject({ saleNumber: expect.any(String) })
  })
})

describe('closing from the cloud', () => {
  it('the close action refuses a register of an edge-run checkout and leaves it open', async () => {
    const { edgeCheckout } = await stores()
    const cashier = await makeUser()
    const register = await openRegister(edgeCheckout.id, cashier.id)
    await loginAsCloser(cashier.id)
    await expect(closeCheckout({ id: register.id, closedById: cashier.id, finalAmounts: { cash: 0 } })).rejects.toMatchObject({
      code: CHECKOUT_OWNED_BY_EDGE,
    })
    expect((await prisma.cashRegister.findUniqueOrThrow({ where: { id: register.id } })).status).toBe('OPEN')
  })

  it('the close action works for a cloud register', async () => {
    const { cloudCheckout } = await stores()
    const cashier = await makeUser()
    const register = await openRegister(cloudCheckout.id, cashier.id)
    await loginAsCloser(cashier.id)
    await closeCheckout({ id: register.id, closedById: cashier.id, finalAmounts: { cash: 0 } })
    expect((await prisma.cashRegister.findUniqueOrThrow({ where: { id: register.id } })).status).toBe('CLOSED')
  })
})

describe('the cloud inactivity sweep must not close the registers of a local edge server', () => {
  const longAgo = new Date(Date.now() - 10 * 3600_000)

  it('sweepInactivity closes the idle cloud register and leaves the edge one open', async () => {
    await prisma.settings.upsert({
      where: { name: 'inactivity_setting' },
      update: { values: { enabled: true, timeoutMinutes: 1, autoCloseCashRegister: true, warningSeconds: 0 } },
      create: { name: 'inactivity_setting', values: { enabled: true, timeoutMinutes: 1, autoCloseCashRegister: true, warningSeconds: 0 } },
    })
    const { edgeCheckout, cloudCheckout } = await stores()
    const cashier = await makeUser()
    const other = await makeUser()
    const edgeRegister = await prisma.cashRegister.create({
      data: { checkoutId: edgeCheckout.id, openedById: cashier.id, status: 'OPEN', openedAt: longAgo, deletedAt: null },
    })
    const cloudRegister = await prisma.cashRegister.create({
      data: { checkoutId: cloudCheckout.id, openedById: other.id, status: 'OPEN', openedAt: longAgo, deletedAt: null },
    })

    await sweepInactivity()

    expect((await prisma.cashRegister.findUniqueOrThrow({ where: { id: edgeRegister.id } })).status).toBe('OPEN')
    expect((await prisma.cashRegister.findUniqueOrThrow({ where: { id: cloudRegister.id } })).status).toBe('CLOSED')
  })

  it('closeOpenRegistersForUser (browser-detected inactivity) skips the edge register too', async () => {
    const { edgeCheckout, cloudCheckout } = await stores()
    const cashier = await makeUser()
    const onEdge = await openRegister(edgeCheckout.id, cashier.id)
    const onCloud = await openRegister(cloudCheckout.id, cashier.id)
    expect(await closeOpenRegistersForUser(cashier.id)).toBe(1)
    expect((await prisma.cashRegister.findUniqueOrThrow({ where: { id: onEdge.id } })).status).toBe('OPEN')
    expect((await prisma.cashRegister.findUniqueOrThrow({ where: { id: onCloud.id } })).status).toBe('CLOSED')
  })
})

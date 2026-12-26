/**
 * The till of a browser without internet: it numbers and queues sales locally and sends them later.
 * The "server" here is the real sync code; only the network is simulated.
 */
// IMPORTANT: test-db must be the first import (it sets DATABASE_URL before Prisma is created).
import { testDb } from '../helpers/test-db'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { openRegister, recordSale, closeRegister } from '@/lib/offline/till'
import { memoryStore } from '@/lib/offline/store'
import { syncDevice, type Transport } from '@/lib/offline/sync'
import { applyCommands } from '@/lib/sync/push'
import { reserveNumberBlock } from '@/lib/sync/number-blocks'
import { expectValid } from '../helpers/schema'
import { makeSyncWorld } from '../helpers/sync-world'

beforeAll(() => testDb.setup())
afterAll(() => testDb.teardown())

async function makeDevice(options: { blockSize?: number } = {}) {
  const world = await makeSyncWorld()
  const store = memoryStore()
  const network = { down: false, loseAnswer: false, pushes: 0 }
  const transport: Transport = {
    async push(commands) {
      if (network.down) throw new TypeError('fetch failed')
      network.pushes++
      expectValid('PushRequest', { commands })
      const results = await applyCommands(world.edge, commands)
      if (network.loseAnswer) throw new TypeError('connection reset')
      return results
    },
    async reserveBlock(checkoutId, size) {
      if (network.down) throw new TypeError('fetch failed')
      return reserveNumberBlock(world.edge, { checkoutId, size: options.blockSize ?? size })
    },
  }
  const sync = () => syncDevice(store, transport, [world.checkout.id])
  await sync() // first connection: reserves invoice numbers

  const register = () =>
    openRegister(store, { checkoutId: world.checkout.id, openedById: world.cashier.id, initialCash: 100_000 })
  const sell = (registerRef: { clientId: string }, quantity = 1) =>
    recordSale(store, {
      checkoutId: world.checkout.id,
      userId: world.cashier.id,
      cashRegisterRef: registerRef,
      lines: [{ product: { id: world.product10.id, price: 11000, iva: 10 }, quantity }],
      payments: [{ method: 'CASH', amount: 11000 * quantity }],
    })
  const salesInCloud = () =>
    prisma.sale.findMany({ where: { checkoutId: world.checkout.id }, orderBy: { saleNumber: 'asc' } })

  return { world, store, network, sync, register, sell, salesInCloud }
}

const read = <T>(store: ReturnType<typeof memoryStore>, pick: Parameters<typeof store.transaction<T>>[0]) =>
  store.transaction(pick)

describe('selling without internet', () => {
  it('keeps selling, with consecutive invoice numbers, and uploads everything later', async () => {
    const d = await makeDevice()
    d.network.down = true

    const till = await d.register()
    const first = await d.sell(till, 2)
    const second = await d.sell(till)
    await closeRegister(d.store, {
      cashRegisterRef: till, closedById: d.world.cashier.id, finalAmounts: { cash: 100_000 + 33_000 },
    })

    expect(first.totals.total).toBe(22_000)
    expect(Number(second.saleNumber.slice(-7))).toBe(Number(first.saleNumber.slice(-7)) + 1)
    expect((await d.sync()).online).toBe(false)
    expect(await d.salesInCloud()).toHaveLength(0)

    d.network.down = false
    expect(await d.sync()).toMatchObject({ online: true, pending: 0, rejected: 0 })
    expect((await d.salesInCloud()).map((sale) => sale.saleNumber)).toEqual([first.saleNumber, second.saleNumber])
  })

  it('does not duplicate a sale when the answer of the server gets lost', async () => {
    const d = await makeDevice()
    const till = await d.register()
    await d.sell(till)

    d.network.loseAnswer = true
    expect(await d.sync()).toMatchObject({ online: false, pending: 2 })

    d.network.loseAnswer = false
    expect(await d.sync()).toMatchObject({ online: true, pending: 0, rejected: 0 })
    expect(await d.salesInCloud()).toHaveLength(1)
  })

  it('does not send twice when two synchronizations overlap', async () => {
    const d = await makeDevice()
    await d.sell(await d.register())
    d.network.pushes = 0

    await Promise.all([d.sync(), d.sync(), d.sync()])

    expect(d.network.pushes).toBe(1)
    expect(await d.salesInCloud()).toHaveLength(1)
  })

  it('keeps a sale made while the queue is being uploaded', async () => {
    const d = await makeDevice()
    const till = await d.register()
    await d.sell(till)

    const [, late] = await Promise.all([d.sync(), d.sell(till)])
    await d.sync()

    expect((await d.salesInCloud()).map((sale) => sale.saleNumber)).toContain(late.saleNumber)
    expect(await d.salesInCloud()).toHaveLength(2)
  })

  it('sets aside what the server rejects, so it is seen and does not block the rest', async () => {
    const d = await makeDevice()
    const till = await d.register()
    await recordSale(d.store, {
      checkoutId: d.world.checkout.id, userId: d.world.cashier.id, cashRegisterRef: till,
      lines: [{ product: { id: '000000000000000000000009', price: 5000, iva: 10 }, quantity: 1 }],
      payments: [{ method: 'CASH', amount: 5000 }],
    })
    await d.sell(till)

    expect(await d.sync()).toMatchObject({ pending: 0, rejected: 1 })
    expect(await read(d.store, (state) => state.rejected[0].code)).toBe('UNKNOWN_PRODUCT')
    expect(await d.salesInCloud()).toHaveLength(1)
  })
})

describe('invoice numbers', () => {
  it('reserves more before running out', async () => {
    const d = await makeDevice({ blockSize: 3 })
    const till = await d.register()
    const numbers = []
    for (let i = 0; i < 7; i++) {
      numbers.push((await d.sell(till)).saleNumber)
      await d.sync()
    }

    expect(new Set(numbers).size).toBe(7)
    expect(await d.salesInCloud()).toHaveLength(7)
  })

  it('refuses the sale, without queuing anything, when there are none left', async () => {
    const d = await makeDevice({ blockSize: 1 })
    const till = await d.register()
    d.network.down = true
    await d.sell(till)

    await expect(d.sell(till)).rejects.toMatchObject({ code: 'NO_INVOICE_NUMBERS' })
    expect(await read(d.store, (state) => state.outbox.length)).toBe(2)
  })
})

describe('checks before queuing', () => {
  it.each([
    ['no products', { lines: [], payments: [{ method: 'CASH', amount: 0 }] }],
    ['payments below the total', { payments: [{ method: 'CASH', amount: 10 }] }],
    ['a quantity of zero', { lines: [{ product: { id: 'x', price: 100, iva: 10 }, quantity: 0 }] }],
  ])('refuses a sale with %s and keeps the number', async (_name, over) => {
    const d = await makeDevice()
    const till = await d.register()
    const sale = {
      checkoutId: d.world.checkout.id, userId: d.world.cashier.id, cashRegisterRef: till,
      lines: [{ product: { id: d.world.product10.id, price: 11000, iva: 10 }, quantity: 1 }],
      payments: [{ method: 'CASH', amount: 11000 }],
    }
    const before = await read(d.store, (state) => state.blocks[0].next)

    await expect(recordSale(d.store, { ...sale, ...over })).rejects.toThrow()
    expect(await read(d.store, (state) => state.blocks[0].next)).toBe(before)
  })
})

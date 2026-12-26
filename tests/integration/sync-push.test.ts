// IMPORTANT: test-db must be the first import (it sets DATABASE_URL before Prisma is created).
import { testDb } from '../helpers/test-db'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { prisma } from '@/lib/prisma'
import { applyCommands, type Command } from '@/lib/sync/push'
import { createEdgeNode } from '@/lib/sync/edge-auth'
import { reserveNumberBlock } from '@/lib/sync/number-blocks'
import { expectValid } from '../helpers/schema'
import { makeSyncWorld } from '../helpers/sync-world'
import { makeCheckout, makeCustomer } from '../helpers/factories'

beforeAll(() => testDb.setup())
afterAll(() => testDb.teardown())

const push = (w: Awaited<ReturnType<typeof makeSyncWorld>>, commands: Command[], hooks = {}) => applyCommands(w.edge, commands, hooks)

/** Applies one command and returns its single result. */
async function one(w: Awaited<ReturnType<typeof makeSyncWorld>>, command: Command, hooks = {}) {
  const [r] = await push(w, [command], hooks)
  return r
}

/** Opens a register and returns its cloud id. */
async function openRegister(w: Awaited<ReturnType<typeof makeSyncWorld>>) {
  const { command } = w.openCmd()
  const r = await one(w, command)
  expect(r.status).toBe('APPLIED')
  return r.cloudId!
}

describe('push: the whole chain of an offline day', () => {
  it('customer -> open register -> sale -> close, referencing each other by clientId', async () => {
    const w = await makeSyncWorld()
    const customer = w.customerCmd({ name: 'Ana Gómez', ruc: '1234567-8' })
    const open = w.openCmd({ initialCash: 100000 })
    const sale = w.saleCmd({ registerRef: { clientId: open.clientId }, customerRef: { clientId: customer.clientId } })
    const close = w.closeCmd({ registerRef: { clientId: open.clientId }, finalAmounts: { cash: 100000 + sale.totals.total } })

    const results = await push(w, [customer.command, open.command, sale.command, close])
    expectValid('PushResponse', { results })
    expect(results.map((r) => r.status)).toEqual(['APPLIED', 'APPLIED', 'APPLIED', 'APPLIED'])
    expect(results.every((r) => r.cloudId)).toBe(true)

    const [cust, reg, sal] = results
    const stored = await prisma.sale.findUniqueOrThrow({
      where: { id: sal.cloudId! },
      include: { saleItems: true, transactions: true },
    })
    expect(stored).toMatchObject({
      saleNumber: sale.saleNumber, status: 'COMPLETED', total: sale.totals.total, userId: w.cashier.id,
      checkoutId: w.checkout.id, customerId: cust.cloudId, cashRegisterId: reg.cloudId,
    })
    expect(stored.tax).toBe(Math.round(sale.totals.tax))
    expect(stored.subtotal).toBe(stored.total - stored.tax)
    expect(stored.saleItems).toHaveLength(2)
    expect(stored.transactions).toHaveLength(1)
    expect(stored.transactions[0]).toMatchObject({ paymentMethod: 'CASH', movement: 'INCOME', amount: sale.totals.total, cashRegisterId: reg.cloudId })

    // the register was closed with the cloud's own closing logic: expected = initial cash + cash sales
    const register = await prisma.cashRegister.findUniqueOrThrow({ where: { id: reg.cloudId! } })
    expect(register.status).toBe('CLOSED')
    expect(register.closedById).toBe(w.cashier.id)
    expect((register.expectedMoney as any).cash).toBe(100000 + sale.totals.total)
    expect((register.missingMoney as any).cash).toBe(0)

    expect(await prisma.syncReceipt.count({ where: { edgeId: w.edge.id, status: 'APPLIED' } })).toBe(4)
    expect((await prisma.edgeNode.findUniqueOrThrow({ where: { id: w.edge.id } })).lastPushAt).not.toBeNull()
  })

  it('stores non-cash payments with their voucher, and cash without one', async () => {
    const w = await makeSyncWorld()
    const registerId = await openRegister(w)
    const sale = w.saleCmd({
      registerRef: { cloudId: registerId },
      payments: [
        { method: 'CASH', amount: 10000, voucherIdentifier: 'IGNORED' },
        { method: 'CREDIT_CARD', amount: 22000 + 10500 - 10000, voucherIdentifier: 'V-9' },
      ],
    })
    const r = await one(w, sale.command)
    expect(r.status).toBe('APPLIED')
    const tx = await prisma.transaction.findMany({ where: { saleId: r.cloudId! } })
    expect(tx.find((t) => t.paymentMethod === 'CASH')!.voucherIdentifier).toBeNull()
    expect(tx.find((t) => t.paymentMethod === 'CREDIT_CARD')!.voucherIdentifier).toBe('V-9')
  })

  it('keeps a removed line soft-deleted with who authorized and who asked, and leaves it out of the totals', async () => {
    const w = await makeSyncWorld()
    const registerId = await openRegister(w)
    const sale = w.saleCmd({
      registerRef: { cloudId: registerId },
      lines: [
        { product: w.product10, quantity: 1 },
        { product: w.product5, quantity: 3, removed: true },
      ],
    })
    const r = await one(w, sale.command)
    expect(r.status).toBe('APPLIED')
    const stored = await prisma.sale.findUniqueOrThrow({ where: { id: r.cloudId! }, include: { saleItems: true } })
    expect(stored.total).toBe(11000) // only the live line
    const removed = stored.saleItems.find((i) => i.productId === w.product5.id)!
    expect(removed.deletedAt).not.toBeNull()
    expect(removed.deletedById).toBe(w.admin.id)
    expect(removed.requestedById).toBe(w.cashier.id)
    expect(stored.saleItems.find((i) => i.productId === w.product10.id)!.deletedAt).toBeNull()
  })

  it('applies product discounts exactly as the POS computed them', async () => {
    const w = await makeSyncWorld()
    const registerId = await openRegister(w)
    const sale = w.saleCmd({ registerRef: { cloudId: registerId }, lines: [{ product: w.product10, quantity: 3, discount: 10 }] })
    const r = await one(w, sale.command)
    expect(r.status).toBe('APPLIED')
    const stored = await prisma.sale.findUniqueOrThrow({ where: { id: r.cloudId! }, include: { saleItems: true } })
    expect(stored.discount).toBe(3300) // (11000 - 9900) * 3
    expect(stored.saleItems[0]).toMatchObject({ unitPrice: 9900, listPrice: 11000, discountPercent: 10 })
  })
})

describe('push: idempotency', () => {
  it('sending the same batch again returns the same results and changes nothing', async () => {
    const w = await makeSyncWorld()
    const open = w.openCmd()
    const sale = w.saleCmd({ registerRef: { clientId: open.clientId } })
    const batch = [open.command, sale.command]

    const first = await push(w, batch)
    const second = await push(w, batch)
    expect(second).toEqual(first)
    expect(await prisma.sale.count({ where: { saleNumber: sale.saleNumber } })).toBe(1)
    expect(await prisma.cashRegister.count({ where: { checkoutId: w.checkout.id } })).toBe(1)
    expect(await prisma.syncReceipt.count({ where: { edgeId: w.edge.id } })).toBe(2)
  })

  it('the same command arriving twice at the same time creates one sale', async () => {
    const w = await makeSyncWorld()
    const registerId = await openRegister(w)
    const sale = w.saleCmd({ registerRef: { cloudId: registerId } })
    const [a, b] = await Promise.all([push(w, [sale.command]), push(w, [sale.command])])
    expect(a[0].status).toBe('APPLIED')
    expect(b[0]).toEqual(a[0])
    expect(await prisma.sale.count({ where: { saleNumber: sale.saleNumber } })).toBe(1)
  })

  it('a rejected command stays rejected when replayed (even if it would pass now)', async () => {
    const w = await makeSyncWorld()
    const registerId = await openRegister(w)
    const outside = w.saleCmd({ registerRef: { cloudId: registerId }, saleNumber: w.numberOf(w.block.toSeq + 1) })
    const first = await one(w, outside.command)
    expect(first).toMatchObject({ status: 'REJECTED', code: 'NUMBER_OUT_OF_BLOCK' })
    await reserveNumberBlock(w.edge, { checkoutId: w.checkout.id, size: 10 }) // now the number IS inside a block
    expect(await one(w, outside.command)).toEqual(first)
    expect(await prisma.sale.count({ where: { saleNumber: outside.saleNumber } })).toBe(0)
  })
})

describe('push: rejections (the cloud never trusts the edge)', () => {
  const rejected = (code: string) => expect.objectContaining({ status: 'REJECTED', code, cloudId: null })

  it('CHECKOUT_NOT_OWNED: a checkout that belongs to the cloud or to another edge', async () => {
    const w = await makeSyncWorld()
    const foreign = await makeCheckout()
    const open = w.openCmd({ checkoutId: foreign.id })
    expect(await one(w, open.command)).toEqual(rejected('CHECKOUT_NOT_OWNED'))
    expect(await prisma.cashRegister.count({ where: { checkoutId: foreign.id } })).toBe(0)

    const registerId = await openRegister(w)
    const sale = w.saleCmd({ registerRef: { cloudId: registerId }, checkoutId: foreign.id })
    expect(await one(w, sale.command)).toEqual(rejected('CHECKOUT_NOT_OWNED'))
  })

  it('UNKNOWN_USER: the cashier does not exist, or was deleted', async () => {
    const w = await makeSyncWorld()
    const ghost = '64b000000000000000000000'
    expect(await one(w, w.openCmd({ openedById: ghost }).command)).toEqual(rejected('UNKNOWN_USER'))

    const registerId = await openRegister(w)
    expect(await one(w, w.saleCmd({ registerRef: { cloudId: registerId }, userId: ghost }).command)).toEqual(rejected('UNKNOWN_USER'))

    await prisma.user.update({ where: { id: w.cashier.id }, data: { deletedAt: new Date() } })
    expect(await one(w, w.saleCmd({ registerRef: { cloudId: registerId } }).command)).toEqual(rejected('UNKNOWN_USER'))
  })

  it('UNKNOWN_PRODUCT: a product that does not exist (a soft-deleted one is fine)', async () => {
    const w = await makeSyncWorld()
    const registerId = await openRegister(w)
    const ghostSale = w.saleCmd({
      registerRef: { cloudId: registerId },
      lines: [{ product: { id: '64b000000000000000000000', price: 1000, iva: 10 }, quantity: 1 }],
    })
    expect(await one(w, ghostSale.command)).toEqual(rejected('UNKNOWN_PRODUCT'))

    await prisma.product.update({ where: { id: w.product10.id }, data: { deletedAt: new Date() } })
    const okSale = w.saleCmd({ registerRef: { cloudId: registerId }, lines: [{ product: w.product10, quantity: 1 }] })
    expect((await one(w, okSale.command)).status).toBe('APPLIED')
  })

  it('UNKNOWN_REF: a register or customer that is not in the cloud, or a clientId never received', async () => {
    const w = await makeSyncWorld()
    expect(await one(w, w.saleCmd({ registerRef: { cloudId: '64b000000000000000000000' } }).command)).toEqual(rejected('UNKNOWN_REF'))
    expect(await one(w, w.saleCmd({ registerRef: { clientId: randomUUID() } }).command)).toEqual(rejected('UNKNOWN_REF'))

    const registerId = await openRegister(w)
    expect(await one(w, w.saleCmd({ registerRef: { cloudId: registerId }, customerRef: { clientId: randomUUID() } }).command)).toEqual(rejected('UNKNOWN_REF'))
  })

  it('UNKNOWN_REF: a register that belongs to another checkout', async () => {
    const w = await makeSyncWorld()
    const other = await makeCheckout()
    const foreignRegister = await prisma.cashRegister.create({ data: { checkoutId: other.id, openedById: w.cashier.id, status: 'OPEN', deletedAt: null } })
    expect(await one(w, w.saleCmd({ registerRef: { cloudId: foreignRegister.id } }).command)).toEqual(rejected('UNKNOWN_REF'))
  })

  it('NUMBER_OUT_OF_BLOCK: beyond the block, before it, or with another checkout prefix', async () => {
    const w = await makeSyncWorld({ blockSize: 5 })
    const registerId = await openRegister(w)
    const ref = { cloudId: registerId }
    expect(await one(w, w.saleCmd({ registerRef: ref, saleNumber: w.numberOf(w.block.toSeq + 1) }).command)).toEqual(rejected('NUMBER_OUT_OF_BLOCK'))
    expect(await one(w, w.saleCmd({ registerRef: ref, saleNumber: w.numberOf(w.block.fromSeq - 1) }).command)).toEqual(rejected('NUMBER_OUT_OF_BLOCK'))
    expect(await one(w, w.saleCmd({ registerRef: ref, saleNumber: `999-${w.block.middle}-${String(w.block.fromSeq).padStart(7, '0')}` }).command)).toEqual(rejected('NUMBER_OUT_OF_BLOCK'))
    // the first and the last number of the block are valid
    expect((await one(w, w.saleCmd({ registerRef: ref, saleNumber: w.numberOf(w.block.fromSeq) }).command)).status).toBe('APPLIED')
    expect((await one(w, w.saleCmd({ registerRef: ref, saleNumber: w.numberOf(w.block.toSeq) }).command)).status).toBe('APPLIED')
  })

  it('NUMBER_OUT_OF_BLOCK: a block reserved to ANOTHER edge does not count', async () => {
    const w = await makeSyncWorld()
    const registerId = await openRegister(w)
    const intruder = await createEdgeNode({ name: `Intruso ${randomUUID().slice(0, 6)}`, checkoutIds: [] })
    const sale = w.saleCmd({ registerRef: { cloudId: registerId } })
    // forge: the intruder edge uploads a sale with a number of our block (and our checkout)
    const forged = await applyCommands({ ...intruder, checkoutIds: [w.checkout.id] }, [sale.command])
    expect(forged[0]).toEqual(rejected('NUMBER_OUT_OF_BLOCK'))
  })

  it('NUMBER_CONFLICT: the number is already used by another sale', async () => {
    const w = await makeSyncWorld()
    const registerId = await openRegister(w)
    const first = w.saleCmd({ registerRef: { cloudId: registerId } })
    expect((await one(w, first.command)).status).toBe('APPLIED')
    const duplicate = w.saleCmd({ registerRef: { cloudId: registerId }, saleNumber: first.saleNumber })
    expect(await one(w, duplicate.command)).toEqual(rejected('NUMBER_CONFLICT'))
    expect(await prisma.sale.count({ where: { saleNumber: first.saleNumber } })).toBe(1)
  })

  it('TOTALS_MISMATCH: altered total, tax, discount or a line total', async () => {
    const w = await makeSyncWorld()
    const registerId = await openRegister(w)
    const ref = { cloudId: registerId }
    const tweaks: [string, (p: any) => void][] = [
      ['total', (p) => { p.totals.total += 500 }],
      ['line total', (p) => { p.items[0].total += 500 }],
      ['tax above 1/11', (p) => { p.totals.tax = p.totals.total / 5 }],
      ['tax below 1/21', (p) => { p.totals.tax = 0 }],
      ['discount', (p) => { p.totals.discount += 1000 }],
      ['subtotal', (p) => { p.totals.subtotal += 300 }],
    ]
    for (const [label, tweak] of tweaks) {
      const r = await one(w, w.saleCmd({ registerRef: ref, tweak }).command)
      expect(r, label).toEqual(rejected('TOTALS_MISMATCH'))
    }
    expect(await prisma.sale.count({ where: { checkoutId: w.checkout.id } })).toBe(0)
  })

  it('tolerates a 1 guaraní rounding difference', async () => {
    const w = await makeSyncWorld()
    const registerId = await openRegister(w)
    const r = await one(w, w.saleCmd({ registerRef: { cloudId: registerId }, tweak: (p) => { p.totals.tax += 0.9 ; p.totals.subtotal -= 0.9 } }).command)
    expect(r.status).toBe('APPLIED')
  })

  it('PAYMENTS_MISMATCH: payments that do not cover the total', async () => {
    const w = await makeSyncWorld()
    const registerId = await openRegister(w)
    const r = await one(w, w.saleCmd({ registerRef: { cloudId: registerId }, payments: [{ method: 'CASH', amount: 1000 }] }).command)
    expect(r).toEqual(rejected('PAYMENTS_MISMATCH'))
  })

  it('accepts a cash payment above the total (change was given)', async () => {
    const w = await makeSyncWorld()
    const registerId = await openRegister(w)
    const r = await one(w, w.saleCmd({ registerRef: { cloudId: registerId }, payments: [{ method: 'CASH', amount: 100000 }] }).command)
    expect(r.status).toBe('APPLIED')
  })

  it('CASH_REGISTER_CONFLICT: opening a register on a checkout that already has one open, closing twice', async () => {
    const w = await makeSyncWorld()
    const registerId = await openRegister(w)
    expect(await one(w, w.openCmd().command)).toEqual(rejected('CASH_REGISTER_CONFLICT'))

    expect((await one(w, w.closeCmd({ registerRef: { cloudId: registerId } }))).status).toBe('APPLIED')
    expect(await one(w, w.closeCmd({ registerRef: { cloudId: registerId } }))).toEqual(rejected('CASH_REGISTER_CONFLICT'))
    // closed: the checkout can open a new one
    expect((await one(w, w.openCmd().command)).status).toBe('APPLIED')
  })

  it('CHECKOUT_NOT_OWNED: closing a register of a checkout that is not the edge\'s', async () => {
    const w = await makeSyncWorld()
    const other = await makeCheckout()
    const foreign = await prisma.cashRegister.create({ data: { checkoutId: other.id, openedById: w.cashier.id, status: 'OPEN', deletedAt: null } })
    expect(await one(w, w.closeCmd({ registerRef: { cloudId: foreign.id } }))).toEqual(rejected('CHECKOUT_NOT_OWNED'))
    expect((await prisma.cashRegister.findUniqueOrThrow({ where: { id: foreign.id } })).status).toBe('OPEN')
  })

  it('DEPENDENCY_REJECTED: a sale that depends on a register whose opening was rejected', async () => {
    const w = await makeSyncWorld()
    await openRegister(w) // the checkout already has one open: the next opening is rejected
    const open = w.openCmd()
    const sale = w.saleCmd({ registerRef: { clientId: open.clientId } })
    const results = await push(w, [open.command, sale.command])
    expect(results[0]).toEqual(rejected('CASH_REGISTER_CONFLICT'))
    expect(results[1]).toEqual(rejected('DEPENDENCY_REJECTED'))
    expect(await prisma.sale.count({ where: { saleNumber: sale.saleNumber } })).toBe(0)
  })

  it('INVALID_PAYLOAD: a sale whose only line was removed', async () => {
    const w = await makeSyncWorld()
    const registerId = await openRegister(w)
    const sale = w.saleCmd({ registerRef: { cloudId: registerId }, lines: [{ product: w.product10, quantity: 1, removed: true }], payments: [{ method: 'CASH', amount: 1 }] })
    expect(await one(w, sale.command)).toEqual(rejected('INVALID_PAYLOAD'))
  })

  it('a rejected command leaves no trace: no partial sale, items or payments', async () => {
    const w = await makeSyncWorld()
    const registerId = await openRegister(w)
    const before = { sales: await prisma.sale.count(), items: await prisma.saleItem.count(), tx: await prisma.transaction.count() }
    await one(w, w.saleCmd({ registerRef: { cloudId: registerId }, tweak: (p) => { p.totals.total += 1000 } }).command)
    expect({ sales: await prisma.sale.count(), items: await prisma.saleItem.count(), tx: await prisma.transaction.count() }).toEqual(before)
  })

  it('a rejection does not stop the batch: the commands around it are applied', async () => {
    const w = await makeSyncWorld()
    const registerId = await openRegister(w)
    const ref = { cloudId: registerId }
    const good1 = w.saleCmd({ registerRef: ref })
    const bad = w.saleCmd({ registerRef: ref, tweak: (p) => { p.totals.total += 1000 } })
    const good2 = w.saleCmd({ registerRef: ref })
    const results = await push(w, [good1.command, bad.command, good2.command])
    expect(results.map((r) => r.status)).toEqual(['APPLIED', 'REJECTED', 'APPLIED'])
    expect(await prisma.sale.count({ where: { checkoutId: w.checkout.id } })).toBe(2)
  })
})

describe('push: customers', () => {
  it('merges a customer with an existing RUC: returns the existing cloud id', async () => {
    const w = await makeSyncWorld()
    const existing = await makeCustomer({ name: 'Ya existía', ruc: '5555555-5' })
    const r = await one(w, w.customerCmd({ name: 'Otro nombre', ruc: '5555555-5' }).command)
    expect(r).toMatchObject({ status: 'APPLIED', cloudId: existing.id })
    expect(await prisma.customer.count({ where: { ruc: '5555555-5' } })).toBe(1)
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: existing.id } })).name).toBe('Ya existía') // the cloud copy wins
  })

  it('restores a soft-deleted customer with the same RUC instead of failing on the unique index', async () => {
    const w = await makeSyncWorld()
    const gone = await makeCustomer({ ruc: '6666666-6' })
    await prisma.customer.update({ where: { id: gone.id }, data: { deletedAt: new Date() } })
    const r = await one(w, w.customerCmd({ ruc: '6666666-6' }).command)
    expect(r).toMatchObject({ status: 'APPLIED', cloudId: gone.id })
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: gone.id } })).deletedAt).toBeNull()
  })

  it('rejects (only) a customer without RUC: the unique index allows a single empty one', async () => {
    const w = await makeSyncWorld()
    const noRuc = w.customerCmd({ name: 'Sin RUC', ruc: null })
    const fine = w.customerCmd({ name: 'Con RUC' })
    const results = await push(w, [noRuc.command, fine.command])
    expect(results[0]).toMatchObject({ status: 'REJECTED', code: 'INVALID_PAYLOAD' })
    expect(results[1].status).toBe('APPLIED') // the batch goes on
  })

  it('two different customers get two different cloud ids', async () => {
    const w = await makeSyncWorld()
    const a = await one(w, w.customerCmd().command)
    const b = await one(w, w.customerCmd().command)
    expect(a.cloudId).not.toBe(b.cloudId)
  })

  it('a sale can reference a customer that was created in the same batch', async () => {
    const w = await makeSyncWorld()
    const registerId = await openRegister(w)
    const customer = w.customerCmd({ ruc: '7777777-7' })
    const sale = w.saleCmd({ registerRef: { cloudId: registerId }, customerRef: { clientId: customer.clientId } })
    const [c, s] = await push(w, [customer.command, sale.command])
    expect((await prisma.sale.findUniqueOrThrow({ where: { id: s.cloudId! } })).customerId).toBe(c.cloudId)
  })
})

describe('push: dates', () => {
  it('keeps an old sale date (the edge may have been offline for days)', async () => {
    const w = await makeSyncWorld()
    const registerId = await openRegister(w)
    const threeDaysAgo = new Date(Date.now() - 3 * 864e5).toISOString()
    const r = await one(w, w.saleCmd({ registerRef: { cloudId: registerId }, createdAt: threeDaysAgo }).command)
    expect((await prisma.sale.findUniqueOrThrow({ where: { id: r.cloudId! } })).createdAt.toISOString()).toBe(threeDaysAgo)
  })

  it('replaces a date in the future (a wrong clock) with the reception time', async () => {
    const w = await makeSyncWorld()
    const registerId = await openRegister(w)
    const before = Date.now()
    const nextYear = new Date(Date.now() + 365 * 864e5).toISOString()
    const r = await one(w, w.saleCmd({ registerRef: { cloudId: registerId }, createdAt: nextYear }).command)
    const stored = (await prisma.sale.findUniqueOrThrow({ where: { id: r.cloudId! } })).createdAt.getTime()
    expect(stored).toBeGreaterThanOrEqual(before)
    expect(stored).toBeLessThan(Date.now() + 5000)
  })
})

describe('push: after-sale hook (invoice email)', () => {
  it('runs once per applied sale, not for rejected ones and not on replays', async () => {
    const w = await makeSyncWorld()
    const registerId = await openRegister(w)
    const onSaleApplied = vi.fn()
    const good = w.saleCmd({ registerRef: { cloudId: registerId } })
    const bad = w.saleCmd({ registerRef: { cloudId: registerId }, tweak: (p) => { p.totals.total += 1000 } })

    await push(w, [good.command, bad.command], { onSaleApplied })
    await push(w, [good.command, bad.command], { onSaleApplied }) // replay
    expect(onSaleApplied).toHaveBeenCalledTimes(1)
    expect(onSaleApplied).toHaveBeenCalledWith(expect.objectContaining({ saleNumber: good.saleNumber }))
  })

  it('a failing hook never changes the result of the sale', async () => {
    const w = await makeSyncWorld()
    const registerId = await openRegister(w)
    const sale = w.saleCmd({ registerRef: { cloudId: registerId } })
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const r = await one(w, sale.command, { onSaleApplied: () => { throw new Error('smtp down') } })
    spy.mockRestore()
    expect(r.status).toBe('APPLIED')
    expect(await prisma.sale.count({ where: { saleNumber: sale.saleNumber } })).toBe(1)
  })
})

describe('push: edges are isolated from each other', () => {
  it('the same command id from two different edges is two different commands', async () => {
    const a = await makeSyncWorld()
    const b = await makeSyncWorld()
    const sharedId = randomUUID()
    const openA = { ...a.openCmd().command, id: sharedId }
    const openB = { ...b.openCmd().command, id: sharedId }
    expect((await one(a, openA)).status).toBe('APPLIED')
    expect((await one(b, openB)).status).toBe('APPLIED')
    expect(await prisma.syncReceipt.count({ where: { commandId: sharedId } })).toBe(2)
  })

  it('a clientId of another edge cannot be used as a reference', async () => {
    const a = await makeSyncWorld()
    const b = await makeSyncWorld()
    const openA = a.openCmd()
    await one(a, openA.command)
    const sale = b.saleCmd({ registerRef: { clientId: openA.clientId } })
    expect(await one(b, sale.command)).toMatchObject({ status: 'REJECTED', code: 'UNKNOWN_REF' })
  })
})

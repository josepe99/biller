// IMPORTANT: test-db must be the first import (it sets DATABASE_URL before Prisma is created).
import { testDb } from '../helpers/test-db'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { SaleDraftController } from '@/lib/controllers/saleDraft.controller'
import {
  ADMIN_PASSWORD,
  makeCustomer,
  makeCheckout,
  makeProduct,
  makeUser,
  nextNumberOf,
  openRegister,
  seedStore,
} from '../helpers/factories'

/**
 * Characterization of the POS cart + charge flow AS IT IS TODAY (before the PosApi refactor and
 * before the Rust edge re-implements it). If one of these fails after a refactor, behaviour changed.
 */
beforeAll(() => testDb.setup())
afterAll(() => testDb.teardown())

const sale = (id: string) => prisma.sale.findUniqueOrThrow({ where: { id }, include: { saleItems: true, transactions: true } })

describe('POS draft (cart persisted as a DRAFT sale)', () => {
  it('has no draft until the first product is added', async () => {
    const { cashier } = await seedStore()
    expect(await new SaleDraftController(cashier.id).get()).toBeNull()
  })

  it('refuses to work without an open cash register', async () => {
    const lonely = await makeUser()
    const product = await makeProduct()
    await expect(new SaleDraftController(lonely.id).addItem(product.id)).rejects.toMatchObject({ code: 'NO_CASH_REGISTER' })
    await expect(new SaleDraftController(lonely.id).get()).rejects.toMatchObject({ code: 'NO_CASH_REGISTER' })
  })

  it('adds a product, then increments its single line', async () => {
    const { cashier } = await seedStore()
    const product = await makeProduct({ price: 11000 })
    const cart = new SaleDraftController(cashier.id)

    const first = await cart.addItem(product.id)
    expect(first.items).toHaveLength(1)
    expect(first.items[0]).toMatchObject({ productId: product.id, quantity: 1 })

    const second = await cart.addItem(product.id, 2)
    expect(second.items).toHaveLength(1)
    expect(second.items[0].quantity).toBe(3)

    const draft = await prisma.sale.findFirstOrThrow({
      where: { id: first.id },
      include: { saleItems: { where: { deletedAt: null } } },
    })
    expect(draft.status).toBe('DRAFT')
    expect(draft.saleNumber).toMatch(/^DRAFT-/)
    expect(draft.saleItems).toHaveLength(1)
    expect(draft.saleItems[0]).toMatchObject({ quantity: 3, unitPrice: 11000, total: 33000, listPrice: 11000, discountPercent: 0 })
  })

  it('stores the discounted unit price and the list price on the line', async () => {
    const { cashier } = await seedStore()
    const product = await makeProduct({ price: 10000, discount: 10 })
    const view = await new SaleDraftController(cashier.id).addItem(product.id, 2)
    const line = await prisma.saleItem.findFirstOrThrow({ where: { saleId: view.id } })
    expect(line).toMatchObject({ quantity: 2, unitPrice: 9000, total: 18000, listPrice: 10000, discountPercent: 10 })
  })

  it.each([0, -1, 1.5, NaN])('rejects the invalid quantity %s', async (quantity) => {
    const { cashier } = await seedStore()
    const product = await makeProduct()
    await expect(new SaleDraftController(cashier.id).addItem(product.id, quantity)).rejects.toMatchObject({
      code: 'INVALID_QUANTITY',
    })
  })

  it('rejects a product that does not exist', async () => {
    const { cashier } = await seedStore()
    await expect(new SaleDraftController(cashier.id).addItem('64b000000000000000000000')).rejects.toMatchObject({
      code: 'PRODUCT_NOT_FOUND',
    })
  })

  it('changes the quantity freely while it stays >= 1', async () => {
    const { cashier } = await seedStore()
    const product = await makeProduct({ price: 5000 })
    const cart = new SaleDraftController(cashier.id)
    await cart.addItem(product.id, 5)
    expect((await cart.setQuantity(product.id, 2)).items[0].quantity).toBe(2)
    expect((await cart.setQuantity(product.id, 9)).items[0].quantity).toBe(9)
  })

  it('needs an admin password to remove a product, and audits who authorized and who asked', async () => {
    // The password of ANY active admin is accepted, so this admin gets a password nobody else has.
    const admin = await makeUser({ role: 'ADMIN', password: 'audit-admin-pw' })
    const { cashier } = await seedStore()
    const product = await makeProduct()
    const cart = new SaleDraftController(cashier.id)
    const { id } = await cart.addItem(product.id, 2)

    await expect(cart.setQuantity(product.id, 0)).rejects.toMatchObject({ code: 'ADMIN_AUTH_INVALID' })
    await expect(cart.removeItem(product.id, 'wrong-password')).rejects.toMatchObject({ code: 'ADMIN_AUTH_INVALID' })

    const after = await cart.removeItem(product.id, 'audit-admin-pw')
    expect(after.items).toHaveLength(0)

    const removed = await prisma.saleItem.findFirstOrThrow({ where: { saleId: id } })
    expect(removed.deletedAt).not.toBeNull() // soft delete: the line stays for the audit
    expect(removed.deletedById).toBe(admin.id)
    expect(removed.requestedById).toBe(cashier.id)
  })

  it('locks admin authorization after 5 wrong passwords', async () => {
    const { cashier } = await seedStore()
    const product = await makeProduct()
    const cart = new SaleDraftController(cashier.id)
    await cart.addItem(product.id)
    for (let i = 0; i < 5; i++) {
      await expect(cart.removeItem(product.id, 'nope')).rejects.toMatchObject({ code: 'ADMIN_AUTH_INVALID' })
    }
    // even the right password is refused while locked
    await expect(cart.removeItem(product.id, ADMIN_PASSWORD)).rejects.toMatchObject({ code: 'ADMIN_AUTH_LOCKED' })
  })

  it('sets and clears the customer', async () => {
    const { cashier } = await seedStore()
    const product = await makeProduct()
    const customer = await makeCustomer({ name: 'Ana Gómez' })
    const cart = new SaleDraftController(cashier.id)
    await cart.addItem(product.id)

    expect((await cart.setCustomer(customer.id)).customer).toMatchObject({ id: customer.id, name: 'Ana Gómez' })
    expect((await cart.setCustomer(null)).customer).toBeNull()
    await expect(cart.setCustomer('64b000000000000000000000')).rejects.toMatchObject({ code: 'CUSTOMER_NOT_FOUND' })
  })
})

describe('charging the draft', () => {
  it('refuses to charge an empty cart', async () => {
    const { cashier } = await seedStore()
    await expect(new SaleDraftController(cashier.id).charge([{ method: 'CASH', amount: 1 }])).rejects.toMatchObject({
      code: 'DRAFT_EMPTY',
    })
  })

  it('assigns the next invoice number, totals, and payments in one go', async () => {
    const { cashier, checkout } = await seedStore()
    const a = await makeProduct({ price: 11000, iva: 10 }) // x2 -> 22000, IVA 22000/11
    const b = await makeProduct({ price: 10500, iva: 5 }) //  x1 -> 10500, IVA 10500/21
    const c = await makeProduct({ price: 10000, iva: 10, discount: 10 }) // x3 -> 27000 (list 30000)
    const customer = await makeCustomer()
    const cart = new SaleDraftController(cashier.id)
    await cart.addItem(a.id, 2)
    await cart.addItem(b.id, 1)
    await cart.addItem(c.id, 3)
    const view = await cart.setCustomer(customer.id)

    const before = new Date()
    const { saleNumber } = await cart.charge([
      { method: 'CASH', amount: 60000 },
      { method: 'CREDIT_CARD', amount: 0, voucherIdentifier: 'V-123' },
    ])
    expect(saleNumber).toBe(nextNumberOf(checkout))

    const stored = await sale(view.id)
    expect(stored.status).toBe('COMPLETED')
    expect(stored.saleNumber).toBe(nextNumberOf(checkout))
    expect(stored.total).toBe(22000 + 10500 + 27000)
    const tax = 22000 / 11 + 10500 / 21 + 27000 / 11
    expect(stored.tax).toBeCloseTo(tax, 6)
    expect(stored.subtotal).toBeCloseTo(stored.total - tax, 6)
    expect(stored.discount).toBe(3000) // (10000 - 9000) * 3
    expect(stored.customerId).toBe(customer.id)
    expect(stored.cashRegisterId).toBeTruthy()
    expect(stored.createdAt.getTime()).toBeGreaterThanOrEqual(before.getTime() - 1000) // invoice date = charge time

    expect(stored.transactions).toHaveLength(2)
    const cash = stored.transactions.find((t) => t.paymentMethod === 'CASH')!
    const card = stored.transactions.find((t) => t.paymentMethod === 'CREDIT_CARD')!
    expect(cash).toMatchObject({ movement: 'INCOME', amount: 60000, userId: cashier.id, checkoutId: checkout.id })
    expect(cash.voucherIdentifier).toBeNull() // CASH never keeps a voucher
    expect(card.voucherIdentifier).toBe('V-123')

    expect((await prisma.checkout.findUniqueOrThrow({ where: { id: checkout.id } })).invoiceSequence).toBe(1)
  })

  it('closes the draft: the cart starts empty and the next sale gets the next number', async () => {
    const { cashier, checkout } = await seedStore()
    const product = await makeProduct()
    const cart = new SaleDraftController(cashier.id)

    await cart.addItem(product.id)
    expect((await cart.charge([{ method: 'CASH', amount: 10000 }])).saleNumber).toBe(nextNumberOf(checkout, 1))
    expect(await cart.get()).toBeNull()

    await cart.addItem(product.id)
    expect((await cart.charge([{ method: 'CASH', amount: 10000 }])).saleNumber).toBe(nextNumberOf(checkout, 2))
    expect((await prisma.checkout.findUniqueOrThrow({ where: { id: checkout.id } })).invoiceSequence).toBe(2)
  })

  it('uses the checkout prefix/middle and continues from its stored sequence', async () => {
    const admin = await makeUser({ role: 'ADMIN' })
    const cashier = await makeUser()
    const checkout = await makeCheckout({ invoiceSequence: 41, prefix: '002', middle: '005' })
    await openRegister(checkout.id, cashier.id)
    const product = await makeProduct()
    const cart = new SaleDraftController(cashier.id)
    await cart.addItem(product.id)
    expect((await cart.charge([{ method: 'CASH', amount: 1 }])).saleNumber).toBe('002-005-0000042')
    expect(admin.id).toBeTruthy()
  })

  it('charges the prices frozen on the lines, not today\'s product prices', async () => {
    const { cashier } = await seedStore()
    const product = await makeProduct({ price: 10000 })
    const cart = new SaleDraftController(cashier.id)
    const view = await cart.addItem(product.id, 2)

    await prisma.product.update({ where: { id: product.id }, data: { price: 99999 } })
    await cart.charge([{ method: 'CASH', amount: 20000 }])

    expect((await sale(view.id)).total).toBe(20000)
  })

  it('does not change product stock (stock is not decremented by a sale today)', async () => {
    const { cashier } = await seedStore()
    const product = await makeProduct({ stock: 10 })
    const cart = new SaleDraftController(cashier.id)
    await cart.addItem(product.id, 4)
    await cart.charge([{ method: 'CASH', amount: 40000 }])
    expect((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).stock).toBe(10)
  })

  it('keeps carts of different cashiers/checkouts separate', async () => {
    const one = await seedStore()
    const two = await seedStore()
    const product = await makeProduct()
    await new SaleDraftController(one.cashier.id).addItem(product.id, 1)
    await new SaleDraftController(two.cashier.id).addItem(product.id, 5)
    expect((await new SaleDraftController(one.cashier.id).get())!.items[0].quantity).toBe(1)
    expect((await new SaleDraftController(two.cashier.id).get())!.items[0].quantity).toBe(5)
  })
})

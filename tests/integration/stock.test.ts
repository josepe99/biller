/**
 * Accounting base: stock always equals the sum of its movements, money is stored in whole
 * guaraníes, and a return never exceeds what was sold.
 */
// IMPORTANT: test-db must be the first import (it sets DATABASE_URL before Prisma is created).
import { testDb } from '../helpers/test-db'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma, unscopedPrisma } from '@/lib/prisma'
import { SaleDraftController } from '@/lib/controllers/saleDraft.controller'
import { SaleController } from '@/lib/controllers/sale.controller'
import { CreditNoteController } from '@/lib/controllers/creditNote.controller'
import { ProductDatasource } from '@/lib/datasources/product.datasource'
import { upgradeAccounting } from '@/lib/company/backfill'
import { makeProduct, seedStore } from '../helpers/factories'

beforeAll(() => testDb.setup())
afterAll(() => testDb.teardown())

const products = new ProductDatasource()
const sales = new SaleController()
const creditNotes = new CreditNoteController()

const newProduct = (over: { stock?: number; price?: number; iva?: number } = {}) =>
  products.createProduct({ name: `P ${Math.random()}`, barcode: `${Math.random()}`, price: 10_000, iva: 10, stock: 10, deletedAt: null, ...over })

const stockOf = async (id: string) => (await prisma.product.findUniqueOrThrow({ where: { id } })).stock
const movementsOf = (productId: string) =>
  prisma.stockMovement.findMany({ where: { productId }, orderBy: { createdAt: 'asc' } })

/** The invariant of the ledger. */
async function expectStock(productId: string, expected: number) {
  expect(await stockOf(productId)).toBe(expected)
  expect((await movementsOf(productId)).reduce((sum, m) => sum + m.quantity, 0)).toBe(expected)
}

async function sell(productId: string, quantity: number) {
  const { cashier } = await seedStore()
  const cart = new SaleDraftController(cashier.id)
  const view = await cart.addItem(productId, quantity)
  await cart.charge([{ method: 'CASH', amount: 1_000_000 }])
  const sale = await prisma.sale.findUniqueOrThrow({ where: { id: view.id }, include: { saleItems: true } })
  return { sale, item: sale.saleItems[0], userId: cashier.id }
}

type Sold = Awaited<ReturnType<typeof sell>>

const returnItems = (sold: Sold, quantity: number, over: Record<string, unknown> = {}) =>
  creditNotes.create({
    saleId: sold.sale.id,
    issuedById: sold.userId,
    items: [{ saleItemId: sold.item.id, quantity, ...over }],
  })

describe('stock ledger', () => {
  it('opens with the stock the product is created with', async () => {
    const product = await newProduct({ stock: 10 })

    await expectStock(product.id, 10)
    expect(await movementsOf(product.id)).toMatchObject([{ type: 'INITIAL', quantity: 10 }])
  })

  it('takes a charged sale out of stock', async () => {
    const product = await newProduct({ stock: 10 })

    const { sale } = await sell(product.id, 3)

    await expectStock(product.id, 7)
    expect((await movementsOf(product.id)).at(-1)).toMatchObject({ type: 'SALE', quantity: -3, saleId: sale.id })
  })

  it('never blocks a sale: stock may go negative', async () => {
    const product = await newProduct({ stock: 1 })

    await sell(product.id, 4)

    await expectStock(product.id, -3)
  })

  it('takes out a sale created directly', async () => {
    const product = await newProduct({ stock: 10 })
    const { cashier, checkout } = await seedStore()

    await sales.create({
      sale: { saleNumber: '900-900-0000001', total: 20_000, subtotal: 18_182, userId: cashier.id, checkoutId: checkout.id },
      items: [{ quantity: 2, unitPrice: 10_000, total: 20_000, productId: product.id }],
      payments: [{ paymentMethod: 'CASH', movement: 'INCOME', amount: 20_000 }],
    })

    await expectStock(product.id, 8)
  })

  it('records a manual stock edit as an adjustment', async () => {
    const product = await newProduct({ stock: 10 })

    await products.updateProduct(product.id, { stock: 25 })

    await expectStock(product.id, 25)
    expect((await movementsOf(product.id)).at(-1)).toMatchObject({ type: 'ADJUSTMENT', quantity: 15 })
  })

  it('gives the stock back once when a sale is cancelled, and takes it again if reinstated', async () => {
    const product = await newProduct({ stock: 10 })
    const { sale } = await sell(product.id, 3)

    await sales.updateStatus(sale.id, 'CANCELLED')
    await sales.updateStatus(sale.id, 'CANCELLED')
    await expectStock(product.id, 10)

    await sales.updateSale(sale.id, { status: 'COMPLETED' })
    await expectStock(product.id, 7)
  })
})

describe('credit notes', () => {
  it('bring the returned goods back, and take them out again if the note is cancelled', async () => {
    const product = await newProduct({ stock: 10 })
    const sold = await sell(product.id, 3)

    const note = await returnItems(sold, 2)
    await expectStock(product.id, 9)

    await creditNotes.updateStatus(note.id, { status: 'CANCELLED' })
    await expectStock(product.id, 7)

    await creditNotes.updateStatus(note.id, { status: 'ISSUED' })
    await expectStock(product.id, 9)
  })

  it('never return more than was sold, across several notes', async () => {
    const product = await newProduct()
    const sold = await sell(product.id, 3)
    await returnItems(sold, 2)

    await expect(returnItems(sold, 2)).rejects.toThrow(/quedan 1/i)
    await expectStock(product.id, 9)
  })

  it('hold the limit when two are issued at once', async () => {
    const product = await newProduct()
    const sold = await sell(product.id, 3)

    const results = await Promise.allSettled([returnItems(sold, 3), returnItems(sold, 3)])

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    await expectStock(product.id, 10)
  })

  it('cannot be reinstated past the limit', async () => {
    const product = await newProduct()
    const sold = await sell(product.id, 3)
    const first = await returnItems(sold, 3)
    await creditNotes.updateStatus(first.id, { status: 'CANCELLED' })
    await returnItems(sold, 3)

    await expect(creditNotes.updateStatus(first.id, { status: 'ISSUED' })).rejects.toThrow(/quedan 0/i)
  })

  it('use the price and product of the sale, not what the browser sends', async () => {
    const product = await newProduct({ price: 10_000 })
    const other = await makeProduct()
    const sold = await sell(product.id, 2)

    const note = await returnItems(sold, 1, { unitPrice: 999_999, total: 999_999, productId: other.id })

    expect(note.total).toBe(10_000)
    expect(note.items[0]).toMatchObject({ productId: product.id, unitPrice: 10_000, total: 10_000 })
  })

  it.each([0, -1, 1.5])('reject the quantity %s', async (quantity) => {
    const product = await newProduct()
    const sold = await sell(product.id, 2)

    await expect(returnItems(sold, quantity)).rejects.toThrow(/cantidad/i)
  })

  it('reject a line that does not belong to the sale', async () => {
    const product = await newProduct()
    const sold = await sell(product.id, 1)
    const another = await sell(product.id, 1)

    await expect(returnItems(sold, 1, { saleItemId: another.item.id })).rejects.toThrow(/venta/i)
  })
})

describe('whole guaraníes', () => {
  it('rounds the prices it stores', async () => {
    const product = await newProduct({ price: 1500.7 })

    expect((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).price).toBe(1501)
  })

  it('stores a whole IVA that still adds up with the subtotal', async () => {
    const product = await newProduct({ price: 10_000, iva: 10 })

    const { sale } = await sell(product.id, 1)

    expect(sale).toMatchObject({ total: 10_000, tax: 909, subtotal: 9091 })
  })
})

describe('upgrade of existing data', () => {
  it('opens the ledger with the current stock and rounds money, only once', async () => {
    const old = await makeProduct({ stock: 12 })
    await unscopedPrisma.$runCommandRaw({
      update: 'Product',
      updates: [{ q: { _id: { $oid: old.id } }, u: { $set: { price: 999.6 } } }],
    })

    await upgradeAccounting(unscopedPrisma)
    await upgradeAccounting(unscopedPrisma)

    await expectStock(old.id, 12)
    expect(await movementsOf(old.id)).toHaveLength(1)
    expect((await prisma.product.findUniqueOrThrow({ where: { id: old.id } })).price).toBe(1000)
  })

  it('does not move stock for sales made before the ledger, except what is returned', async () => {
    const product = await newProduct({ stock: 10 })
    const sold = await sell(product.id, 3)
    // as if it had been charged before stock was tracked
    await unscopedPrisma.sale.update({ where: { id: sold.sale.id }, data: { stockTracked: false } })
    await unscopedPrisma.stockMovement.deleteMany({ where: { saleId: sold.sale.id } })
    await unscopedPrisma.product.update({ where: { id: product.id }, data: { stock: 10 } })

    await sales.updateStatus(sold.sale.id, 'CANCELLED')
    await expectStock(product.id, 10)

    await sales.updateStatus(sold.sale.id, 'COMPLETED')
    await expectStock(product.id, 10)
    await returnItems(sold, 1)
    await expectStock(product.id, 11)
  })
})

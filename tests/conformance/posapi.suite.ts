/**
 * PosApi conformance suite: the observable behaviour of the POS backend, written ONCE and run against
 * every implementation (cloud controllers today; the Rust edge server through HttpPosApi in phase 3).
 * If an implementation differs, the cashier would see different behaviour: that is a bug.
 *
 * It only uses the public `PosApi` plus a small `ConformanceDriver` that knows how to create test
 * data inside the backend under test. Messages (Spanish text) are NOT compared, only codes and numbers.
 */
import { describe, expect, it } from 'vitest'
import type { PosApi, Product } from '@biller/pos-core'

export interface ConformanceStore {
  /** Logged in as the cashier of this store */
  api: PosApi
  /** Password of an active admin (needed to remove a product from the cart) */
  adminPassword: string
  checkout: { prefix: string; middle: string; lastSequence: number }
}

export interface ConformanceDriver {
  /** A fresh store: cashier with an OPEN cash register and an empty cart */
  newStore(): Promise<ConformanceStore>
  /** A cashier without an open cash register */
  newStoreWithoutRegister(): Promise<{ api: PosApi }>
  newProduct(over?: { name?: string; price?: number; iva?: 5 | 10; discount?: number; barcode?: string }): Promise<Product>
  newCustomer(over?: { name?: string; ruc?: string }): Promise<{ id: string; name: string; ruc: string }>
  setProductPrice(productId: string, price: number): Promise<void>
  stockOf(productId: string): Promise<number>
  /** The cloud keeps a stock ledger; the local server does not move stock yet */
  decrementsStock: boolean
}

const number = (s: ConformanceStore, offset: number) =>
  `${s.checkout.prefix}-${s.checkout.middle}-${String(s.checkout.lastSequence + offset).padStart(7, '0')}`

const must = <T>(r: { ok: true; data: T } | { ok: false; code: string; message: string }): T => {
  if (!r.ok) throw new Error(`expected ok, got ${r.code}: ${r.message}`)
  return r.data
}

export function runPosApiConformance(name: string, driver: ConformanceDriver) {
  describe(`PosApi conformance: ${name}`, () => {
    describe('cart (draft)', () => {
      it('starts empty', async () => {
        const { api } = await driver.newStore()
        expect(must(await api.draft.get())).toBeNull()
      })

      it('needs an open cash register', async () => {
        const { api } = await driver.newStoreWithoutRegister()
        const p = await driver.newProduct()
        const add = await api.draft.addItem(p.id)
        expect(add.ok).toBe(false)
        if (!add.ok) expect(add.code).toBe('NO_CASH_REGISTER')
        const get = await api.draft.get()
        expect(get.ok).toBe(false)
        if (!get.ok) expect(get.code).toBe('NO_CASH_REGISTER')
      })

      it('adds a product and then accumulates the same line', async () => {
        const { api } = await driver.newStore()
        const p = await driver.newProduct({ price: 11000 })
        const first = must(await api.draft.addItem(p.id))
        expect(first.items).toHaveLength(1)
        expect(first.items[0]).toMatchObject({ productId: p.id, quantity: 1 })
        const second = must(await api.draft.addItem(p.id, 2))
        expect(second.items).toHaveLength(1)
        expect(second.items[0].quantity).toBe(3)
        // the draft survives a reload
        expect(must(await api.draft.get())!.items[0].quantity).toBe(3)
      })

      it.each([0, -1, 1.5])('rejects the invalid quantity %s', async (quantity) => {
        const { api } = await driver.newStore()
        const p = await driver.newProduct()
        const r = await api.draft.addItem(p.id, quantity)
        expect(r.ok).toBe(false)
        if (!r.ok) expect(r.code).toBe('INVALID_QUANTITY')
      })

      it('rejects an unknown product', async () => {
        const { api } = await driver.newStore()
        const r = await api.draft.addItem('64b000000000000000000000')
        expect(r.ok).toBe(false)
        if (!r.ok) expect(r.code).toBe('PRODUCT_NOT_FOUND')
      })

      it('changes the quantity freely while it stays >= 1', async () => {
        const { api } = await driver.newStore()
        const p = await driver.newProduct()
        await api.draft.addItem(p.id, 5)
        expect(must(await api.draft.setQuantity(p.id, 2)).items[0].quantity).toBe(2)
        expect(must(await api.draft.setQuantity(p.id, 9)).items[0].quantity).toBe(9)
      })

      it('removing a product needs an admin password', async () => {
        const { api, adminPassword } = await driver.newStore()
        const p = await driver.newProduct()
        await api.draft.addItem(p.id, 2)

        for (const attempt of [() => api.draft.setQuantity(p.id, 0), () => api.draft.removeItem(p.id, 'wrong-password')]) {
          const r = await attempt()
          expect(r.ok).toBe(false)
          if (!r.ok) expect(r.code).toBe('ADMIN_AUTH_INVALID')
        }
        expect(must(await api.draft.get())!.items).toHaveLength(1) // nothing was removed

        const after = must(await api.draft.removeItem(p.id, adminPassword))
        expect(after.items).toHaveLength(0)
      })

      it('setQuantity on a product that is not in the cart fails', async () => {
        const { api } = await driver.newStore()
        const inCart = await driver.newProduct()
        const other = await driver.newProduct()
        await api.draft.addItem(inCart.id)
        const r = await api.draft.setQuantity(other.id, 3)
        expect(r.ok).toBe(false)
        if (!r.ok) expect(r.code).toBe('ITEM_NOT_FOUND')
      })

      it('sets and clears the customer; an unknown customer is rejected', async () => {
        const { api } = await driver.newStore()
        const p = await driver.newProduct()
        const c = await driver.newCustomer({ name: 'Ana Gómez' })
        await api.draft.addItem(p.id)
        expect(must(await api.draft.setCustomer(c.id)).customer).toMatchObject({ id: c.id, name: 'Ana Gómez' })
        expect(must(await api.draft.setCustomer(null)).customer).toBeNull()
        const r = await api.draft.setCustomer('64b000000000000000000000')
        expect(r.ok).toBe(false)
        if (!r.ok) expect(r.code).toBe('CUSTOMER_NOT_FOUND')
      })

      it('keeps carts of different cashiers separate', async () => {
        const one = await driver.newStore()
        const two = await driver.newStore()
        const p = await driver.newProduct()
        await one.api.draft.addItem(p.id, 1)
        await two.api.draft.addItem(p.id, 5)
        expect(must(await one.api.draft.get())!.items[0].quantity).toBe(1)
        expect(must(await two.api.draft.get())!.items[0].quantity).toBe(5)
      })
    })

    describe('charging', () => {
      it('refuses to charge an empty cart', async () => {
        const { api } = await driver.newStore()
        const r = await api.draft.charge([{ method: 'CASH', amount: 1 }])
        expect(r.ok).toBe(false)
        if (!r.ok) expect(r.code).toBe('DRAFT_EMPTY')
      })

      it('assigns the next invoice number, computes the totals and closes the cart', async () => {
        const store = await driver.newStore()
        const { api } = store
        const a = await driver.newProduct({ price: 11000, iva: 10 }) // x2 -> 22000
        const b = await driver.newProduct({ price: 10500, iva: 5 }) //  x1 -> 10500
        const c = await driver.newProduct({ price: 10000, iva: 10, discount: 10 }) // x3 -> 27000 (list 30000)
        await api.draft.addItem(a.id, 2)
        await api.draft.addItem(b.id, 1)
        await api.draft.addItem(c.id, 3)

        const { saleNumber } = must(
          await api.draft.charge([
            { method: 'CASH', amount: 60000 },
            { method: 'CREDIT_CARD', amount: 0, voucherIdentifier: 'V-123' },
          ]),
        )
        expect(saleNumber).toBe(number(store, 1))
        expect(must(await api.draft.get())).toBeNull()

        const view = (await api.sales.view(saleNumber))!
        expect(view.status).toBe('COMPLETED')
        expect(view.total).toBe(22000 + 10500 + 27000)
        const tax = 22000 / 11 + 10500 / 21 + 27000 / 11
        // the cloud stores whole guaraníes, the local server still keeps decimals
        expect(Math.abs(view.tax - tax)).toBeLessThan(1)
        expect(view.subtotal).toBeCloseTo(view.total - view.tax, 6)
        expect(view.discount).toBe(3000)
        expect(view.items).toHaveLength(3)
        const line = view.items.find((i) => i.name === c.name)!
        expect(line).toMatchObject({ quantity: 3, unitPriceWithIVA: 9000, price: 10000, discountPercent: 10, ivaType: 'IVA 10%' })
        expect(view.items.find((i) => i.name === b.name)!.ivaType).toBe('IVA 5%')
      })

      it('issues consecutive numbers', async () => {
        const store = await driver.newStore()
        const p = await driver.newProduct()
        await store.api.draft.addItem(p.id)
        expect(must(await store.api.draft.charge([{ method: 'CASH', amount: 1 }])).saleNumber).toBe(number(store, 1))
        await store.api.draft.addItem(p.id)
        expect(must(await store.api.draft.charge([{ method: 'CASH', amount: 1 }])).saleNumber).toBe(number(store, 2))
      })

      it('charges the prices frozen on the lines, not today\'s product prices', async () => {
        const store = await driver.newStore()
        const p = await driver.newProduct({ price: 10000 })
        await store.api.draft.addItem(p.id, 2)
        await driver.setProductPrice(p.id, 99999)
        const { saleNumber } = must(await store.api.draft.charge([{ method: 'CASH', amount: 20000 }]))
        expect((await store.api.sales.view(saleNumber))!.total).toBe(20000)
      })

      it('takes the sold units out of stock where stock is tracked', async () => {
        const store = await driver.newStore()
        const p = await driver.newProduct()
        const before = await driver.stockOf(p.id)
        await store.api.draft.addItem(p.id, 4)
        must(await store.api.draft.charge([{ method: 'CASH', amount: 40000 }]))
        expect(await driver.stockOf(p.id)).toBe(driver.decrementsStock ? before - 4 : before)
      })

      it('records the customer on the sale', async () => {
        const store = await driver.newStore()
        const p = await driver.newProduct()
        const c = await driver.newCustomer({ name: 'Juan Pérez', ruc: '1234567-8' })
        await store.api.draft.addItem(p.id)
        await store.api.draft.setCustomer(c.id)
        const { saleNumber } = must(await store.api.draft.charge([{ method: 'CASH', amount: 10000 }]))
        expect(await store.api.sales.view(saleNumber)).toMatchObject({ customerName: 'Juan Pérez', customerRuc: '1234567-8' })
      })
    })

    describe('invoices (sales.view)', () => {
      it('returns null when there is nothing to show', async () => {
        const { api } = await driver.newStore()
        expect(await api.sales.view()).toBeNull()
        expect(await api.sales.view('001-001-9999999')).toBeNull()
      })

      it('without a number returns the latest invoice and links neighbours (older = previous)', async () => {
        const store = await driver.newStore()
        const p = await driver.newProduct()
        const numbers: string[] = []
        for (let i = 0; i < 3; i++) {
          await store.api.draft.addItem(p.id)
          numbers.push(must(await store.api.draft.charge([{ method: 'CASH', amount: 10000 }])).saleNumber)
        }
        const latest = (await store.api.sales.view())!
        expect(latest.saleNumber).toBe(numbers[2])
        expect(latest.previous).toBe(numbers[1])
        expect(latest.next).toBeNull()

        const middle = (await store.api.sales.view(numbers[1]))!
        expect(middle.previous).toBe(numbers[0])
        expect(middle.next).toBe(numbers[2])

        const oldest = (await store.api.sales.view(numbers[0]))!
        expect(oldest.previous).toBeNull()
        expect(oldest.next).toBe(numbers[1])
      })
    })

    describe('catalog', () => {
      it('finds a product by exact barcode', async () => {
        const { api } = await driver.newStore()
        const p = await driver.newProduct({ barcode: '7799123456789', name: 'Yerba Mate' })
        expect(await api.catalog.productByBarcode('7799123456789')).toMatchObject({ id: p.id, name: 'Yerba Mate' })
        expect(await api.catalog.productByBarcode('0000000000000')).toBeNull()
      })

      it('searches products by name or barcode, paginated', async () => {
        const { api } = await driver.newStore()
        const tag = `zq${Date.now().toString(36)}`
        for (let i = 0; i < 3; i++) await driver.newProduct({ name: `${tag} producto ${i}` })
        const page1 = await api.catalog.searchProducts({ search: tag, page: 1, pageSize: 2 })
        expect(page1.items).toHaveLength(2)
        expect(page1).toMatchObject({ totalCount: 3, page: 1, pageSize: 2, totalPages: 2 })
        const page2 = await api.catalog.searchProducts({ search: tag, page: 2, pageSize: 2 })
        expect(page2.items).toHaveLength(1)
        expect((await api.catalog.searchProducts({ search: 'no-existe-xyz' })).totalCount).toBe(0)
      })

      it('suggests customers by RUC or name and finds one by RUC', async () => {
        const { api } = await driver.newStore()
        const c = await driver.newCustomer({ name: 'Zulma Quintana', ruc: '8877665-4' })
        const byName = await api.catalog.suggestCustomers('Zulma')
        expect(byName.map((x) => x.id)).toContain(c.id)
        const byRuc = await api.catalog.suggestCustomers('8877665')
        expect(byRuc.map((x) => x.id)).toContain(c.id)
        expect(await api.catalog.customerByRuc('8877665-4')).toMatchObject({ id: c.id })
        // RUC typed without the check digit still finds the customer
        expect(await api.catalog.customerByRuc('8877665')).toMatchObject({ id: c.id })
        expect(await api.catalog.customerByRuc('1111111-1')).toBeNull()
      })
    })

    describe('settings', () => {
      it('exposes the invoice-email flag and a terminal config without secrets', async () => {
        const { api } = await driver.newStore()
        expect(typeof (await api.settings.invoiceEmailConfigured())).toBe('boolean')
        const terminal = await api.settings.posTerminal()
        if (terminal) {
          expect(terminal.enabled).toBe(false) // nothing configured in a fresh store
          expect(JSON.stringify(terminal)).not.toMatch(/privateKey|password|secret/i)
        }
      })
    })
  })
}

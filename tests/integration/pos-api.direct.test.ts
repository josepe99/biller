// IMPORTANT: test-db must be the first import (it sets DATABASE_URL before Prisma is created).
import { testDb } from '../helpers/test-db'
import { afterAll, beforeAll } from 'vitest'
import { prisma } from '@/lib/prisma'
import { directPosApi } from '../helpers/direct-pos-api'
import { makeCheckout, makeCustomer, makeProduct, makeUser, openRegister } from '../helpers/factories'
import { runPosApiConformance, type ConformanceDriver } from '../conformance/posapi.suite'

beforeAll(() => testDb.setup())
afterAll(() => testDb.teardown())

let adminCounter = 0

const driver: ConformanceDriver = {
  async newStore() {
    // The password of ANY admin works, so each store gets an admin with a password nobody else has.
    const adminPassword = `admin-pw-${++adminCounter}-${Date.now()}`
    await makeUser({ role: 'ADMIN', password: adminPassword })
    const cashier = await makeUser()
    const checkout = await makeCheckout()
    await openRegister(checkout.id, cashier.id)
    return {
      api: directPosApi(cashier.id),
      adminPassword,
      checkout: { prefix: checkout.invoicePrefix, middle: checkout.invoiceMiddle, lastSequence: checkout.invoiceSequence },
    }
  },
  async newStoreWithoutRegister() {
    return { api: directPosApi((await makeUser()).id) }
  },
  async newProduct(over) {
    const p = await makeProduct(over)
    return { ...p, barcode: p.barcode ?? '', category: '', discount: p.discount } as any
  },
  async newCustomer(over) {
    const c = await makeCustomer(over)
    return { id: c.id, name: c.name, ruc: c.ruc! }
  },
  async setProductPrice(productId, price) {
    await prisma.product.update({ where: { id: productId }, data: { price } })
  },
  decrementsStock: true,
  async stockOf(productId) {
    return (await prisma.product.findUniqueOrThrow({ where: { id: productId } })).stock
  },
}

runPosApiConformance('cloud controllers (DirectPosApi)', driver)

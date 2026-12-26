/**
 * E-invoices are counted on the server, once per sale, for the company in context.
 */
// IMPORTANT: test-db must be the first import (it sets DATABASE_URL before Prisma is created).
import { testDb } from '../helpers/test-db'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { prisma, unscopedPrisma } from '@/lib/prisma'
import { runAsCompany, setFallbackCompany } from '@/lib/tenant/context'
import { ensurePlans } from '@/lib/plans/ensure-plans'
import { listCharges, markPaid } from '@/lib/plans/billing'
import { getInvoiceUsage, recordInvoice } from '@/lib/services/invoice-usage.service'

const NOVEMBER = new Date('2026-11-15T12:00:00Z')
const DECEMBER = new Date('2026-12-15T12:00:00Z')
const JANUARY = new Date('2027-01-15T12:00:00Z')

let sequence = 0

// A plan of three invoices keeps the tests short
async function makeCompany(subscriptionStatus = 'ACTIVE') {
  const { id } = await unscopedPrisma.company.create({
    data: { name: `Shop ${++sequence}`, planCode: 'TINY', subscriptionStatus },
  })
  return id
}

const makeSale = (companyId: string) =>
  runAsCompany(companyId, async () => {
    const { id } = await prisma.sale.create({
      data: {
        saleNumber: `001-001-${++sequence}`, total: 1000, subtotal: 1000, tax: 0,
        userId: '000000000000000000000001', checkoutId: '000000000000000000000002',
      },
    })
    return id
  })

async function invoice(companyId: string, count: number, when: Date) {
  for (let i = 0; i < count; i++) {
    const saleId = await makeSale(companyId)
    await runAsCompany(companyId, () => recordInvoice(saleId, when))
  }
}

const usageOf = (companyId: string, when: Date) => runAsCompany(companyId, () => getInvoiceUsage(when))

const chargeOf = async (companyId: string, when: Date) =>
  (await listCharges(unscopedPrisma, when)).find((row) => row.id === companyId)!

beforeAll(async () => {
  await testDb.setup()
  setFallbackCompany(null)
  await ensurePlans(unscopedPrisma)
  await unscopedPrisma.plan.create({
    data: {
      code: 'TINY', name: 'Tiny', priceGs: 1000, includedUsers: 1, extraUserPriceGs: null,
      invoiceQuota: 3, overagePriceGs: 500, customRoles: false, fullReports: false, mcp: false,
    },
  })
}, 180_000)
afterAll(() => testDb.teardown())

describe('counting e-invoices', () => {
  it('counts a sale once, however often it is retried', async () => {
    const company = await makeCompany()
    const saleId = await makeSale(company)

    await runAsCompany(company, async () => {
      await Promise.all(Array.from({ length: 8 }, () => recordInvoice(saleId, DECEMBER)))
      await recordInvoice(saleId, JANUARY)
    })

    expect((await usageOf(company, DECEMBER)).used).toBe(1)
    expect((await usageOf(company, JANUARY)).used).toBe(0)
  })

  it('never refuses an invoice above the quota', async () => {
    const company = await makeCompany()
    await invoice(company, 5, DECEMBER)

    expect(await usageOf(company, DECEMBER)).toMatchObject({
      period: '2026-12', used: 5, quota: 3, overage: 2, overageGs: 1000, level: 'reached',
    })
  })

  it('keeps counting what a cancelled company still sends', async () => {
    const company = await makeCompany()
    const saleId = await makeSale(company)
    await unscopedPrisma.company.update({ where: { id: company }, data: { subscriptionStatus: 'CANCELLED' } })

    await runAsCompany(company, () => recordInvoice(saleId, DECEMBER))

    expect((await usageOf(company, DECEMBER)).used).toBe(1)
  })

  it('keeps each company apart', async () => {
    const mine = await makeCompany()
    const other = await makeCompany()
    const theirSale = await makeSale(other)

    await expect(runAsCompany(mine, () => recordInvoice(theirSale, DECEMBER))).rejects.toThrow()
    await invoice(other, 2, DECEMBER)

    expect((await usageOf(mine, DECEMBER)).used).toBe(0)
  })
})

describe('charging the overage', () => {
  it('adds a month to the next payment once it is over', async () => {
    const company = await makeCompany()
    await invoice(company, 5, NOVEMBER)

    expect(await chargeOf(company, NOVEMBER)).toMatchObject({ invoices: 5, overageDueGs: 0, nextChargeGs: 1000 })
    expect(await chargeOf(company, DECEMBER)).toMatchObject({ invoices: 0, overageDueGs: 1000, nextChargeGs: 2000 })
  })

  it('does not charge the same month twice', async () => {
    const company = await makeCompany()
    await invoice(company, 4, NOVEMBER)
    await invoice(company, 5, DECEMBER)

    expect(await markPaid(unscopedPrisma, company, DECEMBER)).toBe(1000)
    expect((await chargeOf(company, DECEMBER)).overageDueGs).toBe(0)
    expect((await chargeOf(company, JANUARY)).overageDueGs).toBe(1000)
  })

  it('flags a company past twice its quota, to offer it a bigger plan', async () => {
    const company = await makeCompany()
    await invoice(company, 6, DECEMBER)
    expect((await chargeOf(company, DECEMBER)).pastCap).toBe(false)

    await invoice(company, 1, DECEMBER)
    expect((await chargeOf(company, DECEMBER)).pastCap).toBe(true)
  })

  it('adds up the unpaid months, each capped at twice the quota', async () => {
    const company = await makeCompany()
    await invoice(company, 4, NOVEMBER)
    await invoice(company, 9, DECEMBER)

    expect((await chargeOf(company, JANUARY)).overageDueGs).toBe(500 + 1500)
  })
})

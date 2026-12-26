/** Full reports: margin, VAT, stock movements, comparison and their Excel files. */
// IMPORTANT: test-db must be the first import (it sets DATABASE_URL before Prisma is created).
import { testDb } from '../helpers/test-db'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const jar = new Map<string, string>()
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
  }),
}))

import { strFromU8, unzipSync } from 'fflate'
import { exportFullReportAction } from '@/lib/actions/fullReportsActions'
import { getProductsPageAction } from '@/lib/actions/productActions'
import { creditNoteDatasource } from '@/lib/datasources/creditNote.datasource'
import { prisma, unscopedPrisma } from '@/lib/prisma'
import { compareReport, marginReport, stockReport, vatReport } from '@/lib/reports/full'
import { previousPeriod } from '@/lib/reports/period'
import { runAsCompany, setFallbackCompany } from '@/lib/tenant/context'
import { directPosApi } from '../helpers/direct-pos-api'
import { makeCheckout, makeProduct, makeUser, openRegister } from '../helpers/factories'

const NOW = new Date()
const TODAY = new Date(NOW.getTime() - 3 * 3_600_000).toISOString().slice(0, 10)
const PERIOD = { from: TODAY, to: TODAY }

async function makeShop(name: string, planCode = 'NEGOCIO_PRO') {
  const { id } = await unscopedPrisma.company.create({ data: { name, planCode } })
  return id
}

/** A product of 11.000 (10% VAT) bought at 6.000, and one of 2.100 (5% VAT) without cost. */
async function sellSomething() {
  const cashier = await makeUser()
  const checkout = await makeCheckout()
  await openRegister(checkout.id, cashier.id)
  const yerba = await makeProduct({ name: 'Yerba', price: 11_000, iva: 10, stock: 10 })
  await prisma.product.update({ where: { id: yerba.id }, data: { cost: 6_000 } })
  const leche = await makeProduct({ name: 'Leche', price: 2_100, iva: 5, stock: 10 })
  const api = directPosApi(cashier.id)
  await api.draft.addItem(yerba.id, 2)
  await api.draft.addItem(leche.id, 1)
  const charged = await api.draft.charge([{ method: 'CASH', amount: 24_100 }])
  if (!charged.ok) throw new Error(charged.message)
  const sale = await prisma.sale.findFirstOrThrow({
    where: { saleNumber: charged.data.saleNumber },
    include: { saleItems: true },
  })
  return { cashier, yerba, leche, sale }
}

/** Logs in a user of the company holding exactly these permissions. */
async function loginWith(companyId: string, permissions: string[]) {
  await runAsCompany(companyId, async () => {
    const user = await makeUser({ email: `u${Math.random()}@test.local` })
    const role = await prisma.role.create({ data: { name: `r${Math.random()}` } })
    await prisma.userRoleAssignment.create({ data: { userId: user.id, roleId: role.id, deletedAt: null } })
    for (const name of permissions) {
      const [resource, action] = name.split(':')
      const permission = await prisma.permission.upsert({
        where: { name }, update: {}, create: { name, resource, action },
      })
      await prisma.rolePermission.create({ data: { roleId: role.id, permissionId: permission.id, deletedAt: null } })
    }
    const inOneHour = new Date(Date.now() + 3_600_000)
    const session = await prisma.session.create({ data: { userId: user.id, expiresAt: inOneHour, refreshBefore: inOneHour } })
    jar.set('sessionId', session.id)
  })
}

const inShop = async <T>(name: string, work: (s: Awaited<ReturnType<typeof sellSomething>>) => Promise<T>) => {
  const companyId = await makeShop(name)
  return runAsCompany(companyId, async () => work(await sellSomething()))
}

beforeAll(async () => {
  await testDb.setup()
  setFallbackCompany(null)
}, 180_000)
afterAll(() => testDb.teardown())

describe('margin', () => {
  it('uses the cost the product had when it was sold', () =>
    inShop('margin', async ({ yerba }) => {
      await prisma.product.update({ where: { id: yerba.id }, data: { cost: 9_000 } })
      const report = await marginReport(PERIOD)

      expect(report.rows).toEqual([
        { name: 'Yerba', quantity: 2, salesGs: 22_000, costGs: 12_000, marginGs: 10_000, marginPct: 45 },
      ])
      expect(report.totals).toEqual({ salesGs: 22_000, costGs: 12_000, marginGs: 10_000, marginPct: 45 })
    }))

  it('lists what has no cost apart instead of calling it all profit', () =>
    inShop('nocost', async () => {
      expect((await marginReport(PERIOD)).withoutCost).toEqual({ products: ['Leche'], salesGs: 2_100 })
    }))

  it('takes returned units off', () =>
    inShop('returns', async ({ sale, cashier }) => {
      const line = sale.saleItems.find((i) => i.quantity === 2)!
      await creditNoteDatasource.create({ saleId: sale.id, issuedById: cashier.id, items: [{ saleItemId: line.id, quantity: 1 }] })

      expect((await marginReport(PERIOD)).totals).toMatchObject({ salesGs: 11_000, costGs: 6_000 })
      expect((await vatReport(PERIOD)).rates[0]).toMatchObject({ rate: 10, totalGs: 11_000, vatGs: 1_000 })
    }))
})

describe('VAT', () => {
  it('separates the two rates, VAT included in the price', () =>
    inShop('vat', async () => {
      const report = await vatReport(PERIOD)
      expect(report.rates).toEqual([
        { rate: 10, totalGs: 22_000, baseGs: 20_000, vatGs: 2_000 },
        { rate: 5, totalGs: 2_100, baseGs: 2_000, vatGs: 100 },
      ])
      expect(report.totals).toEqual({ totalGs: 24_100, baseGs: 22_000, vatGs: 2_100 })
    }))

  it('keeps the rate the product had when it was sold', () =>
    inShop('vatrate', async ({ yerba }) => {
      await prisma.product.update({ where: { id: yerba.id }, data: { iva: 5 } })
      expect((await vatReport(PERIOD)).rates[0]).toMatchObject({ rate: 10, totalGs: 22_000 })
    }))
})

describe('stock movements', () => {
  it('lists what moved and nets it per product', () =>
    inShop('stock', async ({ sale }) => {
      const report = await stockReport(PERIOD)
      expect(report.movements.find((m) => m.type === 'SALE' && m.product === 'Yerba')).toMatchObject({
        quantity: -2, saleNumber: sale.saleNumber,
      })
      expect(report.summary.find((p) => p.product === 'Leche')).toMatchObject({ outQty: 1, netQty: expect.any(Number) })
      expect(report.truncated).toBe(false)
    }))
})

describe('comparison', () => {
  it('compares a whole month with the month before, and other ranges with the days before', () => {
    expect(previousPeriod({ from: '2026-12-01', to: '2026-12-31' })).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(previousPeriod({ from: '2026-12-10', to: '2026-12-12' })).toEqual({ from: '2026-12-07', to: '2026-12-09' })
  })

  it('shows both periods and the change', () =>
    inShop('compare', async () => {
      const report = await compareReport(PERIOD)
      expect(report.rows.find((r) => r.metric === 'totalGs')).toEqual({
        metric: 'totalGs', label: 'Total vendido', current: 24_100, previous: 0, changePct: null,
      })
    }))
})

describe('isolation and access', () => {
  it('never mixes companies', async () => {
    await inShop('first', async () => {})
    await inShop('second', async () => {
      expect((await vatReport(PERIOD)).totals.totalGs).toBe(24_100)
    })
  })

  it('exports each report to Excel', async () => {
    const companyId = await makeShop('excel')
    await runAsCompany(companyId, sellSomething)
    await loginWith(companyId, ['reports:read'])

    for (const view of ['margin', 'vat', 'stock', 'comparison'] as const) {
      const file = await exportFullReportAction({ view, ...PERIOD })
      const parts = unzipSync(Buffer.from(file.base64, 'base64'))
      expect(file.fileName).toMatch(/\.xlsx$/)
      expect(Object.keys(parts)).toContain('xl/worksheets/sheet1.xml')
      if (view === 'margin') expect(Object.values(parts).map((p) => strFromU8(p)).join('')).toContain('Yerba')
    }
  })

  it('needs the reports permission and a plan with full reports', async () => {
    const full = await makeShop('noperm')
    await loginWith(full, ['sales:create'])
    await expect(exportFullReportAction({ view: 'vat', ...PERIOD })).rejects.toMatchObject({ code: 'FORBIDDEN' })

    const basic = await makeShop('basicplan', 'EMPRENDEDOR')
    await loginWith(basic, ['reports:read'])
    await expect(exportFullReportAction({ view: 'vat', ...PERIOD })).rejects.toMatchObject({ code: 'NOT_IN_PLAN' })
  })

  it('does not tell a cashier what products cost', async () => {
    const companyId = await makeShop('secretcost')
    await runAsCompany(companyId, sellSomething)

    await loginWith(companyId, ['sales:create'])
    expect(JSON.stringify(await getProductsPageAction())).not.toContain('6000')
    await loginWith(companyId, ['products:update', 'products:read'])
    expect(JSON.stringify(await getProductsPageAction())).toContain('"cost":6000')
  })

  it('does not send costs with the cart either', () =>
    inShop('cart', async ({ cashier, yerba }) => {
      const added = await directPosApi(cashier.id).draft.addItem(yerba.id)
      expect(added.ok).toBe(true)
      expect(JSON.stringify(added)).not.toContain('6000')
    }))
})

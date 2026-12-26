/**
 * Two companies in one database: whatever company A does, it must not see, change or reference
 * anything of company B (actions, reports, files, sync, background sweep).
 */
// IMPORTANT: test-db must be the first import (it sets DATABASE_URL before Prisma is created).
import { testDb } from '../helpers/test-db'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const jar = new Map<string, string>()
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}))
vi.mock('next/server', async (original) => ({ ...(await original<object>()), after: () => {} }))
vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {} }))
const getObject = vi.fn(async (_key: string) => ({ Body: { transformToByteArray: async () => new Uint8Array([1]) }, ContentType: 'image/png' }))
const uploadImage = vi.fn(async (_body: Buffer, _type: string, folder: string) => `${folder}/uploaded.png`)
vi.mock('@/lib/storage', async (original) => ({
  ...(await original<object>()),
  getObject: (key: string) => getObject(key),
  uploadImage: (body: Buffer, type: string, folder: string) => uploadImage(body, type, folder),
}))

import { NextRequest } from 'next/server'
import { prisma, unscopedPrisma } from '@/lib/prisma'
import { runAsCompany, setFallbackCompany } from '@/lib/tenant/context'
import { provisionCompany } from '@/lib/services/company.service'
import { loginAction } from '@/lib/actions/auth'
import { getProductByIdAction, getProductsPageAction, editProductAction, removeProductAction } from '@/lib/actions/productActions'
import { getCustomersPage, updateCustomer, deleteCustomer } from '@/lib/actions/customerActions'
import { getUsersPageAction, updateUserAction, softDeleteUserAction } from '@/lib/actions/userActions'
import { getAllCheckouts, updateCheckout } from '@/lib/actions/checkoutActions'
import { createSaleAction, getInvoicesAction, getSaleViewAction, updateSaleNotesAction } from '@/lib/actions/saleActions'
import { getDailySalesReportAction, getSalesByProductAction, getSalesByUserAction } from '@/lib/actions/reportsActions'
import { getSettingsByNameAction } from '@/lib/actions/settingActions'
import { GET as getFile } from '@/app/api/files/[...key]/route'
import { POST as postUpload } from '@/app/api/upload/route'
import { syncApi } from '@/lib/sync/api'
import { createEdgeNode, issuePairingCode } from '@/lib/sync/edge-auth'
import { resetRateLimits } from '@/lib/sync/http'
import { saveInactivityConfig, sweepInactivity } from '@/lib/services/inactivity.service'
import { makeCheckout, makeCustomer, makeProduct, openRegister } from '../helpers/factories'

async function makeCompany(tag: 'A' | 'B', total: number) {
  const email = `admin-${tag.toLowerCase()}@test.local`
  const { companyId: id, adminId } = await provisionCompany({
    name: `Company ${tag}`,
    plan: 'NEGOCIO_PRO',
    admin: { email, name: `Admin ${tag}`, lastname: tag, password: 'secret-123' },
  })
  return runAsCompany(id, async () => {
    const admin = await prisma.user.findFirstOrThrow({ where: { id: adminId } })
    // Same barcode, RUC, names and invoice number on purpose: they are unique per company only
    const product = await makeProduct({ name: `Product ${tag}`, barcode: '7790000000001', price: total })
    const customer = await makeCustomer({ name: `Customer ${tag}`, ruc: '80000001-1' })
    const checkout = await prisma.checkout.findFirstOrThrow({ where: { name: 'Caja 1' } })
    const register = await openRegister(checkout.id, admin.id)
    return { id, email, admin, product, customer, checkout, register, total, saleId: '', saleNumber: '001-001-0000001' }
  })
}
type Company = Awaited<ReturnType<typeof makeCompany>>

let a: Company
let b: Company

async function loginAs(company: Company) {
  jar.clear()
  const result = await loginAction(company.email, 'secret-123')
  expect(result.success).toBe(true)
}

const saleOf = (c: Company, refs: { productId?: string; checkoutId?: string; customerId?: string; cashRegisterId?: string; saleNumber?: string } = {}) => ({
  sale: {
    saleNumber: refs.saleNumber ?? c.saleNumber,
    total: c.total,
    subtotal: c.total,
    userId: c.admin.id,
    checkoutId: refs.checkoutId ?? c.checkout.id,
    cashRegisterId: refs.cashRegisterId ?? c.register.id,
    customerId: refs.customerId ?? c.customer.id,
  },
  items: [{ quantity: 1, unitPrice: c.total, total: c.total, productId: refs.productId ?? c.product.id }],
  payments: [{ paymentMethod: 'CASH' as const, movement: 'INCOME' as const, amount: c.total }],
})

beforeAll(async () => {
  await testDb.setup()
  setFallbackCompany(null) // this file only works through sessions and explicit company contexts
  a = await makeCompany('A', 1000)
  b = await makeCompany('B', 7000)
  for (const company of [a, b]) {
    await loginAs(company)
    company.saleId = (await createSaleAction(saleOf(company))).id
    await runAsCompany(company.id, () => prisma.settings.create({ data: { name: 'businessInfo', values: { businessName: `Shop of ${company.id}` } } }))
  }
}, 180_000)
afterAll(() => testDb.teardown())

describe('data access without a company', () => {
  it('fails closed instead of returning every company', async () => {
    jar.clear()
    await expect(prisma.product.findMany()).rejects.toThrow(/company/i)
  })
})

describe('reads', () => {
  it('lists only the own company', async () => {
    await loginAs(a)
    const ids = (rows: { id: string }[]) => rows.map((r) => r.id)
    expect(ids((await getProductsPageAction({})).items)).toEqual([a.product.id])
    expect(ids((await getCustomersPage()).items)).toEqual([a.customer.id])
    expect(ids((await getUsersPageAction({})).items)).toEqual([a.admin.id])
    expect(ids((await getAllCheckouts()) as { id: string }[])).toEqual([a.checkout.id])
    expect(ids((await getInvoicesAction({})).invoices)).toEqual([a.saleId])
  })

  it('cannot fetch another company record by id or number', async () => {
    await loginAs(a)
    expect(await getProductByIdAction(b.product.id)).toBeFalsy()
    // same invoice number in both companies: each one gets its own sale (this is what the PDF uses)
    const view = await getSaleViewAction(b.saleNumber)
    expect(JSON.stringify(view)).toContain('Product A')
    expect(JSON.stringify(view)).not.toContain('Product B')
  })

  it('reads its own settings', async () => {
    await loginAs(a)
    const own = JSON.stringify(await getSettingsByNameAction('businessInfo'))
    expect(own).toContain(a.id)
    expect(own).not.toContain(b.id)
  })
})

describe('writes', () => {
  it('cannot modify records of another company', async () => {
    await loginAs(a)
    await editProductAction(b.product.id, { name: 'hacked' }).catch(() => {})
    await removeProductAction(b.product.id).catch(() => {})
    await updateCustomer(b.customer.id, { name: 'hacked' }).catch(() => {})
    await deleteCustomer(b.customer.id).catch(() => {})
    await updateUserAction(b.admin.id, { name: 'hacked' }).catch(() => {})
    await softDeleteUserAction(b.admin.id).catch(() => {})
    await updateCheckout(b.checkout.id, { name: 'hacked' }).catch(() => {})
    await updateSaleNotesAction(b.saleId, 'hacked').catch(() => {})

    await runAsCompany(b.id, async () => {
      expect(await prisma.product.findFirst({ where: { id: b.product.id } })).toMatchObject({ name: 'Product B', deletedAt: null })
      expect(await prisma.customer.findFirst({ where: { id: b.customer.id } })).toMatchObject({ name: 'Customer B', deletedAt: null })
      expect(await prisma.user.findFirst({ where: { id: b.admin.id } })).toMatchObject({ name: b.admin.name, deletedAt: null })
      expect(await prisma.checkout.findFirst({ where: { id: b.checkout.id } })).toMatchObject({ name: 'Caja 1' })
      expect((await prisma.sale.findFirst({ where: { id: b.saleId } }))?.notes ?? null).toBeNull()
    })
  })

  it.each(['productId', 'checkoutId', 'customerId', 'cashRegisterId'] as const)(
    'cannot create a sale referencing a %s of another company',
    async (field) => {
      await loginAs(a)
      const foreign = { productId: b.product.id, checkoutId: b.checkout.id, customerId: b.customer.id, cashRegisterId: b.register.id }
      await expect(createSaleAction(saleOf(a, { [field]: foreign[field], saleNumber: '001-001-0000099' }))).rejects.toThrow()
      expect(await runAsCompany(a.id, () => prisma.sale.count({ where: { saleNumber: '001-001-0000099' } }))).toBe(0)
    },
  )

  it('ignores a companyId sent in the data', async () => {
    const created = await runAsCompany(a.id, () =>
      prisma.category.create({ data: { name: 'Forced', companyId: b.id, deletedAt: null } }),
    )
    expect(created.companyId).toBe(a.id)
  })
})

describe('reports', () => {
  it('only add up the own company, even when filtering by another company id', async () => {
    await loginAs(a)
    const now = new Date()
    const daily = await getDailySalesReportAction({ year: now.getFullYear(), month: now.getMonth() + 1 })
    expect(daily.reduce((sum, row) => sum + row.total, 0)).toBe(a.total)
    expect((await getSalesByProductAction()).map((r) => r.productId)).toEqual([a.product.id])
    expect((await getSalesByUserAction()).map((r) => r.userId)).toEqual([a.admin.id])
    expect(await getSalesByProductAction({ checkoutId: b.checkout.id })).toEqual([])
    expect(await getSalesByUserAction({ userId: b.admin.id })).toEqual([])
  })
})

describe('files', () => {
  const read = (key: string) => getFile(new NextRequest(`http://localhost/api/files/${key}`), { params: Promise.resolve({ key: key.split('/') }) })

  it('serves only objects under the own company prefix', async () => {
    await loginAs(a)
    expect((await read(`companies/${a.id}/images/logo.png`)).status).toBe(200)
    getObject.mockClear()
    expect((await read(`companies/${b.id}/images/logo.png`)).status).toBe(404)
    expect((await read('images/logo.png')).status).toBe(404)
    expect(getObject).not.toHaveBeenCalled()
  })

  it('uploads under the own company prefix', async () => {
    await loginAs(a)
    const form = new FormData()
    form.set('file', new File([new Uint8Array([1])], 'logo.png', { type: 'image/png' }))
    const response = await postUpload(new NextRequest('http://localhost/api/upload', { method: 'POST', body: form }))
    expect((await response.json()).key).toBe(`companies/${a.id}/images/uploaded.png`)
  })
})

describe('sync with a local server', () => {
  it('cannot take ownership of another company checkout', async () => {
    await expect(runAsCompany(a.id, () => createEdgeNode({ name: 'Thief', checkoutIds: [b.checkout.id] }))).rejects.toThrow()
  })

  it('pairs, pulls and reserves numbers only within its company', async () => {
    resetRateLimits()
    const edge = await runAsCompany(a.id, () => createEdgeNode({ name: 'Store server', checkoutIds: [a.checkout.id] }))
    const { code } = await runAsCompany(a.id, () => issuePairingCode(edge.id))
    jar.clear() // the local server has no browser session
    const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
      new Request(`http://localhost/api/sync/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
    const paired = await (await syncApi.pair(post('pair', { code, name: edge.name, version: '0.1.0' }))).json()
    expect(paired.checkouts.map((c: { id: string }) => c.id)).toEqual([a.checkout.id])
    const headers = { authorization: `Bearer ${paired.apiKey}`, 'x-edge-id': paired.edgeId }

    for (const entity of ['products', 'users', 'customers', 'checkouts', 'settings']) {
      const response = await syncApi.pull(new Request(`http://localhost/api/sync/pull?entity=${entity}&limit=100`, { headers }))
      expect(response.status, entity).toBe(200)
      const text = JSON.stringify((await response.json()).items)
      for (const foreign of [b.product.id, b.admin.id, b.customer.id, b.checkout.id, b.id]) expect(text, entity).not.toContain(foreign)
    }

    const foreignBlock = await syncApi.numberBlocks(post('number-blocks', { checkoutId: b.checkout.id, size: 10 }, headers))
    expect(foreignBlock.status).toBe(403)
  })
})

describe('background inactivity sweep', () => {
  it('applies each company its own settings', async () => {
    await runAsCompany(a.id, () => saveInactivityConfig({ enabled: true, timeoutMinutes: 1, autoCloseCashRegister: true }))
    await runAsCompany(b.id, () => saveInactivityConfig({ enabled: false }))
    const old = new Date(Date.now() - 3_600_000)
    for (const c of [a, b]) {
      await unscopedPrisma.session.updateMany({ where: { userId: c.admin.id }, data: { lastActivityAt: old, createdAt: old } })
      await unscopedPrisma.cashRegister.update({ where: { id: c.register.id }, data: { openedAt: old } })
      await unscopedPrisma.sale.updateMany({ where: { cashRegisterId: c.register.id }, data: { createdAt: old } })
    }
    // A's checkout now belongs to the local server, so use a cloud register for the sweep
    const cloudRegister = await runAsCompany(a.id, async () => {
      const checkout = await makeCheckout({ name: 'Caja 2', middle: '002' })
      return prisma.cashRegister.create({ data: { checkoutId: checkout.id, openedById: a.admin.id, status: 'OPEN', openedAt: old, deletedAt: null } })
    })
    jar.clear()

    await sweepInactivity()

    expect((await unscopedPrisma.cashRegister.findUnique({ where: { id: cloudRegister.id } }))?.status).toBe('CLOSED')
    expect((await unscopedPrisma.cashRegister.findUnique({ where: { id: b.register.id } }))?.status).toBe('OPEN')
    expect(await unscopedPrisma.session.count({ where: { userId: b.admin.id, deletedAt: null } })).toBeGreaterThan(0)
  })
})

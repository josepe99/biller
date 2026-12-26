/**
 * Plan limits are enforced on the server for the company of the session.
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
const uploadImage = vi.fn(async (_body: Buffer, _type: string, folder: string) => `${folder}/uploaded.png`)
vi.mock('@/lib/storage', async (original) => ({
  ...(await original<object>()),
  uploadImage: (body: Buffer, type: string, folder: string) => uploadImage(body, type, folder),
}))

import { NextRequest } from 'next/server'
import { prisma, unscopedPrisma } from '@/lib/prisma'
import { runAsCompany, setFallbackCompany } from '@/lib/tenant/context'
import { provisionCompany } from '@/lib/services/company.service'
import { moveToMultiCompany } from '@/lib/company/backfill'
import { ensurePlans } from '@/lib/services/entitlements.service'
import { listCharges, markPaid } from '@/lib/plans/billing'
import { loginAction } from '@/lib/actions/auth'
import { createUserAction, restoreUserAction, softDeleteUserAction } from '@/lib/actions/userActions'
import { createRoleAction, updateRoleAction } from '@/lib/actions/roleActions'
import { getDailySalesReportAction, getSalesByUserAction } from '@/lib/actions/reportsActions'
import { generateUserSalesReportPDF } from '@/lib/actions/pdf.actions'
import { editProductAction, getProductsPageAction } from '@/lib/actions/productActions'
import { POST as postUpload } from '@/app/api/upload/route'
import { makeProduct } from '../helpers/factories'

let sequence = 0

async function makeCompany(plan?: 'EMPRENDEDOR' | 'NEGOCIO' | 'NEGOCIO_PRO') {
  const email = `owner${++sequence}@test.local`
  const { companyId: id } = await provisionCompany({
    name: `Shop ${sequence}`,
    plan,
    admin: { email, name: 'Owner', lastname: 'One', password: 'secret-123' },
  })
  jar.clear()
  expect((await loginAction(email, 'secret-123')).success).toBe(true)
  return { id, email }
}

const addUser = (acceptExtraCharge?: boolean) =>
  createUserAction(
    { email: `staff${++sequence}@test.local`, name: 'Staff', password: 'secret-123' },
    { acceptExtraCharge },
  )

const idOf = (response: Awaited<ReturnType<typeof addUser>>) => (response.data as { id: string }).id

const extraUsersOf = (id: string) =>
  unscopedPrisma.company.findUniqueOrThrow({ where: { id } }).then((c) => c.extraUsers)

const activeUsers = (companyId: string) =>
  unscopedPrisma.user.count({ where: { companyId, deletedAt: null } })

const setCompany = (id: string, data: { subscriptionStatus?: string; extraUsers?: number; planCode?: string }) =>
  unscopedPrisma.company.update({ where: { id }, data })

beforeAll(async () => {
  await testDb.setup()
  setFallbackCompany(null)
  await ensurePlans(unscopedPrisma)
}, 180_000)
afterAll(() => testDb.teardown())

describe('user limit', () => {
  it('defaults a new company to Emprendedor: the owner plus two more', async () => {
    const company = await makeCompany()

    expect((await addUser()).success).toBe(true)
    expect((await addUser()).success).toBe(true)
    const fourth = await addUser()

    expect(fourth).toMatchObject({ success: false, error: expect.stringMatching(/3 usuarios/) })
    expect(await activeUsers(company.id)).toBe(3)
  })

  it('does not count deactivated users, and checks the limit again on restore', async () => {
    const company = await makeCompany()
    await addUser()
    const second = await addUser()
    const secondId = idOf(second)

    await softDeleteUserAction(secondId)
    expect((await addUser()).success).toBe(true)

    expect(await restoreUserAction(secondId)).toMatchObject({ success: false, error: expect.stringMatching(/usuarios/) })
    expect(await activeUsers(company.id)).toBe(3)
  })

  it('holds when users are created at the same time', async () => {
    const company = await makeCompany()
    await addUser()

    const results = await Promise.all([addUser(), addUser(), addUser(), addUser()])

    expect(results.filter((r) => r.success)).toHaveLength(1)
    expect(await activeUsers(company.id)).toBe(3)
  })

  it('does not let Emprendedor buy more by accepting a charge', async () => {
    const company = await makeCompany()
    await addUser()
    await addUser()

    expect((await addUser(true)).success).toBe(false)
    expect(await activeUsers(company.id)).toBe(3)
  })

  it('asks Negocio to accept the charge before adding a user above the included ones', async () => {
    const company = await makeCompany('NEGOCIO')
    for (let i = 0; i < 4; i++) expect((await addUser()).success).toBe(true)

    const refused = await addUser()
    expect(refused).toMatchObject({
      success: false,
      code: 'EXTRA_USER_CONFIRMATION_REQUIRED',
      error: expect.stringMatching(/15\.000/),
    })
    expect(await activeUsers(company.id)).toBe(5)

    expect((await addUser(true)).success).toBe(true)
    expect(await activeUsers(company.id)).toBe(6)
    expect(await extraUsersOf(company.id)).toBe(1)
  })

  it('keeps the highest number of extra users for billing, and asks again on restore', async () => {
    const company = await makeCompany('NEGOCIO')
    for (let i = 0; i < 4; i++) await addUser()
    const extra = idOf(await addUser(true))

    await softDeleteUserAction(extra)
    expect(await extraUsersOf(company.id)).toBe(1)
    await addUser()
    expect(await restoreUserAction(extra)).toMatchObject({ success: false, code: 'EXTRA_USER_CONFIRMATION_REQUIRED' })

    expect((await restoreUserAction(extra, { acceptExtraCharge: true })).success).toBe(true)
    expect(await extraUsersOf(company.id)).toBe(1)
  })

  it('takes the limit from the stored plan, so changing it needs no code', async () => {
    await makeCompany()
    await addUser()
    await addUser()
    await unscopedPrisma.plan.update({ where: { code: 'EMPRENDEDOR' }, data: { includedUsers: 4 } })

    expect((await addUser()).success).toBe(true)

    await unscopedPrisma.plan.update({ where: { code: 'EMPRENDEDOR' }, data: { includedUsers: 3 } })
  })
})

describe('amount to collect', () => {
  const chargeOf = (id: string) =>
    unscopedPrisma.company.findUniqueOrThrow({ where: { id } }).then((c) => c.nextChargeGs)

  it('adds each accepted extra user to the company, until it is paid', async () => {
    const company = await makeCompany('NEGOCIO')
    expect(await chargeOf(company.id)).toBe(299_000)

    for (let i = 0; i < 4; i++) await addUser()
    const extra = idOf(await addUser(true))
    expect(await chargeOf(company.id)).toBe(314_000)
    await addUser(true)
    expect(await chargeOf(company.id)).toBe(329_000)

    await softDeleteUserAction(extra)
    expect(await chargeOf(company.id)).toBe(329_000)

    await markPaid(unscopedPrisma, company.id)
    expect(await chargeOf(company.id)).toBe(314_000)
  })

  it('lists what every company owes with the current prices', async () => {
    const company = await makeCompany('EMPRENDEDOR')
    await unscopedPrisma.plan.update({ where: { code: 'EMPRENDEDOR' }, data: { priceGs: 160_000 } })

    const row = (await listCharges(unscopedPrisma)).find((r) => r.id === company.id)

    expect(row).toMatchObject({ plan: 'EMPRENDEDOR', activeUsers: 1, extraUsers: 0, nextChargeGs: 160_000 })
    expect(await chargeOf(company.id)).toBe(160_000)
    await unscopedPrisma.plan.update({ where: { code: 'EMPRENDEDOR' }, data: { priceGs: 149_000 } })
  })
})

describe('roles', () => {
  it('are fixed on Emprendedor', async () => {
    const company = await makeCompany()
    const role = await runAsCompany(company.id, () => prisma.role.findFirstOrThrow({ where: { name: 'Cashier' } }))

    await expect(createRoleAction('', { name: 'Extra' })).rejects.toThrow(/plan/i)
    await expect(updateRoleAction('', role.id, { description: 'changed' })).rejects.toThrow(/plan/i)
  })

  it('can be customized from Negocio up', async () => {
    await makeCompany('NEGOCIO')

    await expect(createRoleAction('', { name: 'Extra' })).resolves.toBeTruthy()
  })
})

describe('reports', () => {
  it('keeps sales per cashier out of Emprendedor', async () => {
    await makeCompany()

    await expect(getSalesByUserAction({})).rejects.toThrow(/plan/i)
    await expect(generateUserSalesReportPDF({})).rejects.toThrow(/plan/i)
    await expect(getDailySalesReportAction({ year: 2026, month: 12 })).resolves.toBeDefined()
  })

  it('includes them from Negocio up', async () => {
    await makeCompany('NEGOCIO')

    await expect(getSalesByUserAction({})).resolves.toBeDefined()
  })
})

describe('cancelled subscription', () => {
  it('can read but not change anything, until it is active again', async () => {
    const company = await makeCompany('NEGOCIO_PRO')
    const product = await runAsCompany(company.id, () => makeProduct({ name: 'Bread' }))
    const nameNow = () =>
      unscopedPrisma.product.findUniqueOrThrow({ where: { id: product.id } }).then((p) => p.name)
    await setCompany(company.id, { subscriptionStatus: 'CANCELLED' })

    expect((await getProductsPageAction({})).items).toHaveLength(1)
    await editProductAction(product.id, { name: 'Changed' })
    expect(await nameNow()).toBe('Bread')
    expect((await addUser()).success).toBe(false)

    const form = new FormData()
    form.set('file', new File(['x'], 'a.png', { type: 'image/png' }))
    const upload = await postUpload(new NextRequest('http://localhost/api/upload', { method: 'POST', body: form }))
    expect(upload.status).toBe(403)
    expect(uploadImage).not.toHaveBeenCalled()

    // signing in still works, so the owner can get the data out
    jar.clear()
    expect((await loginAction(company.email, 'secret-123')).success).toBe(true)

    await setCompany(company.id, { subscriptionStatus: 'ACTIVE' })
    await editProductAction(product.id, { name: 'Changed' })
    expect(await nameNow()).toBe('Changed')
  })
})

describe('upgrade of existing data', () => {
  it('puts companies created before plans on Negocio Pro and keeps edited prices', async () => {
    await unscopedPrisma.$runCommandRaw({
      insert: 'Company',
      documents: [{ name: 'Old shop', createdAt: { $date: '2026-01-01T00:00:00Z' }, updatedAt: { $date: '2026-01-01T00:00:00Z' } }],
    })
    await unscopedPrisma.plan.update({ where: { code: 'NEGOCIO' }, data: { priceGs: 310_000 } })

    await moveToMultiCompany(unscopedPrisma, 'Store')
    await ensurePlans(unscopedPrisma)

    const old = await unscopedPrisma.company.findFirstOrThrow({ where: { name: 'Old shop' } })
    expect(old).toMatchObject({ planCode: 'NEGOCIO_PRO', subscriptionStatus: 'ACTIVE', extraUsers: 0 })
    const negocio = await unscopedPrisma.plan.findUniqueOrThrow({ where: { code: 'NEGOCIO' } })
    expect(negocio.priceGs).toBe(310_000)
    expect(await unscopedPrisma.plan.count()).toBe(3)
  })
})

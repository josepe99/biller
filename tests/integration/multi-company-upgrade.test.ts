/**
 * The upgrade runs on every start of the Docker stacks, so it must be harmless on a fresh
 * database and on one that is already migrated.
 */
import { testDb } from '../helpers/test-db'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { unscopedPrisma } from '@/lib/prisma'
import { moveToMultiCompany } from '@/lib/company/backfill'

const insertWithoutCompany = (name: string) =>
  unscopedPrisma.$runCommandRaw({ insert: 'Category', documents: [{ name }] })

beforeAll(async () => {
  await testDb.setup()
  await unscopedPrisma.company.deleteMany()
})
afterAll(() => testDb.teardown())

describe('moveToMultiCompany', () => {
  it('creates no company when there is nothing to move', async () => {
    const result = await moveToMultiCompany(unscopedPrisma, 'Store')

    expect(result).toEqual({ companyId: null, adopted: {} })
    expect(await unscopedPrisma.company.count()).toBe(0)
  })

  it('gives records without a company to a new first company', async () => {
    await insertWithoutCompany('Drinks')

    const result = await moveToMultiCompany(unscopedPrisma, 'Store')

    expect(result.adopted).toEqual({ Category: 1 })
    const company = await unscopedPrisma.company.findFirstOrThrow()
    expect(company).toMatchObject({ id: result.companyId, name: 'Store' })
    expect(await unscopedPrisma.category.count({ where: { companyId: company.id } })).toBe(1)
  })

  it('does nothing the second time', async () => {
    const result = await moveToMultiCompany(unscopedPrisma, 'Another name')

    expect(result).toEqual({ companyId: null, adopted: {} })
    expect(await unscopedPrisma.company.count()).toBe(1)
  })
})

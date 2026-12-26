/**
 * Moves a single-company database to multi-company: every record without `companyId` is given to
 * one company. Safe to run again (it only touches records that have none).
 */
import { Prisma, type PrismaClient } from '@prisma/client'
import { GLOBAL_MODELS } from '../tenant/scope'

const tenantModels = () => Prisma.dmmf.datamodel.models.filter((model) => !GLOBAL_MODELS.has(model.name))

const WITHOUT_COMPANY = { companyId: { $exists: false } }

export async function adoptOrphanRecords(client: PrismaClient, companyId: string): Promise<Record<string, number>> {
  const adopted: Record<string, number> = {}
  for (const model of tenantModels()) {
    // Raw update: it must not bump `updatedAt`, which local servers use as their sync cursor
    const result = (await client.$runCommandRaw({
      update: model.dbName ?? model.name,
      updates: [{ q: WITHOUT_COMPANY, u: { $set: { companyId: { $oid: companyId } } }, multi: true }],
    })) as { nModified?: number }
    if (result.nModified) adopted[model.name] = result.nModified
  }
  return adopted
}

async function hasOrphanRecords(client: PrismaClient): Promise<boolean> {
  for (const model of tenantModels()) {
    const result = (await client.$runCommandRaw({
      count: model.dbName ?? model.name,
      query: WITHOUT_COMPANY,
      limit: 1,
    })) as { n?: number }
    if (result.n) return true
  }
  return false
}

/** Companies that existed before plans keep every feature: they go to the top plan. */
async function backfillSubscriptions(client: PrismaClient): Promise<void> {
  await client.$runCommandRaw({
    update: 'Company',
    updates: [
      {
        q: { planCode: { $exists: false } },
        u: { $set: { planCode: 'NEGOCIO_PRO', subscriptionStatus: 'ACTIVE', extraUsers: 0, seatLock: 0 } },
        multi: true,
      },
      // `db:upgrade` recalculates it right after
      { q: { nextChargeGs: { $exists: false } }, u: { $set: { nextChargeGs: 0 } }, multi: true },
    ],
  })
}

/**
 * Upgrade step, safe to run on every start: a fresh or already migrated database is left untouched
 * (no empty company is created).
 */
export async function moveToMultiCompany(client: PrismaClient, name: string) {
  await backfillSubscriptions(client)
  if (!(await hasOrphanRecords(client))) return { companyId: null, adopted: {} }
  const companyId = await ensureFirstCompany(client, name)
  return { companyId, adopted: await adoptOrphanRecords(client, companyId) }
}

/** The oldest company, created if the database has none. */
export async function ensureFirstCompany(client: PrismaClient, name: string): Promise<string> {
  const existing = await client.company.findFirst({ orderBy: { createdAt: 'asc' }, select: { id: true } })
  if (existing) return existing.id
  return (await client.company.create({ data: { name, planCode: 'NEGOCIO_PRO' }, select: { id: true } })).id
}

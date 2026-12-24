/**
 * Moves a single-company database to multi-company: every record without `companyId` is given to
 * one company. Safe to run again (it only touches records that have none).
 */
import { Prisma, type PrismaClient } from '@prisma/client'
import { GLOBAL_MODELS } from '../tenant/scope'

export async function adoptOrphanRecords(client: PrismaClient, companyId: string): Promise<Record<string, number>> {
  const adopted: Record<string, number> = {}
  for (const model of Prisma.dmmf.datamodel.models) {
    if (GLOBAL_MODELS.has(model.name)) continue
    // Raw update: it must not bump `updatedAt`, which local servers use as their sync cursor
    const result = (await client.$runCommandRaw({
      update: model.dbName ?? model.name,
      updates: [{ q: { companyId: { $exists: false } }, u: { $set: { companyId: { $oid: companyId } } }, multi: true }],
    })) as { nModified?: number }
    if (result.nModified) adopted[model.name] = result.nModified
  }
  return adopted
}

/** The oldest company, created if the database has none. */
export async function ensureFirstCompany(client: PrismaClient, name: string): Promise<string> {
  const existing = await client.company.findFirst({ orderBy: { createdAt: 'asc' }, select: { id: true } })
  if (existing) return existing.id
  return (await client.company.create({ data: { name }, select: { id: true } })).id
}

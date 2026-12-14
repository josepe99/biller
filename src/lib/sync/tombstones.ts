import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'

/**
 * Hard deletes of entities that local servers synchronize.
 *
 * A local server learns about changes by asking "what changed after my cursor?". A row that no longer
 * exists cannot answer that, so every real delete of a synced entity must leave a `SyncTombstone`
 * (entity + id) in the SAME transaction. Soft deletes (`deletedAt`) need nothing: the row still exists.
 *
 * Use these helpers instead of `prisma.<entity>.delete(...)`. The guard test
 * tests/unit/no-raw-hard-deletes.test.ts fails when a raw hard delete of a synced entity appears.
 */

/** Pull entity name used by the sync protocol for each Prisma model that is hard-deleted somewhere. */
export const TOMBSTONE_ENTITY = {
  user: 'users',
  role: 'roles',
  permission: 'permissions',
  userRoleAssignment: 'user_roles',
  rolePermission: 'role_permissions',
  category: 'categories',
  product: 'products',
  customer: 'customers',
  checkout: 'checkouts',
  cashRegister: 'cash_registers',
} as const
export type SyncedModel = keyof typeof TOMBSTONE_ENTITY

type Delegate = {
  delete(args: { where: { id: string } }): Promise<any>
  findMany(args: { where: any; select: { id: true } }): Promise<{ id: string }[]>
  deleteMany(args: { where: any }): Promise<{ count: number }>
}
const delegateOf = (tx: Prisma.TransactionClient, model: SyncedModel) => tx[model] as unknown as Delegate

/** Deletes one row for real and records the tombstone. Throws like Prisma's `delete` when it does not exist. */
export async function deleteWithTombstone<T = unknown>(model: SyncedModel, id: string): Promise<T> {
  return prisma.$transaction(async (tx) => {
    const row = await delegateOf(tx, model).delete({ where: { id } })
    await tx.syncTombstone.create({ data: { entity: TOMBSTONE_ENTITY[model], entityId: id } })
    return row as T
  })
}

/** Deletes every row matching `where` for real and records one tombstone each. Returns how many. */
export async function deleteManyWithTombstones(model: SyncedModel, where: Record<string, unknown>): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const rows = await delegateOf(tx, model).findMany({ where, select: { id: true } })
    if (!rows.length) return 0
    const ids = rows.map((r) => r.id)
    await delegateOf(tx, model).deleteMany({ where: { id: { in: ids } } })
    await tx.syncTombstone.createMany({ data: ids.map((entityId) => ({ entity: TOMBSTONE_ENTITY[model], entityId })) })
    return ids.length
  })
}

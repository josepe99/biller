// IMPORTANT: test-db must be the first import (it sets DATABASE_URL before Prisma is created).
import { testDb } from '../helpers/test-db'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { ProductDatasource } from '@/lib/datasources/product.datasource'
import { UserDatasource } from '@/lib/datasources/user.datasource'
import { UserRoleAssignmentDatasource } from '@/lib/datasources/userRoleAssignment.datasource'
import { RoleDatasource } from '@/lib/datasources/role.datasource'
import { deleteManyWithTombstones, deleteWithTombstone } from '@/lib/sync/tombstones'
import { createEdgeNode } from '@/lib/sync/edge-auth'
import { pullPage } from '@/lib/sync/pull'
import { makeCheckout, makeProduct, makeUser } from '../helpers/factories'

beforeAll(() => testDb.setup())
afterAll(() => testDb.teardown())

const tombstonesOf = (entity: string) => prisma.syncTombstone.findMany({ where: { entity } })

describe('tombstones for hard deletes', () => {
  it('deleting a product leaves a tombstone that the edge can pull', async () => {
    const product = await makeProduct()
    const edge = await createEdgeNode({ name: 'Tomb edge', checkoutIds: [(await makeCheckout()).id] })

    await new ProductDatasource().deleteProduct(product.id)

    expect(await prisma.product.findUnique({ where: { id: product.id } })).toBeNull()
    expect((await tombstonesOf('products')).map((t) => t.entityId)).toContain(product.id)

    const page = await pullPage(edge, { entity: 'tombstones', limit: 500 })
    expect(page.items).toContainEqual(expect.objectContaining({ entity: 'products', entityId: product.id }))
  })

  it('deleting a user leaves a tombstone', async () => {
    const user = await makeUser()
    await new UserDatasource().delete(user.id)
    expect((await tombstonesOf('users')).map((t) => t.entityId)).toContain(user.id)
  })

  it('removing the role assignments of a user leaves one tombstone per assignment', async () => {
    const user = await makeUser()
    const r1 = await prisma.role.create({ data: { name: `R1-${user.id}`, deletedAt: null } })
    const r2 = await prisma.role.create({ data: { name: `R2-${user.id}`, deletedAt: null } })
    const a1 = await prisma.userRoleAssignment.create({ data: { userId: user.id, roleId: r1.id, deletedAt: null } })
    const a2 = await prisma.userRoleAssignment.create({ data: { userId: user.id, roleId: r2.id, deletedAt: null } })

    expect(await new UserRoleAssignmentDatasource().deleteByUserId(user.id)).toBe(2)

    expect(await prisma.userRoleAssignment.count({ where: { userId: user.id } })).toBe(0)
    expect((await tombstonesOf('user_roles')).map((t) => t.entityId).sort()).toEqual([a1.id, a2.id].sort())
  })

  it('removing permissions from a role leaves a tombstone per removed permission (and only those)', async () => {
    const role = await prisma.role.create({ data: { name: `Rol-${Date.now()}`, deletedAt: null } })
    const perms = await Promise.all(
      ['a', 'b', 'c'].map((x) => prisma.permission.create({ data: { name: `res-${role.id}:${x}`, resource: `res-${role.id}`, action: x, deletedAt: null } })),
    )
    const links = await Promise.all(perms.map((p) => prisma.rolePermission.create({ data: { roleId: role.id, permissionId: p.id, deletedAt: null } })))

    await new RoleDatasource().setPermissions(role.id, [], [perms[0].id, perms[1].id])

    const remaining = await prisma.rolePermission.findMany({ where: { roleId: role.id } })
    expect(remaining.map((l) => l.id)).toEqual([links[2].id])
    const tombstoned = (await tombstonesOf('role_permissions')).map((t) => t.entityId)
    expect(tombstoned).toEqual(expect.arrayContaining([links[0].id, links[1].id]))
    expect(tombstoned).not.toContain(links[2].id)
  })
})

describe('the helpers', () => {
  it('deleteWithTombstone throws like Prisma when the row does not exist and leaves no tombstone', async () => {
    const before = await prisma.syncTombstone.count()
    await expect(deleteWithTombstone('product', '64b000000000000000000000')).rejects.toMatchObject({ code: 'P2025' })
    expect(await prisma.syncTombstone.count()).toBe(before)
  })

  it('deleteManyWithTombstones with no match does nothing', async () => {
    const before = await prisma.syncTombstone.count()
    expect(await deleteManyWithTombstones('product', { name: 'no-such-product-xyz' })).toBe(0)
    expect(await prisma.syncTombstone.count()).toBe(before)
  })

  it('the row and its tombstone appear together (one transaction)', async () => {
    const products = await Promise.all([makeProduct({ name: 'lote-borrar' }), makeProduct({ name: 'lote-borrar' })])
    expect(await deleteManyWithTombstones('product', { name: 'lote-borrar' })).toBe(2)
    const ids = (await tombstonesOf('products')).map((t) => t.entityId)
    for (const p of products) expect(ids).toContain(p.id)
    expect(await prisma.product.count({ where: { name: 'lote-borrar' } })).toBe(0)
  })
})

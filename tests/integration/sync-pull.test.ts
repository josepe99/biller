// IMPORTANT: test-db must be the first import (it sets DATABASE_URL before Prisma is created).
import { testDb } from '../helpers/test-db'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { EdgeNode } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { setEdgeCheckouts } from '@/lib/sync/edge-auth'
import { PULL_ENTITIES, SYNCED_SETTINGS, decodeCursor, encodeCursor, pullPage, type PullPage } from '@/lib/sync/pull'
import { createEdgeNode } from '@/lib/sync/edge-auth'
import { SyncHttpError } from '@/lib/sync/errors'
import { expectValid } from '../helpers/schema'
import { makeCheckout, makeCustomer, makeProduct, makeUser, openRegister } from '../helpers/factories'

beforeAll(() => testDb.setup())
afterAll(() => testDb.teardown())

let edge: EdgeNode
let ownCheckoutId: string
beforeAll(async () => {
  const own = await makeCheckout()
  ownCheckoutId = own.id
  edge = await createEdgeNode({ name: 'Pull test', checkoutIds: [own.id] })
})

/** Walks every page of an entity and returns all the rows. */
async function pullAll(entity: string, limit = 2) {
  const rows: Record<string, any>[] = []
  let cursor: string | null = null
  for (let guard = 0; guard < 500; guard++) {
    const page: PullPage = await pullPage(edge, { entity, cursor, limit })
    expectValid('PullResponse', page)
    rows.push(...page.items)
    if (!page.hasMore) return rows
    cursor = page.nextCursor
  }
  throw new Error('pull never finished')
}

describe('pull: every entity matches the shared schema', () => {
  it('returns schema-valid pages for all entities (with data in each)', async () => {
    const admin = await makeUser({ role: 'ADMIN' })
    const role = await prisma.role.create({ data: { name: 'Cajero test', deletedAt: null } })
    const permission = await prisma.permission.create({ data: { name: 'sales:read', resource: 'sales', action: 'read', deletedAt: null } })
    await prisma.rolePermission.create({ data: { roleId: role.id, permissionId: permission.id, deletedAt: null } })
    await prisma.userRoleAssignment.create({ data: { userId: admin.id, roleId: role.id, deletedAt: null } })
    await prisma.category.create({ data: { name: 'Bebidas', deletedAt: null } })
    await makeProduct()
    await makeCustomer()
    await prisma.settings.create({ data: { name: 'business_setting', values: { name: 'Super', ruc: '80012345-6' } } })
    await openRegister(ownCheckoutId, admin.id)
    await prisma.syncTombstone.create({ data: { entity: 'products', entityId: '64b000000000000000000001' } })

    for (const entity of PULL_ENTITIES) {
      const rows = await pullAll(entity)
      expect(rows.length, `${entity} should have rows`).toBeGreaterThan(0)
    }
  })
})

describe('pull: pagination', () => {
  it('walks tied timestamps without losing or repeating rows', async () => {
    // createMany stamps every row with the SAME updatedAt: the cursor must break the tie with the id
    await prisma.customer.createMany({
      data: Array.from({ length: 7 }, (_, i) => ({ name: `Empate ${i}`, ruc: `tie-${i}`, deletedAt: null })),
    })
    const all = await pullAll('customers', 3)
    const tied = all.filter((r) => String(r.name).startsWith('Empate '))
    expect(tied).toHaveLength(7)
    expect(new Set(all.map((r) => r.id)).size).toBe(all.length) // no row twice
    expect(new Set(tied.map((r) => r.updatedAt)).size).toBe(1) // they really were tied
  })

  it('returns rows ordered by (updatedAt, id)', async () => {
    const rows = await pullAll('customers', 4)
    const keys = rows.map((r) => `${r.updatedAt}|${r.id}`)
    expect(keys).toEqual([...keys].sort())
  })

  it('reports hasMore and a cursor that continues exactly after the last row', async () => {
    const first = await pullPage(edge, { entity: 'customers', limit: 2 })
    expect(first.items).toHaveLength(2)
    expect(first.hasMore).toBe(true)
    const second = await pullPage(edge, { entity: 'customers', cursor: first.nextCursor, limit: 2 })
    expect(second.items.map((r) => r.id)).not.toContain(first.items[0].id)
    expect(second.items.map((r) => r.id)).not.toContain(first.items[1].id)
  })

  it('an empty last page keeps the cursor so the edge can poll again', async () => {
    const all = await pullPage(edge, { entity: 'categories', limit: 500 })
    const again = await pullPage(edge, { entity: 'categories', cursor: all.nextCursor, limit: 500 })
    expect(again.items).toEqual([])
    expect(again.hasMore).toBe(false)
    expect(again.nextCursor).toBe(all.nextCursor)
  })

  it('only sends what changed after the cursor', async () => {
    const customer = await makeCustomer({ name: 'Antes' })
    const before = await pullPage(edge, { entity: 'customers', limit: 500 })
    await new Promise((r) => setTimeout(r, 5))
    await prisma.customer.update({ where: { id: customer.id }, data: { name: 'Después' } })
    const delta = await pullPage(edge, { entity: 'customers', cursor: before.nextCursor, limit: 500 })
    expect(delta.items.map((r) => r.name)).toEqual(['Después'])
  })

  it('includes soft-deleted rows (with deletedAt) so the edge can hide them', async () => {
    const customer = await makeCustomer({ name: 'Borrado' })
    await prisma.customer.update({ where: { id: customer.id }, data: { deletedAt: new Date() } })
    const row = (await pullAll('customers', 50)).find((r) => r.id === customer.id)
    expect(row?.deletedAt).toEqual(expect.any(String))
  })

  it('clamps the page size and reads garbage as the default', async () => {
    expect((await pullPage(edge, { entity: 'customers', limit: -5 })).items).toHaveLength(1)
    expect((await pullPage(edge, { entity: 'customers', limit: 1_000_000 })).items.length).toBeLessThanOrEqual(500)
    expect((await pullPage(edge, { entity: 'customers', limit: Number.NaN as any })).items.length).toBeGreaterThan(1)
  })
})

describe('pull: what must never leave the cloud', () => {
  it('only the allow-listed Settings rows are sent', async () => {
    const rows: { name: string; values: object }[] = [
      { name: 'business_setting', values: { name: 'Mi negocio' } },
      { name: 'inactivity_setting', values: { minutes: 30 } },
      { name: 'email_setting', values: { email: 'a@b.com', password: 'LEGACY-SECRET-1' } },
      { name: 'pos_setting', values: { privateKey: 'LEGACY-SECRET-2' } },
      { name: 'whatever', values: {} },
    ]
    for (const s of rows) {
      const existing = await prisma.settings.findFirst({ where: { name: s.name } })
      if (existing) await prisma.settings.update({ where: { id: existing.id }, data: { values: s.values } })
      else await prisma.settings.create({ data: s })
    }
    const names = (await pullAll('settings', 50)).map((r) => r.name)
    expect(names.every((n) => (SYNCED_SETTINGS as readonly string[]).includes(n))).toBe(true)
    expect(names).toEqual(expect.arrayContaining(['business_setting', 'inactivity_setting']))
  })

  it('no secret of Connection / EmailTemplate / Session / legacy settings appears in ANY entity', async () => {
    await prisma.connection.create({
      data: { type: 'EMAIL', name: 'Gmail', config: { user: 'x@gmail.com', password: 'SMTP-SECRET-3' }, deletedAt: null },
    })
    await prisma.connection.create({
      data: { type: 'POS', name: 'Terminal', config: { privateKey: 'POS-SECRET-4' }, deletedAt: null },
    })
    await prisma.emailTemplate.create({ data: { name: 'INVOICE', html: '<b>SECRET-TEMPLATE-5</b>', text: 't', to: ['x@y.com'], deletedAt: null } })
    const user = await makeUser()
    await prisma.session.create({
      data: { userId: user.id, refreshBefore: new Date(), expiresAt: new Date(), userAgent: 'SESSION-SECRET-6', deletedAt: null },
    })
    await prisma.edgePairingCode.create({ data: { edgeId: edge.id, codeHash: 'PAIRING-HASH-7', expiresAt: new Date(), usedAt: null } })

    let everything = ''
    for (const entity of PULL_ENTITIES) everything += JSON.stringify(await pullAll(entity, 100))

    for (const secret of ['SMTP-SECRET-3', 'POS-SECRET-4', 'SECRET-TEMPLATE-5', 'SESSION-SECRET-6', 'PAIRING-HASH-7', 'LEGACY-SECRET']) {
      expect(everything, `leaked ${secret}`).not.toContain(secret)
    }
    // the edge's own API key hash must not travel either
    expect(everything).not.toContain('apiKeyHash')
  })

  it('users carry the bcrypt hash (needed to log in offline) and nothing about login attempts', async () => {
    const user = await makeUser({ email: 'hash@test.local' })
    const row = (await pullAll('users', 100)).find((r) => r.id === user.id)!
    expect(row.password).toMatch(/^\$2[aby]\$/)
    expect(Object.keys(row).sort()).toEqual(['deletedAt', 'email', 'id', 'lastname', 'name', 'password', 'role', 'updatedAt'])
  })

  it('rejects entities that are not pullable (Connection, sessions...)', async () => {
    for (const entity of ['connections', 'sessions', 'email_templates', 'sales', '', '__proto__']) {
      await expect(pullPage(edge, { entity })).rejects.toMatchObject({ status: 400, code: 'UNKNOWN_ENTITY' })
    }
  })
})

describe('pull: cash registers', () => {
  it('first pull sends the OPEN registers of the edge checkouts only; afterwards the edge owns them', async () => {
    const cashier = await makeUser()
    const mine = await openRegister(ownCheckoutId, cashier.id, 5000)
    const otherCheckout = await makeCheckout()
    const foreign = await openRegister(otherCheckout.id, cashier.id)
    const closed = await prisma.cashRegister.create({
      data: { checkoutId: ownCheckoutId, openedById: cashier.id, status: 'CLOSED', closedAt: new Date(), deletedAt: null },
    })

    const first = await pullPage(edge, { entity: 'cash_registers' })
    const ids = first.items.map((r) => r.id)
    expect(ids).toContain(mine.id)
    expect(ids).not.toContain(foreign.id)
    expect(ids).not.toContain(closed.id)
    expectValid('PullResponse', first)

    const next = await pullPage(edge, { entity: 'cash_registers', cursor: first.nextCursor })
    expect(next.items).toEqual([])
    expect(next.hasMore).toBe(false)
  })
})

describe('pull: tombstones', () => {
  it('lists hard deletes ordered by deletion time', async () => {
    await prisma.syncTombstone.create({ data: { entity: 'products', entityId: '64b0000000000000000000a1', deletedAt: new Date('2026-12-01T00:00:00Z') } })
    await prisma.syncTombstone.create({ data: { entity: 'categories', entityId: '64b0000000000000000000a2', deletedAt: new Date('2026-12-02T00:00:00Z') } })
    const rows = await pullAll('tombstones', 1)
    const mine = rows.filter((r) => ['64b0000000000000000000a1', '64b0000000000000000000a2'].includes(r.entityId))
    expect(mine.map((r) => r.entity)).toEqual(['products', 'categories'])
  })
})

describe('cursor', () => {
  it('round-trips', () => {
    const c = { u: '2026-12-14T12:00:00.000Z', i: '64b0000000000000000000a1' }
    expect(decodeCursor(encodeCursor(c))).toEqual(c)
    expect(decodeCursor(null)).toBeNull()
    expect(decodeCursor('')).toBeNull()
  })

  it.each(['not base64 json', 'e30', Buffer.from('{"u":"nope","i":"x"}').toString('base64url'), Buffer.from('[1]').toString('base64url')])(
    'rejects a garbage cursor (%s) with 400',
    async (bad) => {
      const error = await pullPage(edge, { entity: 'customers', cursor: bad }).then(() => null, (e) => e)
      expect(error).toBeInstanceOf(SyncHttpError)
      expect(error).toMatchObject({ status: 400, code: 'INVALID_CURSOR' })
    },
  )
})

describe('pull: checkouts are scoped to the edge', () => {
  it('only the checkouts the edge runs are sent, and a newly assigned one shows up in the next pull', async () => {
    const mine = await makeCheckout()
    const foreign = await makeCheckout()
    const scoped = await createEdgeNode({ name: `Scope ${Date.now()}`, checkoutIds: [mine.id] })

    const first = await pullPage(scoped, { entity: 'checkouts', limit: 100 })
    expect(first.items.map((c) => c.id)).toEqual([mine.id])
    expect(first.items.map((c) => c.id)).not.toContain(foreign.id)

    // assigning another checkout later must reach an edge that already has a cursor
    const added = await makeCheckout()
    const updated = await setEdgeCheckouts(scoped.id, [mine.id, added.id])
    const next = await pullPage(updated, { entity: 'checkouts', cursor: first.nextCursor, limit: 100 })
    const ids = next.items.map((c) => c.id)
    expect(ids).toContain(added.id)
    expect(ids.every((id) => id === mine.id || id === added.id)).toBe(true) // re-sending an unchanged own checkout is harmless
    expect(ids).not.toContain(foreign.id)
  })
})
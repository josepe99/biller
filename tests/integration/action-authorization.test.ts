/**
 * Every exported Server Action is a public endpoint: it must reject a caller without a valid
 * session, and reject a logged-in user without the needed permission. New actions are covered
 * automatically; to expose one without a check it has to be listed here on purpose.
 */
import { testDb } from '../helpers/test-db'
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const jar = new Map<string, string>()
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}))
vi.mock('next/server', () => ({ after: () => {} }))
vi.mock('next/cache', () => ({ revalidatePath: () => {}, revalidateTag: () => {} }))

import { prisma } from '@/lib/prisma'
import { makeUser } from '../helpers/factories'

/** Login/session plumbing: the secret session id (or the password) is itself the credential. */
const PUBLIC = [
  'auth.loginAction',
  'auth.logoutAction',
  'auth.getSessionByIdAction',
  'auth.validateSessionAction',
  'auth.extendSessionAction',
  'auth.getPermissionsBySessionIdAction',
  'session.validateSessionAction',
  'session.refreshSessionAction',
  'validateSessionAction.impl.validateSessionAction',
  'inactivity.touchSessionAction',
  'inactivity.logoutForInactivityAction',
]

/** Any logged-in user may call these (app shell and cashier helpers, no sensitive data). */
const ANY_USER = [
  'cashRegisterActions.getActiveCashRegisterByUser',
  'cashRegisterActions.getCashRegistersByUser',
  'emailActions.isInvoiceEmailConfiguredAction',
  'inactivity.getInactivityConfigAction',
  'permissionActions.getPermissionsByUserId',
  'pos.getPosPublicConfigAction',
  'productActions.getLowStockCountAction',
  'productActions.getProductByBarcodeAction',
  'rucActions.lookupRucAction',
  'settingActions.getSettingsByNameAction',
  'userActions.getUserByIdAction',
]

/** Lists that answer "nothing" instead of throwing, so their pages still render. */
const SOFT: Record<string, unknown> = {
  'cashRegisterActions.getCashRegistersPage': { items: [], totalCount: 0 },
  'checkoutActions.getCheckoutsPageAction': { items: [], totalCount: 0 },
  'categoryActions.getCategoriesPageAction': { items: [], totalCount: 0 },
  'connectionActions.getConnectionsAction': [],
  'edgeNodeActions.getEdgeNodesAction': [],
  'edgeNodeActions.getAssignableCheckoutsAction': [],
  'edgeNodeActions.getEdgeBlocksAction': [],
  'edgeNodeActions.getRejectedCommandsAction': [],
}

const dir = path.resolve(__dirname, '../../src/lib/actions')
const actions: [string, (...args: any[]) => Promise<any>][] = []

/** 'UNAUTHENTICATED' | 'FORBIDDEN' when the guard rejected; anything else means it let us in. */
async function outcome(run: () => Promise<any>, expected = 'DENIED'): Promise<string> {
  try {
    const result = await run()
    // connection / edge / RUC actions report a denial as { success: false, error: 'No autorizado' }
    if (result?.success === false && result.error === 'No autorizado') return expected
    return `ALLOWED (${JSON.stringify(result)?.slice(0, 80)})`
  } catch (error: any) {
    return error?.code === 'UNAUTHENTICATED' || error?.code === 'FORBIDDEN' ? error.code : `ERROR ${error?.message?.slice(0, 80)}`
  }
}

// ids/strings/objects generic enough to get past argument destructuring
const ARGS = ['0'.repeat(24), '0'.repeat(24), '0'.repeat(24)]

async function loginAs(userId: string, over: { expiresAt?: Date; deletedAt?: Date } = {}) {
  const inOneHour = new Date(Date.now() + 3_600_000)
  const session = await prisma.session.create({
    data: { userId, expiresAt: inOneHour, refreshBefore: inOneHour, ...over },
  })
  jar.set('sessionId', session.id)
}

async function failures(expected: string, skip: string[]) {
  const bad: string[] = []
  for (const [name, fn] of actions) {
    if (skip.includes(name)) continue
    if (name in SOFT) {
      const result = await fn(...ARGS)
      try {
        expect(result).toMatchObject(SOFT[name] as object)
      } catch {
        bad.push(`${name}: returned data`)
      }
      continue
    }
    const got = await outcome(() => fn(...ARGS), expected)
    if (got !== expected) bad.push(`${name}: ${got}`)
  }
  return bad
}

beforeAll(async () => {
  await testDb.setup()
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts'))) {
    const mod = await import(path.join(dir, file))
    for (const [name, value] of Object.entries(mod)) {
      if (typeof value === 'function') actions.push([`${file.slice(0, -3)}.${name}`, value as any])
    }
  }
})
afterAll(() => testDb.teardown())
beforeEach(() => jar.clear())

describe('server action authorization', () => {
  it('rejects every non-public action without a session cookie', async () => {
    expect(await failures('UNAUTHENTICATED', PUBLIC)).toEqual([])
  })

  it('rejects a forged, expired or closed session, and a deactivated user', async () => {
    const user = await makeUser({ role: 'ADMIN' })
    const probe = () => outcome(() => actions.find(([n]) => n === 'userActions.getAllUsersAction')![1]())

    jar.set('sessionId', 'forged')
    expect(await probe()).toBe('UNAUTHENTICATED')
    await loginAs(user.id, { expiresAt: new Date(Date.now() - 1000) })
    expect(await probe()).toBe('UNAUTHENTICATED')
    await loginAs(user.id, { deletedAt: new Date() })
    expect(await probe()).toBe('UNAUTHENTICATED')
    await prisma.user.update({ where: { id: user.id }, data: { deletedAt: new Date() } })
    await loginAs(user.id)
    expect(await probe()).toBe('UNAUTHENTICATED')
  })

  it('rejects a logged-in user without permissions', async () => {
    const user = await makeUser()
    await loginAs(user.id)
    expect(await failures('FORBIDDEN', [...PUBLIC, ...ANY_USER])).toEqual([])
  })
})

describe('users created from the admin panel', () => {
  it('can log in: the password is stored hashed and never returned', async () => {
    const admin = await makeUser({ role: 'ADMIN' })
    const role = await prisma.role.create({ data: { name: 'creator', deletedAt: null } })
    const permission = await prisma.permission.create({
      data: { name: 'users:create', resource: 'users', action: 'create', deletedAt: null },
    })
    await prisma.rolePermission.create({ data: { roleId: role.id, permissionId: permission.id, deletedAt: null } })
    await prisma.userRoleAssignment.create({ data: { userId: admin.id, roleId: role.id, deletedAt: null } })
    await loginAs(admin.id)

    const create = actions.find(([n]) => n === 'userActions.createUserAction')![1]
    const result = await create({ email: 'new@test.local', name: 'New', password: 'secret123', role: 'CASHIER' })

    expect(result.success).toBe(true)
    expect(result.data).not.toHaveProperty('password')
    const login = actions.find(([n]) => n === 'auth.loginAction')![1]
    expect((await login('new@test.local', 'secret123')).success).toBe(true)
  })
})

describe('privilege escalation', () => {
  async function userWith(...permissionNames: string[]) {
    const user = await makeUser({ role: 'MANAGER' })
    const role = await prisma.role.create({ data: { name: `role-${user.id}`, deletedAt: null } })
    for (const name of permissionNames) {
      const [resource, action] = name.split(':')
      const permission = await prisma.permission.upsert({
        where: { name },
        update: {},
        create: { name, resource, action, deletedAt: null },
      })
      await prisma.rolePermission.create({ data: { roleId: role.id, permissionId: permission.id, deletedAt: null } })
    }
    await prisma.userRoleAssignment.create({ data: { userId: user.id, roleId: role.id, deletedAt: null } })
    await loginAs(user.id)
    return { user, role }
  }
  const call = (name: string, ...args: any[]) => outcome(() => actions.find(([n]) => n === name)![1](...args))

  it('does not let a non-admin create or edit administrators', async () => {
    await userWith('users:create', 'users:update', 'users:delete')
    const admin = await makeUser({ role: 'ADMIN' })
    const data = { email: 'x@test.local', name: 'X', password: 'secret123', role: 'ADMIN' }
    expect(await call('userActions.createUserAction', data)).toBe('FORBIDDEN')
    expect(await call('userActions.updateUserAction', admin.id, { password: 'taken-over' })).toBe('FORBIDDEN')
    expect(await call('userActions.softDeleteUserAction', admin.id)).toBe('FORBIDDEN')
  })

  it('does not let a user grant a permission they do not have', async () => {
    const { role } = await userWith('roles:create', 'roles:update')
    const other = await prisma.permission.create({
      data: { name: 'settings:manage', resource: 'settings', action: 'manage', deletedAt: null },
    })
    expect(await call('roleActions.updateRoleAction', 'ignored', role.id, { permissionsToAdd: [other.id] })).toBe('FORBIDDEN')
    expect(await call('roleActions.createRoleAction', 'ignored', { name: 'sneaky', permissionsToAdd: [other.id] })).toBe('FORBIDDEN')
  })
})

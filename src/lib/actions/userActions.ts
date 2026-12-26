"use server"

import { assertCanManageUser } from '@/lib/services/privilege.service'
import { hashPassword } from '@/lib/utils/auth'
import type { UserResponse } from '@/lib/controllers/user.controller'
import { can, forbidden, requireAccess } from '@/lib/utils/guard'
import { userController } from '@/lib/controllers/user.controller'
import type { SeatOptions } from '@/lib/services/entitlements.service'
import { CreateUserData, UpdateUserData, UserFilters, UserPageParams, UserSelectFields } from '@/lib/datasources/user.datasource'

// CREATE
export async function createUserAction(data: CreateUserData, seat?: SeatOptions) {
  const actor = await requireAccess('users:create')
  await assertCanManageUser(actor, undefined, data.role)
  const password = data.password ? await hashPassword(data.password) : data.password
  return withoutPassword(await userController.create({ ...data, password }, seat))
}

// READ ALL
export async function getAllUsersAction(filters: UserFilters = {}) {
  await requireAccess('users:read')
  const users = await userController.getAll(filters)
  // Never send password hashes to the browser
  return users.map(({ password: _password, ...safe }) => safe)
}

// READ PAGE (admin list)
/**
 * Paginated users for the admin list. The session is resolved on the server from the cookie;
 * requires `users:read` or `users:manage`.
 */
export async function getUsersPageAction(params: UserPageParams = {}) {
  await requireAccess('users:read')
  return await userController.getPage({
    page: params.page,
    pageSize: params.pageSize,
    search: params.search,
    status: params.status === 'inactive' ? 'inactive' : 'active',
  })
}

// READ BY ID
export async function getUserByIdAction(id: string, select?: UserSelectFields) {
  const actor = await requireAccess()
  if (id !== actor.id && !can(actor.permissions, 'users:read')) throw forbidden()
  const result = await userController.getById(id, select)
  return withoutPassword(result)
}

// UPDATE
export async function updateUserAction(id: string, data: UpdateUserData) {
  const actor = await requireAccess('users:update')
  await assertCanManageUser(actor, id, data.role)
  const password = data.password ? await hashPassword(data.password) : undefined
  const user = await userController.update(id, { ...data, password })
  if (!user) return user
  const { password: _password, ...safe } = user
  return safe
}

// SOFT DELETE
export async function softDeleteUserAction(id: string) {
  await assertCanManageUser(await requireAccess('users:delete'), id)
  return withoutPassword(await userController.softDelete(id))
}

// RESTORE
export async function restoreUserAction(id: string, seat?: SeatOptions) {
  await assertCanManageUser(await requireAccess('users:update'), id)
  return withoutPassword(await userController.restore(id, seat))
}

/** Password hashes never leave the server. */
function withoutPassword({ data, ...response }: UserResponse) {
  const strip = ({ password: _password, ...safe }: { password?: string }) => safe
  return { ...response, data: Array.isArray(data) ? data.map(strip) : data && strip(data) }
}

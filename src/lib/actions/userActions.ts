"use server"

import { userController } from '@/lib/controllers/user.controller'
import { CreateUserData, UpdateUserData, UserFilters, UserPageParams, UserSelectFields } from '@/lib/datasources/user.datasource'
import { accessFor, getServerPermissions } from '@/lib/utils/server-auth'

// CREATE
export async function createUserAction(data: CreateUserData) {
  return await userController.create(data)
}

// READ ALL
export async function getAllUsersAction(filters: UserFilters = {}) {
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
  const permissions = await getServerPermissions()
  if (!accessFor(permissions, 'users').read) {
    throw new Error('No tienes permisos para ver los usuarios.')
  }
  return await userController.getPage({
    page: params.page,
    pageSize: params.pageSize,
    search: params.search,
    status: params.status === 'inactive' ? 'inactive' : 'active',
  })
}

// READ BY ID
export async function getUserByIdAction(id: string, select?: UserSelectFields) {
  return await userController.getById(id, select)
}

// UPDATE
export async function updateUserAction(id: string, data: UpdateUserData) {
  return await userController.update(id, data)
}

// SOFT DELETE
export async function softDeleteUserAction(id: string) {
  return await userController.softDelete(id)
}

// RESTORE
export async function restoreUserAction(id: string) {
  return await userController.restore(id)
}

// INCREMENT LOGIN ATTEMPTS
export async function incrementLoginAttemptsAction(id: string, lockTime?: number) {
  return await userController.incrementLoginAttempts(id, lockTime)
}

// RESET LOGIN ATTEMPTS
export async function resetLoginAttemptsAction(id: string) {
  return await userController.resetLoginAttempts(id)
}

// UPDATE LOGIN ATTEMPTS
export async function updateLoginAttemptsAction(id: string, attempts: number, lockTime?: number) {
  return await userController.updateLoginAttempts(id, attempts, lockTime)
}

// UPDATE SUCCESSFUL LOGIN
export async function updateSuccessfulLoginAction(id: string) {
  return await userController.updateSuccessfulLogin(id)
}

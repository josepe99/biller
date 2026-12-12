"use server"

import { RoleController } from '../controllers/role.controller';
import { AuthController } from '../controllers/auth.controller';
import type { RolePageParams } from '../datasources/role.datasource';
import { getServerSessionId } from '../utils/server-auth';

const roleController = new RoleController();
const authController = new AuthController();

// Obtener todos los roles (puedes pasar true si quieres incluir permisos)
export async function getAllRolesAction(sessionId: string, withPermissions: boolean = false) {
  const perms = await authController.getPermissionsBySessionId(sessionId);
  // Role listing is also needed by the user form to assign roles.
  const allowed = [
    'roles:get', 'roles:read', 'roles:manage',
    'users:create', 'users:update', 'users:manage',
  ];
  if (!allowed.some((p) => perms.includes(p))) {
    throw new Error('Unauthorized');
  }
  return roleController.getAll(withPermissions);
}

/**
 * One page of the admin roles list (optionally filtered by search).
 * The session is resolved on the server from the cookie, never taken from the client.
 */
export async function getRolesPageAction(params: RolePageParams = {}) {
  const sessionId = await getServerSessionId();
  if (!sessionId) throw new Error('Unauthorized');
  const perms = await authController.getPermissionsBySessionId(sessionId);
  if (!['roles:read', 'roles:get', 'roles:manage'].some((p) => perms.includes(p))) {
    throw new Error('Unauthorized');
  }
  return roleController.getPage({ page: params.page, pageSize: params.pageSize, search: params.search });
}

// Crear un rol (ahora usa permissionsToAdd)
export async function createRoleAction(
  sessionId: string,
  data: { name: string; description?: string; permissionsToAdd?: string[] }
) {
  const perms = await authController.getPermissionsBySessionId(sessionId);
  if (!perms.includes('roles:create') && !perms.includes('roles:manage')) {
    throw new Error('Unauthorized');
  }
  return roleController.create(data);
}

// Actualizar un rol (ahora usa permissionsToAdd y permissionsToRemove)
export async function updateRoleAction(
  sessionId: string,
  id: string,
  data: { name?: string; description?: string; permissionsToAdd?: string[]; permissionsToRemove?: string[] }
) {
  const perms = await authController.getPermissionsBySessionId(sessionId);
  if (!perms.includes('roles:update') && !perms.includes('roles:manage')) {
    throw new Error('Unauthorized');
  }
  return roleController.update(id, data);
}

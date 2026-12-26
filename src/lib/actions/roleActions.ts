"use server"

import { assertCanGrant } from '@/lib/services/privilege.service'
import { forbidden, requireAccess } from '@/lib/utils/guard'
import { requireFeature } from '@/lib/services/entitlements.service'
import { RoleController } from '../controllers/role.controller';
import type { RolePageParams } from '../datasources/role.datasource';

const roleController = new RoleController();

// Obtener todos los roles (puedes pasar true si quieres incluir permisos)
export async function getAllRolesAction(sessionId: string, withPermissions: boolean = false) {
  const perms = (await requireAccess()).permissions;
  // Role listing is also needed by the user form to assign roles.
  const allowed = [
    'roles:get', 'roles:read', 'roles:manage',
    'users:create', 'users:update', 'users:manage',
  ];
  if (!allowed.some((p) => perms.includes(p))) {
    throw forbidden();
  }
  return roleController.getAll(withPermissions);
}

/**
 * One page of the admin roles list (optionally filtered by search).
 * The session is resolved on the server from the cookie, never taken from the client.
 */
export async function getRolesPageAction(params: RolePageParams = {}) {
  const perms = (await requireAccess()).permissions;
  if (!['roles:read', 'roles:get', 'roles:manage'].some((p) => perms.includes(p))) {
    throw forbidden();
  }
  return roleController.getPage({ page: params.page, pageSize: params.pageSize, search: params.search });
}

// Crear un rol (ahora usa permissionsToAdd)
export async function createRoleAction(
  sessionId: string,
  data: { name: string; description?: string; permissionsToAdd?: string[] }
) {
  const actor = await requireAccess();
  const perms = actor.permissions;
  if (!perms.includes('roles:create') && !perms.includes('roles:manage')) {
    throw forbidden();
  }
  await requireFeature('customRoles');
  await assertCanGrant(actor, data.permissionsToAdd);
  return roleController.create(data);
}

// Actualizar un rol (ahora usa permissionsToAdd y permissionsToRemove)
export async function updateRoleAction(
  sessionId: string,
  id: string,
  data: { name?: string; description?: string; permissionsToAdd?: string[]; permissionsToRemove?: string[] }
) {
  const actor = await requireAccess();
  const perms = actor.permissions;
  if (!perms.includes('roles:update') && !perms.includes('roles:manage')) {
    throw forbidden();
  }
  await requireFeature('customRoles');
  await assertCanGrant(actor, data.permissionsToAdd);
  return roleController.update(id, data);
}

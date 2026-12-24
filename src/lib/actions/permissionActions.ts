"use server"

import { can, forbidden, requireAccess } from '@/lib/utils/guard'
import { PermissionController } from "@/lib/controllers/permission.controller";

const permissionController = new PermissionController();

export async function getPermissionsByUserId(userId: string): Promise<string[]> {
  const actor = await requireAccess()
  if (userId !== actor.id && !can(actor.permissions, 'users:read')) throw forbidden()
  return await permissionController.getPermissionsByUserId(userId);
}

export async function getAllPermissions(sessionId: string): Promise<{ id: string; name: string; description: string | null }[]> {
  // Listing permissions is only needed to create or edit roles.
  await requireAccess('roles:create', 'roles:update')
  return await permissionController.getAllPermissions();
}

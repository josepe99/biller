"use server"

import { PermissionController } from "@/lib/controllers/permission.controller";
import { AuthController } from "@/lib/controllers/auth.controller";

const permissionController = new PermissionController();
const authController = new AuthController();

export async function getPermissionsByUserId(userId: string): Promise<string[]> {
  return await permissionController.getPermissionsByUserId(userId);
}

export async function getAllPermissions(sessionId: string): Promise<{ id: string; name: string; description: string | null }[]> {
  const perms = await authController.getPermissionsBySessionId(sessionId);
  // Listing permissions is only needed to create or edit roles.
  if (!['roles:create', 'roles:update', 'roles:manage'].some((p) => perms.includes(p))) {
    throw new Error('Unauthorized');
  }
  return await permissionController.getAllPermissions();
}

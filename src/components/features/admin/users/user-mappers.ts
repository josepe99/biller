import type { RoleOption, UserListItem } from "./types";

/** Server users → list rows (dates revived; anything missing becomes empty/undefined). */
export function mapUsersResponse(response: unknown): UserListItem[] {
  if (!Array.isArray(response)) {
    return [];
  }

  return response.map((user: any) => ({
    id: String(user.id ?? ""),
    name: String(user.name ?? ""),
    email: String(user.email ?? ""),
    role: user.role ?? "",
    loginAttempts: user.loginAttempts ?? undefined,
    lockedUntil:
      user.lockedUntil === null || user.lockedUntil === undefined
        ? undefined
        : new Date(user.lockedUntil),
    lastLoginAt:
      user.lastLoginAt === null || user.lastLoginAt === undefined
        ? undefined
        : new Date(user.lastLoginAt),
    createdAt:
      user.createdAt === null || user.createdAt === undefined
        ? undefined
        : new Date(user.createdAt),
    updatedAt:
      user.updatedAt === null || user.updatedAt === undefined
        ? undefined
        : new Date(user.updatedAt),
    deletedAt:
      user.deletedAt === null || user.deletedAt === undefined
        ? undefined
        : new Date(user.deletedAt),
  }));
}

/** Server roles → select options (rows without id or name are dropped). */
export function mapRolesResponse(response: unknown): RoleOption[] {
  if (!Array.isArray(response)) {
    return [];
  }

  return response
    .filter((role: any) => role?.id && role?.name)
    .map((role: any) => ({
      id: String(role.id),
      name: String(role.name),
    }));
}

/** The roles every new company starts with, as permission filters over the global catalog. */

type PermissionInfo = { name: string; resource: string; action: string }

const has = (permission: PermissionInfo, resource: string, ...actions: string[]) =>
  permission.resource === resource && actions.includes(permission.action)

export const DEFAULT_ROLES = [
  {
    name: 'Admin',
    description: 'Full system administrator with complete access',
    allows: (_: PermissionInfo) => true,
  },
  {
    name: 'Manager',
    description: 'Store manager with access to daily operations and reports',
    allows: (p: PermissionInfo) =>
      !['system:', 'users:delete', 'users:manage', 'roles:delete', 'roles:manage', 'permissions:manage']
        .some((denied) => p.name.includes(denied)),
  },
  {
    name: 'Cashier',
    description: 'Point of sale operator with limited access',
    allows: (p: PermissionInfo) =>
      has(p, 'sales', 'create', 'read') ||
      has(p, 'products', 'read') ||
      has(p, 'categories', 'read') ||
      has(p, 'cashRegister', 'create', 'read') ||
      has(p, 'checkout', 'create', 'read') ||
      has(p, 'creditNotes', 'create', 'read', 'update') ||
      has(p, 'reports', 'read'),
  },
] as const

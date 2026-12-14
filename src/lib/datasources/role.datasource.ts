// Role Datasource - CRUD (except delete), with permissions management
import { Prisma } from '@prisma/client';
import { deleteManyWithTombstones } from '@/lib/sync/tombstones';
import { prisma } from '../prisma';
import { buildPage, normalizePagination, type PaginationParams } from '@/lib/utils/pagination';

export interface RolePageParams extends PaginationParams {
  /** Partial, case-insensitive match on name or description */
  search?: string;
}

export class RoleDatasource {
  // Get all roles (sin permisos)
  async getAll() {
    return prisma.role.findMany({
      where: { deletedAt: null },
      orderBy: { name: 'asc' },
    });
  }

  // One page of active roles with their active permissions, filtered by search
  async getPage(params: RolePageParams = {}) {
    const { page, pageSize, skip, take } = normalizePagination(params);
    const search = params.search?.trim();
    const where: Prisma.RoleWhereInput = {
      deletedAt: null,
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { description: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [roles, totalCount] = await Promise.all([
      prisma.role.findMany({
        where,
        include: { rolePermissions: { where: { deletedAt: null }, include: { permission: true } } },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip,
        take,
      }),
      prisma.role.count({ where }),
    ]);
    const items = roles.map(({ rolePermissions, ...role }) => ({
      ...role,
      permissions: rolePermissions.map((rp) => rp.permission),
    }));
    return buildPage(items, totalCount, page, pageSize);
  }

  // Get a single role by id (sin permisos)
  async getById(id: string) {
    return prisma.role.findUnique({
      where: { id },
    });
  }

  // Obtener permisos de un rol
  async getPermissions(roleId: string) {
    const rolePermissions = await prisma.rolePermission.findMany({
      where: { roleId, deletedAt: null },
      include: { permission: true },
    });
    return rolePermissions.map((rp) => rp.permission);
  }

  // Crear un nuevo rol
  async create(data: { name: string; description?: string }) {
    return prisma.role.create({ data });
  }

  // Actualizar un rol (nombre y/o descripción)
  async update(id: string, data: { name?: string; description?: string }) {
    return prisma.role.update({
      where: { id },
      data,
    });
  }

  // Reemplazar permisos de un rol: agregar y eliminar específicos
  async setPermissions(roleId: string, permissionsToAdd: string[], permissionsToRemove: string[]) {
    const now = new Date();
    // Soft delete de los permisos a eliminar
    if (permissionsToRemove && permissionsToRemove.length > 0) {
      // Real delete (not soft): record a tombstone so local servers drop the permission too
      await deleteManyWithTombstones('rolePermission', {
        roleId,
        permissionId: { in: permissionsToRemove },
        deletedAt: null,
      });
    }
    // Agregar los nuevos permisos (solo si no existen y no están activos)
    if (permissionsToAdd && permissionsToAdd.length > 0) {
      for (const permissionId of permissionsToAdd) {
        const existing = await prisma.rolePermission.findFirst({
          where: { roleId, permissionId, deletedAt: null },
        });
        if (!existing) {
          await prisma.rolePermission.create({
            data: {
              roleId,
              permissionId,
              grantedAt: now,
              createdAt: now,
              updatedAt: now,
              deletedAt: null,
            },
          });
        }
      }
    }
    // Retornar los permisos actuales
    return this.getPermissions(roleId);
  }

  // No delete method (roles cannot be deleted)
}

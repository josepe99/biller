"use server"

import { forbidden, requireAccess } from '@/lib/utils/guard'
import { categoryController } from '@/lib/controllers/category.controller';
import {
  CreateCategoryData,
  UpdateCategoryData,
  CategoryFilters,
  CategoryPageParams
} from '@/lib/datasources/category.datasource';
import { getServerPermissions } from '@/lib/utils/server-auth';
import { buildPage, normalizePagination } from '@/lib/utils/pagination';

export async function getCategoriesAction(sessionId: string, filters: CategoryFilters = {}) {
  const perms = (await requireAccess()).permissions;
  if (!perms.includes('categories:read') && !perms.includes('categories:manage')) {
    throw forbidden();
  }
  try {
    return await categoryController.getAll(filters);
  } catch (error) {
    return [];
  }
}

/**
 * Paginated categories (`?search=`, `?status=active|deleted`). The user is resolved from the
 * session cookie on the server; an unauthorized caller gets an empty page.
 */
export async function getCategoriesPageAction(params: CategoryPageParams = {}) {
  const perms = await getServerPermissions();
  if (!perms.includes('categories:read') && !perms.includes('categories:manage')) {
    const { page, pageSize } = normalizePagination(params);
    return buildPage([], 0, page, pageSize);
  }
  return await categoryController.getPage(params);
}

export async function getCategoryByIdAction(sessionId: string, id: string) {
  const perms = (await requireAccess()).permissions;
  if (!perms.includes('categories:read') && !perms.includes('categories:manage')) {
    throw forbidden();
  }
  try {
    return await categoryController.getById(id);
  } catch (error) {
    return null;
  }
}

export async function createCategoryAction(sessionId: string, data: CreateCategoryData) {
  const perms = (await requireAccess()).permissions;
  if (!perms.includes('categories:create') && !perms.includes('categories:manage')) {
    throw forbidden();
  }
  try {
    return await categoryController.create(data);
  } catch (error) {
    return { success: false, error: 'Failed to create category' };
  }
}

export async function updateCategoryAction(sessionId: string, id: string, data: UpdateCategoryData) {
  const perms = (await requireAccess()).permissions;
  if (!perms.includes('categories:update') && !perms.includes('categories:manage')) {
    throw forbidden();
  }
  try {
    return await categoryController.update(id, data);
  } catch (error) {
    return null;
  }
}

export async function deleteCategoryAction(sessionId: string, id: string) {
  const perms = (await requireAccess()).permissions;
  if (!perms.includes('categories:delete') && !perms.includes('categories:manage')) {
    throw forbidden();
  }
  try {
    return await categoryController.delete(id);
  } catch (error) {
    return { success: false, error: 'Failed to delete category' };
  }
}

export async function restoreCategoryAction(sessionId: string, id: string) {
  const perms = (await requireAccess()).permissions;
  if (!perms.includes('categories:update') && !perms.includes('categories:manage')) {
    throw forbidden();
  }
  try {
    return await categoryController.restore(id);
  } catch (error) {
    return { success: false, error: 'Failed to restore category' };
  }
}

export async function getCategoriesWithProductCountAction(sessionId: string) {
  const perms = (await requireAccess()).permissions;
  if (!perms.includes('categories:read') && !perms.includes('categories:manage')) {
    throw forbidden();
  }
  try {
    return await categoryController.getCategoriesWithProductCount();
  } catch (error) {
    return { success: false, error: 'Failed to fetch categories with product count' };
  }
}

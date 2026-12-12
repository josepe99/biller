import { Category, Prisma } from '@prisma/client';
import { BaseDatasource } from './base.datasource';
import { buildPage, normalizePagination, type Paginated, type PaginationParams } from '@/lib/utils/pagination';

export interface CreateCategoryData {
  name: string;
  color?: string;
}

export interface UpdateCategoryData {
  name?: string;
  color?: string;
}

export interface CategoryFilters {
  includeDeleted?: boolean;
  search?: string;
}

export interface CategoryPageParams extends PaginationParams {
  /** Partial, case-insensitive match on the name */
  search?: string;
  /** `active` (default) = not soft-deleted, `deleted` = soft-deleted */
  status?: 'active' | 'deleted';
}

export class CategoryDatasource extends BaseDatasource<'category'> {
  constructor() {
    super('category');
  }


  async getAll(filters: CategoryFilters = {}): Promise<Category[]> {
    const { includeDeleted = false, search } = filters;
    const where: Prisma.CategoryWhereInput = {};
    if (search) {
      where.name = {
        contains: search,
        mode: 'insensitive',
      };
    }
    if (!includeDeleted) {
      where.deletedAt = null;
    }
    return await this.model.findMany({
      where,
      orderBy: { name: 'asc' },
    });
  }

  async getPage(params: CategoryPageParams = {}): Promise<Paginated<Category>> {
    const { page, pageSize, skip, take } = normalizePagination(params);
    const search = params.search?.trim();
    const where: Prisma.CategoryWhereInput = {
      deletedAt: params.status === 'deleted' ? { not: null } : null,
      ...(search ? { name: { contains: search, mode: 'insensitive' } } : {}),
    };
    const [items, totalCount] = await Promise.all([
      this.model.findMany({ where, orderBy: [{ name: 'asc' }, { id: 'asc' }], skip, take }),
      this.model.count({ where }),
    ]);
    return buildPage(items as Category[], totalCount as number, page, pageSize);
  }

  async existsByName(name: string, excludeId?: string): Promise<boolean> {
    const where: Prisma.CategoryWhereInput = {
      name: {
        equals: name,
        mode: 'insensitive',
      },
      deletedAt: null,
    };
    if (excludeId) {
      where.id = { not: excludeId };
    }
    const category = await this.model.findFirst({ where });
    return !!category;
  }

  async restore(id: string): Promise<Category> {
    return await this.model.update({
      where: { id },
      data: { deletedAt: null },
    });
  }

  async getCategoriesWithProductCount(): Promise<Array<Category & { productCount: number }>> {
    const categories = await this.model.findMany({
      include: {
        _count: {
          select: {
            products: true,
          },
        },
      },
      orderBy: { name: 'asc' },
    });
    return categories.map((category: any) => ({
      ...category,
      productCount: category._count.products,
    }));
  }
}

export const categoryDatasource = new CategoryDatasource();

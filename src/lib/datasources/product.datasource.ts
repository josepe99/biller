import type { Prisma } from '@prisma/client';
import { deleteWithTombstone } from '../sync/tombstones';
import { prisma } from '../prisma';
import { inTransaction, moveStock } from '../stock/ledger';
import { buildPage, normalizePagination, type PaginationParams } from '../utils/pagination';

export class ProductDatasource {
    /**
     * Busca productos por coincidencia parcial en nombre o código de barras
     * @param query texto a buscar
     * @returns productos que coincidan
     */
    async searchProducts(query: string) {
      const products = await prisma.product.findMany({
        where: {
          OR: [
            { name: { contains: query, mode: 'insensitive' } },
            { barcode: { contains: query, mode: 'insensitive' } },
          ],
        },
        include: { category: true },
      });
      return products.map(product => ({
        id: product.id,
        barcode: product.barcode || '',
        name: product.name,
        price: product.price,
        stock: product.stock,
        category: product.category?.name || 'Sin categoría',
        iva: (product as any).iva || 10,
        discount: (product as any).discount || 0,
        unity: (product as any).unity || 'UN',
      }));
    }
  /** Exact barcode match (used by scanners). Returns null when not found. */
  async getProductByBarcode(barcode: string) {
    const product = await prisma.product.findFirst({
      // Products created from the app have no `deletedAt` field at all, and `deletedAt: null` does not match those
      where: { barcode, OR: [{ deletedAt: null }, { deletedAt: { isSet: false } }] },
      include: { category: true },
    });
    if (!product) return null;
    return {
      id: product.id,
      barcode: product.barcode || '',
      name: product.name,
      price: product.price,
      stock: product.stock,
      category: product.category?.name || 'Sin categoría',
      iva: (product as any).iva || 10,
      discount: (product as any).discount || 0,
      unity: (product as any).unity || 'UN',
    };
  }

  async getAllProducts(limit?: number) {
    const products = await prisma.product.findMany({
      omit: { cost: false },
      include: {
        category: true,
      },
      ...(limit ? { take: limit } : {}),
    });

    // Transform the data to match the frontend Product type
    return products.map(product => ({
      id: product.id,
      barcode: product.barcode || '',
      name: product.name,
      price: product.price,
      cost: product.cost,
      stock: product.stock,
      category: product.category?.name || 'Sin categoría',
      iva: (product as any).iva || 10,
      discount: (product as any).discount || 0,
      unity: (product as any).unity || 'UN',
    }));
  }

  /**
   * One page of products for the inventory screen. Filters run in the database so the
   * pager reflects the filtered total: `search` (name / barcode), `category` (name,
   * "Sin categoría" = no category) and `stock` ('low' = stock <= threshold, 'ok' = above it).
   */
  async getProductsPage(
    params: PaginationParams & {
      search?: string;
      category?: string;
      stock?: 'low' | 'ok';
      lowStockThreshold?: number;
    } = {},
  ) {
    const { page, pageSize, skip, take } = normalizePagination(params);
    const threshold = params.lowStockThreshold ?? 5;
    const search = params.search?.trim();

    const and: Prisma.ProductWhereInput[] = [];
    if (search) {
      and.push({
        OR: [
          { name: { contains: search, mode: 'insensitive' } },
          { barcode: { contains: search, mode: 'insensitive' } },
        ],
      });
    }
    if (params.category) {
      and.push(
        params.category === 'Sin categoría'
          ? { categoryId: null }
          : { category: { is: { name: params.category } } },
      );
    }
    if (params.stock === 'low') and.push({ stock: { lte: threshold } });
    if (params.stock === 'ok') and.push({ stock: { gt: threshold } });
    const where: Prisma.ProductWhereInput = and.length ? { AND: and } : {};

    const [products, totalCount] = await Promise.all([
      prisma.product.findMany({
        where,
        omit: { cost: false },
        include: { category: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip,
        take,
      }),
      prisma.product.count({ where }),
    ]);

    const items = products.map(product => ({
      id: product.id,
      barcode: product.barcode || '',
      name: product.name,
      price: product.price,
      cost: product.cost,
      stock: product.stock,
      category: product.category?.name || 'Sin categoría',
      iva: (product as any).iva || 10,
      discount: (product as any).discount || 0,
      unity: (product as any).unity || 'UN',
    }));
    return buildPage(items, totalCount, page, pageSize);
  }

  async getProductById(id: string) {
    const product = await prisma.product.findUnique({ 
      where: { id },
      omit: { cost: false },
      include: {
        category: true
      }
    });
    
    if (!product) return null;
    
    // Transform the data to match the frontend Product type
    return {
      id: product.id,
      barcode: product.barcode || '',
      name: product.name,
      price: product.price,
      cost: product.cost,
      stock: product.stock,
      category: product.category?.name || 'Sin categoría',
      iva: (product as any).iva || 10,
  unity: (product as any).unity || 'UN',
    };
  }

  async createProduct(data: any, userId?: string) {
    const product = await inTransaction(async (tx) => {
      const created = await tx.product.create({ data, omit: { cost: false }, include: { category: true } });
      await moveStock(tx, { productId: created.id, quantity: created.stock, type: 'INITIAL', userId });
      return created;
    });
    
    // Transform the data to match the frontend Product type
    return {
      id: product.id,
      barcode: product.barcode || '',
      name: product.name,
      price: product.price,
      cost: product.cost,
      stock: product.stock,
      category: product.category?.name || 'Sin categoría',
      iva: (product as any).iva || 10,
  unity: (product as any).unity || 'UN',
    };
  }

  async updateProduct(id: string, data: any, userId?: string) {
    const product = await inTransaction(async (tx) => {
      const before = await tx.product.findUniqueOrThrow({ where: { id }, select: { stock: true } });
      const updated = await tx.product.update({ where: { id }, data, omit: { cost: false }, include: { category: true } });
      await moveStock(tx, { productId: id, quantity: updated.stock - before.stock, type: 'ADJUSTMENT', userId });
      return updated;
    });
    
    // Transform the data to match the frontend Product type
    return {
      id: product.id,
      barcode: product.barcode || '',
      name: product.name,
      price: product.price,
      cost: product.cost,
      stock: product.stock,
      category: product.category?.name || 'Sin categoría',
      iva: (product as any).iva || 10,
      discount: (product as any).discount,
  unity: (product as any).unity || 'UN',
    };
  }

  async deleteProduct(id: string) {
    return deleteWithTombstone('product', id);
  }

  async lowStockCount(threshold: number = 5) {
    const count = await prisma.product.count({
      where: {
        stock: {
          lte: threshold
        }
      }
    });
    
    return count;
  }
}

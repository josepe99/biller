import { prisma } from '../prisma';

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
      where: { barcode, deletedAt: null },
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
      stock: product.stock,
      category: product.category?.name || 'Sin categoría',
      iva: (product as any).iva || 10,
      discount: (product as any).discount || 0,
      unity: (product as any).unity || 'UN',
    }));
  }

  async getProductById(id: string) {
    const product = await prisma.product.findUnique({ 
      where: { id },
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
      stock: product.stock,
      category: product.category?.name || 'Sin categoría',
      iva: (product as any).iva || 10,
  unity: (product as any).unity || 'UN',
    };
  }

  async createProduct(data: any) {
    const product = await prisma.product.create({ 
      data,
      include: {
        category: true
      }
    });
    
    // Transform the data to match the frontend Product type
    return {
      id: product.id,
      barcode: product.barcode || '',
      name: product.name,
      price: product.price,
      stock: product.stock,
      category: product.category?.name || 'Sin categoría',
      iva: (product as any).iva || 10,
  unity: (product as any).unity || 'UN',
    };
  }

  async updateProduct(id: string, data: any) {
    const product = await prisma.product.update({ 
      where: { id }, 
      data,
      include: {
        category: true
      }
    });
    
    // Transform the data to match the frontend Product type
    return {
      id: product.id,
      barcode: product.barcode || '',
      name: product.name,
      price: product.price,
      stock: product.stock,
      category: product.category?.name || 'Sin categoría',
      iva: (product as any).iva || 10,
      discount: (product as any).discount,
  unity: (product as any).unity || 'UN',
    };
  }

  async deleteProduct(id: string) {
    return prisma.product.delete({ where: { id } });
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

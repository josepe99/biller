"use server"

import { requireAccess } from '@/lib/utils/guard'
import { ProductController } from '@/lib/controllers/product.controller';

const productController = new ProductController();

export async function getProductsAction(limit?: number) {
  await requireAccess('products:read', 'sales:create')
  try {
    return productController.getAllProducts(limit);
  } catch (error) {
    return [];
  }
}

export type ProductsPageParams = {
  page?: number;
  pageSize?: number;
  search?: string;
  /** Category name; "Sin categoría" for products without one */
  category?: string;
  stock?: 'low' | 'ok';
};

/** Paginated + filtered products: `{ items, totalCount, page, pageSize, totalPages }`. */
export async function getProductsPageAction(params: ProductsPageParams = {}) {
  await requireAccess('products:read', 'sales:create')
  return await productController.getProductsPage(params);
}

export async function getProductByIdAction(id: string) {
  await requireAccess('products:read', 'sales:create')
  try {
    return productController.getProductById(id);
  } catch (error) {
    return null;
  }
}

export async function addProductAction(data: any) {
  const actor = await requireAccess('products:create')
  try {
    const product = await productController.createProduct(data, actor.id);
    return product;
  } catch (error) {
    console.error('Error creating product:', error);
    return null;
  }
}

export async function editProductAction(id: string, data: any) {
  const actor = await requireAccess('products:update')
  try {
    const product = await productController.updateProduct(id, data, actor.id);
    return product;
  } catch (error) {
    console.error('Error updating product:', error);
    return null;
  }
}

export async function removeProductAction(id: string) {
  await requireAccess('products:delete')
  try {
    await productController.deleteProduct(id);
    return { success: true };
  } catch (error) {
    console.error('Error deleting product:', error);
    return { success: false, error: 'Failed to delete product' };
  }
}

export async function getLowStockCountAction(threshold?: number) {
  await requireAccess()
  try {
    const count = await productController.lowStockCount(threshold);
    return count;
  } catch (error) {
    console.error('Error getting low stock count:', error);
    return 0;
  }
}

/** Exact barcode lookup. Intentionally open to any authenticated user (no permission check). */
export async function getProductByBarcodeAction(barcode: string) {
  await requireAccess()
  try {
    const code = barcode.trim();
    if (!code) return null;
    return await productController.getProductByBarcode(code);
  } catch (error) {
    console.error('Error getting product by barcode:', error);
    return null;
  }
}

export async function searchProductsAction(query: string) {
  await requireAccess('products:read', 'sales:create')
  try {
    return await productController.searchProducts(query);
  } catch (error) {
    console.error('Error searching products:', error);
    return [];
  }
}
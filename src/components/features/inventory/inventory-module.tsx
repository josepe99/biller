'use client'

import {
  addProductAction,
  editProductAction,
  getProductByBarcodeAction,
  getProductsPageAction,
  removeProductAction
} from '@/lib/actions/productActions'
import { TablePagination } from '@/components/ui/table-pagination'
import { DEFAULT_PAGE_SIZE, type Paginated } from '@/lib/utils/pagination'
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle
} from '@/components/ui/card'
import {
  ProductFilters,
  ProductForm,
  ProductTable,
  DeleteConfirmDialog
} from './index'
import { getCategoriesAction } from '@/lib/actions/categories'
import { useAuth } from '@/components/auth/auth-provider'
import { PageHeader } from '@/components/layout/page-header'
import { useState, useEffect, useRef } from 'react'
import { Category } from '@prisma/client'
import { toast } from '@/hooks/use-toast'
import { Product } from '@/lib/types'

interface InventoryModuleProps {
  /** Page loaded by the server for the current URL filters / ?page= / ?pageSize= */
  initialPage: Paginated<Product>
  /** Filters read from the URL by the server (search / category name / 'Bajo' | 'Suficiente' | 'Todos') */
  initialFilters?: { search: string; category: string; stock: string }
  canCreate: boolean
  canRead: boolean
  canUpdate: boolean
  canDelete: boolean
}

export default function InventoryModule({
  initialPage,
  initialFilters,
  canCreate,
  canRead,
  canUpdate,
  canDelete
}: InventoryModuleProps) {
  const { sessionId } = useAuth()
  const [products, setProducts] = useState<Product[]>(initialPage.items)
  const [totalCount, setTotalCount] = useState(initialPage.totalCount)
  const [page, setPage] = useState(initialPage.page)
  const [pageSize, setPageSize] = useState(initialPage.pageSize || DEFAULT_PAGE_SIZE)
  const [loading, setLoading] = useState(false)
  // Bumped after create / edit / delete to reload the current page
  const [reloadToken, setReloadToken] = useState(0)
  // Filters live in the URL (?search=&category=&stock=low|ok) so a filtered view can be shared/bookmarked.
  // The server reads them from the request and passes them in, so the first HTML is already filtered.
  const [searchTerm, setSearchTerm] = useState(initialFilters?.search ?? '')
  const [filterCategory, setFilterCategory] = useState(initialFilters?.category ?? 'Todas')
  const [filterStock, setFilterStock] = useState(initialFilters?.stock ?? 'Todos')
  const [isProductModalOpen, setIsProductModalOpen] = useState(false)
  const [editingProduct, setEditingProduct] = useState<Product | null>(null)
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false)
  const [productToDelete, setProductToDelete] = useState<Product | null>(null)
  const [categoriesData, setCategoriesData] = useState<Category[]>([])

  // Search is applied after a short pause so typing doesn't fire a query per keystroke
  const [debouncedSearch, setDebouncedSearch] = useState(searchTerm)
  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 300)
    return () => clearTimeout(id)
  }, [searchTerm])

  // Load the requested page whenever a filter / page / page size changes (the first page
  // comes from the server, so the very first run is skipped).
  const skipFirstLoad = useRef(true)
  const requestId = useRef(0)
  useEffect(() => {
    if (skipFirstLoad.current) {
      skipFirstLoad.current = false
      return
    }
    if (!canRead) return
    const id = ++requestId.current
    setLoading(true)
    getProductsPageAction({
      page,
      pageSize,
      search: debouncedSearch,
      category: filterCategory !== 'Todas' ? filterCategory : undefined,
      stock: filterStock === 'Bajo' ? 'low' : filterStock === 'Suficiente' ? 'ok' : undefined
    })
      .then(result => {
        if (id !== requestId.current) return // a newer request superseded this one
        // Page no longer exists (e.g. the last row of the last page was deleted)
        if (result.items.length === 0 && result.totalCount > 0 && page > result.totalPages) {
          setPage(result.totalPages)
          return
        }
        setProducts(result.items as Product[])
        setTotalCount(result.totalCount)
      })
      .catch(error => console.error('Error loading products:', error))
      .finally(() => {
        if (id === requestId.current) setLoading(false)
      })
  }, [page, pageSize, debouncedSearch, filterCategory, filterStock, reloadToken, canRead])

  const changeSearch = (term: string) => {
    setSearchTerm(term)
    setPage(1)
  }
  const changeCategory = (category: string) => {
    setFilterCategory(category)
    setPage(1)
  }
  const changeStock = (stock: string) => {
    setFilterStock(stock)
    setPage(1)
  }

  useEffect(() => {
    const loadCategories = async () => {
      try {
        const categories = await getCategoriesAction(sessionId!)
        setCategoriesData(categories)
      } catch (error) {
        console.error('Error loading categories:', error)
      }
    }
    if (sessionId) {
      loadCategories()
    }
  }, [sessionId])

  // Category filter options come from the categories table (products are paged, so the
  // current page can't tell which categories exist). The URL's category is always kept in the list.
  const categories = Array.from(
    new Set([
      ...categoriesData.map(c => c.name),
      ...(filterCategory !== 'Todas' ? [filterCategory] : [])
    ])
  )

  // Keep the URL in sync with the filters (replace: typing doesn't pile up history entries)
  useEffect(() => {
    const url = new URL(window.location.href)
    const set = (key: string, value: string | null) =>
      value ? url.searchParams.set(key, value) : url.searchParams.delete(key)
    set('search', searchTerm.trim() || null)
    set('category', filterCategory !== 'Todas' ? filterCategory : null)
    set('stock', filterStock === 'Bajo' ? 'low' : filterStock === 'Suficiente' ? 'ok' : null)
    set('page', page > 1 ? String(page) : null)
    set('pageSize', pageSize !== DEFAULT_PAGE_SIZE ? String(pageSize) : null)
    window.history.replaceState(window.history.state, '', url)
  }, [searchTerm, filterCategory, filterStock, page, pageSize])

  // A shared link may name a category that no longer exists: fall back to "all"
  useEffect(() => {
    if (
      categoriesData.length > 0 &&
      filterCategory !== 'Todas' &&
      filterCategory !== 'Sin categoría' &&
      !categoriesData.some(c => c.name === filterCategory)
    ) {
      setFilterCategory('Todas')
    }
  }, [categoriesData, filterCategory])

  const filteredProducts = products

  const handleAddEditProduct = async (e: React.FormEvent) => {
    e.preventDefault()
    const formData = new FormData(e.target as HTMLFormElement)

    const barcodeValue = formData.get('barcode') as string
    const ivaValue = formData.get('iva') as string
    const discountValue = formData.get('discount') as string
    const costValue = formData.get('cost') as string
    const categoryName = formData.get('category') as string

    const selectedCategory = categoriesData.find(cat => cat.name === categoryName)
    const categoryId = selectedCategory?.id || null

    const productData = {
      barcode: barcodeValue,
      name: formData.get('name') as string,
      price: parseFloat(formData.get('price') as string),
      // The price field sends 0 when left empty, which means "no cost", not "free"
      cost: Number(costValue) > 0 ? Number(costValue) : null,
      stock: parseInt(formData.get('stock') as string),
      categoryId: categoryId,
      iva: parseInt(ivaValue),
      discount: discountValue ? parseFloat(discountValue) : undefined,
      unity: formData.get('unity') as string
    }

    try {
      if (editingProduct) {
        if (!canUpdate) {
          return
        }
        const updatedProduct = await editProductAction(editingProduct.id, productData)
        if (updatedProduct) {
          setProducts(prev =>
            prev.map(p => (p.id === editingProduct.id ? updatedProduct : p))
          )
          // The edit may move the product out of the current filter / page
          setReloadToken(token => token + 1)
          toast({ title: 'Producto actualizado', description: productData.name })
        } else {
          toast({ variant: 'destructive', title: 'No se pudo actualizar el producto' })
          return
        }
      } else {
        if (!canCreate) {
          return
        }
        // The list is paged, so ask the server whether the barcode is taken
        if (productData.barcode && (await getProductByBarcodeAction(productData.barcode))) {
          toast({ variant: 'warning', title: 'Código de barras duplicado', description: 'Ya existe un producto con este código de barras.' })
          return
        }
        const newProduct = await addProductAction(productData)
        if (newProduct) {
          setReloadToken(token => token + 1)
          toast({ title: 'Producto creado', description: productData.name })
        } else {
          toast({ variant: 'destructive', title: 'No se pudo crear el producto' })
          return
        }
      }
      setIsProductModalOpen(false)
      setEditingProduct(null)
    } catch (error) {
      console.error('Error saving product:', error)
      toast({ variant: 'destructive', title: 'Error al guardar el producto', description: 'Por favor, intenta de nuevo.' })
    }
  }

  const handleDeleteProduct = async () => {
    if (!productToDelete || !canDelete) {
      return
    }

    try {
      const result = await removeProductAction(productToDelete.id)
      if (result.success) {
        setReloadToken(token => token + 1)
        setIsDeleteModalOpen(false)
        setProductToDelete(null)
        toast({ title: 'Producto eliminado', description: productToDelete.name })
      } else {
        toast({ variant: 'destructive', title: 'No se pudo eliminar el producto', description: result.error || 'Error desconocido' })
      }
    } catch (error) {
      console.error('Error deleting product:', error)
      toast({ variant: 'destructive', title: 'Error al eliminar el producto', description: 'Por favor, intenta de nuevo.' })
    }
  }

  const handleEditProduct = (product: Product) => {
    if (!canUpdate) {
      return
    }
    setEditingProduct(product)
    setIsProductModalOpen(true)
  }

  const handleDeleteClick = (productId: string) => {
    if (!canDelete) {
      return
    }
    const product = products.find(p => p.id === productId)
    if (product) {
      setProductToDelete(product)
      setIsDeleteModalOpen(true)
    }
  }

  const handleAddProduct = () => {
    if (!canCreate) {
      return
    }
    setEditingProduct(null)
    setIsProductModalOpen(true)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader title="Inventario" subtitle={`${totalCount} producto${totalCount === 1 ? '' : 's'}`} />
      <ProductFilters
          searchTerm={searchTerm}
          setSearchTerm={changeSearch}
          filterCategory={filterCategory}
          setFilterCategory={changeCategory}
          filterStock={filterStock}
          setFilterStock={changeStock}
        categories={categories}
        onAddProduct={canCreate ? handleAddProduct : undefined}
        canCreate={canCreate}
      />

      {canRead ? (
        <>
          <ProductTable
            products={filteredProducts}
            onEditProduct={canUpdate ? handleEditProduct : undefined}
            onDeleteProduct={canDelete ? handleDeleteClick : undefined}
            canUpdate={canUpdate}
            canDelete={canDelete}
          />
          <TablePagination
            page={page}
            pageSize={pageSize}
            totalCount={totalCount}
            disabled={loading}
            noun="producto"
            onPageChange={setPage}
            onPageSizeChange={size => {
              setPageSize(size)
              setPage(1)
            }}
          />
        </>
      ) : (
        <div className="py-8 text-center text-muted-foreground">
          No tienes permiso para ver productos.
        </div>
      )}

      <ProductForm
        isOpen={isProductModalOpen}
        onOpenChange={setIsProductModalOpen}
        editingProduct={editingProduct}
        onSubmit={handleAddEditProduct}
      />

      <DeleteConfirmDialog
        isOpen={isDeleteModalOpen}
        onOpenChange={setIsDeleteModalOpen}
        product={productToDelete}
        onConfirm={handleDeleteProduct}
      />
    </div>
  )
}

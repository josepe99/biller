'use client'

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
// import { sampleProducts } from '@/lib/data/sample-data'
import { getProductsPageAction } from '@/lib/actions/productActions'
import { TablePagination } from '@/components/ui/table-pagination'
import { formatParaguayanCurrency } from '@/lib/utils'
import { useState, useEffect, useRef } from 'react'
import { ScanButton } from '@/components/ui/barcode-scanner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Product } from '@/lib/types'


interface ProductSearchModalProps {
  isOpen: boolean
  onClose: () => void
  onProductSelect: (product: Product) => void
  initialSearchTerm?: string
}

export default function ProductSearchModal({ 
  isOpen, 
  onClose, 
  onProductSelect, 
  initialSearchTerm = '' 
}: ProductSearchModalProps) {
  const [modalSearchTerm, setModalSearchTerm] = useState('')
  const [filteredModalProducts, setFilteredModalProducts] = useState<Product[]>([])
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const [totalCount, setTotalCount] = useState(0)
  const [loading, setLoading] = useState(false)
  const modalSearchDebounceRef = useRef<NodeJS.Timeout | null>(null)
  const latestRequest = useRef(0)

  // One page of results (empty term = first products by name), straight from the database
  const filterProductsForModal = async (term: string, nextPage = 1, nextPageSize = pageSize) => {
    const id = ++latestRequest.current
    setLoading(true)
    try {
      const result = await getProductsPageAction({
        search: term.trim(),
        page: nextPage,
        pageSize: nextPageSize
      })
      if (id !== latestRequest.current) return
      setFilteredModalProducts(result.items as Product[])
      setTotalCount(result.totalCount)
      setPage(result.page)
      setPageSize(result.pageSize)
    } finally {
      if (id === latestRequest.current) setLoading(false)
    }
  }

  // Effect to debounce modal search input
  useEffect(() => {
    if (modalSearchDebounceRef.current) {
      clearTimeout(modalSearchDebounceRef.current)
    }
    if (isOpen) { // Only debounce if modal is open
      modalSearchDebounceRef.current = setTimeout(() => {
        filterProductsForModal(modalSearchTerm)
      }, 300) // Debounce for 300ms
    }
    return () => {
      if (modalSearchDebounceRef.current) {
        clearTimeout(modalSearchDebounceRef.current)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modalSearchTerm, isOpen])

  // Set initial search term when modal opens
  useEffect(() => {
    if (isOpen) {
      setModalSearchTerm(initialSearchTerm)
      filterProductsForModal(initialSearchTerm)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialSearchTerm])

  const handleProductSelection = (product: Product) => {
    onProductSelect(product)
    setModalSearchTerm('') // Clear modal search term
  }

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-3xl lg:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Buscar y Seleccionar Producto</DialogTitle>
          <DialogDescription>
            Ingresa el nombre o código del producto para buscar.
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          <div className="flex items-center gap-2">
            <Input
              autoFocus
              placeholder="Buscar por nombre o código..."
              value={modalSearchTerm}
              onChange={(e) => setModalSearchTerm(e.target.value)}
              className="h-11 w-full text-base"
            />
            <ScanButton onScan={setModalSearchTerm} className="h-11 w-11 p-0" />
          </div>
          <div className="h-[50dvh] min-h-[16.25rem] overflow-y-auto rounded-md border">
            {filteredModalProducts.length === 0 && !loading ? (
              <p className="py-8 text-center text-muted-foreground">
                {modalSearchTerm.length > 0 ? 'No se encontraron productos.' : 'Escribe para buscar productos.'}
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="sticky top-0 bg-card">Producto</TableHead>
                    <TableHead className="sticky top-0 hidden bg-card text-center sm:table-cell">Stock</TableHead>
                    <TableHead className="sticky top-0 bg-card text-right">Precio</TableHead>
                    <TableHead className="sticky top-0 hidden bg-card text-center sm:table-cell">IVA</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredModalProducts.map((product) => (
                    <TableRow
                      key={product.id}
                      className="cursor-pointer hover:bg-gray-50 dark:hover:bg-muted"
                      onClick={() => handleProductSelection(product)}
                    >
                      <TableCell className="py-3">
                        <p className="text-base font-medium">{product.name}</p>
                        <p className="font-mono text-xs text-muted-foreground">{product.barcode}</p>
                      </TableCell>
                      <TableCell className="hidden text-center sm:table-cell">
                        <Badge variant={product.stock <= 5 ? 'destructive' : 'secondary'}>{product.stock}</Badge>
                      </TableCell>
                      <TableCell className="text-right text-base font-semibold tabular-nums">
                        {formatParaguayanCurrency(product.price)}
                      </TableCell>
                      <TableCell className="hidden text-center sm:table-cell">
                        <Badge variant="outline">IVA {product.iva}%</Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
          <TablePagination
            page={page}
            pageSize={pageSize}
            totalCount={totalCount}
            disabled={loading}
            noun="producto"
            pageSizeOptions={[10, 20, 50]}
            onPageChange={(next) => filterProductsForModal(modalSearchTerm, next, pageSize)}
            onPageSizeChange={(size) => filterProductsForModal(modalSearchTerm, 1, size)}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cerrar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

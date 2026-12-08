'use client'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ScanButton } from '@/components/ui/barcode-scanner'
import { Plus } from 'lucide-react'

interface ProductFiltersProps {
  searchTerm: string
  setSearchTerm: (term: string) => void
  filterCategory: string
  setFilterCategory: (category: string) => void
  filterStock: string
  setFilterStock: (stock: string) => void
  categories: string[]
  onAddProduct?: () => void
  canCreate?: boolean
}

export function ProductFilters({
  searchTerm,
  setSearchTerm,
  filterCategory,
  setFilterCategory,
  filterStock,
  setFilterStock,
  categories,
  onAddProduct,
  canCreate
}: ProductFiltersProps) {
  return (
    <div className="flex flex-wrap items-center gap-2 sm:gap-4 mb-4">
      <div className="flex w-full sm:w-auto sm:flex-grow sm:max-w-sm items-center gap-2">
        <Input
          placeholder="Buscar producto o escanear código..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="flex-grow"
        />
        <ScanButton onScan={setSearchTerm} />
      </div>
      <select
        value={filterCategory}
        onChange={(e) => setFilterCategory(e.target.value)}
        className="p-2 border rounded-md"
      >
        <option value="Todas">Todas las Categorías</option>
        {categories.map((cat, index) => (
          <option key={`category-${index}-${cat}`} value={cat}>
            {cat}
          </option>
        ))}
      </select>
      <select
        value={filterStock}
        onChange={(e) => setFilterStock(e.target.value)}
        className="p-2 border rounded-md"
      >
        <option value="Todos">Todo el Stock</option>
        <option value="Bajo">Stock Bajo (&lt;= 5)</option>
        <option value="Suficiente">Stock Suficiente (&gt; 5)</option>
      </select>
      <Button
        className="bg-orange-500 hover:bg-orange-600 w-full sm:w-auto sm:ml-auto"
        onClick={onAddProduct}
        disabled={!canCreate}
      >
        <Plus className="mr-2 h-4 w-4" /> Agregar Producto
      </Button>
    </div>
  )
}

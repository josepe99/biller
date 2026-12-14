'use client'

import { Edit, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Product } from '@/lib/types'

interface ProductActionsProps {
  product: Product
  onEdit?: (product: Product) => void
  onDelete?: (productId: string) => void
  canUpdate?: boolean
  canDelete?: boolean
}

export function ProductActions({ product, onEdit, onDelete }: ProductActionsProps) {
  return (
    <div className="flex flex-col items-center gap-1">
      <div className="flex justify-center gap-2">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Editar producto"
          onClick={onEdit ? () => onEdit(product) : undefined}
          disabled={!onEdit}
        >
          <Edit className="h-4 w-4 text-blue-500" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Eliminar producto"
          onClick={onDelete ? () => onDelete(product.id) : undefined}
          disabled={!onDelete}
        >
          <Trash2 className="h-4 w-4 text-red-500" />
        </Button>
      </div>
    </div>
  )
}

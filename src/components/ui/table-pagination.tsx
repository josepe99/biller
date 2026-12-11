"use client"

import { useEffect, useMemo, useState } from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { DEFAULT_PAGE_SIZE, PAGE_SIZE_OPTIONS } from "@/lib/utils/pagination"

interface TablePaginationProps {
  page: number
  pageSize: number
  totalCount: number
  onPageChange: (page: number) => void
  onPageSizeChange: (pageSize: number) => void
  disabled?: boolean
  /** Singular noun for the "Mostrando 1-20 de N <noun>s" label */
  noun?: string
  /** Plural form; defaults to `${noun}s` */
  nounPlural?: string
  pageSizeOptions?: readonly number[]
}

/** Prev / next + rows-per-page selector. Controlled: works for URL-driven and local-state lists. */
export function TablePagination({
  page,
  pageSize,
  totalCount,
  onPageChange,
  onPageSizeChange,
  disabled = false,
  noun = "registro",
  nounPlural,
  pageSizeOptions = PAGE_SIZE_OPTIONS,
}: TablePaginationProps) {
  const totalPages = Math.max(Math.ceil(totalCount / pageSize), 1)
  const from = totalCount === 0 ? 0 : (page - 1) * pageSize + 1
  const to = Math.min(page * pageSize, totalCount)

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm text-muted-foreground">
      <span>
        Mostrando {from}-{to} de {totalCount}{" "}
        {totalCount === 1 ? noun : (nounPlural ?? `${noun}s`)}
      </span>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2">
          <span className="hidden sm:inline">Filas por página</span>
          <Select
            value={String(pageSize)}
            onValueChange={(value) => onPageSizeChange(Number(value))}
            disabled={disabled}
          >
            <SelectTrigger className="h-8 w-[4.5rem]" aria-label="Filas por página">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {pageSizeOptions.map((option) => (
                <SelectItem key={option} value={String(option)}>
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onPageChange(page - 1)}
            disabled={disabled || page <= 1}
          >
            <ChevronLeft className="mr-1 h-4 w-4" />
            Anterior
          </Button>
          <span>
            Página {page} de {totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => onPageChange(page + 1)}
            disabled={disabled || page >= totalPages}
          >
            Siguiente
            <ChevronRight className="ml-1 h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  )
}

/**
 * Client-side pagination of an already loaded array (roles, settings, categories...).
 * Resets to page 1 when `resetKey` changes and clamps the page when the list shrinks.
 */
export function useClientPagination<T>(
  items: T[],
  options: { initialPageSize?: number; resetKey?: unknown } = {},
) {
  const [pageSize, setPageSize] = useState(options.initialPageSize ?? DEFAULT_PAGE_SIZE)
  const [page, setPage] = useState(1)
  const totalCount = items.length
  const totalPages = Math.max(Math.ceil(totalCount / pageSize), 1)

  useEffect(() => {
    setPage(1)
  }, [options.resetKey])

  useEffect(() => {
    if (page > totalPages) setPage(totalPages)
  }, [page, totalPages])

  const pageItems = useMemo(
    () => items.slice((page - 1) * pageSize, page * pageSize),
    [items, page, pageSize],
  )

  const props = {
    page,
    pageSize,
    totalCount,
    onPageChange: (next: number) => setPage(Math.min(Math.max(next, 1), totalPages)),
    onPageSizeChange: (size: number) => {
      setPageSize(size)
      setPage(1)
    },
  }

  return { pageItems, paginationProps: props }
}

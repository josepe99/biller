"use client"

import { useTransition } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"

import { TablePagination } from "@/components/ui/table-pagination"
import { DEFAULT_PAGE_SIZE } from "@/lib/utils/pagination"

interface UrlPaginationProps {
  page: number
  pageSize: number
  totalCount: number
  noun?: string
  nounPlural?: string
}

/**
 * Pagination for server-rendered pages: keeps `?page=` and `?pageSize=` in the URL
 * (other params such as filters are preserved) and lets the server re-render the list.
 */
export function UrlPagination(props: UrlPaginationProps) {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [pending, startTransition] = useTransition()

  const go = (page: number, pageSize: number) => {
    const params = new URLSearchParams(searchParams.toString())
    if (page > 1) params.set("page", String(page))
    else params.delete("page")
    if (pageSize !== DEFAULT_PAGE_SIZE) params.set("pageSize", String(pageSize))
    else params.delete("pageSize")
    const qs = params.toString()
    startTransition(() => router.push(qs ? `${pathname}?${qs}` : pathname))
  }

  return (
    <TablePagination
      {...props}
      disabled={pending}
      onPageChange={(page) => go(page, props.pageSize)}
      onPageSizeChange={(size) => go(1, size)}
    />
  )
}

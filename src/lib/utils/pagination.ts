/**
 * Shared pagination contract: every paginated list takes `{ page, pageSize }`
 * (1-based page) and returns a `Paginated<T>`.
 */

export const DEFAULT_PAGE_SIZE = 20
export const MAX_PAGE_SIZE = 100
export const PAGE_SIZE_OPTIONS = [10, 20, 50, 100] as const

export interface PaginationParams {
  /** 1-based page number */
  page?: number
  /** Rows per page (clamped to 1..MAX_PAGE_SIZE) */
  pageSize?: number
}

export interface Paginated<T> {
  items: T[]
  totalCount: number
  page: number
  pageSize: number
  totalPages: number
}

/** Sanitises untrusted page / pageSize values and derives Prisma's skip / take. */
export function normalizePagination(
  params: PaginationParams = {},
  defaultPageSize: number = DEFAULT_PAGE_SIZE,
) {
  const rawSize = Number(params.pageSize)
  const pageSize =
    Number.isFinite(rawSize) && rawSize > 0
      ? Math.min(Math.floor(rawSize), MAX_PAGE_SIZE)
      : defaultPageSize
  const rawPage = Number(params.page)
  const page = Number.isFinite(rawPage) && rawPage > 0 ? Math.floor(rawPage) : 1
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize }
}

export function buildPage<T>(
  items: T[],
  totalCount: number,
  page: number,
  pageSize: number,
): Paginated<T> {
  return {
    items,
    totalCount,
    page,
    pageSize,
    totalPages: Math.max(Math.ceil(totalCount / pageSize), 1),
  }
}

/** Parses a ?page= / ?pageSize= value from the URL. */
export function parsePositiveInt(value: string | string[] | undefined): number | undefined {
  const raw = Array.isArray(value) ? value[0] : value
  const n = parseInt(raw ?? '', 10)
  return Number.isFinite(n) && n > 0 ? n : undefined
}

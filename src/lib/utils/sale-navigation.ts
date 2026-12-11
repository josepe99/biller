/** Review filters carried in the URL of the invoice detail page. */
export interface SaleReviewFilters {
  /** User id, or "all" for every cashier. */
  cashier: string
  /** YYYY-MM-DD (Paraguay local day) or "" for any day. */
  date: string
}

export const ALL_CASHIERS = 'all'

export function isValidDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !isNaN(new Date(`${value}T00:00:00-03:00`).getTime())
}

/** `/history/001-001-0000012?cashier=<id|all>&date=2026-12-08` (filters are kept while navigating). */
export function buildSaleLink(saleNumber: string, filters: Partial<SaleReviewFilters> = {}): string {
  const params = new URLSearchParams()
  if (filters.cashier) params.set('cashier', filters.cashier)
  if (filters.date) params.set('date', filters.date)
  const qs = params.toString()
  return `/history/${encodeURIComponent(saleNumber)}${qs ? `?${qs}` : ''}`
}

/** Back link of the invoice page: the history list with the same cashier / day filters. */
export function buildHistoryLink(filters: Partial<SaleReviewFilters> = {}, currentUserId?: string | null): string {
  const params = new URLSearchParams()
  // The history list defaults to "me", so only a different cashier is written
  if (filters.cashier && filters.cashier !== currentUserId) params.set('cashier', filters.cashier)
  if (filters.date) params.set('date', filters.date)
  const qs = params.toString()
  return `/history${qs ? `?${qs}` : ''}`
}

/** Start/end (exclusive) of a Paraguay (UTC-3) calendar day. */
export function dayRange(date: string): { dateFrom: Date; dateTo: Date } {
  const dateFrom = new Date(`${date}T00:00:00-03:00`)
  return { dateFrom, dateTo: new Date(dateFrom.getTime() + 24 * 60 * 60 * 1000) }
}

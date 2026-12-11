import type { InvoiceStatus } from '@/lib/types/invoices'

export interface SalesHistoryFilters {
  /** User id; undefined = every cashier */
  userId?: string
  statuses?: InvoiceStatus[]
  /** Paraguay calendar day, YYYY-MM-DD */
  date?: string
  search?: string
}

export interface SalesHistoryRow {
  id: string
  saleNumber: string
  createdAt: string
  status: InvoiceStatus
  total: number
  cashier: string
  customerName: string | null
  customerRuc: string | null
  checkout: string | null
}

export interface SalesHistoryResult {
  rows: SalesHistoryRow[]
  totalCount: number
  /** Sum of COMPLETED sales inside the current filters */
  soldTotal: number
  completedCount: number
  cancelledCount: number
  refundedCount: number
}

export const HISTORY_PAGE_SIZE = 25

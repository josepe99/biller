import { SaleStatus } from '@prisma/client'
import { SaleController } from '@/lib/controllers/sale.controller'
import { dayRange, isValidDate } from '@/lib/utils/sale-navigation'
import {
  HISTORY_PAGE_SIZE,
  type SalesHistoryFilters,
  type SalesHistoryResult,
} from '@/lib/types/sales-history'

/** Sales history for the /history page (server side): filters + page → rows and summary. */
export async function getSalesHistory(
  filters: SalesHistoryFilters,
  page: number,
  pageSize: number = HISTORY_PAGE_SIZE,
): Promise<SalesHistoryResult> {
  const validStatuses = (filters.statuses ?? []).filter((s): s is SaleStatus =>
    (Object.values(SaleStatus) as string[]).includes(s),
  )
  const range = filters.date && isValidDate(filters.date) ? dayRange(filters.date) : undefined
  const safePage = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1

  const { rows, perStatus } = await new SaleController().getHistoryPage(
    {
      userId: filters.userId,
      statuses: validStatuses.length ? validStatuses : undefined,
      dateFrom: range?.dateFrom,
      dateTo: range?.dateTo,
      search: filters.search,
    },
    pageSize,
    (safePage - 1) * pageSize,
  )

  const by = (status: SaleStatus) => perStatus.find((g) => g.status === status)
  const totalCount = perStatus.reduce((sum, g) => sum + g._count._all, 0)

  return {
    rows: rows.map((r) => ({
      id: r.id,
      saleNumber: r.saleNumber,
      createdAt: r.createdAt.toISOString(),
      status: r.status,
      total: r.total,
      cashier: [r.user?.name, r.user?.lastname].filter(Boolean).join(' ') || 'Sin asignar',
      customerName: r.customer?.name ?? null,
      customerRuc: r.customer?.ruc ?? null,
      checkout: r.checkout?.name ?? null,
    })),
    totalCount,
    soldTotal: by(SaleStatus.COMPLETED)?._sum.total ?? 0,
    completedCount: by(SaleStatus.COMPLETED)?._count._all ?? 0,
    cancelledCount: by(SaleStatus.CANCELLED)?._count._all ?? 0,
    refundedCount: by(SaleStatus.REFUNDED)?._count._all ?? 0,
  }
}

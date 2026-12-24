import { requirePageAccess } from '@/lib/utils/page-guard'
import Link from 'next/link'
import { ReceiptText } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { UrlPagination } from '@/components/ui/url-pagination'
import { normalizePagination, parsePositiveInt } from '@/lib/utils/pagination'
import { PageHeader } from '@/components/layout/page-header'
import { HistoryFilters } from '@/components/features/history/history-filters'
import { getInvoiceCashiersAction } from '@/lib/actions/saleActions'
import { getSalesHistory } from '@/lib/services/sales-history.service'
import { getSaleStatusLabel } from '@/lib/constants/status-labels'
import { getCurrentUserId } from '@/lib/utils/current-user'
import { getServerPermissions } from '@/lib/utils/server-auth'
import { formatParaguayanCurrency } from '@/lib/utils'
import { isValidDate } from '@/lib/utils/sale-navigation'
import type { InvoiceStatus } from '@/lib/types/invoices'

export const dynamic = 'force-dynamic'

type SP = {
  q?: string | string[]
  status?: string | string[]
  date?: string | string[]
  cashier?: string | string[]
  page?: string | string[]
  pageSize?: string | string[]
}
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

const STATUS_VARIANT: Record<string, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  COMPLETED: 'default',
  PENDING: 'secondary',
  CANCELLED: 'destructive',
  REFUNDED: 'outline',
}

const dateTime = new Intl.DateTimeFormat('es-PY', {
  timeZone: 'America/Asuncion',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

const th =
  'sticky top-0 z-10 bg-card px-3 py-2.5 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground shadow-[inset_0_-1px_0_hsl(var(--border))]'

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`truncate text-lg font-semibold tabular-nums ${tone ?? ''}`}>{value}</p>
    </div>
  )
}

/** Sales history: server-rendered, filters/pagination live in the URL. */
export default async function HistoryPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requirePageAccess('sales:read')
  const [permissions, sp, currentUserId] = await Promise.all([
    getServerPermissions(),
    searchParams,
    getCurrentUserId(),
  ])

  // Managers can browse any cashier; everyone else only sees their own sales
  const canPickCashier = permissions.some((p) => p === 'sales:read' || p === 'sales:manage')
  const cashierParam = first(sp.cashier)
  // Without query params every filter defaults to "all" (cashier included)
  const cashier = canPickCashier ? (cashierParam || 'all') : (currentUserId ?? '')

  const q = first(sp.q)?.trim() ?? ''
  const statusParam = first(sp.status) ?? ''
  const status = ['COMPLETED', 'CANCELLED', 'REFUNDED', 'PENDING'].includes(statusParam) ? statusParam : ''
  const dateParam = first(sp.date)
  const date = isValidDate(dateParam) ? dateParam : ''
  const { page, pageSize } = normalizePagination(
    { page: parsePositiveInt(sp.page), pageSize: parsePositiveInt(sp.pageSize) },
  )

  const [history, cashiers] = await Promise.all([
    getSalesHistory(
      {
        userId: cashier === 'all' ? undefined : cashier || undefined,
        statuses: status ? [status as InvoiceStatus] : undefined,
        date: date || undefined,
        search: q || undefined,
      },
      page,
      pageSize,
    ),
    canPickCashier ? getInvoiceCashiersAction() : Promise.resolve([]),
  ])

  return (
    // No inner scroll areas: the page grows with its rows and scrolls with the main window scrollbar
    <div className="flex flex-col p-3 md:p-6">
      <PageHeader
        title="Historial de ventas"
        subtitle={`${history.totalCount} venta${history.totalCount === 1 ? '' : 's'}`}
        backHref="/"
      />

      <HistoryFilters
        q={q}
        status={status}
        date={date}
        cashier={cashier}
        cashiers={cashiers}
        canPickCashier={canPickCashier}
        currentUserId={currentUserId}
      />

      {/* Summary of the current filters (all pages, not just this one) */}
      <div className="mb-3 grid grid-cols-2 gap-x-6 gap-y-2 rounded-lg border px-4 py-3 sm:grid-cols-4">
        <Stat label="Total vendido" value={formatParaguayanCurrency(history.soldTotal)} tone="text-orange-500" />
        <Stat label="Completadas" value={String(history.completedCount)} />
        <Stat label="Canceladas" value={String(history.cancelledCount)} tone={history.cancelledCount ? 'text-red-600 dark:text-red-400' : ''} />
        <Stat label="Reembolsadas" value={String(history.refundedCount)} />
      </div>

      {/* Full-height table (no own scroll); the header row stays visible while the page scrolls */}
      <div className="rounded-lg border">
        {history.rows.length === 0 ? (
          <div className="flex min-h-[15rem] flex-col items-center justify-center gap-2 px-4 text-center text-muted-foreground">
            <ReceiptText className="h-10 w-10 opacity-40" />
            <p>No hay ventas para los filtros seleccionados.</p>
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className={th}>Factura</th>
                <th className={th}>Fecha</th>
                <th className={th}>Cliente</th>
                <th className={`${th} hidden md:table-cell`}>Cajero</th>
                <th className={`${th} hidden lg:table-cell`}>Caja</th>
                <th className={th}>Estado</th>
                <th className={`${th} text-right`}>Total</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {history.rows.map((sale) => (
                <tr key={sale.id} className="relative hover:bg-muted/40">
                  <td className="px-3 py-2.5 font-mono font-medium">
                    {/* Stretched link: the whole row opens the invoice */}
                    <Link
                      href={`/history/${encodeURIComponent(sale.saleNumber)}`}
                      prefetch={false}
                      className="after:absolute after:inset-0 after:content-['']"
                    >
                      {sale.saleNumber}
                    </Link>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-muted-foreground">
                    {dateTime.format(new Date(sale.createdAt))}
                  </td>
                  <td className="px-3 py-2.5">
                    <p className="font-medium">{sale.customerName || 'Sin cliente'}</p>
                    {sale.customerRuc && <p className="text-xs text-muted-foreground">RUC: {sale.customerRuc}</p>}
                  </td>
                  <td className="hidden px-3 py-2.5 md:table-cell">{sale.cashier}</td>
                  <td className="hidden px-3 py-2.5 text-muted-foreground lg:table-cell">{sale.checkout ?? '-'}</td>
                  <td className="px-3 py-2.5">
                    <Badge variant={STATUS_VARIANT[sale.status] ?? 'secondary'}>{getSaleStatusLabel(sale.status)}</Badge>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right text-base font-semibold tabular-nums">
                    {formatParaguayanCurrency(sale.total)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Pagination (?page= & ?pageSize= in the URL, filters preserved) */}
      <UrlPagination page={page} pageSize={pageSize} totalCount={history.totalCount} noun="venta" />

    </div>
  )
}

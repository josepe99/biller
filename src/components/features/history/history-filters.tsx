'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { Loader2, Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SALE_STATUS_LABELS } from '@/lib/constants/status-labels'

interface CashierOption {
  id: string
  name: string
  lastname: string | null
}

interface Props {
  q: string
  status: string
  date: string
  cashier: string
  cashiers: CashierOption[]
  canPickCashier: boolean
  currentUserId: string | null
}

const STATUSES = ['COMPLETED', 'CANCELLED', 'REFUNDED', 'PENDING']
const SEARCH_DEBOUNCE_MS = 400

/**
 * Filters of the history page. Everything lives in the URL (the page is rendered on the server),
 * so a filtered view can be bookmarked or shared. Changing a filter goes back to page 1.
 */
export function HistoryFilters({ q, status, date, cashier, cashiers, canPickCashier, currentUserId }: Props) {
  const router = useRouter()
  const pathname = usePathname()
  const [pending, startTransition] = useTransition()
  const [search, setSearch] = useState(q)
  const firstRender = useRef(true)

  const go = (next: { q?: string; status?: string; date?: string; cashier?: string }) => {
    const values = { q: search, status, date, cashier, ...next }
    const params = new URLSearchParams()
    if (values.q.trim()) params.set('q', values.q.trim())
    if (values.status) params.set('status', values.status)
    if (values.date) params.set('date', values.date)
    // "me" is the default, so it isn't written in the URL; "all" is explicit
    if (canPickCashier && values.cashier && values.cashier !== currentUserId) params.set('cashier', values.cashier)
    // Rows per page survives filter changes (the page itself goes back to 1)
    const pageSize = new URLSearchParams(window.location.search).get('pageSize')
    if (pageSize) params.set('pageSize', pageSize)
    const qs = params.toString()
    startTransition(() => router.replace(qs ? `${pathname}?${qs}` : pathname))
  }

  // Debounced search-as-you-type
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false
      return
    }
    if (search.trim() === q.trim()) return
    const timer = setTimeout(() => go({ q: search }), SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search])

  const isDefault =
    !q && !status && !date && (!canPickCashier || cashier === (currentUserId ?? ''))

  return (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <div className="relative min-w-[220px] flex-1">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          aria-label="Buscar venta"
          placeholder="Buscar factura, cliente, RUC o cajero"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="h-9 pl-8"
        />
      </div>

      <select
        aria-label="Estado"
        className="h-9 rounded-md border bg-background px-2 text-sm"
        value={status}
        onChange={(e) => go({ status: e.target.value })}
      >
        <option value="">Estado: Todos</option>
        {STATUSES.map((s) => (
          <option key={s} value={s}>{SALE_STATUS_LABELS[s]}</option>
        ))}
      </select>

      {canPickCashier && (
        <select
          aria-label="Cajero"
          className="h-9 max-w-[200px] rounded-md border bg-background px-2 text-sm"
          value={cashier}
          onChange={(e) => go({ cashier: e.target.value })}
        >
          <option value="all">Cajero: Todos</option>
          {cashiers.map((c) => (
            <option key={c.id} value={c.id}>
              {[c.name, c.lastname].filter(Boolean).join(' ')}
              {c.id === currentUserId ? ' (yo)' : ''}
            </option>
          ))}
        </select>
      )}

      <Input
        type="date"
        aria-label="Día"
        value={date}
        onChange={(e) => go({ date: e.target.value })}
        className="h-9 w-[150px]"
      />

      {!isDefault && (
        <Button
          variant="ghost"
          size="sm"
          className="h-9 gap-1 text-muted-foreground"
          onClick={() => {
            setSearch('')
            startTransition(() => router.replace(pathname))
          }}
        >
          <X className="h-4 w-4" /> Limpiar
        </Button>
      )}

      {pending && (
        <span className="flex items-center gap-1 text-xs text-muted-foreground" role="status">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Actualizando…
        </span>
      )}
    </div>
  )
}

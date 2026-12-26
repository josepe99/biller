/** Server components: the tables of each full report. */
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { compareReport, marginReport, stockReport, vatReport } from '@/lib/reports/full'
import type { Period } from '@/lib/reports/period'
import { MOVEMENT_LABELS } from '@/lib/reports/views'
import { formatShortDateTime } from '@/lib/utils/date-format'

const number = (value: number) => value.toLocaleString('es-PY')
const gs = (value: number) => `Gs ${number(value)}`

/** First column is text, the rest are figures aligned to the right. */
function Grid({ head, rows, empty = 'No hay datos en el período.' }: { head: string[]; rows: (string | number)[][]; empty?: string }) {
  if (!rows.length) return <p className="py-6 text-center text-sm text-muted-foreground">{empty}</p>
  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            {head.map((title, i) => (
              <TableHead key={title} className={i ? 'text-right' : ''}>{title}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row, r) => (
            <TableRow key={r}>
              {row.map((value, i) => (
                <TableCell key={i} className={i ? 'text-right tabular-nums' : 'font-medium'}>{value}</TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

export async function MarginTable({ period }: { period: Period }) {
  const { rows, totals, withoutCost, estimated } = await marginReport(period)
  return (
    <div className="space-y-3">
      <Grid
        head={['Producto', 'Cantidad', 'Ventas', 'Costo', 'Margen', 'Margen %']}
        rows={[
          ...rows.map((r) => [r.name, number(r.quantity), gs(r.salesGs), gs(r.costGs), gs(r.marginGs), `${r.marginPct}%`]),
          ...(rows.length ? [['TOTAL', '', gs(totals.salesGs), gs(totals.costGs), gs(totals.marginGs), `${totals.marginPct}%`]] : []),
        ]}
        empty="No hay ventas de productos con costo cargado en el período."
      />
      {withoutCost.products.length > 0 && (
        <p className="text-sm text-amber-700 dark:text-amber-300">
          No entran en el margen {gs(withoutCost.salesGs)} de productos sin costo: {withoutCost.products.slice(0, 10).join(', ')}
          {withoutCost.products.length > 10 && ` y ${withoutCost.products.length - 10} más`}. Cargá el costo en Stock.
        </p>
      )}
      {estimated && (
        <p className="text-sm text-muted-foreground">Las ventas anteriores al registro de costos usan el costo actual.</p>
      )}
    </div>
  )
}

export async function VatTable({ period }: { period: Period }) {
  const { rates, totals } = await vatReport(period)
  return (
    <Grid
      head={['Tasa', 'Total con IVA', 'Gravada', 'IVA']}
      rows={[
        ...rates.map((r) => [`IVA ${r.rate}%`, gs(r.totalGs), gs(r.baseGs), gs(r.vatGs)]),
        ['TOTAL', gs(totals.totalGs), gs(totals.baseGs), gs(totals.vatGs)],
      ]}
    />
  )
}

export async function StockTable({ period }: { period: Period }) {
  const { summary, movements, truncated } = await stockReport(period)
  return (
    <div className="space-y-4">
      <Grid head={['Producto', 'Entradas', 'Salidas', 'Neto']} rows={summary.map((r) => [r.product, r.inQty, r.outQty, r.netQty])} />
      {movements.length > 0 && (
        <>
          <h2 className="font-medium">Detalle</h2>
          <Grid
            head={['Producto', 'Fecha', 'Tipo', 'Cantidad', 'Factura']}
            rows={movements.map((m) => [m.product, formatShortDateTime(m.date), MOVEMENT_LABELS[m.type], m.quantity, m.saleNumber ?? '—'])}
          />
          {truncated && <p className="text-sm text-muted-foreground">Se muestran los últimos movimientos. El Excel los trae completos.</p>}
        </>
      )}
    </div>
  )
}

export async function ComparisonTable({ period }: { period: Period }) {
  const { rows, previousPeriod } = await compareReport(period)
  const show = (metric: string, value: number) => (metric === 'salesCount' ? number(value) : gs(value))
  return (
    <Grid
      head={['Indicador', `${period.from} a ${period.to}`, `${previousPeriod.from} a ${previousPeriod.to}`, 'Cambio']}
      rows={rows.map((r) => [
        r.label,
        show(r.metric, r.current),
        show(r.metric, r.previous),
        r.changePct === null ? '—' : `${r.changePct > 0 ? '+' : ''}${r.changePct}%`,
      ])}
    />
  )
}

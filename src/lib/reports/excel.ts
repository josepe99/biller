/** The full reports as .xlsx files. Text is always written as text, never as a formula. */
import writeExcelFile from 'write-excel-file/node'
import { compareReport, marginReport, stockReport, vatReport } from './full'
import { MOVEMENT_LABELS, type ReportView } from './views'
import { dayOf, type Period } from './period'

const MOVEMENTS_IN_FILE = 20_000

interface Sheet {
  sheet: string
  header: string[]
  rows: (string | number | null)[][]
}

const cell = (value: string | number | null) =>
  value === null ? null : typeof value === 'number' ? { value, type: Number, format: '#,##0' } : { value, type: String }

const toXlsx = (sheets: Sheet[]): Promise<Buffer> =>
  writeExcelFile(
    sheets.map(({ sheet, header, rows }) => ({
      sheet,
      data: [header.map((value) => ({ value, type: String, fontWeight: 'bold' as const })), ...rows.map((r) => r.map(cell))],
      columns: header.map((_, i) => ({ width: i === 0 ? 34 : 18 })),
    })),
  ).toBuffer()

const BUILDERS: Record<ReportView, (period: Period) => Promise<Sheet[]>> = {
  async margin(period) {
    const report = await marginReport(period)
    const { totals, withoutCost } = report
    return [
      {
        sheet: 'Margen',
        header: ['Producto', 'Cantidad', 'Ventas Gs', 'Costo Gs', 'Margen Gs', 'Margen %'],
        rows: [
          ...report.rows.map((r) => [r.name, r.quantity, r.salesGs, r.costGs, r.marginGs, r.marginPct]),
          ['TOTAL', null, totals.salesGs, totals.costGs, totals.marginGs, totals.marginPct],
        ],
      },
      { sheet: 'Sin costo', header: ['Producto'], rows: withoutCost.products.map((name) => [name]) },
    ]
  },
  async vat(period) {
    const { rates, totals } = await vatReport(period)
    return [
      {
        sheet: 'IVA',
        header: ['Tasa', 'Total con IVA Gs', 'Gravada Gs', 'IVA Gs'],
        rows: [
          ...rates.map((r) => [`${r.rate}%`, r.totalGs, r.baseGs, r.vatGs]),
          ['TOTAL', totals.totalGs, totals.baseGs, totals.vatGs],
        ],
      },
    ]
  },
  async stock(period) {
    const report = await stockReport(period, MOVEMENTS_IN_FILE)
    return [
      {
        sheet: 'Resumen',
        header: ['Producto', 'Entradas', 'Salidas', 'Neto'],
        rows: report.summary.map((r) => [r.product, r.inQty, r.outQty, r.netQty]),
      },
      {
        sheet: 'Movimientos',
        header: ['Producto', 'Fecha', 'Tipo', 'Cantidad', 'Factura'],
        rows: report.movements.map((m) => [m.product, dayOf(m.date), MOVEMENT_LABELS[m.type], m.quantity, m.saleNumber]),
      },
    ]
  },
  async comparison(period) {
    const report = await compareReport(period)
    const before = report.previousPeriod
    return [
      {
        sheet: 'Comparación',
        header: ['Indicador', `${period.from} a ${period.to}`, `${before.from} a ${before.to}`, 'Cambio %'],
        rows: report.rows.map((r) => [r.label, r.current, r.previous, r.changePct]),
      },
    ]
  },
}

export const reportFile = async (view: ReportView, period: Period) => toXlsx(await BUILDERS[view](period))

import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { getEntitlements } from '@/lib/services/entitlements.service'
import { currentMonth, periodSchema } from '@/lib/reports/period'
import { REPORT_VIEWS, type ReportView } from '@/lib/reports/views'
import { accessFor, getServerPermissions } from '@/lib/utils/server-auth'
import { ExcelButton } from './excel-button'
import { ComparisonTable, MarginTable, StockTable, VatTable } from './report-tables'

export const dynamic = 'force-dynamic'

const TABLES = { margin: MarginTable, vat: VatTable, stock: StockTable, comparison: ComparisonTable }

/** Full reports, rendered on the server: the report and the period travel in the address. */
export default async function AnalysisPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; from?: string; to?: string }>
}) {
  if (!accessFor(await getServerPermissions(), 'reports').read) redirect('/admin')
  if (!(await getEntitlements()).fullReports) redirect('/admin/reports')

  const params = await searchParams
  const view: ReportView = params.view && Object.hasOwn(REPORT_VIEWS, params.view) ? (params.view as ReportView) : 'margin'
  const parsed = periodSchema.safeParse(params)
  const period = parsed.success ? parsed.data : currentMonth()
  const Report = TABLES[view]

  return (
    <div className="container mx-auto space-y-4 p-3 sm:p-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/admin/reports">
          <Button variant="outline" size="sm">
            <ArrowLeft className="mr-2 h-4 w-4" /> Volver a Reportes
          </Button>
        </Link>
        <h1 className="text-xl font-bold sm:text-3xl">Análisis del negocio</h1>
      </div>

      <nav className="flex flex-wrap gap-2" aria-label="Reportes">
        {Object.entries(REPORT_VIEWS).map(([key, label]) => (
          <Link key={key} href={`?view=${key}&from=${period.from}&to=${period.to}`}>
            <Button variant={key === view ? 'default' : 'outline'} size="sm" aria-current={key === view ? 'page' : undefined}>
              {label}
            </Button>
          </Link>
        ))}
      </nav>

      <form className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="view" value={view} />
        <div>
          <Label htmlFor="from">Desde</Label>
          <Input id="from" name="from" type="date" defaultValue={period.from} required />
        </div>
        <div>
          <Label htmlFor="to">Hasta</Label>
          <Input id="to" name="to" type="date" defaultValue={period.to} required />
        </div>
        <Button type="submit">Ver</Button>
        <ExcelButton view={view} {...period} />
      </form>
      {!parsed.success && params.from !== undefined && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          Período no válido (hasta un año, con la fecha inicial antes de la final). Se muestra el mes actual.
        </p>
      )}

      <Report period={period} />
    </div>
  )
}

'use server'

import { z } from 'zod'
import { requireAccess } from '@/lib/utils/guard'
import { requireFeature } from '@/lib/services/entitlements.service'
import { reportFile } from '@/lib/reports/excel'
import { checkPeriod, periodShape } from '@/lib/reports/period'
import { REPORT_VIEWS, type ReportView } from '@/lib/reports/views'

const input = checkPeriod(
  z.object({ ...periodShape, view: z.enum(Object.keys(REPORT_VIEWS) as [ReportView, ...ReportView[]]) }),
)

export async function exportFullReportAction(request: { view: ReportView; from: string; to: string }) {
  await requireAccess('reports:read')
  await requireFeature('fullReports')
  const { view, from, to } = input.parse(request)
  const file = await reportFile(view, { from, to })
  return { fileName: `reporte-${view}-${from}-${to}.xlsx`, base64: file.toString('base64') }
}

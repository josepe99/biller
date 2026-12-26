'use client'

import { useState } from 'react'
import { Download, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from '@/hooks/use-toast'
import { exportFullReportAction } from '@/lib/actions/fullReportsActions'
import type { ReportView } from '@/lib/reports/views'

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export function ExcelButton({ view, from, to }: { view: ReportView; from: string; to: string }) {
  const [busy, setBusy] = useState(false)

  const download = async () => {
    setBusy(true)
    try {
      const file = await exportFullReportAction({ view, from, to })
      const link = document.createElement('a')
      link.href = `data:${XLSX};base64,${file.base64}`
      link.download = file.fileName
      link.click()
    } catch (error) {
      console.error('Error exporting report:', error)
      toast({ variant: 'destructive', title: 'No se pudo exportar a Excel' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Button variant="outline" onClick={download} disabled={busy}>
      {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
      Descargar Excel
    </Button>
  )
}

import { useEffect, useRef, useState } from 'react'
import type { SaleView } from '@biller/pos-core'
import { usePosApi } from '@biller/pos-core/react'
import { toast } from '@/hooks/use-toast'

/**
 * Read-only browsing of processed invoices (Anterior / Siguiente) from the POS.
 * `viewing === null` means the sale being built. The invoice opened through `?sale=` comes
 * already loaded from the server (`initialViewing`); browsing keeps `?sale=` in the URL.
 */
export function useInvoiceBrowser(initialViewing: SaleView | null) {
  const api = usePosApi()
  const [viewing, setViewing] = useState<SaleView | null>(initialViewing)
  const [navLoading, setNavLoading] = useState(false)
  const [noMoreBefore, setNoMoreBefore] = useState(false)

  const loadSaleView = async (saleNumber?: string | null) => {
    setNavLoading(true)
    try {
      const view = await api.sales.view(saleNumber)
      if (view) {
        setViewing(view)
        setNoMoreBefore(false)
      } else if (!saleNumber) {
        setNoMoreBefore(true)
        toast({ title: 'Sin facturas', description: 'Todavía no tienes facturas procesadas.', variant: 'warning' })
      } else {
        toast({ title: 'Factura no encontrada', description: saleNumber, variant: 'warning' })
      }
    } catch (error) {
      console.error('Error loading invoice:', error)
      toast({ title: 'Error', description: 'No se pudo cargar la factura.', variant: 'destructive' })
    } finally {
      setNavLoading(false)
    }
  }

  // From the current sale: jump to the latest processed invoice; otherwise go one older.
  const goPrevious = () => {
    if (!viewing) return loadSaleView(null)
    if (viewing.previous) return loadSaleView(viewing.previous)
  }
  // From the newest invoice there is nothing after it but the sale being built: go back to it
  const goNext = () => {
    if (!viewing) return
    if (viewing.next) return loadSaleView(viewing.next)
    setViewing(null)
  }
  const goCurrent = () => setViewing(null)

  // Keep ?sale= in sync while browsing (replace: stepping through doesn't pile up history entries).
  // Skipped on mount: the URL already matches what the server rendered.
  const mounted = useRef(false)
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true
      return
    }
    const url = new URL(window.location.href)
    if (viewing) url.searchParams.set('sale', viewing.saleNumber)
    else url.searchParams.delete('sale')
    window.history.replaceState(window.history.state, '', url)
  }, [viewing?.saleNumber]) // eslint-disable-line react-hooks/exhaustive-deps

  return {
    viewing,
    navLoading,
    canGoPrevious: viewing ? !!viewing.previous : !noMoreBefore,
    // Always possible while browsing: the last step returns to the current sale
    canGoNext: !!viewing,
    goPrevious,
    goNext,
    goCurrent,
  }
}

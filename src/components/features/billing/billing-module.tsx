'use client'

import { useCashRegister } from '@/components/checkout/CashRegisterContext'
import { useCustomerManager } from '@/hooks/billing/useCustomerManager'
import { usePaymentManager } from '@/hooks/billing/usePaymentManager'
import { useInvoiceManager } from '@/hooks/billing/useInvoiceManager'
import { useCartManager } from '@/hooks/billing/useCartManager'
import { setSaleDraftCustomerAction } from '@/lib/actions/saleDraftActions'
import { AdminAuthorizationDialog } from './ui/AdminAuthorizationDialog'
import { Card, CardContent } from '@/components/ui/card'
import { getProductByBarcodeAction } from '@/lib/actions/productActions'
import { getSaleViewAction, type SaleView } from '@/lib/actions/saleActions'
import { ScanButton } from '@/components/ui/barcode-scanner'
import { parseScannedCode } from '@/lib/utils/scan'
import { toast } from '@/hooks/use-toast'
import ProductSearchModal from './product-search-modal'
import { formatParaguayanCurrency } from '@/lib/utils'
import { BillingSummary } from './ui/BillingSummary'
import { BillingHeader } from './ui/BillingHeader'
import { BillingTable } from './ui/BillingTable'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAuth } from '@/hooks/use-auth'
import { Search } from 'lucide-react'
import { Product } from '@/lib/types'
import { useEffect, useRef, useState } from 'react'


export default function BillingModule() {
  const { user } = useAuth()
  const { checkout, cashRegister, cashRegisterLoaded } = useCashRegister()
  const [searchTerm, setSearchTerm] = useState('')
  const [isSearchModalOpen, setIsSearchModalOpen] = useState(false)

  // Customer logic
  const {
    customerRuc,
    setCustomerRuc,
    customerInfo,
    setCustomerInfo,
    handleCustomerRucChange,
    resetCustomer
  } = useCustomerManager()

  // Cart logic: persisted on the server as a DRAFT sale, restored after a reload
  const savedCustomerId = useRef<string | null>(null)
  const {
    cart,
    addProductToCart,
    handleQuantityChange,
    handleRemoveItem,
    pendingRemoval,
    confirmRemoval,
    cancelRemoval,
    resetCart,
    flushCart,
    lastAddedProductId,
    cartTotals
  } = useCartManager({
    enabled: !!cashRegister,
    onDraftLoaded: (draft) => {
      savedCustomerId.current = draft.customer?.id ?? null
      if (draft.customer) {
        setCustomerRuc(draft.customer.ruc ?? '')
        setCustomerInfo(draft.customer)
      }
    },
  })

  // Keep the draft's customer in sync (only real changes; no empty draft for "no customer")
  useEffect(() => {
    if (!cashRegister) return
    const id: string | null = customerInfo?.id ?? null
    if (id === savedCustomerId.current) return
    if (!id && cart.length === 0) return
    savedCustomerId.current = id
    setSaleDraftCustomerAction(id).then((res) => {
      if (!res.ok) toast({ title: 'No se pudo guardar el cliente', description: res.message, variant: 'destructive' })
    })
  }, [customerInfo?.id, cashRegister]) // eslint-disable-line react-hooks/exhaustive-deps

  // Invoice logic
  const {
    currentInvoiceNumber,
    handleGenerateInvoiceNumber
  } = useInvoiceManager(checkout)

  // Read-only browsing of processed invoices (Anterior / Siguiente). null = the sale being built.
  const [viewing, setViewing] = useState<SaleView | null>(null)
  const [navLoading, setNavLoading] = useState(false)
  const [noMoreBefore, setNoMoreBefore] = useState(false)

  const loadSaleView = async (saleNumber?: string | null) => {
    setNavLoading(true)
    try {
      const view = await getSaleViewAction(saleNumber)
      if (view) {
        setViewing(view)
        setNoMoreBefore(false)
      } else if (!saleNumber) {
        setNoMoreBefore(true)
        toast({ title: 'Sin facturas', description: 'Todavía no tienes facturas procesadas.' })
      } else {
        toast({ title: 'Factura no encontrada', description: saleNumber, variant: 'destructive' })
      }
    } catch (error) {
      console.error('Error loading invoice:', error)
      toast({ title: 'Error', description: 'No se pudo cargar la factura.', variant: 'destructive' })
    } finally {
      setNavLoading(false)
    }
  }

  const handlePreviousInvoice = () => {
    // From the current sale: jump to the latest processed invoice; otherwise go one older.
    if (!viewing) return loadSaleView(null)
    if (viewing.previous) return loadSaleView(viewing.previous)
  }
  const handleNextInvoice = () => {
    if (viewing?.next) return loadSaleView(viewing.next)
  }
  const handleCurrentSale = () => setViewing(null)

  // Shareable link: "/?sale=001-001-0000012" opens that invoice in read-only mode.
  // (window.location instead of useSearchParams, which would force a Suspense boundary.)
  const urlSyncReady = useRef(false)
  useEffect(() => {
    const sale = new URLSearchParams(window.location.search).get('sale')
    if (sale) {
      loadSaleView(sale).finally(() => { urlSyncReady.current = true })
    } else {
      urlSyncReady.current = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Keep ?sale= in sync while browsing invoices (replace: stepping through doesn't pile up history entries)
  useEffect(() => {
    if (!urlSyncReady.current) return
    const url = new URL(window.location.href)
    if (viewing) url.searchParams.set('sale', viewing.saleNumber)
    else url.searchParams.delete('sale')
    window.history.replaceState(window.history.state, '', url)
  }, [viewing?.saleNumber]) // eslint-disable-line react-hooks/exhaustive-deps

  // Payment logic
  const {
    isPaymentModalOpen,
    setIsPaymentModalOpen,
    isCancelModalOpen,
    setIsCancelModalOpen,
    handleConfirmPayment,
    handleConfirmCancel
  } = usePaymentManager({
    user,
    checkout,
    handleGenerateInvoiceNumber,
    resetCart,
    resetCustomer,
    flushCart
  })

  const { iva5PercentAmount, iva10PercentAmount, total } = cartTotals

  // Main search logic (remains here, as it's UI orchestration)
  // Exact barcode match adds straight to the cart; otherwise open the search modal.
  const searchByCode = async (rawTerm: string) => {
    if (!cashRegister) return
    const term = parseScannedCode(rawTerm)
    if (!term) {
      setIsSearchModalOpen(true)
      return
    }
    const product = await getProductByBarcodeAction(term)
    if (product) {
      addProductToCart(product as Product)
      setSearchTerm('')
      setIsSearchModalOpen(false)
      toast({ title: 'Producto agregado', description: product.name })
    } else {
      setSearchTerm(term)
      setIsSearchModalOpen(true)
    }
  }

  const handleMainSearch = () => searchByCode(searchTerm)

  // The sale is saved on the open cash register: without one, products can't be loaded
  const canSell = !!cashRegister && !viewing

  const handleProductSelection = (product: Product) => {
    addProductToCart(product)
    setIsSearchModalOpen(false)
    setSearchTerm('')
  }

  const getCurrentDisplayData = () => {
    if (viewing) {
      return {
        invoiceNumber: viewing.saleNumber,
        cashier: viewing.cashier,
        items: viewing.items,
        total: viewing.total,
        subtotal: viewing.subtotal,
        tax: viewing.tax,
        discount: viewing.discount,
        status: viewing.status,
        date: viewing.date,
        customerName: viewing.customerName,
        customerRuc: viewing.customerRuc,
        isCurrentSale: false,
        checkoutClosed: checkout?.closed ?? false,
        hasOpenCashRegister: !!cashRegister
      }
    }
    return {
      invoiceNumber: currentInvoiceNumber,
      cashier: user?.name,
      items: cart,
      total: total,
      isCurrentSale: true,
      checkoutClosed: checkout?.closed ?? false,
      hasOpenCashRegister: !!cashRegister
    }
  }

  const displayData = getCurrentDisplayData()

  return (
    <div className="h-full min-h-0">
      {/* One surface, two zones: products (left) | totals (right). No nested cards. */}
      <div className="flex min-h-full flex-col overflow-hidden rounded-lg border bg-card lg:grid lg:h-full lg:min-h-0 lg:grid-cols-[minmax(0,1fr)_21.25rem]">
        <section className="flex min-h-0 flex-1 flex-col lg:border-r">
          <BillingHeader
            isViewing={!!viewing}
            canGoPrevious={viewing ? !!viewing.previous : !noMoreBefore}
            canGoNext={!!viewing?.next}
            navLoading={navLoading}
            onPrevious={handlePreviousInvoice}
            onNext={handleNextInvoice}
            onCurrent={handleCurrentSale}
            displayData={displayData}
          />
          <div className="flex items-center gap-2 border-b px-3 py-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Código de barras o nombre..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                onKeyPress={(e) => e.key === 'Enter' && handleMainSearch()}
                className="h-9 pl-8"
                disabled={!canSell}
              />
            </div>
            <ScanButton onScan={searchByCode} disabled={!canSell} className="h-9 w-9 p-0" />
            <Button onClick={handleMainSearch} disabled={!canSell} className="h-9 bg-orange-500 px-3 hover:bg-orange-600">
              Buscar
            </Button>
          </div>
          {cashRegisterLoaded && !cashRegister && !viewing && (
            <p role="status" className="border-b bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
              Abre una caja para empezar a vender: la venta en curso se guarda en la caja abierta.
            </p>
          )}
          <BillingTable
            items={displayData.items}
            isCurrentSale={displayData.isCurrentSale}
            lastAddedProductId={lastAddedProductId}
            handleQuantityChange={handleQuantityChange}
            handleRemoveItem={handleRemoveItem}
          />
        </section>

        <aside className="flex min-h-0 flex-col border-t lg:overflow-auto lg:border-t-0">
          <BillingSummary
            displayData={displayData}
            cart={cart}
            iva5PercentAmount={iva5PercentAmount}
            iva10PercentAmount={iva10PercentAmount}
            total={total}
            customerRuc={customerRuc}
            customerInfo={customerInfo}
            handleCustomerRucChange={handleCustomerRucChange}
            isPaymentModalOpen={isPaymentModalOpen}
            setIsPaymentModalOpen={setIsPaymentModalOpen}
            isCancelModalOpen={isCancelModalOpen}
            setIsCancelModalOpen={setIsCancelModalOpen}
            handleConfirmPayment={handleConfirmPayment}
            handleConfirmCancel={handleConfirmCancel}
            currentInvoiceNumber={currentInvoiceNumber}
            formatParaguayanCurrency={formatParaguayanCurrency}
          />
        </aside>
      </div>

      <AdminAuthorizationDialog request={pendingRemoval} onConfirm={confirmRemoval} onCancel={cancelRemoval} />

      <ProductSearchModal
        isOpen={isSearchModalOpen}
        onClose={() => setIsSearchModalOpen(false)}
        onProductSelect={handleProductSelection}
        initialSearchTerm={searchTerm}
      />
    </div>
  )
}

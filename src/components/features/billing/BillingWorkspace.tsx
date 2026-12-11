'use client'

import { useState } from 'react'
import { useCashRegister } from '@/components/checkout/CashRegisterContext'
import { useCustomerManager } from '@/hooks/billing/useCustomerManager'
import { usePaymentManager } from '@/hooks/billing/usePaymentManager'
import { useInvoiceManager } from '@/hooks/billing/useInvoiceManager'
import { useCartManager } from '@/hooks/billing/useCartManager'
import { useInvoiceBrowser } from '@/hooks/billing/useInvoiceBrowser'
import { useDraftCustomerSync } from '@/hooks/billing/useDraftCustomerSync'
import { getProductByBarcodeAction } from '@/lib/actions/productActions'
import { parseScannedCode } from '@/lib/utils/scan'
import { formatParaguayanCurrency } from '@/lib/utils'
import { toast } from '@/hooks/use-toast'
import type { Product } from '@/lib/types'
import type { BillingInitialData } from './billing-initial-data'
import { getBillingDisplayData } from './billing-display'
import ProductSearchModal from './product-search-modal'
import { AdminAuthorizationDialog } from './ui/AdminAuthorizationDialog'
import { BillingHeader } from './ui/BillingHeader'
import { BillingSearchBar } from './ui/BillingSearchBar'
import { BillingSummary } from './ui/BillingSummary'
import { BillingTable } from './ui/BillingTable'
import { NoCashRegisterNotice } from './ui/NoCashRegisterNotice'

/**
 * Interactive part of the POS (container): wires the billing hooks to the presentational
 * components. It starts from the data the server already loaded (`initial`), so the first render
 * is complete; the cash register context takes over once it loads (e.g. a register opened later).
 */
export function BillingWorkspace({ initial }: { initial: BillingInitialData }) {
  const registerCtx = useCashRegister()
  const cashRegister = registerCtx.cashRegisterLoaded ? registerCtx.cashRegister : initial.cashRegister
  const checkout = registerCtx.cashRegisterLoaded ? registerCtx.checkout : initial.checkout
  const hasOpenCashRegister = !!cashRegister

  const [searchTerm, setSearchTerm] = useState('')
  const [isSearchModalOpen, setIsSearchModalOpen] = useState(false)

  const draftCustomer = initial.draft?.customer ?? null
  const { customerRuc, setCustomerRuc, customerInfo, setCustomerInfo, handleCustomerRucChange, resetCustomer } =
    useCustomerManager(draftCustomer ? { ruc: draftCustomer.ruc ?? '', info: draftCustomer } : null)

  // Cart persisted on the server as a DRAFT sale
  const cartManager = useCartManager({
    enabled: hasOpenCashRegister,
    initialDraft: initial.draft,
    onDraftLoaded: (draft) => {
      customerSync.markSaved(draft.customer?.id ?? null)
      if (draft.customer) {
        setCustomerRuc(draft.customer.ruc ?? '')
        setCustomerInfo(draft.customer)
      }
    },
  })
  const { cart, cartTotals } = cartManager

  const customerSync = useDraftCustomerSync({
    enabled: hasOpenCashRegister,
    customerId: customerInfo?.id ?? null,
    cartIsEmpty: cart.length === 0,
    initialCustomerId: draftCustomer?.id ?? null,
  })

  const { currentInvoiceNumber, handleGenerateInvoiceNumber } = useInvoiceManager(checkout)
  const browser = useInvoiceBrowser(initial.viewing)

  const payment = usePaymentManager({
    user: initial.user,
    checkout,
    handleGenerateInvoiceNumber,
    resetCart: cartManager.resetCart,
    resetCustomer,
    flushCart: cartManager.flushCart,
  })

  // Exact barcode match adds straight to the cart; otherwise open the search modal.
  const searchByCode = async (rawTerm: string) => {
    if (!hasOpenCashRegister) return
    const term = parseScannedCode(rawTerm)
    if (!term) {
      setIsSearchModalOpen(true)
      return
    }
    const product = await getProductByBarcodeAction(term)
    if (product) {
      cartManager.addProductToCart(product as Product)
      setSearchTerm('')
      setIsSearchModalOpen(false)
      toast({ title: 'Producto agregado', description: product.name })
    } else {
      setSearchTerm(term)
      setIsSearchModalOpen(true)
    }
  }

  const handleProductSelection = (product: Product) => {
    cartManager.addProductToCart(product)
    setIsSearchModalOpen(false)
    setSearchTerm('')
  }

  const displayData = getBillingDisplayData({
    viewing: browser.viewing,
    invoiceNumber: currentInvoiceNumber,
    cashierName: initial.user?.name,
    cart,
    total: cartTotals.total,
    hasOpenCashRegister,
  })
  // The sale is saved on the open cash register: without one, products can't be loaded
  const canSell = hasOpenCashRegister && !browser.viewing

  return (
    <div className="h-full min-h-0">
      {/* One surface, two zones: products (left) | totals (right). No nested cards. */}
      <div className="flex min-h-full flex-col overflow-hidden lg:grid lg:h-full lg:min-h-0 lg:grid-cols-[minmax(0,1fr)_21.25rem]">
        <section className="flex min-h-0 flex-1 flex-col lg:border-r">
          <BillingHeader
            isViewing={!!browser.viewing}
            canGoPrevious={browser.canGoPrevious}
            canGoNext={browser.canGoNext}
            navLoading={browser.navLoading}
            onPrevious={browser.goPrevious}
            onNext={browser.goNext}
            onCurrent={browser.goCurrent}
            displayData={displayData}
          />
          <BillingSearchBar
            value={searchTerm}
            onChange={setSearchTerm}
            onSearch={() => searchByCode(searchTerm)}
            onScan={searchByCode}
            disabled={!canSell}
          />
          {!hasOpenCashRegister && !browser.viewing && <NoCashRegisterNotice />}
          <BillingTable
            items={displayData.items}
            isCurrentSale={displayData.isCurrentSale}
            lastAddedProductId={cartManager.lastAddedProductId}
            handleQuantityChange={cartManager.handleQuantityChange}
            handleRemoveItem={cartManager.handleRemoveItem}
          />
        </section>

        <aside className="flex min-h-0 flex-col border-t lg:overflow-auto lg:border-t-0">
          <BillingSummary
            displayData={displayData}
            cart={cart}
            iva5PercentAmount={cartTotals.iva5PercentAmount}
            iva10PercentAmount={cartTotals.iva10PercentAmount}
            total={cartTotals.total}
            customerRuc={customerRuc}
            customerInfo={customerInfo}
            handleCustomerRucChange={handleCustomerRucChange}
            isPaymentModalOpen={payment.isPaymentModalOpen}
            setIsPaymentModalOpen={payment.setIsPaymentModalOpen}
            isCancelModalOpen={payment.isCancelModalOpen}
            setIsCancelModalOpen={payment.setIsCancelModalOpen}
            handleConfirmPayment={payment.handleConfirmPayment}
            handleConfirmCancel={payment.handleConfirmCancel}
            currentInvoiceNumber={currentInvoiceNumber}
            formatParaguayanCurrency={formatParaguayanCurrency}
          />
        </aside>
      </div>

      <AdminAuthorizationDialog
        request={cartManager.pendingRemoval}
        onConfirm={cartManager.confirmRemoval}
        onCancel={cartManager.cancelRemoval}
      />

      <ProductSearchModal
        isOpen={isSearchModalOpen}
        onClose={() => setIsSearchModalOpen(false)}
        onProductSelect={handleProductSelection}
        initialSearchTerm={searchTerm}
      />
    </div>
  )
}

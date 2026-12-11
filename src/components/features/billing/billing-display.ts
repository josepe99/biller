import type { SaleView } from '@/lib/actions/saleActions'
import type { CartItem } from '@/lib/types'

/**
 * What the billing header/table/summary show: a processed invoice being browsed (read-only)
 * or the sale being built. Pure function, so it's trivial to reason about and test.
 */
export function getBillingDisplayData({
  viewing,
  invoiceNumber,
  cashierName,
  cart,
  total,
  hasOpenCashRegister,
}: {
  viewing: SaleView | null
  invoiceNumber: string
  cashierName: string | undefined
  cart: CartItem[]
  total: number
  hasOpenCashRegister: boolean
}) {
  // There is no "closed checkout" field in the schema; the POS never blocked on it.
  const checkoutClosed = false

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
      checkoutClosed,
      hasOpenCashRegister,
    }
  }
  return {
    invoiceNumber,
    cashier: cashierName,
    items: cart,
    total,
    isCurrentSale: true,
    checkoutClosed,
    hasOpenCashRegister,
  }
}

export type BillingDisplayData = ReturnType<typeof getBillingDisplayData>

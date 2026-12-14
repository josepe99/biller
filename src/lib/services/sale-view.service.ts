import type { SaleView } from '@biller/pos-core'
import { SaleController } from '@/lib/controllers/sale.controller'

/**
 * Read-only snapshot of one of a user's invoices with its neighbours (previous / next).
 * Without `saleNumber` it returns the user's most recent invoice. `userId` must come from the
 * session on the server; this function never reads cookies, so tests and the sync code can call it.
 */
export async function loadSaleView(userId: string, saleNumber?: string | null): Promise<SaleView | null> {
  const saleController = new SaleController()
  const number = saleNumber || (await saleController.getLatestSaleNumber(userId))
  if (!number) return null

  const sale = await saleController.getBySaleNumber(number)
  if (!sale) return null

  const { previous, next } = await saleController.getNeighbors(
    { id: sale.id, createdAt: sale.createdAt },
    // Neighbours within the invoice's own cashier, so a shared link keeps working for other viewers
    { userId: sale.userId },
  )

  return {
    saleNumber: sale.saleNumber,
    date: sale.createdAt.toISOString(),
    status: sale.status,
    cashier: [sale.user?.name, sale.user?.lastname].filter(Boolean).join(' '),
    customerName: sale.customer?.name ?? null,
    customerRuc: sale.customer?.ruc ?? null,
    notes: sale.notes ?? null,
    subtotal: sale.subtotal,
    tax: sale.tax,
    discount: sale.discount ?? 0,
    total: sale.total,
    items: sale.saleItems.map((item) => ({
      id: item.id,
      barcode: item.product?.barcode ?? '',
      name: item.product?.name ?? 'Producto',
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      unitPriceWithIVA: item.unitPrice,
      // Same field names as a cart line, so the table renders old + new price identically
      price: item.listPrice ?? item.unitPrice,
      discountPercent: item.discountPercent ?? 0,
      unity: item.product?.unity ?? 'UN',
      ivaType: item.product?.iva === 5 ? ('IVA 5%' as const) : ('IVA 10%' as const),
    })),
    previous,
    next,
  }
}

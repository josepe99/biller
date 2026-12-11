"use server"

import { SaleController } from '@/lib/controllers/sale.controller'
import { getCurrentUserId } from '@/lib/utils/current-user'
import type {
  InvoiceCashierOption,
  InvoiceListItem,
  InvoiceListResponse,
  InvoiceQuery,
  InvoiceStatus,
} from '@/lib/types/invoices'

export async function getSalesHistoryAction(userId: string, limit = 50, offset = 0) {
  const saleController = new SaleController()
  return saleController.getSalesHistory(userId, limit, offset)
}

export interface InvoiceHistoryRow {
  id: string
  saleNumber: string
  createdAt: string
  subtotal: number
  tax: number
  total: number
  status: string
  customer: { name: string | null; ruc: string | null } | null
  /** Invoice just before this one (older) in the same list, or null. */
  previousSaleNumber: string | null
  /** Invoice just after this one (newer) in the same list, or null. */
  nextSaleNumber: string | null
}

/** Fast, lightweight data for the billing history modal. */
export async function getInvoiceHistoryAction(userId: string, query = ''): Promise<InvoiceHistoryRow[]> {
  const saleController = new SaleController()
  const q = query.trim()
  const limit = 50
  // Fetch one extra row so the last item knows its "previous" (older) invoice.
  const fetched = q
    ? await saleController.searchSalesSummary(q, limit + 1)
    : userId
      ? await saleController.getSalesHistorySummary(userId, limit + 1)
      : []
  const rows = fetched.slice(0, limit)
  return rows.map((s, i) => ({
    // list is newest-first: the row above is newer ("next"), the row below is older ("previous")
    nextSaleNumber: i > 0 ? fetched[i - 1].saleNumber : null,
    previousSaleNumber: fetched[i + 1]?.saleNumber ?? null,
    id: s.id,
    saleNumber: s.saleNumber,
    createdAt: s.createdAt.toISOString(),
    subtotal: s.subtotal,
    tax: s.tax,
    total: s.total,
    status: s.status,
    customer: s.customer ? { name: s.customer.name, ruc: s.customer.ruc } : null,
  }))
}

export interface SaleViewItem {
  id: string
  barcode: string
  name: string
  quantity: number
  unitPrice: number
  /** Price actually charged (after discount) */
  unitPriceWithIVA: number
  /** Price before the product discount (same as unitPriceWithIVA when none) */
  price: number
  /** Product discount applied to this line, in % (0 = none) */
  discountPercent: number
  unity: string
  ivaType: 'IVA 5%' | 'IVA 10%'
}

/** Read-only snapshot of an invoice for the billing home page, with its neighbours. */
export interface SaleView {
  saleNumber: string
  date: string
  status: string
  cashier: string
  customerName: string | null
  customerRuc: string | null
  notes: string | null
  subtotal: number
  tax: number
  discount: number
  total: number
  items: SaleViewItem[]
  /** Invoice just before this one (older), same cashier. */
  previous: string | null
  /** Invoice just after this one (newer), same cashier. */
  next: string | null
}

/**
 * Loads one of the logged-in user's invoices to browse it in read-only mode.
 * Without `saleNumber` returns the user's most recent invoice.
 */
export async function getSaleViewAction(saleNumber?: string | null): Promise<SaleView | null> {
  const userId = await getCurrentUserId()
  if (!userId) return null

  const saleController = new SaleController()
  const number = saleNumber || (await saleController.getLatestSaleNumber(userId))
  if (!number) return null

  const sale = await saleController.getBySaleNumber(number)
  if (!sale) return null

  const { previous, next } = await saleController.getNeighbors(
    { id: sale.id, createdAt: sale.createdAt },
    // Neighbours within the invoice's own cashier, so a shared link keeps working for other viewers
    { userId: sale.userId }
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
      ivaType: item.product?.iva === 5 ? 'IVA 5%' : 'IVA 10%',
    })),
    previous,
    next,
  }
}

export async function searchSalesAction(query: string, limit = 20) {
  const saleController = new SaleController()
  return saleController.searchSales(query, limit)
}

export async function createSaleAction(data: Parameters<SaleController['create']>[0]) {
  const saleController = new SaleController()
  return saleController.create(data)
}

export async function getSaleBySaleNumber(saleNumber: string) {
  const saleController = new SaleController()
  const sale = await saleController.getBySaleNumber(saleNumber)
  if (!sale?.user) return sale
  // Never expose the cashier's password hash to the client
  const { password: _password, ...user } = sale.user
  return { ...sale, user } as typeof sale
}

export async function getInvoicesAction(query: InvoiceQuery = {}): Promise<InvoiceListResponse> {
  const saleController = new SaleController()
  const { limit = 50, offset = 0, ...filters } = query
  const { sales, totalCount } = await saleController.getInvoices(filters, limit, offset)

  const invoices: InvoiceListItem[] = (sales ?? []).map((sale: any) => {
    const createdAt = sale?.createdAt instanceof Date ? sale.createdAt.toISOString() : new Date().toISOString()
    const status = (sale?.status ?? 'PENDING') as InvoiceStatus

    return {
      id: String(sale?.id ?? ''),
      saleNumber: String(sale?.saleNumber ?? ''),
      total: Number(sale?.total ?? 0),
      subtotal: Number(sale?.subtotal ?? 0),
      tax: Number(sale?.tax ?? 0),
      discount: Number(sale?.discount ?? 0),
      status,
      createdAt,
      cashier: {
        id: String(sale?.user?.id ?? ''),
        name: String(sale?.user?.name ?? 'Sin asignar'),
        lastname: sale?.user?.lastname ?? null,
      },
      customer: sale?.customer
        ? {
            id: String(sale.customer.id ?? ''),
            name: sale.customer.name ?? null,
            ruc: sale.customer.ruc ?? null,
          }
        : null,
      checkout: sale?.checkout
        ? {
            id: String(sale.checkout.id ?? ''),
            name: sale.checkout.name ?? null,
          }
        : null,
    }
  })

  return {
    invoices,
    totalCount: Number(totalCount ?? 0),
  }
}

export async function getInvoiceCashiersAction(): Promise<InvoiceCashierOption[]> {
  const saleController = new SaleController()
  const cashiers = await saleController.getInvoiceCashiers()
  
  return (cashiers ?? []).map((cashier: any) => ({
    id: String(cashier?.id ?? ''),
    name: String(cashier?.name ?? 'Sin asignar'),
    lastname: cashier?.lastname ?? null,
  }))
}

/**
 * Updates the status of a sale
 */
export async function updateSaleStatusAction(saleId: string, status: string) {
  try {
    const saleController = new SaleController()
    const result = await saleController.updateStatus(saleId, status)
    return { success: true, sale: result }
  } catch (error) {
    console.error('Error updating sale status:', error)
    throw new Error('Failed to update sale status')
  }
}

/**
 * Updates the notes of a sale
 */
export async function updateSaleNotesAction(saleId: string, notes: string) {
  try {
    const saleController = new SaleController()
    const result = await saleController.updateNotes(saleId, notes)
    return { success: true, sale: result }
  } catch (error) {
    console.error('Error updating sale notes:', error)
    throw new Error('Failed to update sale notes')
  }
}

/**
 * Updates both status and notes of a sale
 */
export async function updateSaleAction(saleId: string, data: { status?: string; notes?: string }) {
  try {
    const saleController = new SaleController()
    const result = await saleController.updateSale(saleId, data)
    return { success: true, sale: result }
  } catch (error) {
    console.error('Error updating sale:', error)
    throw new Error('Failed to update sale')
  }
}

"use server"

import { requireAccess } from '@/lib/utils/guard'
import { SaleController } from '@/lib/controllers/sale.controller'
import { getCurrentUserId } from '@/lib/utils/current-user'
import type { SaleView, SaleViewItem } from '@biller/pos-core'
import { loadSaleView } from '@/lib/services/sale-view.service'
import type {
  InvoiceCashierOption,
  InvoiceListItem,
  InvoiceListResponse,
  InvoiceQuery,
  InvoiceStatus,
} from '@/lib/types/invoices'

export async function getSalesHistoryAction(userId: string, limit = 50, offset = 0) {
  await requireAccess('sales:read')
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
  await requireAccess('sales:read')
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

// Read-only snapshot of an invoice (with its neighbours); defined in pos-core, shared with the edge.
export type { SaleView, SaleViewItem }

/**
 * Loads one of the logged-in user's invoices to browse it in read-only mode.
 * Without `saleNumber` returns the user's most recent invoice.
 */
export async function getSaleViewAction(saleNumber?: string | null): Promise<SaleView | null> {
  await requireAccess('sales:read', 'sales:create')
  const userId = await getCurrentUserId()
  if (!userId) return null
  return loadSaleView(userId, saleNumber)
}

export async function searchSalesAction(query: string, limit = 20) {
  await requireAccess('sales:read', 'creditNotes:create')
  const saleController = new SaleController()
  return saleController.searchSales(query, limit)
}

export async function createSaleAction(data: Parameters<SaleController['create']>[0]) {
  const actor = await requireAccess('sales:create')
  data = { ...data, userId: actor.id }
  const saleController = new SaleController()
  return saleController.create(data)
}

export async function getSaleBySaleNumber(saleNumber: string) {
  await requireAccess('sales:read', 'creditNotes:create')
  const saleController = new SaleController()
  // The datasource never selects the cashier's password hash
  return saleController.getBySaleNumber(saleNumber)
}

export async function getInvoicesAction(query: InvoiceQuery = {}): Promise<InvoiceListResponse> {
  await requireAccess('sales:read')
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
  await requireAccess('sales:read')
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
  await requireAccess('sales:update')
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
  await requireAccess('sales:update')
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
  await requireAccess('sales:update')
  try {
    const saleController = new SaleController()
    const result = await saleController.updateSale(saleId, data)
    return { success: true, sale: result }
  } catch (error) {
    console.error('Error updating sale:', error)
    throw new Error('Failed to update sale')
  }
}

import type { DraftView } from '@/lib/controllers/saleDraft.controller'
import type { SaleView } from '@/lib/actions/saleActions'

/** Checkout fields the POS needs (invoice number preview). */
export interface BillingCheckout {
  id: string
  invoicePrefix: string
  invoiceMiddle: string
  invoiceSequence: number
}

/**
 * Everything the billing screen needs for its first render, resolved on the server so the page
 * arrives complete (no client-side waterfall of user → cash register → draft → invoice number).
 */
export interface BillingInitialData {
  user: { id: string; name: string } | null
  cashRegister: { id: string } | null
  checkout: BillingCheckout | null
  /** Open draft sale (persisted cart + customer), restored after a reload. */
  draft: DraftView | null
  /** Invoice opened read-only through `?sale=` (shareable link). */
  viewing: SaleView | null
}

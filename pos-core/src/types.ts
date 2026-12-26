/**
 * Types shared by the cloud app (Next), the POS single-page app and, through the OpenAPI contract,
 * the Rust edge server. Pure TypeScript: no React, no Next, no Prisma.
 *
 * The shapes are the ones the cloud already returns today (saleDraft controller, saleActions,
 * customer/product actions). Do not invent fields here: change the source of truth first.
 */

/** Operation result. Mutations never throw: they return `ok: false` with a code and a Spanish message. */
export type Result<T> = { ok: true; data: T } | { ok: false; code: string; message: string }

export interface Paginated<T> {
  items: T[]
  totalCount: number
  page: number
  pageSize: number
  totalPages: number
}

/** Product as the POS shows and sells it. Prices are whole guaraníes, stored WITH IVA. */
export interface Product {
  id: string
  barcode: string
  name: string
  /** Price with IVA included */
  price: number
  /** What the product costs the shop; only sent to who may edit products */
  cost?: number | null
  stock: number
  category: string
  /** IVA rate in %: 5 or 10 (anything else is treated as 10) */
  iva: number
  /** Product discount in % (0 or missing = none) */
  discount?: number
  /** Unit of measure: UN, KG, G, L, ML, PACK, CAJA, DOC, PAR, M, CM, MM, OTRO (Prisma `ProductUnity`) */
  unity: string
}

/** What `calculateItemDetails` returns for one cart line. */
export interface CartLineDetails {
  quantity: number
  /** Line base without IVA */
  subtotal: number
  unitPriceWithIVA: number
  unitIVAAmount: number
  lineTotalWithIVA: number
  lineIVAAmount: number
  discountPercent: number
  lineDiscountAmount: number
}

/** A product in the cart with its computed line values. */
export interface CartItem extends Product, Omit<CartLineDetails, 'discountPercent' | 'lineDiscountAmount'> {
  /** Product discount (%) applied to this line, 0 when none */
  discountPercent?: number
  /** Savings of the whole line: quantity * (list price - discounted price) */
  lineDiscountAmount?: number
}

/** The open POS cart as the server persists it (a DRAFT sale). */
export interface DraftView {
  id: string
  customer: { id: string; name: string; ruc: string | null; email: string | null } | null
  items: { productId: string; quantity: number; product: Product }[]
}

export interface DraftPayment {
  /** PaymentMethod enum value, e.g. CASH, DEBIT_CARD, CREDIT_CARD, QR_PAYMENT... */
  method: string
  amount: number
  /** Voucher of a non-cash payment */
  voucherIdentifier?: string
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

/** Read-only snapshot of an invoice, with its neighbours (same cashier). */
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
  /** Invoice just before this one (older), same cashier */
  previous: string | null
  /** Invoice just after this one (newer), same cashier */
  next: string | null
}

export interface CustomerSuggestion {
  id: string
  name: string
  ruc: string | null
  phone: string | null
}

export interface CustomerRecord {
  id: string
  name: string
  email?: string | null
  phone?: string | null
  address?: string | null
  ruc?: string | null
}

/** What the payment dialog needs to know about the card terminal (never keys). */
export interface PosTerminalPublicConfig {
  enabled: boolean
  provider?: string
  timeoutSeconds: number
  /** Payment methods that are sent to the terminal automatically */
  methods: Record<string, boolean>
}

export interface PosTerminalChargeInput {
  method: string
  amount: number
  invoiceNumber: string
  /** Position among the payments with the same method and amount (0 for the first) */
  slot?: number
}

export interface PosTerminalChargeResult {
  /** error: certainly not charged | unknown: no answer, it may have been charged */
  status: 'approved' | 'declined' | 'error' | 'unknown'
  authorizationCode?: string
  reference?: string
  message?: string
}

import type {
  CustomerRecord,
  CustomerSuggestion,
  DraftPayment,
  DraftView,
  Paginated,
  PosTerminalChargeInput,
  PosTerminalChargeResult,
  PosTerminalPublicConfig,
  Product,
  Result,
  SaleView,
} from './types'

export interface ProductSearch {
  search?: string
  page?: number
  pageSize?: number
}

/**
 * Port between the POS screens and "the server". Two implementations:
 *  - cloud (Next): `ServerActionsPosApi`, calls the existing Server Actions;
 *  - edge (Rust):  `HttpPosApi`, calls the local server's REST API (phase 3+).
 * The POS components and hooks only know this interface, so the same UI runs in both.
 *
 * Conventions (they mirror what the cloud does today):
 *  - Cart (`draft`) operations RETURN a `Result` and never throw, so the real Spanish message reaches the cashier.
 *  - Reads return the value (or null) and THROW when the server cannot be reached.
 *  - The user and the cash register are always resolved on the server from the session, never sent by the client.
 */
export interface PosApi {
  draft: {
    /** Open cart of the logged-in user on their open cash register (null if there is none yet). */
    get(): Promise<Result<DraftView | null>>
    addItem(productId: string, quantity?: number): Promise<Result<DraftView>>
    /** Quantity 0 removes the product and needs an admin password. */
    setQuantity(productId: string, quantity: number, adminPassword?: string): Promise<Result<DraftView>>
    removeItem(productId: string, adminPassword: string): Promise<Result<DraftView>>
    setCustomer(customerId: string | null): Promise<Result<DraftView>>
    /** Assigns the real invoice number and records the payments. */
    charge(payments: DraftPayment[]): Promise<Result<{ saleNumber: string }>>
  }
  catalog: {
    productByBarcode(code: string): Promise<Product | null>
    searchProducts(query: ProductSearch): Promise<Paginated<Product>>
    suggestCustomers(query: string): Promise<CustomerSuggestion[]>
    customerByRuc(ruc: string): Promise<CustomerRecord | null>
  }
  sales: {
    /** One of the user's invoices (the latest one when `saleNumber` is empty), with its neighbours. */
    view(saleNumber?: string | null): Promise<SaleView | null>
  }
  settings: {
    /** true when the invoice will be emailed to customers that have an email */
    invoiceEmailConfigured(): Promise<boolean>
    /** Card terminal configuration (no keys). Null/disabled on the edge. */
    posTerminal(): Promise<PosTerminalPublicConfig | null>
    chargeWithTerminal(input: PosTerminalChargeInput): Promise<PosTerminalChargeResult>
  }
}

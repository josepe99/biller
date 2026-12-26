/** Guaraníes have no cents: every stored amount is a whole number. */

/** Amount columns per model; the Prisma client rounds them on every write. */
export const MONEY_FIELDS: Record<string, readonly string[]> = {
  Product: ['price', 'cost'],
  Sale: ['total', 'subtotal', 'tax', 'discount'],
  SaleItem: ['unitPrice', 'total', 'listPrice', 'unitCost'],
  CreditNote: ['total'],
  CreditNoteItem: ['unitPrice', 'total'],
  Transaction: ['amount'],
  CashRegister: ['initialCash'],
}

/** Rounds the IVA and derives the subtotal from it, so both keep adding up to the total. */
export function wholeTotals<T extends { total: number; tax?: number; subtotal: number }>(totals: T): T {
  if (totals.tax === undefined) return totals
  const total = Math.round(totals.total)
  const tax = Math.round(totals.tax)
  return { ...totals, total, tax, subtotal: total - tax }
}

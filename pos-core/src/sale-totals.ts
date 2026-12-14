/** One live line of a sale, as it is stored when the cart is charged. */
export interface SaleLineForTotals {
  /** Line total with IVA, at the price frozen when the product was scanned */
  total: number
  /** IVA rate of the product: 5 or 10 (anything else counts as 10) */
  iva: number
  /** Unit price actually charged (after discount) */
  unitPrice: number
  /** Price before the product discount; null on old sales */
  listPrice: number | null
  quantity: number
}

/**
 * Totals stamped on a sale when it is charged. The stored prices include IVA:
 * IVA 10% = total / 11, IVA 5% = total / 21. `discount` is what the product discounts saved.
 * Moved here from the sale draft controller so the Rust edge can reproduce it exactly.
 */
export function computeSaleTotals(lines: SaleLineForTotals[]): {
  total: number
  subtotal: number
  tax: number
  discount: number
} {
  let total = 0
  let tax = 0
  let discount = 0
  for (const line of lines) {
    total += line.total
    tax += line.total / (line.iva === 5 ? 21 : 11)
    discount += ((line.listPrice ?? line.unitPrice) - line.unitPrice) * line.quantity
  }
  return { total, subtotal: total - tax, tax, discount }
}

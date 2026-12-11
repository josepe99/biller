/**
 * Display names for payment methods.
 * The app uses two spellings of the same method:
 *  - camelCase keys in cash register JSON (expectedMoney / missingMoney): `creditCard`
 *  - Prisma enum values on transactions: `CREDIT_CARD`
 * `getPaymentMethodLabel` accepts either.
 */
export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: 'Efectivo',
  debitCard: 'Tarjeta de Débito',
  creditCard: 'Tarjeta de Crédito',
  tigoMoney: 'Tigo Money',
  personalPay: 'Personal Pay',
  bankTransfer: 'Transferencia Bancaria',
  qrPayment: 'Pago con QR',
  crypto: 'Criptomonedas',
  cheque: 'Cheque',
  other: 'Otros',
}

/** CREDIT_CARD / credit_card / "credit card" -> creditCard */
export function toPaymentMethodKey(method: string): string {
  const parts = method
    .trim()
    .replace(/([a-z])([A-Z])/g, '$1_$2') // keep camelCase boundaries
    .toLowerCase()
    .split(/[_\s-]+/)
    .filter(Boolean)
  return parts.map((p, i) => (i === 0 ? p : p[0].toUpperCase() + p.slice(1))).join('')
}

/** "creditCard" -> "Tarjeta de Crédito", "CASH" -> "Efectivo". Unknown methods get a readable fallback. */
export function getPaymentMethodLabel(method: string | null | undefined): string {
  if (!method) return 'Método'
  const key = toPaymentMethodKey(method)
  if (PAYMENT_METHOD_LABELS[key]) return PAYMENT_METHOD_LABELS[key]
  // Fallback: "someNewMethod" -> "Some New Method"
  return key
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/^./, (c) => c.toUpperCase())
}

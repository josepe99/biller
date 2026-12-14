/**
 * Invoice number: `PPP-MMM-SSSSSSS` (prefix, middle, 7-digit sequence).
 * Pure functions moved here from src/lib/utils/invoice-generator.ts (which re-exports them).
 */

export interface InvoiceNumberConfig {
  /** First 3 digits */
  prefix?: string
  /** Middle 3 digits */
  middle?: string
  /** Sequence. NOTE: `generateInvoiceNumber` prints `sequence + 1` (the checkout stores the LAST USED one). */
  sequence: number
}

export function generateInvoiceNumber(config: InvoiceNumberConfig): string {
  const prefix = (config.prefix || '001').padStart(3, '0')
  const middle = (config.middle || '001').padStart(3, '0')
  const sequence = (config.sequence + 1).toString().padStart(7, '0')
  return `${prefix}-${middle}-${sequence}`
}

export function parseInvoiceNumber(invoiceNumber: string): InvoiceNumberConfig | null {
  const match = invoiceNumber.match(/^(\d{3})-(\d{3})-(\d{7})$/)
  if (!match) return null
  return { prefix: match[1], middle: match[2], sequence: parseInt(match[3]) }
}

export function isValidInvoiceNumber(invoiceNumber: string): boolean {
  return /^\d{3}-\d{3}-\d{7}$/.test(invoiceNumber)
}

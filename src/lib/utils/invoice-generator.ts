/**
 * Invoice number generator utilities
 * Format: xxx-xxx-zzzzzzz
 * Where:
 * - xxx: Prefix (configurable, default: 001)
 * - xxx: Middle (configurable, default: 001) 
 * - zzzzzzz: Sequential number (7 digits)
 */

// The pure number functions live in pos-core (shared with the POS app and mirrored by the Rust edge).
import { generateInvoiceNumber, type InvoiceNumberConfig } from '@biller/pos-core'
export { generateInvoiceNumber, parseInvoiceNumber, isValidInvoiceNumber } from '@biller/pos-core'
export type { InvoiceNumberConfig } from '@biller/pos-core'

/**
 * Get next sequence number from database
 * This should be called from the server side
 */
export async function getNextInvoiceSequence(): Promise<number> {
  // This will be implemented with actual database logic
  // For now, return a mock sequence
  const timestamp = Date.now()
  const randomPart = Math.floor(Math.random() * 1000)
  return (timestamp % 1000000) + randomPart
}

/**
 * Generate complete invoice data with sequence
 */
export async function generateInvoiceData(config?: Partial<InvoiceNumberConfig>) {
  const sequence = await getNextInvoiceSequence()
  const fullConfig: InvoiceNumberConfig = {
    prefix: config?.prefix || '001',
    middle: config?.middle || '001',
    sequence
  }
  
  return {
    saleNumber: generateInvoiceNumber(fullConfig),
    invoicePrefix: fullConfig.prefix,
    invoiceMiddle: fullConfig.middle,
    invoiceSequence: fullConfig.sequence
  }
}

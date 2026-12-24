'use server'

import { requireAccess } from '@/lib/utils/guard'
import { cookies } from 'next/headers'
import { prepareInvoiceEmail } from '@/lib/services/invoice-email.service'
import { getActiveEmailConfig } from '@/lib/services/connections.service'

/* The sender mailbox is the default EMAIL connection (collection `Connection`), not .env. */

/**
 * True when an enabled EMAIL connection with host, user and password exists in the database.
 * Only the boolean is returned: the credentials never reach the browser.
 */
export async function isInvoiceEmailConfiguredAction(): Promise<boolean> {
  await requireAccess()
  try {
    return (await getActiveEmailConfig()) !== null
  } catch (error) {
    console.error('Error checking email configuration:', error)
    return false
  }
}

/**
 * Builds (does not send) the invoice email: if the customer has an email, gets the INVOICE template and
 * returns the subject/html/text/recipients. Sending happens after a sale is charged (`sendInvoiceEmail`).
 */
export async function prepareInvoiceEmailAction(saleNumber: string) {
  await requireAccess('sales:read')
  if (!(await cookies()).get('sessionId')?.value) {
    return { ready: false as const, reason: 'UNAUTHORIZED' as const }
  }
  try {
    return await prepareInvoiceEmail(saleNumber)
  } catch (error) {
    console.error('Error preparing invoice email:', error)
    return { ready: false as const, reason: 'ERROR' as const }
  }
}

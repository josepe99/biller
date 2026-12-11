'use server'

import { cookies } from 'next/headers'
import { prepareInvoiceEmail } from '@/lib/services/invoice-email.service'
import { getActiveEmailConfig, getEmailConnection, saveEmailConnection } from '@/lib/services/connections.service'

/* The sender mailbox is the default EMAIL connection (collection `Connection`), not .env. */

/**
 * True when an enabled EMAIL connection with host, user and password exists in the database.
 * Only the boolean is returned: the credentials never reach the browser.
 */
export async function isInvoiceEmailConfiguredAction(): Promise<boolean> {
  try {
    return (await getActiveEmailConfig()) !== null
  } catch (error) {
    console.error('Error checking email configuration:', error)
    return false
  }
}

/**
 * Invoice email, steps 1-2 only (sending is not built yet): if the customer has an email, gets the
 * INVOICE template and returns the html/text/recipients ready to send. Otherwise `ready: false`.
 */
export async function prepareInvoiceEmailAction(saleNumber: string) {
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

/** Admin form data: the password is NEVER returned, only whether one is stored. */
export async function getEmailSenderAction(): Promise<{ email: string; passwordSet: boolean }> {
  try {
    const { config } = await getEmailConnection()
    return { email: config.user, passwordSet: config.password.length > 0 }
  } catch {
    return { email: '', passwordSet: false }
  }
}

/** Saves the sender mailbox. An empty password keeps the stored one. */
export async function saveEmailSenderAction(input: { email: string; password?: string }) {
  if (!(await cookies()).get('sessionId')?.value) {
    return { success: false as const, error: 'No autorizado' }
  }
  const email = (input.email ?? '').trim()
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { success: false as const, error: 'El correo no es válido' }
  }
  try {
    const saved = await saveEmailConnection({ email, password: input.password })
    return { success: true as const, email: saved.user, passwordSet: saved.password.length > 0 }
  } catch (error) {
    console.error('Error saving email sender:', error)
    return { success: false as const, error: 'No se pudo guardar el correo' }
  }
}

'use server'

import { currentCompanyId } from '@/lib/prisma'
import { runAsCompany } from '@/lib/tenant/context'
import { requireAccess } from '@/lib/utils/guard'
import { CustomError } from '@/lib/error/custom-error'
import { cookies } from 'next/headers'
import { after } from 'next/server'
import { SessionController } from '@/lib/controllers/session.controller'
import {
  SaleDraftController,
  type DraftPayment,
  type DraftView,
} from '@/lib/controllers/saleDraft.controller'
import { sendInvoiceEmail } from '@/lib/services/invoice-email-sender.service'

/**
 * Server actions of the persisted POS cart (DRAFT sale). They return a result instead of throwing,
 * so the real message (e.g. "Contraseña de administrador incorrecta.") reaches the cashier also in
 * production, where Next.js hides thrown error messages.
 */
export type DraftResult<T> = { ok: true; data: T } | { ok: false; code: string; message: string }

async function run<T>(fn: (controller: SaleDraftController) => Promise<T>): Promise<DraftResult<T>> {
  // A valid session only (validateSession rejects expired / logged-out sessions)
  const sessionId = (await cookies()).get('sessionId')?.value
  const session = sessionId ? await new SessionController().validateSession(sessionId).catch(() => null) : null
  const userId = session?.userId
  if (!userId) {
    return { ok: false, code: 'SESSION_EXPIRED', message: 'Tu sesión venció. Inicia sesión nuevamente.' }
  }
  try {
    return { ok: true, data: await fn(new SaleDraftController(userId)) }
  } catch (error) {
    if (error instanceof CustomError) return { ok: false, code: error.code, message: error.message }
    console.error('Sale draft action failed:', error)
    return { ok: false, code: 'UNEXPECTED', message: 'No se pudo completar la operación.' }
  }
}

export async function getSaleDraftAction(): Promise<DraftResult<DraftView | null>> {
  await requireAccess('sales:create')
  return run((c) => c.get())
}

export async function addSaleDraftItemAction(productId: string, quantity = 1) {
  await requireAccess('sales:create')
  return run((c) => c.addItem(productId, quantity))
}

/** Changing the quantity is free; quantity 0 removes the product and needs `adminPassword`. */
export async function setSaleDraftItemQuantityAction(productId: string, quantity: number, adminPassword?: string) {
  await requireAccess('sales:create')
  return run((c) => c.setQuantity(productId, quantity, adminPassword))
}

export async function removeSaleDraftItemAction(productId: string, adminPassword: string) {
  await requireAccess('sales:create')
  return run((c) => c.removeItem(productId, adminPassword))
}

export async function setSaleDraftCustomerAction(customerId: string | null) {
  await requireAccess('sales:create')
  return run((c) => c.setCustomer(customerId))
}

export async function chargeSaleDraftAction(payments: DraftPayment[]) {
  await requireAccess('sales:create')
  const result = await run((c) => c.charge(payments))
  if (result.ok) {
    const { saleNumber } = result.data
    const companyId = await currentCompanyId()
    // After the response: the cashier never waits for the email, and a failed send keeps the sale
    after(() => runAsCompany(companyId, async () => {
      try {
        const sent = await sendInvoiceEmail(saleNumber)
        if (sent.status === 'failed') console.error(`[invoice-email] ${saleNumber} not sent:`, sent.failures)
        else if (sent.status === 'skipped') console.info(`[invoice-email] ${saleNumber} skipped: ${sent.reason}`)
      } catch (error) {
        console.error(`[invoice-email] ${saleNumber} failed:`, error)
      }
    }))
  }
  return result
}

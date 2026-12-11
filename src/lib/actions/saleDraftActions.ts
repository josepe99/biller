'use server'

import { CustomError } from '@/lib/error/custom-error'
import { getCurrentUserId } from '@/lib/utils/current-user'
import {
  SaleDraftController,
  type DraftPayment,
  type DraftView,
} from '@/lib/controllers/saleDraft.controller'

/**
 * Server actions of the persisted POS cart (DRAFT sale). They return a result instead of throwing,
 * so the real message (e.g. "Contraseña de administrador incorrecta.") reaches the cashier also in
 * production, where Next.js hides thrown error messages.
 */
export type DraftResult<T> = { ok: true; data: T } | { ok: false; code: string; message: string }

async function run<T>(fn: (controller: SaleDraftController) => Promise<T>): Promise<DraftResult<T>> {
  const userId = await getCurrentUserId()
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
  return run((c) => c.get())
}

export async function addSaleDraftItemAction(productId: string, quantity = 1) {
  return run((c) => c.addItem(productId, quantity))
}

/** Lowering the quantity needs `adminPassword` (it removes units from the sale). */
export async function setSaleDraftItemQuantityAction(productId: string, quantity: number, adminPassword?: string) {
  return run((c) => c.setQuantity(productId, quantity, adminPassword))
}

export async function removeSaleDraftItemAction(productId: string, adminPassword: string) {
  return run((c) => c.removeItem(productId, adminPassword))
}

export async function setSaleDraftCustomerAction(customerId: string | null) {
  return run((c) => c.setCustomer(customerId))
}

export async function chargeSaleDraftAction(payments: DraftPayment[]) {
  return run((c) => c.charge(payments))
}

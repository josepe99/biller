'use server'

import { requireAccess } from '@/lib/utils/guard'
import {
  POS_METHODS,
  toPublicPosConfig,
  type PosChargeResult,
  type PosMethod,
  type PosPublicConfig,
} from '@/lib/constants/pos'
import { chargeSaleOnPos } from '@/lib/services/pos/charge.service'
import { getPosConfig } from '@/lib/services/pos/pos.service'

/** What the payment dialog needs (no keys). */
export async function getPosPublicConfigAction(): Promise<PosPublicConfig> {
  await requireAccess()
  return toPublicPosConfig(await getPosConfig())
}

/** Charge one payment on the terminal and wait for the result. */
export async function chargeWithPosAction(input: {
  method: string
  amount: number
  invoiceNumber: string
  slot?: number
}): Promise<PosChargeResult> {
  const user = await requireAccess('sales:create')
  if (!(POS_METHODS as readonly string[]).includes(input.method)) {
    return { status: 'error', message: 'Método no soportado por el terminal.' }
  }
  return chargeSaleOnPos(user.id, {
    method: input.method as PosMethod,
    amount: Number(input.amount),
    invoiceNumber: String(input.invoiceNumber ?? ''),
    slot: Number(input.slot),
  })
}

'use server'

import { cookies } from 'next/headers'
import {
  POS_METHODS,
  toPublicPosConfig,
  type PosChargeResult,
  type PosMethod,
  type PosPublicConfig,
} from '@/lib/constants/pos'
import { chargeWithPos, getPosConfig } from '@/lib/services/pos/pos.service'

const hasSession = async () => !!(await cookies()).get('sessionId')?.value

/** What the payment dialog needs (no keys). */
export async function getPosPublicConfigAction(): Promise<PosPublicConfig> {
  return toPublicPosConfig(await getPosConfig())
}

/** Charge one payment on the terminal and wait for the result. */
export async function chargeWithPosAction(input: {
  method: string
  amount: number
  invoiceNumber: string
}): Promise<PosChargeResult> {
  if (!(await hasSession())) return { status: 'error', message: 'No autorizado' }
  if (!(POS_METHODS as readonly string[]).includes(input.method)) {
    return { status: 'error', message: 'Método no soportado por el terminal.' }
  }
  return chargeWithPos({
    method: input.method as PosMethod,
    amount: Number(input.amount),
    invoiceNumber: String(input.invoiceNumber ?? ''),
  })
}

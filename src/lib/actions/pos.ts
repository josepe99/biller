'use server'

import { cookies } from 'next/headers'
import {
  POS_METHODS,
  toPublicPosConfig,
  type PosChargeResult,
  type PosConfig,
  type PosMethod,
  type PosPublicConfig,
} from '@/lib/constants/pos'
import { chargeWithPos, getPosConfig, savePosConfig, testPos } from '@/lib/services/pos/pos.service'

const hasSession = async () => !!(await cookies()).get('sessionId')?.value

/** What the payment dialog needs (no keys). */
export async function getPosPublicConfigAction(): Promise<PosPublicConfig> {
  return toPublicPosConfig(await getPosConfig())
}

/** Admin form data: the private key is NEVER returned, only whether one is stored. */
export async function getPosAdminConfigAction(): Promise<{ config: PosConfig; privateKeySet: boolean }> {
  const config = await getPosConfig()
  return { config: { ...config, privateKey: '' }, privateKeySet: config.privateKey.length > 0 }
}

export async function updatePosConfigAction(values: Partial<PosConfig>) {
  if (!(await hasSession())) return { success: false as const, error: 'No autorizado' }
  try {
    const saved = await savePosConfig(values)
    return { success: true as const, config: { ...saved, privateKey: '' }, privateKeySet: saved.privateKey.length > 0 }
  } catch (error) {
    console.error('Error saving POS config:', error)
    return { success: false as const, error: 'No se pudo guardar la configuración del POS' }
  }
}

export async function testPosConnectionAction() {
  if (!(await hasSession())) return { ok: false, message: 'No autorizado' }
  return testPos()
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

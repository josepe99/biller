import type { Prisma } from '@prisma/client'
import { connectionController } from '@/lib/controllers/connection.controller'
import { DEFAULT_CONNECTION_NAME } from '@/lib/constants/connections'
import {
  normalizePosConfig,
  type PosChargeRequest,
  type PosChargeResult,
  type PosConfig,
} from '@/lib/constants/pos'
import { getPosAdapter } from './adapters'

/** Full config INCLUDING secrets. Server-side only. */
export async function getPosConfig(): Promise<PosConfig> {
  // The POS terminal is the default POS connection (collection `Connection`), not .env
  const row = await connectionController.getDefault('POS')
  return normalizePosConfig(row?.config)
}

/**
 * Saves the config. An empty `privateKey` keeps the stored one, so the key never has to
 * travel to the browser to be edited.
 */
export async function savePosConfig(values: Partial<PosConfig>): Promise<PosConfig> {
  const current = await getPosConfig()
  const incoming = normalizePosConfig(values)
  const next: PosConfig = {
    ...incoming,
    privateKey: incoming.privateKey ? incoming.privateKey : current.privateKey,
  }
  const row = await connectionController.getDefault('POS')
  await connectionController.upsert({
    type: 'POS',
    name: row?.name ?? DEFAULT_CONNECTION_NAME,
    description: row?.description ?? 'Terminal POS (tarjeta de crédito/débito y QR)',
    config: next as unknown as Prisma.InputJsonValue,
    // The admin switch lives in config.enabled; the connection itself stays ACTIVE
    status: row?.status ?? 'ACTIVE',
    isDefault: row?.isDefault ?? true,
  })
  return next
}

export async function testPos(): Promise<{ ok: boolean; message: string }> {
  const config = await getPosConfig()
  try {
    return await getPosAdapter(config).test()
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : 'Error desconocido' }
  }
}

/** Sends one payment to the terminal, enforcing the configuration and a timeout. */
export async function chargeWithPos(request: PosChargeRequest): Promise<PosChargeResult> {
  const config = await getPosConfig()
  if (!config.enabled) {
    return { status: 'error', message: 'El terminal POS no está habilitado.' }
  }
  if (!config.methods[request.method]) {
    return { status: 'error', message: 'Este método no está configurado para el terminal.' }
  }
  if (!(request.amount > 0)) {
    return { status: 'error', message: 'Monto inválido.' }
  }

  const adapter = getPosAdapter(config)
  const timeout = new Promise<PosChargeResult>((resolve) =>
    setTimeout(
      () => resolve({ status: 'error', message: 'Tiempo de espera agotado esperando el terminal.' }),
      config.timeoutSeconds * 1000,
    ),
  )
  try {
    return await Promise.race([adapter.charge(request), timeout])
  } catch (error) {
    console.error('[pos] charge failed:', error)
    return { status: 'error', message: 'No se pudo comunicar con el terminal.' }
  }
}

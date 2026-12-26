import type { Prisma } from '@prisma/client'
import { connectionController } from '@/lib/controllers/connection.controller'
import { DEFAULT_CONNECTION_NAME } from '@/lib/constants/connections'
import {
  normalizePosConfig,
  type PosConfig,
} from '@/lib/constants/pos'
import { getPosAdapter } from './adapters'

/** Full config INCLUDING secrets. Server-side only. */
export async function getPosConfig(): Promise<PosConfig> {
  // The POS terminal is the default POS connection (collection `Connection`), not .env
  const row = await connectionController.getDefault('POS')
  return normalizePosConfig(row?.config)
}

export async function testPos(): Promise<{ ok: boolean; message: string }> {
  const config = await getPosConfig()
  try {
    return await getPosAdapter(config).test()
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : 'Error desconocido' }
  }
}

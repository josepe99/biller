'use server'

import { requireAccess } from '@/lib/utils/guard'
import { cookies } from 'next/headers'
import { prisma, runAsSessionCompany } from '@/lib/prisma'
import type { InactivityConfig } from '@/lib/constants/inactivity'
import {
  closeOpenRegistersForUser,
  getInactivityConfig,
  saveInactivityConfig,
  touchSession,
} from '@/lib/services/inactivity.service'

const SESSION_COOKIE_NAME = 'sessionId'

export async function getInactivityConfigAction(): Promise<InactivityConfig> {
  await requireAccess()
  return getInactivityConfig()
}

export async function updateInactivityConfigAction(values: Partial<InactivityConfig>) {
  await requireAccess('settings:update')
  try {
    const config = await saveInactivityConfig(values)
    return { success: true as const, config }
  } catch (error) {
    console.error('Error saving inactivity config:', error)
    return { success: false as const, error: 'No se pudo guardar la configuración' }
  }
}

/** Heartbeat: the user is active right now. */
export async function touchSessionAction(sessionId: string) {
  if (!sessionId) return { success: false }
  await runAsSessionCompany(sessionId, () => touchSession(sessionId))
  return { success: true }
}

/**
 * Called by the browser when the inactivity timeout is reached:
 * closes the user's open cash register (if enabled), ends the session and clears the cookie.
 */
export async function logoutForInactivityAction(sessionId?: string) {
  const cookieStore = await cookies()
  const id = sessionId || cookieStore.get(SESSION_COOKIE_NAME)?.value
  let closedRegisters = 0

  if (id) await runAsSessionCompany(id, async () => {
    const session = await prisma.session.findUnique({ where: { id }, select: { userId: true } })
    if (session) {
      const config = await getInactivityConfig()
      if (config.autoCloseCashRegister) {
        closedRegisters = await closeOpenRegistersForUser(session.userId)
      }
      await prisma.session.updateMany({ where: { id }, data: { deletedAt: new Date() } })
    }
  })

  cookieStore.delete(SESSION_COOKIE_NAME)
  return { success: true, closedRegisters }
}

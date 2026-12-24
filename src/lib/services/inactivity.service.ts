import { prisma, unscopedPrisma } from '@/lib/prisma'
import { runAsCompany } from '@/lib/tenant/context'
import { LIVE_SALE } from '@/lib/constants/sale-filters'
import { CashRegisterController } from '@/lib/controllers/cashRegister.controller'
import { cloudOwnedCheckout } from '@/lib/sync/ownership'
import {
  AUTO_CLOSE_NOTE,
  INACTIVITY_SETTING_NAME,
  normalizeInactivityConfig,
  type InactivityConfig,
} from '@/lib/constants/inactivity'

const cashRegisters = new CashRegisterController()

export async function getInactivityConfig(): Promise<InactivityConfig> {
  const row = await prisma.settings.findFirst({ where: { name: INACTIVITY_SETTING_NAME } })
  return normalizeInactivityConfig(row?.values)
}

export async function saveInactivityConfig(values: Partial<InactivityConfig>): Promise<InactivityConfig> {
  const config = normalizeInactivityConfig(values)
  const existing = await prisma.settings.findFirst({ where: { name: INACTIVITY_SETTING_NAME }, select: { id: true } })
  if (existing) {
    await prisma.settings.update({ where: { id: existing.id }, data: { values: config as any } })
  } else {
    await prisma.settings.create({
      data: {
        name: INACTIVITY_SETTING_NAME,
        description: 'Cierre automático de sesión y caja por inactividad',
        values: config as any,
      },
    })
  }
  return config
}

/** Mark a user's session as active "now" (heartbeat). */
export async function touchSession(sessionId: string): Promise<void> {
  await prisma.session.updateMany({
    where: { id: sessionId, deletedAt: null },
    data: { lastActivityAt: new Date() },
  })
}

async function closeRegister(registerId: string, closedById: string): Promise<boolean> {
  try {
    await cashRegisters.closeCheckout({
      id: registerId,
      closedById,
      closedAt: new Date(),
      closingNotes: AUTO_CLOSE_NOTE,
      assumeExactCount: true,
    })
    return true
  } catch (error) {
    console.error('[inactivity] failed to close cash register', registerId, error)
    return false
  }
}

/** Close every OPEN register opened by this user (used when the browser detects inactivity). */
export async function closeOpenRegistersForUser(userId: string): Promise<number> {
  const open = await prisma.cashRegister.findMany({
    // Registers of a checkout run by a local edge server are not the cloud's to close
    where: { status: 'OPEN', deletedAt: null, openedById: userId, checkout: { is: cloudOwnedCheckout } },
    select: { id: true },
  })
  let closed = 0
  for (const reg of open) {
    if (await closeRegister(reg.id, userId)) closed++
  }
  return closed
}

/**
 * Server-side sweep (runs every minute from instrumentation.ts, so it works even when the
 * browser is closed or the phone is asleep):
 *  1. closes OPEN cash registers whose opener has been idle longer than the timeout,
 *  2. soft-deletes idle sessions.
 */
export async function sweepInactivity(): Promise<{ closedRegisters: number; expiredSessions: number }> {
  const total = { closedRegisters: 0, expiredSessions: 0 }
  // Each company has its own timeout
  for (const { id } of await unscopedPrisma.company.findMany({ select: { id: true } })) {
    try {
      const result = await runAsCompany(id, sweepCompany)
      total.closedRegisters += result.closedRegisters
      total.expiredSessions += result.expiredSessions
    } catch (error) {
      console.error('[inactivity] sweep failed for company', id, error)
    }
  }
  return total
}

async function sweepCompany(): Promise<{ closedRegisters: number; expiredSessions: number }> {
  const config = await getInactivityConfig()
  if (!config.enabled) return { closedRegisters: 0, expiredSessions: 0 }

  const now = Date.now()
  const threshold = new Date(now - config.timeoutMinutes * 60_000)
  let closedRegisters = 0

  if (config.autoCloseCashRegister) {
    const open = await prisma.cashRegister.findMany({
      // The cashier of an edge-run checkout works on the local server: the cloud sees no activity from
      // them and would close their register by mistake, so those registers are left alone here.
      where: { status: 'OPEN', deletedAt: null, checkout: { is: cloudOwnedCheckout } },
      select: { id: true, openedById: true, openedAt: true },
    })
    for (const reg of open) {
      const [sessions, sales] = await Promise.all([
        prisma.session.aggregate({
          where: { userId: reg.openedById },
          _max: { lastActivityAt: true, createdAt: true },
        }),
        prisma.sale.aggregate({
          where: { cashRegisterId: reg.id, ...LIVE_SALE },
          _max: { createdAt: true },
        }),
      ])
      const lastActivity = Math.max(
        reg.openedAt.getTime(),
        sessions._max.lastActivityAt?.getTime() ?? 0,
        sessions._max.createdAt?.getTime() ?? 0,
        sales._max.createdAt?.getTime() ?? 0,
      )
      if (lastActivity < threshold.getTime() && (await closeRegister(reg.id, reg.openedById))) {
        closedRegisters++
      }
    }
  }

  const expired = await prisma.session.updateMany({
    where: {
      deletedAt: null,
      OR: [
        { lastActivityAt: { lt: threshold } },
        { lastActivityAt: null, createdAt: { lt: threshold } },
      ],
    },
    data: { deletedAt: new Date() },
  })

  if (closedRegisters || expired.count) {
    console.log(`[inactivity] closed ${closedRegisters} register(s), expired ${expired.count} session(s)`)
  }
  return { closedRegisters, expiredSessions: expired.count }
}

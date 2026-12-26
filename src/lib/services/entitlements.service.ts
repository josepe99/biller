/**
 * The only place that answers "what may this company do". The company always comes from the
 * session (or explicit context), never from the client.
 */
import type { PrismaClient } from '@prisma/client'
import { currentCompanyId, prisma } from '@/lib/prisma'
import { DEFAULT_PLANS, entitlementsOf, type Entitlements } from '@/lib/plans/plans'
import { notInPlan, subscriptionCancelled, userLimitReached } from '@/lib/plans/errors'

export { ensurePlans } from '@/lib/plans/ensure-plans'

export async function getEntitlements(): Promise<Entitlements> {
  const company = await prisma.company.findUniqueOrThrow({
    where: { id: await currentCompanyId() },
    select: { planCode: true, subscriptionStatus: true, extraUsers: true },
  })
  const stored = await prisma.plan.findFirst({ where: { code: company.planCode } })
  // An unknown plan code gets the smallest plan
  const plan = stored ?? DEFAULT_PLANS.find((p) => p.code === company.planCode) ?? DEFAULT_PLANS[0]
  return entitlementsOf(plan, company)
}

export async function requireFeature(feature: 'customRoles' | 'fullReports' | 'mcp'): Promise<void> {
  if (!(await getEntitlements())[feature]) throw notInPlan()
}

export async function requireActiveSubscription(): Promise<void> {
  if (!(await getEntitlements()).active) throw subscriptionCancelled()
}

const isWriteConflict = (error: unknown) => (error as { code?: string })?.code === 'P2034'

/**
 * Runs `work` (which adds one active user) only if the plan has room. Every seat change writes the
 * company record first, so concurrent ones conflict and are retried instead of both counting the
 * same free seat.
 */
export async function withUserSeat<T>(work: (tx: PrismaClient) => Promise<T>): Promise<T> {
  const companyId = await currentCompanyId()
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        await tx.company.update({ where: { id: companyId }, data: { seatLock: { increment: 1 } } })
        const { userLimit } = await getEntitlements()
        if ((await tx.user.count({ where: { deletedAt: null } })) >= userLimit) throw userLimitReached(userLimit)
        return work(tx as PrismaClient)
      })
    } catch (error) {
      if (!isWriteConflict(error) || attempt >= 20) throw error
      await new Promise((resolve) => setTimeout(resolve, Math.random() * 20 * attempt))
    }
  }
}

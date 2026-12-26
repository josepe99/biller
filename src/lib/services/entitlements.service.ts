/**
 * The only place that answers "what may this company do". The company always comes from the
 * session (or explicit context), never from the client.
 */
import type { PrismaClient } from '@prisma/client'
import { currentCompanyId, prisma } from '@/lib/prisma'
import { DEFAULT_PLANS, entitlementsOf, monthlyChargeGs, type Entitlements, type PlanDefinition } from '@/lib/plans/plans'
import { overageDueGs } from '@/lib/plans/billing'
import { extraUserConfirmation, notInPlan, subscriptionCancelled, userLimitReached } from '@/lib/plans/errors'

export { ensurePlans } from '@/lib/plans/ensure-plans'

async function currentPlan() {
  const company = await prisma.company.findUniqueOrThrow({
    where: { id: await currentCompanyId() },
    select: { planCode: true, subscriptionStatus: true },
  })
  const stored = await prisma.plan.findFirst({ where: { code: company.planCode } })
  // An unknown plan code gets the smallest plan
  const plan: PlanDefinition = stored ?? DEFAULT_PLANS.find((p) => p.code === company.planCode) ?? DEFAULT_PLANS[0]
  return { plan, company }
}

export async function getEntitlements(): Promise<Entitlements> {
  const { plan, company } = await currentPlan()
  return entitlementsOf(plan, company)
}

export async function requireFeature(feature: 'customRoles' | 'fullReports' | 'mcp'): Promise<void> {
  if (!(await getEntitlements())[feature]) throw notInPlan()
}

export async function requireActiveSubscription(): Promise<void> {
  if (!(await getEntitlements()).active) throw subscriptionCancelled()
}

const isWriteConflict = (error: unknown) => (error as { code?: string })?.code === 'P2034'

export interface SeatOptions {
  /** The person adding the user accepted the monthly charge for a user above the included ones */
  acceptExtraCharge?: boolean
}

/**
 * Runs `work` (which adds one active user) if the plan allows it. Every seat change writes the
 * company record first, so concurrent ones conflict and are retried instead of both counting the
 * same free seat.
 *
 * `Company.extraUsers` keeps the highest number of extra users reached since the last payment and
 * `Company.nextChargeGs` the amount that includes them (see `lib/plans/billing.ts`).
 */
export async function withUserSeat<T>(work: (tx: PrismaClient) => Promise<T>, options: SeatOptions = {}): Promise<T> {
  const companyId = await currentCompanyId()
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        const company = await tx.company.update({
          where: { id: companyId },
          data: { seatLock: { increment: 1 } },
          select: { extraUsers: true },
        })
        const { plan } = await currentPlan()
        const { includedUsers, extraUserPriceGs } = plan
        const used = await tx.user.count({ where: { deletedAt: null } })
        if (used >= includedUsers) {
          if (extraUserPriceGs === null) throw userLimitReached(includedUsers)
          if (options.acceptExtraCharge !== true) throw extraUserConfirmation(includedUsers, extraUserPriceGs)
          const extraUsers = used + 1 - includedUsers
          if (extraUsers > company.extraUsers) {
            await tx.company.update({
              where: { id: companyId },
              data: {
                extraUsers,
                nextChargeGs:
                  monthlyChargeGs(plan, extraUsers) + (await overageDueGs(tx as PrismaClient, companyId, plan)),
              },
            })
          }
        }
        return work(tx as PrismaClient)
      })
    } catch (error) {
      if (!isWriteConflict(error) || attempt >= 20) throw error
      await new Promise((resolve) => setTimeout(resolve, Math.random() * 20 * attempt))
    }
  }
}

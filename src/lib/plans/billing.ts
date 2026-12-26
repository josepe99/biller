/**
 * What each company has to pay next. Payments are collected by hand, so the amount is kept on the
 * company (`nextChargeGs`) for the owner to read.
 */
import type { Company, PrismaClient } from '@prisma/client'
import { DEFAULT_PLANS, monthlyChargeGs, type PlanDefinition } from './plans'
import { periodOf, previousPeriod, quotaStatus } from './quota'

async function planOf(client: PrismaClient, code: string): Promise<PlanDefinition> {
  const stored = await client.plan.findFirst({ where: { code } })
  return stored ?? DEFAULT_PLANS.find((p) => p.code === code) ?? DEFAULT_PLANS[0]
}

const activeUsersOf = (client: PrismaClient, companyId: string) =>
  client.user.count({ where: { companyId, deletedAt: null } })

/** Invoice overage of the finished months that have not been collected yet. */
export async function overageDueGs(
  client: PrismaClient,
  companyId: string,
  plan: PlanDefinition,
  now = new Date(),
): Promise<number> {
  const company = await client.company.findUniqueOrThrow({
    where: { id: companyId },
    select: { overageBilledThrough: true },
  })
  const months = await client.invoiceUsage.groupBy({
    by: ['period'],
    where: {
      companyId,
      period: { lt: periodOf(now), gt: company.overageBilledThrough ?? '' },
    },
    _count: { _all: true },
  })
  return months.reduce((total, month) => total + quotaStatus(month._count._all, plan).overageGs, 0)
}

async function saveCharge(client: PrismaClient, company: Company, extraUsers: number, now: Date) {
  const plan = await planOf(client, company.planCode)
  const overage = await overageDueGs(client, company.id, plan, now)
  const nextChargeGs = monthlyChargeGs(plan, extraUsers) + overage
  if (nextChargeGs !== company.nextChargeGs || extraUsers !== company.extraUsers) {
    await client.company.update({ where: { id: company.id }, data: { extraUsers, nextChargeGs } })
  }
  return { nextChargeGs, overageDueGs: overage }
}

/** Every company with what it owes, recalculated with the current plan prices. */
export async function listCharges(client: PrismaClient, now = new Date()) {
  const rows = []
  for (const company of await client.company.findMany({ orderBy: { name: 'asc' } })) {
    const invoices = await client.invoiceUsage.count({
      where: { companyId: company.id, period: periodOf(now) },
    })
    const plan = await planOf(client, company.planCode)
    rows.push({
      id: company.id,
      name: company.name,
      plan: company.planCode,
      status: company.subscriptionStatus,
      activeUsers: await activeUsersOf(client, company.id),
      extraUsers: company.extraUsers,
      /** E-invoices of the current month, and whether they passed twice the quota */
      invoices,
      pastCap: quotaStatus(invoices, plan).pastCap,
      ...(await saveCharge(client, company, company.extraUsers, now)),
    })
  }
  return rows
}

/** After collecting: finished months are settled and only the extra users in use stay charged. */
export async function markPaid(client: PrismaClient, companyId: string, now = new Date()): Promise<number> {
  const company = await client.company.update({
    where: { id: companyId },
    data: { overageBilledThrough: previousPeriod(periodOf(now)) },
  })
  const plan = await planOf(client, company.planCode)
  const inUse =
    plan.extraUserPriceGs === null ? 0 : Math.max(0, (await activeUsersOf(client, companyId)) - plan.includedUsers)
  return (await saveCharge(client, company, inUse, now)).nextChargeGs
}

/**
 * What each company has to pay next. Payments are collected by hand, so the amount is kept on the
 * company (`nextChargeGs`) for the owner to read.
 */
import type { Company, PrismaClient } from '@prisma/client'
import { DEFAULT_PLANS, monthlyChargeGs, type PlanDefinition } from './plans'

async function planOf(client: PrismaClient, code: string): Promise<PlanDefinition> {
  const stored = await client.plan.findFirst({ where: { code } })
  return stored ?? DEFAULT_PLANS.find((p) => p.code === code) ?? DEFAULT_PLANS[0]
}

const activeUsersOf = (client: PrismaClient, companyId: string) =>
  client.user.count({ where: { companyId, deletedAt: null } })

async function saveCharge(client: PrismaClient, company: Company, extraUsers: number) {
  const plan = await planOf(client, company.planCode)
  const nextChargeGs = monthlyChargeGs(plan, extraUsers)
  if (nextChargeGs !== company.nextChargeGs || extraUsers !== company.extraUsers) {
    await client.company.update({ where: { id: company.id }, data: { extraUsers, nextChargeGs } })
  }
  return nextChargeGs
}

/** Every company with what it owes, recalculated with the current plan prices. */
export async function listCharges(client: PrismaClient) {
  const rows = []
  for (const company of await client.company.findMany({ orderBy: { name: 'asc' } })) {
    rows.push({
      id: company.id,
      name: company.name,
      plan: company.planCode,
      status: company.subscriptionStatus,
      activeUsers: await activeUsersOf(client, company.id),
      extraUsers: company.extraUsers,
      nextChargeGs: await saveCharge(client, company, company.extraUsers),
    })
  }
  return rows
}

/** After collecting: from now on only the extra users in use are charged. */
export async function markPaid(client: PrismaClient, companyId: string): Promise<number> {
  const company = await client.company.findUniqueOrThrow({ where: { id: companyId } })
  const plan = await planOf(client, company.planCode)
  const inUse =
    plan.extraUserPriceGs === null ? 0 : Math.max(0, (await activeUsersOf(client, companyId)) - plan.includedUsers)
  return saveCharge(client, company, inUse)
}

import type { PrismaClient } from '@prisma/client'
import { DEFAULT_PLANS } from './plans'

/** Adds the missing plans. Existing ones are never overwritten: they may have been edited. */
export async function ensurePlans(client: PrismaClient): Promise<void> {
  for (const plan of DEFAULT_PLANS) {
    const existing = await client.plan.findFirst({ where: { code: plan.code }, select: { id: true } })
    if (!existing) await client.plan.create({ data: plan })
  }
}

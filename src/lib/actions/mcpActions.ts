'use server'

import { revalidatePath } from 'next/cache'
import { prisma } from '@/lib/prisma'
import { createToken } from '@/lib/mcp/tokens'
import { forbidden, requireAccess } from '@/lib/utils/guard'
import { requireActiveSubscription, requireFeature } from '@/lib/services/entitlements.service'

/** AI access belongs to admins of a plan that includes it. */
async function requireMcpAdmin() {
  const user = await requireAccess()
  if (user.role !== 'ADMIN') throw forbidden()
  await requireFeature('mcp')
  return user
}

export interface McpOverview {
  tokens: { id: string; name: string; createdAt: Date; lastUsedAt: Date | null }[]
  queries: { id: string; tool: string; arguments: unknown; ok: boolean; createdAt: Date; tokenName: string }[]
}

export async function getMcpOverviewAction(): Promise<McpOverview> {
  await requireMcpAdmin()
  const [tokens, queries] = await Promise.all([
    prisma.mcpToken.findMany({ orderBy: { createdAt: 'desc' } }),
    prisma.mcpQueryLog.findMany({ orderBy: { createdAt: 'desc' }, take: 20 }),
  ])
  const names = new Map(tokens.map((t) => [t.id, t.name]))
  return {
    tokens: tokens.filter((t) => !t.revokedAt).map(({ id, name, createdAt, lastUsedAt }) => ({ id, name, createdAt, lastUsedAt })),
    queries: queries.map((q) => ({
      id: q.id, tool: q.tool, arguments: q.arguments, ok: q.ok, createdAt: q.createdAt, tokenName: names.get(q.tokenId) ?? '—',
    })),
  }
}

export async function createMcpTokenAction(name: string) {
  const user = await requireMcpAdmin()
  await requireActiveSubscription()
  const created = await createToken(user.id, String(name ?? '').trim().slice(0, 60) || 'Sin nombre')
  revalidatePath('/admin/settings')
  return { success: true as const, ...created }
}

export async function revokeMcpTokenAction(id: string) {
  await requireMcpAdmin()
  // Scoped to the company: another company's key is simply not found
  await prisma.mcpToken.updateMany({ where: { id: String(id) }, data: { revokedAt: new Date() } })
  revalidatePath('/admin/settings')
  return { success: true as const }
}

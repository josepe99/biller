/**
 * Personal keys for AI clients. The company and the user come from the stored key, never from the
 * request, and everything is checked again on every call.
 */
import { createHash, randomBytes } from 'node:crypto'
import { prisma, unscopedPrisma } from '@/lib/prisma'
import { runAsCompany } from '@/lib/tenant/context'
import { getEntitlements } from '@/lib/services/entitlements.service'

const hashOf = (token: string) => createHash('sha256').update(token).digest('hex')

/** Creates a key for a user of the current company. The key is returned only here. */
export async function createToken(userId: string, name: string) {
  const token = `bmcp_${randomBytes(32).toString('base64url')}`
  const { id } = await prisma.mcpToken.create({ data: { userId, name, tokenHash: hashOf(token) } })
  return { id, token }
}

export interface McpCaller {
  companyId: string
  userId: string
  tokenId: string
}

/** 401: no valid key. 403: valid key whose owner or company may no longer use it. */
export async function authenticate(authorization: string | null): Promise<McpCaller | 401 | 403> {
  const token = /^Bearer (bmcp_[\w-]+)$/.exec(authorization ?? '')?.[1]
  if (!token) return 401
  const stored = await unscopedPrisma.mcpToken.findUnique({ where: { tokenHash: hashOf(token) } })
  if (!stored || stored.revokedAt) return 401

  const { companyId, userId, id: tokenId } = stored
  return runAsCompany(companyId, async () => {
    const owner = await prisma.user.findFirst({ where: { id: userId }, select: { role: true, deletedAt: true } })
    if (!owner || owner.deletedAt || owner.role !== 'ADMIN') return 403
    if (!(await getEntitlements()).mcp) return 403
    await prisma.mcpToken.update({ where: { id: tokenId }, data: { lastUsedAt: new Date() } })
    return { companyId, userId, tokenId }
  })
}

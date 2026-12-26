'use server'

import { prisma } from '@/lib/prisma'
import { CustomError } from '@/lib/error/custom-error'
import { accessFor, getServerPermissions } from '@/lib/utils/server-auth'
import {
  BROWSER,
  createEdgeNode,
  deleteEdge,
  issuePairingCode,
  reactivateEdge,
  revokeEdge,
  setEdgeCheckouts,
} from '@/lib/sync/edge-auth'

/**
 * Administration of the local (edge) servers: create, assign checkouts, pairing code, revoke, delete,
 * and inspect numbering gaps and rejected commands. Needs the `settings` permissions of the session.
 */

const notDeleted = { OR: [{ deletedAt: null }, { deletedAt: { isSet: false } }] }

export interface EdgeNodeRow {
  id: string
  name: string
  /** a phone, tablet or PC that sells from its browser (otherwise, a server in the shop) */
  isBrowser: boolean
  status: 'ACTIVE' | 'REVOKED'
  /** false until the edge exchanged a pairing code for its API key */
  paired: boolean
  version: string | null
  lastSeenAt: Date | null
  lastPushAt: Date | null
  lastPullAt: Date | null
  checkouts: { id: string; name: string }[]
  rejectedCount: number
}

export interface AssignableCheckout {
  id: string
  name: string
  /** the edge that owns it (null = the cloud) */
  edgeNodeId: string | null
}

export interface BlockUsage {
  id: string
  checkoutName: string
  prefix: string
  middle: string
  fromSeq: number
  toSeq: number
  used: number
  remaining: number
  /** Numbers of the block that were skipped (below the highest number used). */
  gaps: number[]
}

export interface RejectedCommand {
  commandId: string
  type: string
  code: string | null
  message: string | null
  receivedAt: Date
}

type Fail = { success: false; error: string }
const fail = (error: string): Fail => ({ success: false, error })

async function allow(level: 'read' | 'write') {
  const access = accessFor(await getServerPermissions(), 'settings')
  return level === 'read' ? access.read : access.update || access.manage
}

function failure(error: unknown, fallback: string): Fail {
  if (error instanceof CustomError) return fail(error.message)
  console.error('[edge-nodes]', error)
  return fail(fallback)
}

export async function getEdgeNodesAction(): Promise<EdgeNodeRow[]> {
  if (!(await allow('read'))) return []
  const [edges, checkouts, rejected] = await Promise.all([
    prisma.edgeNode.findMany({ where: notDeleted, orderBy: { createdAt: 'asc' } }),
    prisma.checkout.findMany({ where: notDeleted, select: { id: true, name: true } }),
    prisma.syncReceipt.groupBy({ by: ['edgeId'], where: { status: 'REJECTED' }, _count: { _all: true } }),
  ])
  return edges.map((e) => ({
    id: e.id,
    name: e.name,
    isBrowser: e.kind === BROWSER,
    status: e.status,
    paired: !!e.apiKeyHash,
    version: e.version ?? null,
    lastSeenAt: e.lastSeenAt ?? null,
    lastPushAt: e.lastPushAt ?? null,
    lastPullAt: e.lastPullAt ?? null,
    checkouts: e.checkoutIds.map((id) => checkouts.find((c) => c.id === id)).filter((c): c is { id: string; name: string } => !!c),
    rejectedCount: rejected.find((r) => r.edgeId === e.id)?._count._all ?? 0,
  }))
}

/** Checkouts the admin can give to an edge: the cloud's own and the ones that edge already has. */
export async function getAssignableCheckoutsAction(): Promise<AssignableCheckout[]> {
  if (!(await allow('read'))) return []
  const rows = await prisma.checkout.findMany({ where: notDeleted, orderBy: { name: 'asc' }, select: { id: true, name: true, edgeNodeId: true } })
  return rows.map((c) => ({ id: c.id, name: c.name, edgeNodeId: c.edgeNodeId ?? null }))
}

export async function createEdgeNodeAction(input: { name: string; checkoutIds: string[]; browser?: boolean }) {
  if (!(await allow('write'))) return fail('No autorizado')
  try {
    await createEdgeNode({ name: input.name, checkoutIds: input.checkoutIds, ...(input.browser ? { kind: BROWSER } : {}) })
    return { success: true as const, edges: await getEdgeNodesAction(), checkouts: await getAssignableCheckoutsAction() }
  } catch (error) {
    return failure(error, 'No se pudo crear el equipo')
  }
}

export async function setEdgeCheckoutsAction(edgeId: string, checkoutIds: string[]) {
  if (!(await allow('write'))) return fail('No autorizado')
  try {
    await setEdgeCheckouts(edgeId, checkoutIds)
    return { success: true as const, edges: await getEdgeNodesAction(), checkouts: await getAssignableCheckoutsAction() }
  } catch (error) {
    return failure(error, 'No se pudieron asignar las cajas')
  }
}

/** The plain code is returned ONCE here (only its hash is stored). */
export async function issuePairingCodeAction(edgeId: string) {
  if (!(await allow('write'))) return fail('No autorizado')
  try {
    const { code, expiresAt } = await issuePairingCode(edgeId)
    return { success: true as const, code, expiresAt }
  } catch (error) {
    return failure(error, 'No se pudo generar el código')
  }
}

export async function setEdgeRevokedAction(edgeId: string, revoked: boolean) {
  if (!(await allow('write'))) return fail('No autorizado')
  try {
    if (revoked) await revokeEdge(edgeId)
    else await reactivateEdge(edgeId)
    return { success: true as const, edges: await getEdgeNodesAction() }
  } catch (error) {
    return failure(error, 'No se pudo cambiar el estado del equipo')
  }
}

export async function deleteEdgeNodeAction(edgeId: string) {
  if (!(await allow('write'))) return fail('No autorizado')
  try {
    await deleteEdge(edgeId)
    return { success: true as const, edges: await getEdgeNodesAction(), checkouts: await getAssignableCheckoutsAction() }
  } catch (error) {
    return failure(error, 'No se pudo eliminar el equipo')
  }
}

/* ------------------------------ detail ------------------------------ */

const fmt = (prefix: string, middle: string, seq: number) => `${prefix}-${middle}-${String(seq).padStart(7, '0')}`

/** Used numbers, remaining numbers and the numbers skipped inside each reserved block. */
export async function getEdgeBlocksAction(edgeId: string): Promise<BlockUsage[]> {
  if (!(await allow('read'))) return []
  const blocks = await prisma.invoiceNumberBlock.findMany({ where: { edgeId }, orderBy: { createdAt: 'desc' }, take: 50 })
  const checkouts = await prisma.checkout.findMany({ where: { id: { in: blocks.map((b) => b.checkoutId) } } })

  return Promise.all(
    blocks.map(async (block): Promise<BlockUsage> => {
      const checkout = checkouts.find((c) => c.id === block.checkoutId)
      const prefix = checkout?.invoicePrefix ?? '001'
      const middle = checkout?.invoiceMiddle ?? '001'
      // numbers are zero-padded, so a text range is a numeric range
      const sold = await prisma.sale.findMany({
        where: { checkoutId: block.checkoutId, saleNumber: { gte: fmt(prefix, middle, block.fromSeq), lte: fmt(prefix, middle, block.toSeq) } },
        select: { saleNumber: true },
      })
      const used = new Set(sold.map((s) => Number(s.saleNumber.slice(-7))))
      const highest = used.size ? Math.max(...used) : block.fromSeq - 1
      const gaps: number[] = []
      for (let n = block.fromSeq; n <= highest && gaps.length < 100; n++) if (!used.has(n)) gaps.push(n)
      return {
        id: block.id, checkoutName: checkout?.name ?? '—', prefix, middle, fromSeq: block.fromSeq, toSeq: block.toSeq,
        used: used.size, remaining: block.toSeq - Math.max(highest, block.fromSeq - 1), gaps,
      }
    }),
  )
}

/** Commands the cloud refused, newest first, so someone can fix what the edge sent. */
export async function getRejectedCommandsAction(edgeId: string): Promise<RejectedCommand[]> {
  if (!(await allow('read'))) return []
  const rows = await prisma.syncReceipt.findMany({ where: { edgeId, status: 'REJECTED' }, orderBy: { receivedAt: 'desc' }, take: 50 })
  return rows.map((r) => ({ commandId: r.commandId, type: r.type, code: r.code ?? null, message: r.message ?? null, receivedAt: r.receivedAt }))
}

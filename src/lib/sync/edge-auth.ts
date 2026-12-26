import type { EdgeNode } from '@prisma/client'
import { prisma, unscopedPrisma } from '@/lib/prisma'
import { runAsCompany } from '@/lib/tenant/context'
import { CustomError } from '@/lib/error/custom-error'
import { PermissionController } from '@/lib/controllers/permission.controller'
import { can, getSessionUser } from '@/lib/utils/guard'
import { SyncHttpError } from './errors'
import { withWriteConflictRetry } from './retry'
import {
  generateApiKey,
  generatePairingCode,
  normalizePairingCode,
  safeEqualHex,
  sha256,
} from './crypto'

/** A pairing code is valid for 15 minutes and works once. */
export const PAIRING_CODE_TTL_MS = 15 * 60 * 1000
/** `lastSeenAt` is only rewritten when it is older than this (avoids a write per request). */
const TOUCH_EVERY_MS = 30_000

const OBJECT_ID = /^[0-9a-f]{24}$/
// MongoDB: `field: null` does NOT match documents where the field is missing, so match both
const notDeleted = { OR: [{ deletedAt: null }, { deletedAt: { isSet: false } }] }
const unused = { OR: [{ usedAt: null }, { usedAt: { isSet: false } }] }

/** `EdgeNode.kind` of a phone, tablet or PC that sells from its browser. */
export const BROWSER = 'BROWSER'

/* ------------------------------ administration ------------------------------ */

/**
 * Creates the record of a local server and takes ownership of the given checkouts (a checkout
 * belongs to the cloud OR to one edge). `Sale.saleNumber` is unique across the whole database while
 * every checkout numbers on its own, so the checkouts must have distinct (prefix, middle).
 */
export async function createEdgeNode(input: { name: string; checkoutIds: string[]; kind?: typeof BROWSER }): Promise<EdgeNode> {
  const name = input.name.trim()
  if (!name) throw new CustomError('El nombre es obligatorio.', 'EDGE_NAME_REQUIRED')
  const ids = [...new Set(input.checkoutIds)]
  assertCheckoutCount(input.kind, ids)

  // The edge may be reserving invoice numbers on these very checkouts: a write conflict just retries.
  return withWriteConflictRetry(() => prisma.$transaction(async (tx) => {
    if (await tx.edgeNode.findFirst({ where: { name, ...notDeleted } })) {
      throw new CustomError('Ya existe un servidor local con ese nombre.', 'EDGE_NAME_TAKEN')
    }
    await assertCheckoutsAssignable(tx, ids, null)
    const edge = await tx.edgeNode.create({ data: { name, checkoutIds: ids, kind: input.kind ?? null, deletedAt: null } })
    if (ids.length) await tx.checkout.updateMany({ where: { id: { in: ids } }, data: { edgeNodeId: edge.id } })
    return edge
  }))
}

/** Replaces the checkouts of an edge (the ones removed go back to the cloud). */
export async function setEdgeCheckouts(edgeId: string, checkoutIds: string[]): Promise<EdgeNode> {
  const ids = [...new Set(checkoutIds)]
  return withWriteConflictRetry(() => prisma.$transaction(async (tx) => {
    const edge = await tx.edgeNode.findFirst({ where: { id: edgeId, ...notDeleted } })
    if (!edge) throw new CustomError('El servidor local no existe.', 'EDGE_NOT_FOUND')
    assertCheckoutCount(edge.kind, ids)
    await assertCheckoutsAssignable(tx, ids, edgeId)
    await tx.checkout.updateMany({ where: { edgeNodeId: edgeId }, data: { edgeNodeId: null } })
    if (ids.length) await tx.checkout.updateMany({ where: { id: { in: ids } }, data: { edgeNodeId: edgeId } })
    return tx.edgeNode.update({ where: { id: edgeId }, data: { checkoutIds: ids } })
  }))
}

function assertCheckoutCount(kind: string | null | undefined, ids: string[]) {
  if (kind === BROWSER && ids.length !== 1) {
    throw new CustomError('Un celular, tablet o PC maneja exactamente una caja.', 'DEVICE_NEEDS_ONE_CHECKOUT')
  }
}

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0]

async function assertCheckoutsAssignable(tx: Tx, ids: string[], forEdgeId: string | null) {
  if (!ids.length) return
  const all = await tx.checkout.findMany({ where: notDeleted })
  const chosen = all.filter((c) => ids.includes(c.id))
  if (chosen.length !== ids.length) throw new CustomError('Alguna caja no existe.', 'CHECKOUT_NOT_FOUND')

  const taken = chosen.find((c) => c.edgeNodeId && c.edgeNodeId !== forEdgeId)
  if (taken) {
    throw new CustomError(`La caja "${taken.name}" ya pertenece a otro servidor local.`, 'CHECKOUT_ALREADY_OWNED')
  }

  const key = (c: { invoicePrefix: string; invoiceMiddle: string }) => `${c.invoicePrefix}-${c.invoiceMiddle}`
  for (const c of chosen) {
    const clash = all.find((o) => o.id !== c.id && key(o) === key(c))
    if (clash) {
      throw new CustomError(
        `Las cajas "${c.name}" y "${clash.name}" usan el mismo prefijo de factura (${key(c)}). ` +
          'Cada caja necesita un prefijo propio para que los números no se repitan.',
        'CHECKOUT_NUMBERING_CONFLICT',
      )
    }
  }
}

export async function revokeEdge(edgeId: string): Promise<EdgeNode> {
  return prisma.edgeNode.update({ where: { id: edgeId }, data: { status: 'REVOKED' } })
}

/** Back to ACTIVE; the edge keeps its key. */
export async function reactivateEdge(edgeId: string): Promise<EdgeNode> {
  return prisma.edgeNode.update({ where: { id: edgeId }, data: { status: 'ACTIVE' } })
}

/** Deleting an edge gives its checkouts back to the cloud. */
export async function deleteEdge(edgeId: string): Promise<void> {
  await withWriteConflictRetry(() => prisma.$transaction(async (tx) => {
    await tx.checkout.updateMany({ where: { edgeNodeId: edgeId }, data: { edgeNodeId: null } })
    await tx.edgeNode.update({ where: { id: edgeId }, data: { deletedAt: new Date(), apiKeyHash: null, status: 'REVOKED' } })
  }))
}

/**
 * New one-time pairing code for the edge. Older unused codes stop working. The plain code is
 * returned ONCE (only its hash is stored). Pairing again replaces the edge's API key.
 */
export async function issuePairingCode(edgeId: string, now = new Date()) {
  const edge = await prisma.edgeNode.findFirst({ where: { id: edgeId, ...notDeleted } })
  if (!edge) throw new CustomError('El servidor local no existe.', 'EDGE_NOT_FOUND')
  const code = generatePairingCode()
  const expiresAt = new Date(now.getTime() + PAIRING_CODE_TTL_MS)
  await prisma.$transaction([
    prisma.edgePairingCode.deleteMany({ where: { edgeId, ...unused } }),
    prisma.edgePairingCode.create({ data: { edgeId, codeHash: sha256(code), expiresAt, usedAt: null } }),
  ])
  return { code, expiresAt }
}

/* ------------------------------ pairing (no key yet) ------------------------------ */

export async function pairEdge(input: { code: string; version: string }, now = new Date()) {
  const code = await prisma.edgePairingCode.findUnique({ where: { codeHash: sha256(normalizePairingCode(input.code)) } })
  if (!code || code.usedAt || code.expiresAt <= now) {
    throw new SyncHttpError(400, 'INVALID_PAIRING_CODE', 'El código de emparejamiento no es válido o ya venció.')
  }
  const owner = await unscopedPrisma.edgeNode.findUnique({ where: { id: code.edgeId }, select: { companyId: true } })
  if (!owner) throw new SyncHttpError(400, 'INVALID_PAIRING_CODE', 'El servidor local ya no existe.')

  return runAsCompany(owner.companyId, () => completePairing(code, input.version, now))
}

async function completePairing(code: { id: string; edgeId: string }, version: string, now: Date) {

  const apiKey = generateApiKey()
  const edge = await prisma.$transaction(async (tx) => {
    // The `unused` filter makes two simultaneous pairings with the same code impossible
    const used = await tx.edgePairingCode.updateMany({ where: { id: code.id, ...unused }, data: { usedAt: now } })
    if (used.count !== 1) throw new SyncHttpError(400, 'INVALID_PAIRING_CODE', 'El código de emparejamiento ya fue usado.')
    const found = await tx.edgeNode.findFirst({ where: { id: code.edgeId, ...notDeleted } })
    if (!found) throw new SyncHttpError(400, 'INVALID_PAIRING_CODE', 'El servidor local ya no existe.')
    return tx.edgeNode.update({
      where: { id: found.id },
      data: { apiKeyHash: sha256(apiKey), status: 'ACTIVE', version, lastSeenAt: now },
    })
  })

  const checkouts = await prisma.checkout.findMany({ where: { id: { in: edge.checkoutIds }, ...notDeleted } })
  return { edge, apiKey, checkouts, serverTime: now }
}

/* ------------------------------ cashiers of a browser ------------------------------ */

/**
 * Lets the user signed in on this browser sell on it. Without internet the device cannot check a
 * password, so instead of sending it password hashes the cloud remembers who proved who they are.
 */
export async function enrollOperator(edge: EdgeNode) {
  const session = await getSessionUser()
  if (!session) throw new SyncHttpError(401, 'NOT_SIGNED_IN', 'Iniciá sesión para vender en este equipo.')
  const user = await requireSeller(edge, session.id)
  if (!edge.operatorIds.includes(user.id)) {
    await prisma.edgeNode.update({ where: { id: edge.id }, data: { operatorIds: { push: user.id } } })
  }
  return user
}

/** Whether the cashier the device already has may go on selling. */
export async function checkOperator(edge: EdgeNode, userId: string) {
  if (!edge.operatorIds.includes(userId)) throw operatorNotAllowed()
  return requireSeller(edge, userId)
}

const operatorNotAllowed = () => new SyncHttpError(403, 'OPERATOR_NOT_ALLOWED', 'Tu usuario no puede vender en este equipo.')

async function requireSeller(edge: EdgeNode, userId: string): Promise<{ id: string; name: string }> {
  if (edge.kind !== BROWSER) throw new SyncHttpError(403, 'NOT_A_BROWSER', 'Solo para celulares, tablets y PC.')
  // Scoped to the device's company: someone from another one is simply not found
  const user = await prisma.user.findFirst({ where: { id: userId, ...notDeleted }, select: { id: true, name: true, lastname: true } })
  const permissions = user ? await new PermissionController().getPermissionsByUserId(user.id) : []
  if (!user || !can(permissions, 'sales:create')) throw operatorNotAllowed()
  return { id: user.id, name: `${user.name} ${user.lastname}`.trim() }
}

/* ------------------------------ every other request ------------------------------ */

/** Resolves the edge of a request from `Authorization: Bearer <apiKey>` + `X-Edge-Id`. */
export async function authenticateEdge(headers: Headers, now = new Date()): Promise<EdgeNode> {
  const bearer = /^Bearer\s+(\S+)$/i.exec(headers.get('authorization') ?? '')
  const edgeId = (headers.get('x-edge-id') ?? '').trim()
  if (!bearer || !OBJECT_ID.test(edgeId)) throw new SyncHttpError(401, 'UNAUTHORIZED', 'Falta la clave del servidor local.')

  const edge = await unscopedPrisma.edgeNode.findFirst({ where: { id: edgeId, ...notDeleted } })
  // Same answer for "no such edge" and "wrong key": nothing to enumerate
  if (!edge?.apiKeyHash || !safeEqualHex(sha256(bearer[1]), edge.apiKeyHash)) {
    throw new SyncHttpError(401, 'UNAUTHORIZED', 'Clave de servidor local inválida.')
  }
  if (edge.status === 'REVOKED') {
    throw new SyncHttpError(403, 'EDGE_REVOKED', 'Este servidor local fue revocado.')
  }

  if (!edge.lastSeenAt || now.getTime() - edge.lastSeenAt.getTime() > TOUCH_EVERY_MS) {
    await unscopedPrisma.edgeNode.update({ where: { id: edge.id }, data: { lastSeenAt: now } })
  }
  return edge
}

export const touchEdge = (edgeId: string, field: 'lastPullAt' | 'lastPushAt', now = new Date()) =>
  prisma.edgeNode.update({ where: { id: edgeId }, data: { [field]: now, lastSeenAt: now } })

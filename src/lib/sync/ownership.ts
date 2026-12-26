import { prisma } from '@/lib/prisma'
import { CustomError } from '@/lib/error/custom-error'

/**
 * A checkout belongs to the cloud OR to one local edge server (`Checkout.edgeNodeId`), never to both.
 * Two writers on the same cash register would invent conflicts (two open registers, duplicated invoice
 * numbers...), so the cloud refuses to open, sell on or close a register of an edge-owned checkout.
 * The edge's own commands (src/lib/sync/push.ts) do not go through these guards.
 */

export const CHECKOUT_OWNED_BY_EDGE = 'CHECKOUT_OWNED_BY_EDGE'

export const checkoutOwnedByEdgeError = () =>
  new CustomError(
    'Esta caja se maneja desde el servidor local o el equipo al que está asignada. Abrila, cobrá y cerrala desde ahí.',
    CHECKOUT_OWNED_BY_EDGE,
  )

/** Prisma filter for checkouts run by the cloud (MongoDB: `null` does not match a missing field). */
export const cloudOwnedCheckout = { OR: [{ edgeNodeId: null }, { edgeNodeId: { isSet: false } }] }

/** Throws when the checkout is run by a local server. */
export async function assertCheckoutOwnedByCloud(checkoutId: string): Promise<void> {
  const checkout = await prisma.checkout.findUnique({ where: { id: checkoutId }, select: { edgeNodeId: true } })
  if (checkout?.edgeNodeId) throw checkoutOwnedByEdgeError()
}

/** Same check starting from a cash register. */
export async function assertRegisterOwnedByCloud(registerId: string): Promise<void> {
  const register = await prisma.cashRegister.findUnique({
    where: { id: registerId },
    select: { checkout: { select: { edgeNodeId: true } } },
  })
  if (register?.checkout?.edgeNodeId) throw checkoutOwnedByEdgeError()
}

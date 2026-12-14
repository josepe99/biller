import type { EdgeNode } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { SyncHttpError } from './errors'
import { withWriteConflictRetry } from './retry'
import { runExclusive } from './keyed-mutex'

export const MAX_BLOCK_SIZE = 1000

export interface NumberBlock {
  blockId: string
  checkoutId: string
  prefix: string
  middle: string
  fromSeq: number
  toSeq: number
}

/**
 * Reserves `size` consecutive invoice numbers of a checkout for the edge that runs it.
 *
 * `Checkout.invoiceSequence` is the LAST USED sequence, so the block is (old + 1 .. old + size) and the
 * counter moves forward in the same transaction: two edges (or an edge and the cloud) can never receive
 * overlapping numbers, even when they ask at the same instant.
 */
export async function reserveNumberBlock(edge: EdgeNode, input: { checkoutId: string; size: number }): Promise<NumberBlock> {
  const { checkoutId, size } = input
  if (!Number.isInteger(size) || size < 1 || size > MAX_BLOCK_SIZE) {
    throw new SyncHttpError(400, 'INVALID_PAYLOAD', `El tamaño del bloque debe estar entre 1 y ${MAX_BLOCK_SIZE}.`)
  }
  if (!edge.checkoutIds.includes(checkoutId)) {
    throw new SyncHttpError(403, 'CHECKOUT_NOT_OWNED', 'Esta caja no pertenece a este servidor local.')
  }

  return runExclusive(`checkout:${checkoutId}`, () => withWriteConflictRetry(() =>
    prisma.$transaction(async (tx) => {
      const checkout = await tx.checkout.update({
        where: { id: checkoutId },
        data: { invoiceSequence: { increment: size } },
        select: { invoicePrefix: true, invoiceMiddle: true, invoiceSequence: true },
      })
      const toSeq = checkout.invoiceSequence
      const fromSeq = toSeq - size + 1
      const block = await tx.invoiceNumberBlock.create({ data: { checkoutId, edgeId: edge.id, fromSeq, toSeq } })
      return {
        blockId: block.id,
        checkoutId,
        prefix: checkout.invoicePrefix,
        middle: checkout.invoiceMiddle,
        fromSeq,
        toSeq,
      }
    }),
  ))
}

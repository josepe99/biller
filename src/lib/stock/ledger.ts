/**
 * Stock ledger: `Product.stock` always equals the sum of the product's movements. Stock never
 * blocks a sale, so it may go negative.
 */
import { Prisma, SaleStatus } from '@prisma/client'
import { prisma } from '../prisma'
import { LIVE_ITEMS } from '../constants/sale-filters'

type Tx = Prisma.TransactionClient

const WITHOUT_GOODS: SaleStatus[] = [SaleStatus.DRAFT, SaleStatus.CANCELLED, SaleStatus.REFUNDED]

const add = (totals: Map<string, number>, key: string, quantity: number) =>
  totals.set(key, (totals.get(key) ?? 0) + quantity)

/** Changes one product's stock and writes the movement that explains it. */
export async function moveStock(
  tx: Tx,
  movement: { productId: string; quantity: number; type: 'INITIAL' | 'SALE' | 'RETURN' | 'ADJUSTMENT'; saleId?: string; userId?: string },
) {
  if (!movement.quantity) return
  await tx.stockMovement.create({ data: movement })
}

/**
 * Brings the movements of one sale in line with what the sale says now (its status, lines and
 * issued credit notes). Running it again changes nothing, so it is safe after any of those changes.
 */
export async function syncSaleStock(tx: Tx, saleId: string): Promise<void> {
  const sale = await tx.sale.findUniqueOrThrow({
    where: { id: saleId },
    select: {
      status: true,
      stockTracked: true,
      saleItems: { where: LIVE_ITEMS, select: { productId: true, quantity: true } },
      creditNotes: { where: { status: 'ISSUED', deletedAt: null }, select: { items: { select: { productId: true, quantity: true } } } },
    },
  })
  const sold = new Map<string, number>()
  for (const item of sale.saleItems) add(sold, item.productId, item.quantity)
  const returned = new Map<string, number>()
  for (const item of sale.creditNotes.flatMap((note) => note.items)) add(returned, item.productId, item.quantity)
  const moved = new Map<string, number>()
  for (const m of await tx.stockMovement.findMany({ where: { saleId } })) add(moved, m.productId, m.quantity)

  for (const productId of new Set([...sold.keys(), ...returned.keys(), ...moved.keys()])) {
    const back = returned.get(productId) ?? 0
    // Sales charged before the ledger never took anything out: only their returns count
    const target = !sale.stockTracked
      ? back
      : WITHOUT_GOODS.includes(sale.status)
        ? 0
        : -Math.max(0, (sold.get(productId) ?? 0) - back)
    const quantity = target - (moved.get(productId) ?? 0)
    if (!quantity) continue
    await moveStock(tx, { productId, quantity, type: quantity < 0 ? 'SALE' : 'RETURN', saleId })
    // updateMany: the product may have been deleted since
    await tx.product.updateMany({ where: { id: productId }, data: { stock: { increment: quantity } } })
  }
}

const isWriteConflict = (error: unknown) => (error as { code?: string })?.code === 'P2034'

/** A transaction that is retried when two of them touch the same records. */
export async function inTransaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction(work)
    } catch (error) {
      if (!isWriteConflict(error) || attempt >= 20) throw error
      await new Promise((resolve) => setTimeout(resolve, Math.random() * 20 * attempt))
    }
  }
}

/**
 * Changes something about one sale and updates the stock with it. Writing the sale first makes
 * concurrent changes of the same sale run one after the other.
 */
export function changeSale<T>(saleId: string, change: (tx: Tx) => Promise<T>): Promise<T> {
  return inTransaction(async (tx) => {
    await tx.sale.update({ where: { id: saleId }, data: { updatedAt: new Date() } })
    const result = await change(tx)
    await syncSaleStock(tx, saleId)
    return result
  })
}

import { randomUUID } from 'crypto'
import { Prisma, SaleStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { CustomError } from '@/lib/error/custom-error'
import { LIVE_ITEMS, draftSaleNumber } from '@/lib/constants/sale-filters'
import { syncSaleStock } from '@/lib/stock/ledger'
import { wholeTotals } from '@/lib/money'

const DRAFT_INCLUDE = {
  saleItems: {
    where: LIVE_ITEMS,
    orderBy: { createdAt: 'asc' },
    include: { product: true },
  },
  customer: { select: { id: true, name: true, ruc: true, email: true } },
} satisfies Prisma.SaleInclude

export type DraftWithItems = Prisma.SaleGetPayload<{ include: typeof DRAFT_INCLUDE }>

const isWriteConflict = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2034'

/** MongoDB aborts one of two transactions touching the same sale; the loser simply retries. */
async function withConflictRetry<T>(run: () => Promise<T>, attempts = 12): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await run()
    } catch (error) {
      if (!isWriteConflict(error) || i >= attempts) throw error
      await new Promise((r) => setTimeout(r, 20 * i + Math.random() * 30))
    }
  }
}

export interface DraftLinePrices {
  quantity: number
  unitPrice: number
  total: number
  listPrice: number
  discountPercent: number
  unitCost: number | null
  iva: number
}

/** Persistence of the open POS cart: a Sale with status DRAFT, one live SaleItem per product. */
export class SaleDraftDatasource {
  findOpen(userId: string, checkoutId: string): Promise<DraftWithItems | null> {
    return prisma.sale.findFirst({
      where: { status: SaleStatus.DRAFT, deletedAt: null, userId, checkoutId },
      orderBy: { createdAt: 'desc' },
      include: DRAFT_INCLUDE,
    })
  }

  findById(id: string): Promise<DraftWithItems | null> {
    return prisma.sale.findFirst({
      where: { id, status: SaleStatus.DRAFT, deletedAt: null },
      include: DRAFT_INCLUDE,
    })
  }

  async create(data: { userId: string; checkoutId: string; cashRegisterId: string }) {
    return prisma.sale.create({
      data: {
        ...data,
        // Unique placeholder; the real invoice number is assigned when charging.
        saleNumber: draftSaleNumber(randomUUID()),
        status: SaleStatus.DRAFT,
        total: 0,
        subtotal: 0,
        deletedAt: null,
      },
      select: { id: true },
    })
  }

  setCustomer(saleId: string, customerId: string | null) {
    return prisma.sale.update({ where: { id: saleId }, data: { customerId } })
  }

  /**
   * Runs line writes only while the sale is still a DRAFT. Touching the sale document inside the
   * transaction makes it conflict with a concurrent `charge`, so a line can never be written into
   * a sale that was just charged (it fails with DRAFT_CLOSED instead).
   */
  private async onOpenDraft(saleId: string, write: (tx: Prisma.TransactionClient) => Promise<unknown>) {
    try {
      await withConflictRetry(() =>
        prisma.$transaction(async (tx) => {
          await tx.sale.update({ where: { id: saleId, status: SaleStatus.DRAFT }, data: { updatedAt: new Date() } })
          await write(tx)
        })
      )
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2025', 'P2034'].includes(error.code)) {
        throw new CustomError('La venta ya fue cobrada o cambió. Recarga e intenta de nuevo.', 'DRAFT_CLOSED')
      }
      throw error
    }
  }

  createItem(saleId: string, productId: string, prices: DraftLinePrices) {
    return this.onOpenDraft(saleId, (tx) =>
      tx.saleItem.create({ data: { saleId, productId, ...prices, deletedAt: null } })
    )
  }

  updateItem(saleId: string, itemId: string, prices: DraftLinePrices) {
    return this.onOpenDraft(saleId, (tx) => tx.saleItem.update({ where: { id: itemId }, data: prices }))
  }

  /**
   * Audited soft delete (the line stays with who authorized and who asked), optionally replaced
   * by a line with the remaining quantity — both in the same transaction.
   */
  replaceItem(
    saleId: string,
    item: { id: string; productId: string },
    audit: { deletedById: string; requestedById: string },
    remaining: DraftLinePrices | null
  ) {
    return this.onOpenDraft(saleId, async (tx) => {
      await tx.saleItem.update({ where: { id: item.id }, data: { deletedAt: new Date(), ...audit } })
      if (remaining) {
        await tx.saleItem.create({ data: { saleId, productId: item.productId, ...remaining, deletedAt: null } })
      }
    })
  }

  /**
   * Turns the draft into a COMPLETED sale in one transaction: takes the next invoice number
   * from the checkout sequence, stamps totals and creates the payment transactions.
   */
  charge(input: {
    saleId: string
    checkoutId: string
    cashRegisterId: string
    buildSaleNumber: (checkout: { invoicePrefix: string; invoiceMiddle: string; usedSequence: number }) => string
    /** Totals from the live lines, read INSIDE the transaction (so they match what is charged). */
    computeTotals: (items: DraftWithItems['saleItems']) => { total: number; subtotal: number; tax: number; discount: number }
    payments: Prisma.TransactionCreateManySaleInput[]
  }) {
    return withConflictRetry(() => prisma.$transaction(async (tx) => {
      // Lock the draft first: a concurrent line write now conflicts with this transaction.
      await tx.sale.update({ where: { id: input.saleId, status: SaleStatus.DRAFT }, data: { updatedAt: new Date() } })
      const items = await tx.saleItem.findMany({
        where: { saleId: input.saleId, ...LIVE_ITEMS },
        include: { product: true },
      })
      if (items.length === 0) throw new CustomError('No hay productos para cobrar.', 'DRAFT_EMPTY')

      // Atomic increment: two cashiers on the same checkout never get the same number.
      const checkout = await tx.checkout.update({
        where: { id: input.checkoutId },
        data: { invoiceSequence: { increment: 1 } },
        select: { invoicePrefix: true, invoiceMiddle: true, invoiceSequence: true },
      })
      const saleNumber = input.buildSaleNumber({
        invoicePrefix: checkout.invoicePrefix,
        invoiceMiddle: checkout.invoiceMiddle,
        usedSequence: checkout.invoiceSequence,
      })
      const charged = await tx.sale.update({
        where: { id: input.saleId, status: SaleStatus.DRAFT },
        data: {
          saleNumber,
          stockTracked: true,
          status: SaleStatus.COMPLETED,
          ...wholeTotals(input.computeTotals(items)),
          cashRegisterId: input.cashRegisterId,
          // The invoice date is the charge time, not when the first product was scanned.
          createdAt: new Date(),
          transactions: { createMany: { data: input.payments } },
        },
        select: { id: true, saleNumber: true },
      })
      await syncSaleStock(tx, charged.id)
      return charged
    }))
  }
}

export const saleDraftDatasource = new SaleDraftDatasource()

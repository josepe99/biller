import { randomUUID } from 'crypto'
import { Prisma, SaleStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { LIVE_ITEMS, draftSaleNumber } from '@/lib/constants/sale-filters'

const DRAFT_INCLUDE = {
  saleItems: {
    where: LIVE_ITEMS,
    orderBy: { createdAt: 'asc' },
    include: { product: true },
  },
  customer: { select: { id: true, name: true, ruc: true, email: true } },
} satisfies Prisma.SaleInclude

export type DraftWithItems = Prisma.SaleGetPayload<{ include: typeof DRAFT_INCLUDE }>

export interface DraftLinePrices {
  quantity: number
  unitPrice: number
  total: number
  listPrice: number
  discountPercent: number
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

  createItem(saleId: string, productId: string, prices: DraftLinePrices) {
    return prisma.saleItem.create({ data: { saleId, productId, ...prices, deletedAt: null } })
  }

  updateItem(itemId: string, prices: DraftLinePrices) {
    return prisma.saleItem.update({ where: { id: itemId }, data: prices })
  }

  /** Audited soft delete: the line stays in the database with who authorized and who asked. */
  removeItem(itemId: string, audit: { deletedById: string; requestedById: string }) {
    return prisma.saleItem.update({
      where: { id: itemId },
      data: { deletedAt: new Date(), ...audit },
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
    totals: { total: number; subtotal: number; tax: number; discount: number }
    payments: Prisma.TransactionCreateManySaleInput[]
  }) {
    return prisma.$transaction(async (tx) => {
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
      return tx.sale.update({
        where: { id: input.saleId, status: SaleStatus.DRAFT },
        data: {
          saleNumber,
          status: SaleStatus.COMPLETED,
          ...input.totals,
          cashRegisterId: input.cashRegisterId,
          // The invoice date is the charge time, not when the first product was scanned.
          createdAt: new Date(),
          transactions: { createMany: { data: input.payments } },
        },
        select: { id: true, saleNumber: true },
      })
    })
  }
}

export const saleDraftDatasource = new SaleDraftDatasource()

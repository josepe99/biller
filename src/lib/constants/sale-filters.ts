import { SaleStatus, type Prisma } from '@prisma/client'

/**
 * Every read of real sales (invoices, history, reports, totals) must use this filter.
 * DRAFT sales are open POS carts persisted item by item: they are not invoices yet and
 * must never show up in lists, reports or cash register totals.
 */
export const LIVE_SALE = {
  deletedAt: null,
  status: { not: SaleStatus.DRAFT },
} satisfies Prisma.SaleWhereInput

/** Sale items that are still part of the sale (removed items stay soft-deleted for the audit). */
export const LIVE_ITEMS = {
  // `deletedAt: null` alone does not match MongoDB documents where the field is missing, which is the
  // case for every item saved before soft delete existed (they would show as "no items").
  OR: [{ deletedAt: null }, { deletedAt: { isSet: false } }],
} satisfies Prisma.SaleItemWhereInput

/** Placeholder `saleNumber` of a draft (keeps the @unique index; replaced when charging). */
export const draftSaleNumber = (id: string) => `DRAFT-${id}`

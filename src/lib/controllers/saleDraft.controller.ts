import type { PaymentMethod, Product as DbProduct } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { CustomError } from '@/lib/error/custom-error'
import { CashRegisterController } from '@/lib/controllers/cashRegister.controller'
import {
  saleDraftDatasource,
  type DraftLinePrices,
  type DraftWithItems,
} from '@/lib/datasources/saleDraft.datasource'
import { authorizeWithAdminPassword } from '@/lib/services/admin-authorization.service'
import { calculateItemDetails } from '@/lib/utils/cart-calculations'
import { generateInvoiceNumber } from '@/lib/utils/invoice-generator'
import type { Product } from '@/lib/types'
import { checkoutOwnedByEdgeError } from '@/lib/sync/ownership'
import { wholeTotals } from '@/lib/money'
import { computeSaleTotals, type DraftPayment, type DraftView } from '@biller/pos-core'

// What the POS needs to rebuild its cart after a reload (defined in pos-core, shared with the edge).
export type { DraftView, DraftPayment }

interface DraftContext {
  userId: string
  checkoutId: string
  cashRegisterId: string
}

const toClientProduct = (p: Omit<DbProduct, 'cost'>): Product =>
  ({ ...p, barcode: p.barcode ?? '', category: p.categoryId ?? '' }) as unknown as Product

/** Prices of a line, plus the cost and VAT rate of the moment (for margin and VAT reports). */
const linePrices = async (product: Omit<DbProduct, 'cost'>, quantity: number): Promise<DraftLinePrices> => {
  const d = calculateItemDetails(toClientProduct(product), quantity)
  return {
    quantity,
    unitPrice: d.unitPriceWithIVA,
    total: d.lineTotalWithIVA,
    listPrice: product.price,
    discountPercent: d.discountPercent,
    unitCost: (await prisma.product.findUnique({ where: { id: product.id }, select: { cost: true } }))?.cost ?? null,
    iva: product.iva,
  }
}

const draftTotals = (items: DraftWithItems['saleItems']) =>
  computeSaleTotals(
    items.map((i) => ({
      total: i.total,
      iva: i.product.iva,
      unitPrice: i.unitPrice,
      listPrice: i.listPrice,
      quantity: i.quantity,
    }))
  )

const toView = (draft: DraftWithItems): DraftView => ({
  id: draft.id,
  customer: draft.customer,
  items: draft.saleItems.map((item) => ({
    productId: item.productId,
    quantity: item.quantity,
    product: toClientProduct(item.product),
  })),
})

/**
 * The open POS cart, persisted as a DRAFT sale item by item. Every method resolves the user and
 * cash register on the server (never trusted from the client).
 */
export class SaleDraftController {
  constructor(private readonly userId: string) {}

  private async context(): Promise<DraftContext> {
    const register = await new CashRegisterController().getActiveByUser(this.userId)
    if (!register?.checkoutId) {
      throw new CustomError('No tienes una caja abierta.', 'NO_CASH_REGISTER')
    }
    // A checkout run by a local edge server sells there, never from the cloud
    if (register.checkout?.edgeNodeId) throw checkoutOwnedByEdgeError()
    return { userId: this.userId, checkoutId: register.checkoutId, cashRegisterId: register.id }
  }

  private async openDraft(ctx: DraftContext) {
    return saleDraftDatasource.findOpen(ctx.userId, ctx.checkoutId)
  }

  private async ensureDraft(ctx: DraftContext) {
    const existing = await this.openDraft(ctx)
    if (existing) return existing
    const { id } = await saleDraftDatasource.create(ctx)
    return (await saleDraftDatasource.findById(id))!
  }

  private async view(draftId: string): Promise<DraftView> {
    const draft = await saleDraftDatasource.findById(draftId)
    if (!draft) throw new CustomError('La venta en curso ya no existe.', 'DRAFT_NOT_FOUND')
    return toView(draft)
  }

  async get(): Promise<DraftView | null> {
    const draft = await this.openDraft(await this.context())
    return draft ? toView(draft) : null
  }

  /** Adds `quantity` units of a product (creates the draft on the first product). */
  async addItem(productId: string, quantity = 1): Promise<DraftView> {
    if (!Number.isInteger(quantity) || quantity <= 0) {
      throw new CustomError('Cantidad inválida.', 'INVALID_QUANTITY')
    }
    const draft = await this.ensureDraft(await this.context())
    const line = draft.saleItems.find((i) => i.productId === productId)
    const product =
      line?.product ?? (await prisma.product.findFirst({ where: { id: productId, OR: [{ deletedAt: null }, { deletedAt: { isSet: false } }] } }))
    if (!product) throw new CustomError('Producto no encontrado.', 'PRODUCT_NOT_FOUND')

    if (line) {
      await saleDraftDatasource.updateItem(draft.id, line.id, await linePrices(product, line.quantity + quantity))
    } else {
      await saleDraftDatasource.createItem(draft.id, product.id, await linePrices(product, quantity))
    }
    return this.view(draft.id)
  }

  /**
   * Sets a product's quantity. Raising it is free; lowering it (or 0 = removing the product)
   * removes units from the sale, so it needs an admin password: the old line is soft-deleted with
   * the audit fields and, if units remain, a new line with the new quantity replaces it.
   */
  async setQuantity(productId: string, quantity: number, adminPassword?: string): Promise<DraftView> {
    if (!Number.isInteger(quantity) || quantity < 0) {
      throw new CustomError('Cantidad inválida.', 'INVALID_QUANTITY')
    }
    const draft = await this.openDraft(await this.context())
    const line = draft?.saleItems.find((i) => i.productId === productId)
    if (!draft || !line) throw new CustomError('El producto no está en la venta.', 'ITEM_NOT_FOUND')

    if (quantity === line.quantity) return toView(draft)
    // Raising or lowering (to at least 1) is free; only removing the product needs an admin
    if (quantity > 0) {
      await saleDraftDatasource.updateItem(draft.id, line.id, await linePrices(line.product, quantity))
      return this.view(draft.id)
    }

    const admin = await authorizeWithAdminPassword(this.userId, adminPassword ?? '')
    await saleDraftDatasource.replaceItem(draft.id, line, { deletedById: admin.id, requestedById: this.userId }, null)
    return this.view(draft.id)
  }

  async removeItem(productId: string, adminPassword: string): Promise<DraftView> {
    return this.setQuantity(productId, 0, adminPassword)
  }

  async setCustomer(customerId: string | null): Promise<DraftView> {
    const draft = await this.ensureDraft(await this.context())
    if (customerId) {
      const exists = await prisma.customer.count({ where: { id: customerId, deletedAt: null } })
      if (!exists) throw new CustomError('Cliente no encontrado.', 'CUSTOMER_NOT_FOUND')
    }
    await saleDraftDatasource.setCustomer(draft.id, customerId)
    return this.view(draft.id)
  }

  /** The sale in progress and what it costs, for charging the card terminal. */
  async payable(): Promise<{ saleId: string; total: number } | null> {
    const draft = await this.openDraft(await this.context())
    if (!draft || draft.saleItems.length === 0) return null
    return { saleId: draft.id, total: wholeTotals(draftTotals(draft.saleItems)).total }
  }

  /** Charges the open draft: assigns the real invoice number and records the payments. */
  async charge(payments: DraftPayment[]): Promise<{ saleNumber: string }> {
    const ctx = await this.context()
    const draft = await this.openDraft(ctx)
    if (!draft || draft.saleItems.length === 0) {
      throw new CustomError('No hay productos para cobrar.', 'DRAFT_EMPTY')
    }

    const sale = await saleDraftDatasource.charge({
      saleId: draft.id,
      checkoutId: ctx.checkoutId,
      cashRegisterId: ctx.cashRegisterId,
      buildSaleNumber: ({ invoicePrefix, invoiceMiddle, usedSequence }) =>
        // generateInvoiceNumber prints `sequence + 1`; usedSequence is the number just taken.
        generateInvoiceNumber({ prefix: invoicePrefix, middle: invoiceMiddle, sequence: usedSequence - 1 }),
      // Totals from the prices stored on each line (scan time), not today's product prices
      computeTotals: draftTotals,
      payments: payments.map((p) => ({
        paymentMethod: p.method as PaymentMethod,
        movement: 'INCOME',
        amount: p.amount,
        userId: ctx.userId,
        checkoutId: ctx.checkoutId,
        cashRegisterId: ctx.cashRegisterId,
        ...(p.method !== 'CASH' && p.voucherIdentifier ? { voucherIdentifier: p.voucherIdentifier } : {}),
      })),
    })
    return { saleNumber: sale.saleNumber }
  }
}

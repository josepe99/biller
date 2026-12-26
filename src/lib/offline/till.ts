/**
 * Till operations without a server: each one is queued as a sync command. The server checks
 * everything again when it arrives.
 */
import { calculateItemDetails, computeSaleTotals } from '@biller/pos-core'
import type { Command } from '@/lib/sync/push'
import type { DeviceState, OfflineStore } from './store'

export type Ref = { cloudId: string } | { clientId: string }

export class TillError extends Error {
  constructor(
    public code: 'NO_INVOICE_NUMBERS' | 'INVALID_SALE',
    message: string
  ) {
    super(message)
  }
}

export interface OfflineSale {
  checkoutId: string
  userId: string
  cashRegisterRef: Ref
  customerRef?: Ref | null
  lines: { product: { id: string; price: number; iva: number; discount?: number }; quantity: number }[]
  payments: { method: string; amount: number; voucherIdentifier?: string | null }[]
  notes?: string | null
}

const enqueue = (state: DeviceState, type: Command['type'], payload: unknown, at: Date) =>
  state.outbox.push({ id: crypto.randomUUID(), type, occurredAt: at.toISOString(), payload })

function takeNumber(state: DeviceState, checkoutId: string): string {
  const block = state.blocks.find((b) => b.checkoutId === checkoutId && b.next <= b.toSeq)
  if (!block) {
    throw new TillError(
      'NO_INVOICE_NUMBERS',
      'No quedan números de factura. Conectate a internet para seguir vendiendo.'
    )
  }
  return `${block.prefix}-${block.middle}-${String(block.next++).padStart(7, '0')}`
}

function priceSale(sale: OfflineSale) {
  const invalid = (message: string) => new TillError('INVALID_SALE', message)
  if (sale.lines.length === 0) throw invalid('La venta no tiene productos.')

  const items = sale.lines.map(({ product, quantity }) => {
    if (!Number.isInteger(quantity) || quantity < 1) throw invalid('La cantidad no es válida.')
    const detail = calculateItemDetails({ ...product, discount: product.discount ?? 0 }, quantity)
    return {
      productId: product.id,
      quantity,
      unitPrice: detail.unitPriceWithIVA,
      total: detail.lineTotalWithIVA,
      listPrice: product.price,
      discountPercent: detail.discountPercent,
      removed: false,
      removedById: null,
      requestedById: null,
      iva: product.iva,
    }
  })
  const totals = computeSaleTotals(items)
  const paid = sale.payments.reduce((sum, payment) => sum + payment.amount, 0)
  if (paid < totals.total) throw invalid('Los pagos no cubren el total de la venta.')

  return { items: items.map(({ iva: _iva, ...item }) => item), totals }
}

/** Numbers the sale and queues it, in one step: no number is used by a sale that was not saved. */
export async function recordSale(store: OfflineStore, sale: OfflineSale, now = new Date()) {
  const { items, totals } = priceSale(sale)
  return store.transaction((state) => {
    const saleNumber = takeNumber(state, sale.checkoutId)
    enqueue(
      state,
      'sale.complete',
      {
        clientId: crypto.randomUUID(),
        saleNumber,
        checkoutId: sale.checkoutId,
        cashRegisterRef: sale.cashRegisterRef,
        userId: sale.userId,
        customerRef: sale.customerRef ?? null,
        createdAt: now.toISOString(),
        notes: sale.notes ?? null,
        items,
        payments: sale.payments,
        totals,
      },
      now
    )
    return { saleNumber, totals }
  })
}

export async function openRegister(
  store: OfflineStore,
  input: { checkoutId: string; openedById: string; initialCash: number; openingNotes?: string },
  now = new Date()
): Promise<{ clientId: string }> {
  const clientId = crypto.randomUUID()
  await store.transaction((state) => {
    enqueue(
      state,
      'cashRegister.open',
      { ...input, clientId, openingNotes: input.openingNotes ?? null, openedAt: now.toISOString() },
      now
    )
  })
  return { clientId }
}

export async function closeRegister(
  store: OfflineStore,
  input: { cashRegisterRef: Ref; closedById: string; finalAmounts: Record<string, number>; closingNotes?: string },
  now = new Date()
): Promise<void> {
  await store.transaction((state) => {
    enqueue(
      state,
      'cashRegister.close',
      {
        ...input,
        closingNotes: input.closingNotes ?? null,
        closedAt: now.toISOString(),
        assumeExactCount: false,
      },
      now
    )
  })
}

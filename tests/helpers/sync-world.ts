/**
 * Builders for sync tests: a store with an edge node that owns a checkout, has a reserved block of
 * invoice numbers, and a way to build every command exactly as the Rust edge will send it.
 */
import { randomUUID } from 'node:crypto'
import { calculateItemDetails, computeSaleTotals } from '@biller/pos-core'
import { createEdgeNode } from '@/lib/sync/edge-auth'
import { reserveNumberBlock, type NumberBlock } from '@/lib/sync/number-blocks'
import type { Command } from '@/lib/sync/push'
import { makeCheckout, makeProduct, makeUser } from './factories'
import { expectValid } from './schema'

let edgeCounter = 0

export async function makeSyncWorld(over: { blockSize?: number } = {}) {
  const admin = await makeUser({ role: 'ADMIN' })
  const cashier = await makeUser()
  const checkout = await makeCheckout()
  const edge = await createEdgeNode({ name: `Edge ${++edgeCounter} ${randomUUID().slice(0, 6)}`, checkoutIds: [checkout.id] })
  const block: NumberBlock = await reserveNumberBlock(edge, { checkoutId: checkout.id, size: over.blockSize ?? 50 })
  const product10 = await makeProduct({ price: 11000, iva: 10 })
  const product5 = await makeProduct({ price: 10500, iva: 5 })

  let nextSeq = block.fromSeq
  const numberOf = (seq: number) => `${block.prefix}-${block.middle}-${String(seq).padStart(7, '0')}`
  /** next unused number of the block */
  const nextNumber = () => numberOf(nextSeq++)

  const cmd = (type: Command['type'], payload: unknown, occurredAt = new Date().toISOString()): Command => {
    const command = { id: randomUUID(), type, occurredAt, payload } as Command
    expectValid('Command', command) // every command the tests build is valid against the shared schema
    return command
  }

  return {
    admin, cashier, checkout, edge, block, product10, product5, numberOf, nextNumber,

    customerCmd(o: { clientId?: string; name?: string; ruc?: string | null } = {}) {
      const clientId = o.clientId ?? randomUUID()
      // a customer needs a RUC (Customer.ruc is unique and Mongo allows a single null): unique one by default
      const ruc = o.ruc === undefined ? `${Math.floor(1_000_000 + Math.random() * 8_999_999)}-${Math.floor(Math.random() * 10)}` : o.ruc
      return { clientId, command: cmd('customer.upsert', { clientId, name: o.name ?? 'Cliente Sync', ruc }) }
    },

    openCmd(o: { clientId?: string; initialCash?: number; checkoutId?: string; openedById?: string; openedAt?: string } = {}) {
      const clientId = o.clientId ?? randomUUID()
      return {
        clientId,
        command: cmd('cashRegister.open', {
          clientId, checkoutId: o.checkoutId ?? checkout.id, openedById: o.openedById ?? cashier.id,
          initialCash: o.initialCash ?? 100000, openingNotes: null, openedAt: o.openedAt ?? new Date().toISOString(),
        }),
      }
    },

    /** A valid sale of 2 x product10 and 1 x product5 (unless lines are given), paid in cash. */
    saleCmd(o: {
      registerRef: { cloudId: string } | { clientId: string }
      customerRef?: { cloudId: string } | { clientId: string } | null
      saleNumber?: string
      clientId?: string
      checkoutId?: string
      userId?: string
      createdAt?: string
      lines?: { product: { id: string; price: number; iva: number }; quantity: number; discount?: number; removed?: boolean }[]
      payments?: { method: string; amount: number; voucherIdentifier?: string | null }[]
      tweak?: (payload: any) => void
    }) {
      const lines = o.lines ?? [
        { product: product10, quantity: 2 },
        { product: product5, quantity: 1 },
      ]
      const items = lines.map((l) => {
        const d = calculateItemDetails({ price: l.product.price, iva: l.product.iva, discount: l.discount ?? 0 }, l.quantity)
        return {
          productId: l.product.id, quantity: l.quantity, unitPrice: d.unitPriceWithIVA, total: d.lineTotalWithIVA,
          listPrice: l.product.price, discountPercent: d.discountPercent, removed: !!l.removed,
          removedById: l.removed ? admin.id : null, requestedById: l.removed ? cashier.id : null,
        }
      })
      const liveLines = lines
        .map((l, i) => ({ l, i }))
        .filter(({ l }) => !l.removed)
        .map(({ l, i }) => ({ total: items[i].total, iva: l.product.iva, unitPrice: items[i].unitPrice, listPrice: items[i].listPrice, quantity: l.quantity }))
      const totals = computeSaleTotals(liveLines)
      const clientId = o.clientId ?? randomUUID()
      const payload: any = {
        clientId, saleNumber: o.saleNumber ?? nextNumber(), checkoutId: o.checkoutId ?? checkout.id,
        cashRegisterRef: o.registerRef, userId: o.userId ?? cashier.id, customerRef: o.customerRef ?? null,
        createdAt: o.createdAt ?? new Date().toISOString(), notes: null, items,
        payments: o.payments ?? [{ method: 'CASH', amount: totals.total }], totals,
      }
      o.tweak?.(payload)
      return { clientId, saleNumber: payload.saleNumber as string, totals, command: cmd('sale.complete', payload) }
    },

    closeCmd(o: { registerRef: { cloudId: string } | { clientId: string }; finalAmounts?: Record<string, number>; closedAt?: string; closedById?: string; assumeExactCount?: boolean }) {
      return cmd('cashRegister.close', {
        cashRegisterRef: o.registerRef, closedById: o.closedById ?? cashier.id, finalAmounts: o.finalAmounts ?? { cash: 0 },
        closingNotes: null, closedAt: o.closedAt ?? new Date().toISOString(), assumeExactCount: o.assumeExactCount ?? false,
      })
    },
  }
}

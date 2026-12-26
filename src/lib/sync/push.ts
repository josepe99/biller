import { Prisma, type EdgeNode } from '@prisma/client'
import { syncSaleStock } from '@/lib/stock/ledger'
import { wholeTotals } from '@/lib/money'
import { parseInvoiceNumber } from '@biller/pos-core'
import { prisma } from '@/lib/prisma'
import { CashRegisterController } from '@/lib/controllers/cashRegister.controller'
import { CommandRejected } from './errors'
import { runExclusive } from './keyed-mutex'
import { withWriteConflictRetry } from './retry'
import { BROWSER, touchEdge } from './edge-auth'

/**
 * Edge -> cloud: applies the commands an edge uploads (sales, cash register open/close, new customers).
 *
 *  - Commands are applied IN ORDER (later ones may reference records created by earlier ones).
 *  - Idempotent: every command leaves a `SyncReceipt`; sending the same command id again returns the
 *    stored result and changes nothing. The receipt is written in the same transaction as the data.
 *  - The cloud never trusts the edge: edge, checkout ownership, users, products, invoice number block and
 *    totals are all re-validated. A bad command is REJECTED (recorded) and the batch continues.
 */

/* ---------------------------------- types ---------------------------------- */

type Ref = { cloudId: string } | { clientId: string }

export interface Command {
  id: string
  type: 'customer.upsert' | 'cashRegister.open' | 'sale.complete' | 'cashRegister.close'
  occurredAt: string
  payload: any
}

export interface CommandResult {
  id: string
  status: 'APPLIED' | 'REJECTED'
  cloudId: string | null
  code: string | null
  message: string | null
}

export interface PushHooks {
  /** Called after a sale was stored (e.g. to email the invoice). Failures never affect the result. */
  onSaleApplied?: (sale: { saleNumber: string; saleId: string }) => void | Promise<void>
}

type Tx = Prisma.TransactionClient
interface Ctx {
  tx: Tx
  edge: EdgeNode
  cmd: Command
  now: Date
  hooks: PushHooks
  /** things to do once the transaction committed */
  afterCommit: (() => void | Promise<void>)[]
}
interface Applied {
  cloudId: string
  clientRef?: string
}

const notDeleted = { OR: [{ deletedAt: null }, { deletedAt: { isSet: false } }] }
const TOLERANCE = 1 // guaraníes
const FUTURE_SKEW_MS = 10 * 60 * 1000

/** Old dates are fine (an edge can be offline for days); a date in the FUTURE is replaced by the reception time. */
export const clampDate = (iso: string, now: Date) => {
  const d = new Date(iso)
  return d.getTime() > now.getTime() + FUTURE_SKEW_MS ? now : d
}

/* ------------------------------ entry point ------------------------------ */

export async function applyCommands(
  edge: EdgeNode,
  commands: Command[],
  hooks: PushHooks = {},
  now = new Date(),
): Promise<CommandResult[]> {
  // One batch of an edge at a time inside this process: strict FIFO, and no self-inflicted conflicts
  const results = await runExclusive(`edge:${edge.id}`, async () => {
    const out: CommandResult[] = []
    for (const cmd of commands) out.push(await applyOne(edge, cmd, hooks, now))
    return out
  })
  await touchEdge(edge.id, 'lastPushAt', now)
  return results
}

const toResult = (r: { commandId: string; status: string; cloudId: string | null; code: string | null; message: string | null }): CommandResult => ({
  id: r.commandId,
  status: r.status === 'APPLIED' ? 'APPLIED' : 'REJECTED',
  cloudId: r.cloudId ?? null,
  code: r.code ?? null,
  message: r.message ?? null,
})

async function applyOne(edge: EdgeNode, cmd: Command, hooks: PushHooks, now: Date): Promise<CommandResult> {
  const existing = await prisma.syncReceipt.findUnique({ where: { edgeId_commandId: { edgeId: edge.id, commandId: cmd.id } } })
  if (existing) return toResult(existing) // replay: same answer, nothing changes

  const afterCommit: Ctx['afterCommit'] = []
  try {
    const applied = await withWriteConflictRetry(() =>
      prisma.$transaction(async (tx) => {
        afterCommit.length = 0
        const ctx: Ctx = { tx, edge, cmd, now, hooks, afterCommit }
        assertOperators(edge, cmd.payload)
        const done = await HANDLERS[cmd.type](ctx)
        await tx.syncReceipt.create({
          data: {
            edgeId: edge.id, commandId: cmd.id, type: cmd.type, status: 'APPLIED',
            cloudId: done.cloudId, clientRef: done.clientRef ?? null, code: null, message: null,
          },
        })
        return done
      }),
    )
    for (const job of afterCommit) {
      try {
        await job()
      } catch (error) {
        console.error(`[sync] post-commit step of ${cmd.type} ${cmd.id} failed:`, error)
      }
    }
    return { id: cmd.id, status: 'APPLIED', cloudId: applied.cloudId, code: null, message: null }
  } catch (error) {
    if (error instanceof CommandRejected) return reject(edge, cmd, error)
    // Two uploads of the same command at once: the other one won the receipt, answer with its result
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const winner = await prisma.syncReceipt.findUnique({ where: { edgeId_commandId: { edgeId: edge.id, commandId: cmd.id } } })
      if (winner) return toResult(winner)
    }
    throw error // unexpected (database down...): the edge keeps the command and retries
  }
}

async function reject(edge: EdgeNode, cmd: Command, error: CommandRejected): Promise<CommandResult> {
  const clientRef = typeof cmd.payload?.clientId === 'string' ? cmd.payload.clientId : null
  await prisma.syncReceipt
    .create({
      data: { edgeId: edge.id, commandId: cmd.id, type: cmd.type, status: 'REJECTED', cloudId: null, clientRef, code: error.code, message: error.message },
    })
    .catch((e) => {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e
    })
  return { id: cmd.id, status: 'REJECTED', cloudId: null, code: error.code, message: error.message }
}

/* ------------------------------- shared checks ------------------------------- */

function assertOwnsCheckout(edge: EdgeNode, checkoutId: string) {
  if (!edge.checkoutIds.includes(checkoutId)) {
    throw new CommandRejected('CHECKOUT_NOT_OWNED', 'Esta caja no pertenece a este servidor local.')
  }
}

/** On a browser only the people who signed in on it can act; a local server checks passwords itself. */
function assertOperators(edge: EdgeNode, p: any) {
  if (edge.kind !== BROWSER) return
  const people = [p.userId, p.openedById, p.closedById, ...(p.items ?? []).flatMap((i: any) => [i.removedById, i.requestedById])]
  if (people.some((id) => id && !edge.operatorIds.includes(id))) {
    throw new CommandRejected('UNKNOWN_USER', 'El usuario nunca inició sesión en este equipo.')
  }
}

async function requireUser(tx: Tx, edge: EdgeNode, id: string, what = 'El usuario') {
  // A browser learns late that its cashier was dismissed: what they had charged by then is still a sale
  const user = await tx.user.findFirst({ where: { id, ...(edge.kind === BROWSER ? {} : notDeleted) }, select: { id: true } })
  if (!user) throw new CommandRejected('UNKNOWN_USER', `${what} no existe o fue dado de baja.`)
  return user.id
}

/**
 * Turns a reference into a cloud id: `{ cloudId }` is checked to exist; `{ clientId }` is looked up in the
 * receipts of THIS edge (created by an earlier command). If that earlier command was rejected the dependent
 * command is rejected too.
 */
async function resolveRef(tx: Tx, edge: EdgeNode, ref: Ref, kind: 'cashRegister' | 'customer'): Promise<string> {
  const label = kind === 'cashRegister' ? 'La caja abierta' : 'El cliente'
  if ('cloudId' in ref) {
    const found =
      kind === 'cashRegister'
        ? await tx.cashRegister.findFirst({ where: { id: ref.cloudId, ...notDeleted }, select: { id: true } })
        : await tx.customer.findFirst({ where: { id: ref.cloudId, ...notDeleted }, select: { id: true } })
    if (!found) throw new CommandRejected('UNKNOWN_REF', `${label} no existe en la nube.`)
    return found.id
  }
  const receipt = await tx.syncReceipt.findFirst({ where: { edgeId: edge.id, clientRef: ref.clientId } })
  if (!receipt) throw new CommandRejected('UNKNOWN_REF', `${label} (${ref.clientId}) todavía no fue recibido.`)
  if (receipt.status !== 'APPLIED' || !receipt.cloudId) {
    throw new CommandRejected('DEPENDENCY_REJECTED', `${label} fue rechazado antes (${receipt.code ?? 'sin código'}).`)
  }
  return receipt.cloudId
}

/* --------------------------------- handlers --------------------------------- */

const HANDLERS: Record<Command['type'], (ctx: Ctx) => Promise<Applied>> = {
  'customer.upsert': customerUpsert,
  'cashRegister.open': cashRegisterOpen,
  'sale.complete': saleComplete,
  'cashRegister.close': cashRegisterClose,
}

async function customerUpsert({ tx, cmd }: Ctx): Promise<Applied> {
  const p = cmd.payload
  // `Customer.ruc` is @unique and MongoDB counts null as a value: the database holds ONE customer without
  // RUC at most, so a customer needs a RUC (the same rule the customer form applies).
  const ruc = (p.ruc ?? '').trim()
  if (!ruc) throw new CommandRejected('INVALID_PAYLOAD', 'El cliente necesita un RUC.')
  // RUC is unique across customers: a customer that already exists is the same person (merge)
  const existing = await tx.customer.findFirst({ where: { ruc } })
  if (existing) {
    if (existing.deletedAt) await tx.customer.update({ where: { id: existing.id }, data: { deletedAt: null } })
    return { cloudId: existing.id, clientRef: p.clientId }
  }
  const created = await tx.customer.create({
    data: {
      name: String(p.name).trim(), ruc, email: (p.email ?? '').trim() || null,
      phone: (p.phone ?? '').trim() || null, address: (p.address ?? '').trim() || null, deletedAt: null,
    },
  })
  return { cloudId: created.id, clientRef: p.clientId }
}

async function cashRegisterOpen({ tx, edge, cmd, now }: Ctx): Promise<Applied> {
  const p = cmd.payload
  assertOwnsCheckout(edge, p.checkoutId)
  await requireUser(tx, edge, p.openedById)
  const open = await tx.cashRegister.findFirst({ where: { checkoutId: p.checkoutId, status: 'OPEN', ...notDeleted }, select: { id: true } })
  if (open) throw new CommandRejected('CASH_REGISTER_CONFLICT', 'Esa caja ya tiene una apertura abierta en la nube.')
  const created = await tx.cashRegister.create({
    data: {
      checkoutId: p.checkoutId, openedById: p.openedById, initialCash: p.initialCash, status: 'OPEN',
      openingNotes: p.openingNotes ?? null, openedAt: clampDate(p.openedAt, now), deletedAt: null,
    },
  })
  return { cloudId: created.id, clientRef: p.clientId }
}

async function saleComplete({ tx, edge, cmd, now, hooks, afterCommit }: Ctx): Promise<Applied> {
  const p = cmd.payload
  assertOwnsCheckout(edge, p.checkoutId)

  const checkout = await tx.checkout.findFirst({ where: { id: p.checkoutId, ...notDeleted } })
  if (!checkout) throw new CommandRejected('CHECKOUT_NOT_OWNED', 'La caja ya no existe.')
  await requireUser(tx, edge, p.userId, 'El cajero')
  for (const id of new Set<string>(p.items.flatMap((i: any) => [i.removedById, i.requestedById]).filter(Boolean))) {
    await requireUser(tx, edge, id)
  }

  // products (soft-deleted ones are fine: the sale happened while they still existed)
  const productIds = [...new Set<string>(p.items.map((i: any) => i.productId))]
  const products = await tx.product.findMany({ where: { id: { in: productIds } }, select: { id: true } })
  const missing = productIds.find((id) => !products.some((x) => x.id === id))
  if (missing) throw new CommandRejected('UNKNOWN_PRODUCT', `El producto ${missing} no existe en la nube.`)

  const cashRegisterId = await resolveRef(tx, edge, p.cashRegisterRef, 'cashRegister')
  const register = await tx.cashRegister.findUnique({ where: { id: cashRegisterId }, select: { checkoutId: true } })
  if (register?.checkoutId !== p.checkoutId) {
    throw new CommandRejected('UNKNOWN_REF', 'La caja abierta no corresponde a la caja de la venta.')
  }
  const customerId = p.customerRef ? await resolveRef(tx, edge, p.customerRef, 'customer') : null

  // invoice number: right checkout prefix and inside a block reserved for THIS edge and checkout
  const parsed = parseInvoiceNumber(p.saleNumber)
  if (!parsed || parsed.prefix !== checkout.invoicePrefix || parsed.middle !== checkout.invoiceMiddle) {
    throw new CommandRejected('NUMBER_OUT_OF_BLOCK', `El número ${p.saleNumber} no corresponde al prefijo de esta caja.`)
  }
  const block = await tx.invoiceNumberBlock.findFirst({
    where: { edgeId: edge.id, checkoutId: p.checkoutId, fromSeq: { lte: parsed.sequence }, toSeq: { gte: parsed.sequence } },
    select: { id: true },
  })
  if (!block) throw new CommandRejected('NUMBER_OUT_OF_BLOCK', `El número ${p.saleNumber} no pertenece a ningún bloque reservado a este servidor.`)
  if (await tx.sale.findFirst({ where: { saleNumber: p.saleNumber }, select: { id: true } })) {
    throw new CommandRejected('NUMBER_CONFLICT', `Ya existe una venta con el número ${p.saleNumber}.`)
  }

  // totals: re-checked, never trusted
  const live = p.items.filter((i: any) => !i.removed)
  if (!live.length) throw new CommandRejected('INVALID_PAYLOAD', 'La venta no tiene productos.')
  for (const i of live) {
    if (Math.abs(i.total - i.quantity * i.unitPrice) > TOLERANCE) {
      throw new CommandRejected('TOTALS_MISMATCH', 'El total de una línea no coincide con cantidad × precio.')
    }
  }
  const sum = live.reduce((s: number, i: any) => s + i.total, 0)
  const saved = live.reduce((s: number, i: any) => s + ((i.listPrice ?? i.unitPrice) - i.unitPrice) * i.quantity, 0)
  const t = p.totals
  // IVA is total/11 (10%) or total/21 (5%): any mix of the two lies between those bounds
  const taxOk = t.tax >= sum / 21 - TOLERANCE && t.tax <= sum / 11 + TOLERANCE
  if (
    Math.abs(t.total - sum) > TOLERANCE ||
    !taxOk ||
    Math.abs(t.subtotal - (t.total - t.tax)) > TOLERANCE ||
    Math.abs(t.discount - saved) > TOLERANCE
  ) {
    throw new CommandRejected('TOTALS_MISMATCH', 'Los totales de la venta no coinciden con sus líneas.')
  }
  const paid = p.payments.reduce((s: number, x: any) => s + x.amount, 0)
  if (paid < t.total - TOLERANCE) throw new CommandRejected('PAYMENTS_MISMATCH', 'Los pagos no cubren el total de la venta.')

  const createdAt = clampDate(p.createdAt, now)
  // Cost and VAT rate are the cloud's, never the edge's
  const sold = await tx.product.findMany({
    where: { id: { in: p.items.map((i: any) => i.productId) } },
    select: { id: true, cost: true, iva: true },
  })
  const productOf = new Map(sold.map((s) => [s.id, s]))
  const sale = await tx.sale.create({
    data: {
      saleNumber: p.saleNumber, status: 'COMPLETED', ...wholeTotals(t), discount: t.discount,
      userId: p.userId, customerId, checkoutId: p.checkoutId, cashRegisterId, notes: p.notes ?? null, createdAt, deletedAt: null,
      stockTracked: true,
      saleItems: {
        create: p.items.map((i: any) => ({
          productId: i.productId, quantity: i.quantity, unitPrice: i.unitPrice, total: i.total,
          listPrice: i.listPrice ?? null, discountPercent: i.discountPercent ?? null, createdAt,
          unitCost: productOf.get(i.productId)?.cost ?? null, iva: productOf.get(i.productId)?.iva ?? null,
          // a removed line stays soft-deleted, with who authorized and who asked (audit trail)
          deletedAt: i.removed ? createdAt : null, deletedById: i.removedById ?? null, requestedById: i.requestedById ?? null,
        })),
      },
      transactions: {
        create: p.payments.map((x: any) => ({
          paymentMethod: x.method, movement: 'INCOME' as const, amount: x.amount, userId: p.userId, checkoutId: p.checkoutId,
          cashRegisterId, createdAt, deletedAt: null,
          ...(x.method !== 'CASH' && x.voucherIdentifier ? { voucherIdentifier: x.voucherIdentifier } : {}),
        })),
      },
    },
    select: { id: true, saleNumber: true },
  })

  await syncSaleStock(tx, sale.id)

  if (hooks.onSaleApplied) afterCommit.push(() => hooks.onSaleApplied!({ saleNumber: sale.saleNumber, saleId: sale.id }))
  return { cloudId: sale.id, clientRef: p.clientId }
}

/** Closing reuses the cloud's own closing logic (expected / missing money per payment method). */
async function cashRegisterClose({ tx, edge, cmd, now }: Ctx): Promise<Applied> {
  const p = cmd.payload
  const registerId = await resolveRef(tx, edge, p.cashRegisterRef, 'cashRegister')
  const register = await tx.cashRegister.findUniqueOrThrow({ where: { id: registerId } })
  assertOwnsCheckout(edge, register.checkoutId)
  await requireUser(tx, edge, p.closedById)

  const closedAt = clampDate(p.closedAt, now)
  if (register.status !== 'OPEN') {
    // a replay after a crash between closing and writing the receipt: same close = already done
    if (register.status === 'CLOSED' && register.closedAt?.getTime() === closedAt.getTime() && register.closedById === p.closedById) {
      return { cloudId: register.id }
    }
    throw new CommandRejected('CASH_REGISTER_CONFLICT', 'La caja ya estaba cerrada.')
  }

  // The close reads the sales of the window with the shared client, so it runs after this transaction
  // has seen the register; sales of this edge were applied by earlier commands (FIFO).
  await new CashRegisterController().closeCheckout({
    id: register.id, closedById: p.closedById, finalAmounts: p.finalAmounts, closingNotes: p.closingNotes ?? undefined,
    closedAt, assumeExactCount: p.assumeExactCount ?? false,
  })
  return { cloudId: register.id }
}

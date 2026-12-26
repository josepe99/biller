/**
 * Charging the sale in progress on the card terminal. Every charge is remembered, so that pressing
 * the button again returns (or finds out) what already happened instead of charging twice.
 */
import { Prisma, type PosCharge } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { CustomError } from '@/lib/error/custom-error'
import { SaleDraftController } from '@/lib/controllers/saleDraft.controller'
import type { PosChargeRequest, PosChargeResult } from '@/lib/constants/pos'
import { getPosAdapter, type PosAdapter } from './adapters'
import { getPosConfig } from './pos.service'

const MAX_SLOT = 20
/** Money that the customer has paid, or may have paid */
const COMMITTED = ['APPROVED', 'PENDING', 'UNKNOWN']

const UNANSWERED: PosChargeResult = {
  status: 'unknown',
  message: 'El terminal no respondió. Puede que el cobro se haya hecho: consultá de nuevo o revisá el terminal.',
}

const STATUS_OF = { approved: 'APPROVED', declined: 'DECLINED', error: 'FAILED', unknown: 'UNKNOWN' } as const

const fail = (message: string): PosChargeResult => ({ status: 'error', message })
const guaranies = (amount: number) => `Gs ${Math.round(amount).toLocaleString('es-PY')}`

type ChargeInput = Omit<PosChargeRequest, 'attemptKey'> & { slot?: number }

export async function chargeSaleOnPos(userId: string, input: ChargeInput): Promise<PosChargeResult> {
  const config = await getPosConfig()
  if (!config.enabled) return fail('El terminal POS no está habilitado.')
  if (!config.methods[input.method]) return fail('Este método no está configurado para el terminal.')
  if (!(input.amount > 0)) return fail('Monto inválido.')

  try {
    const sale = await new SaleDraftController(userId).payable()
    if (!sale) return fail('No hay una venta en curso para cobrar.')

    const { method, amount, invoiceNumber } = input
    const slot = Number.isInteger(input.slot) && input.slot! >= 0 && input.slot! <= MAX_SLOT ? input.slot! : 0
    const identity = { saleId: sale.saleId, method, amount, slot }
    const adapter = getPosAdapter(config)
    const timeoutMs = config.timeoutSeconds * 1000
    const send = (row: PosCharge) =>
      settle(row, adapter.charge({ method, amount, invoiceNumber, attemptKey: keyOf(row) }), timeoutMs)

    const previous = await prisma.posCharge.findFirst({ where: identity })
    if (previous?.status === 'APPROVED') return resultOf(previous)

    const inDoubt = previous?.status === 'UNKNOWN' || previous?.status === 'PENDING'
    if (previous?.status === 'PENDING' && Date.now() - previous.updatedAt.getTime() < timeoutMs) {
      return { status: 'unknown', message: 'Este cobro ya está en curso en el terminal.' }
    }
    if (previous && inDoubt) {
      const found = await settle(previous, adapter.lookup(keyOf(previous)), timeoutMs)
      if (found.status !== 'error') return found
    }

    const others = await prisma.posCharge.findMany({
      where: { saleId: sale.saleId, status: { in: COMMITTED }, ...(previous ? { id: { not: previous.id } } : {}) },
    })
    const committed = others.reduce((sum, charge) => sum + charge.amount, 0)
    if (committed + amount > sale.total) {
      return fail(
        committed > 0
          ? `El terminal ya tiene ${guaranies(committed)} cobrados o sin confirmar en esta venta. Cargá ese monto como una línea aparte y cobrá solo la diferencia.`
          : 'El monto supera el total de la venta.',
      )
    }

    const row = previous ? await reclaim(previous) : await claim(identity)
    return row ? await send(row) : { status: 'unknown', message: 'Este cobro ya está en curso en el terminal.' }
  } catch (error) {
    if (error instanceof CustomError) return fail(error.message)
    console.error('[pos] charge failed:', error)
    return { ...UNANSWERED }
  }
}

/** Identifies one attempt at the provider: a retry after a decline is a different one. */
const keyOf = (row: PosCharge) => `${row.id}-${row.attempt}`

const resultOf = (row: PosCharge): PosChargeResult => ({
  status: 'approved',
  authorizationCode: row.authorizationCode ?? undefined,
  reference: row.reference ?? undefined,
  message: row.message ?? undefined,
})

/** First attempt. Null when another request got there first. */
async function claim(identity: { saleId: string; method: string; amount: number; slot: number }) {
  try {
    return await prisma.posCharge.create({ data: { ...identity, status: 'PENDING' } })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return null
    throw error
  }
}

/** New attempt for a payment that was certainly not charged. Null when another request took it. */
async function reclaim(previous: PosCharge) {
  const attempt = previous.attempt + 1
  const { count } = await prisma.posCharge.updateMany({
    where: { id: previous.id, attempt: previous.attempt, status: { not: 'APPROVED' } },
    data: { attempt, status: 'PENDING' },
  })
  return count === 1 ? { ...previous, attempt, status: 'PENDING' } : null
}

/** Waits for the provider up to the configured time and stores what it answered. */
async function settle(
  row: PosCharge,
  answer: ReturnType<PosAdapter['charge']>,
  timeoutMs: number,
): Promise<PosChargeResult> {
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<PosChargeResult>((resolve) => {
    timer = setTimeout(() => resolve(UNANSWERED), timeoutMs)
  })
  const result = await Promise.race([answer, timeout])
    .catch((error) => {
      console.error('[pos] no answer from the terminal:', error)
      return UNANSWERED
    })
    .finally(() => clearTimeout(timer))

  await prisma.posCharge.update({
    where: { id: row.id },
    data: {
      status: STATUS_OF[result.status],
      authorizationCode: result.authorizationCode ?? null,
      reference: result.reference ?? null,
      message: result.message ?? null,
    },
  })
  return result.status === 'unknown' ? { ...result, message: result.message ?? UNANSWERED.message } : result
}

/**
 * Report periods are whole days in Paraguay, which has been UTC-3 all year since October 2024.
 */
import { z } from 'zod'
import { SaleStatus } from '@prisma/client'
import { LIVE_ITEMS } from '@/lib/constants/sale-filters'

const OFFSET_MS = 3 * 3_600_000
const DAY_MS = 86_400_000
export const MAX_DAYS = 366

export interface Period {
  /** YYYY-MM-DD, both included */
  from: string
  to: string
}

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use dates as YYYY-MM-DD')
  .refine((value) => !Number.isNaN(Date.parse(value)), 'Not a real date')

export const periodShape = { from: date, to: date }

export const checkPeriod = <T extends Period>(schema: z.ZodType<T, z.ZodTypeDef, unknown>) =>
  schema
    .refine((p: Period) => p.from <= p.to, '"from" must not be after "to"')
    .refine((p: Period) => Date.parse(p.to) - Date.parse(p.from) < MAX_DAYS * DAY_MS, `At most ${MAX_DAYS} days`)

export const periodSchema = checkPeriod(z.object(periodShape))

/** The Paraguayan day of a moment. */
export const dayOf = (moment: Date): string => new Date(moment.getTime() - OFFSET_MS).toISOString().slice(0, 10)

export const rangeOf = ({ from, to }: Period) => ({
  gte: new Date(`${from}T00:00:00-03:00`),
  lte: new Date(`${to}T23:59:59.999-03:00`),
})

/** Charged sales of the period. */
export const salesOf = (period: Period) => ({
  status: SaleStatus.COMPLETED,
  createdAt: rangeOf(period),
  ...LIVE_ITEMS,
})

export const currentMonth = (now = new Date()): Period => {
  const today = dayOf(now)
  return { from: `${today.slice(0, 8)}01`, to: today }
}

const shift = (day: string, days: number) => new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10)

/** What to compare with: the months before for whole months, otherwise the same number of days before. */
export function previousPeriod({ from, to }: Period): Period {
  const end = shift(from, -1)
  if (from.endsWith('-01') && shift(to, 1).endsWith('-01')) {
    const month = (day: string) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1
    const first = month(from) - (month(to) - month(from) + 1)
    return { from: `${Math.floor(first / 12)}-${String((first % 12) + 1).padStart(2, '0')}-01`, to: end }
  }
  return { from: shift(end, -Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS)), to: end }
}

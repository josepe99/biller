/**
 * Monthly e-invoice quota. Going over it never blocks a sale: each invoice above the quota is
 * charged, up to twice the quota in total.
 */
import { formatParaguayanCurrency } from '@/lib/utils'

export type QuotaLevel = 'ok' | 'warning' | 'reached'

const WARNING_AT = 0.8

const monthFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Asuncion',
  year: 'numeric',
  month: '2-digit',
})

/** The month (YYYY-MM) in Paraguay. */
export const periodOf = (date: Date) => monthFormat.format(date).slice(0, 7)

export function previousPeriod(period: string): string {
  const [year, month] = period.split('-').map(Number)
  return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, '0')}`
}

export function quotaStatus(used: number, plan: { invoiceQuota: number; overagePriceGs: number }) {
  const quota = plan.invoiceQuota
  const overage = Math.max(0, used - quota)
  const level: QuotaLevel = used >= quota ? 'reached' : used >= quota * WARNING_AT ? 'warning' : 'ok'
  return {
    used,
    quota,
    remaining: Math.max(0, quota - used),
    level,
    overage,
    overagePriceGs: plan.overagePriceGs,
    overageGs: Math.min(overage, quota) * plan.overagePriceGs,
    /** Above twice the quota nothing else is charged: a candidate for a bigger plan. */
    pastCap: used > quota * 2,
  }
}

/** What the shop reads about its month. */
export function quotaMessage(status: ReturnType<typeof quotaStatus>): string {
  const { used, quota, remaining, level, overage, overagePriceGs, overageGs } = status
  const count = `${used} de ${quota} facturas electrónicas este mes.`
  if (level === 'ok') return count
  if (level === 'warning') return `${count} Te quedan ${remaining} incluidas en tu plan.`
  const price = formatParaguayanCurrency(overagePriceGs)
  if (overage === 0) return `${count} Podés seguir facturando: cada factura extra cuesta ${price}.`
  return `${count} Podés seguir facturando. Llevás ${overage} extra: ${formatParaguayanCurrency(overageGs)} en tu próximo pago.`
}

/**
 * Reports of plans with full reports, for the company in context. Guaraníes, VAT included in
 * prices. Returned units (credit notes) are taken off in the period the note was issued.
 */
import { CreditNoteStatus, SaleStatus, type StockMovementType } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { LIVE_ITEMS } from '@/lib/constants/sale-filters'
import { previousPeriod, rangeOf, salesOf, type Period } from './period'

const MOVEMENTS_ON_SCREEN = 500

const percent = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0)

const PRODUCT = { select: { id: true, name: true, cost: true, iva: true } } as const

/** Every unit sold or returned in the period, with the cost and VAT rate of the moment of the sale. */
async function movedLines(period: Period) {
  const [sold, returned] = await Promise.all([
    prisma.saleItem.findMany({
      where: { ...LIVE_ITEMS, sale: salesOf(period) },
      select: { quantity: true, total: true, unitCost: true, iva: true, product: PRODUCT },
    }),
    prisma.creditNoteItem.findMany({
      where: {
        ...LIVE_ITEMS,
        creditNote: {
          status: { not: CreditNoteStatus.CANCELLED },
          issuedAt: rangeOf(period),
          sale: { status: SaleStatus.COMPLETED, ...LIVE_ITEMS },
        },
      },
      select: { quantity: true, total: true, saleItem: { select: { unitCost: true, iva: true } }, product: PRODUCT },
    }),
  ])
  const line = (
    product: (typeof sold)[number]['product'],
    quantity: number,
    total: number,
    unitCost: number | null | undefined,
    iva: number | null | undefined,
  ) => ({
    productId: product.id,
    name: product.name,
    quantity,
    total,
    // Sales from before the cost was recorded use today's cost and are reported as estimated
    unitCost: unitCost ?? product.cost ?? null,
    estimated: unitCost == null && product.cost != null,
    rate: (iva ?? product.iva) === 5 ? 5 : 10,
  })
  return [
    ...sold.map((i) => line(i.product, i.quantity, i.total, i.unitCost, i.iva)),
    ...returned.map((i) => line(i.product, -i.quantity, -i.total, i.saleItem?.unitCost, i.saleItem?.iva)),
  ]
}

export async function marginReport(period: Period) {
  const products = new Map<string, { name: string; quantity: number; salesGs: number; costGs: number }>()
  const uncosted = new Set<string>()
  let uncostedSalesGs = 0
  let estimated = false
  for (const line of await movedLines(period)) {
    if (line.unitCost === null) {
      uncosted.add(line.name)
      uncostedSalesGs += line.total
      continue
    }
    estimated ||= line.estimated
    const row = products.get(line.productId) ?? { name: line.name, quantity: 0, salesGs: 0, costGs: 0 }
    row.quantity += line.quantity
    row.salesGs += line.total
    row.costGs += line.quantity * line.unitCost
    products.set(line.productId, row)
  }
  const rows = [...products.values()]
    .filter((r) => r.quantity !== 0 || r.salesGs !== 0)
    .map((r) => ({ ...r, marginGs: r.salesGs - r.costGs, marginPct: percent(r.salesGs - r.costGs, r.salesGs) }))
    .sort((a, b) => b.marginGs - a.marginGs)
  const salesGs = rows.reduce((sum, r) => sum + r.salesGs, 0)
  const costGs = rows.reduce((sum, r) => sum + r.costGs, 0)
  return {
    rows,
    totals: { salesGs, costGs, marginGs: salesGs - costGs, marginPct: percent(salesGs - costGs, salesGs) },
    withoutCost: { products: [...uncosted].sort(), salesGs: uncostedSalesGs },
    estimated,
  }
}

export async function vatReport(period: Period) {
  const lines = await movedLines(period)
  const rates = ([10, 5] as const).map((rate) => {
    const totalGs = lines.filter((l) => l.rate === rate).reduce((sum, l) => sum + l.total, 0)
    const vatGs = Math.round(totalGs / (rate === 10 ? 11 : 21))
    return { rate, totalGs, baseGs: totalGs - vatGs, vatGs }
  })
  const sum = (key: 'totalGs' | 'baseGs' | 'vatGs') => rates.reduce((total, r) => total + r[key], 0)
  return { rates, totals: { totalGs: sum('totalGs'), baseGs: sum('baseGs'), vatGs: sum('vatGs') } }
}

export async function stockReport(period: Period, limit = MOVEMENTS_ON_SCREEN) {
  const where = { createdAt: rangeOf(period) }
  const totalsBy = (quantity: { gt: number } | { lt: number }) =>
    prisma.stockMovement.groupBy({ by: ['productId'], where: { ...where, quantity }, _sum: { quantity: true } })
  const [rows, entries, exits] = await Promise.all([
    prisma.stockMovement.findMany({ where, orderBy: { createdAt: 'desc' }, take: limit + 1 }),
    totalsBy({ gt: 0 }),
    totalsBy({ lt: 0 }),
  ])
  const productIds = [...new Set([...rows, ...entries, ...exits].map((r) => r.productId))]
  const saleIds = [...new Set(rows.flatMap((r) => (r.saleId ? [r.saleId] : [])))]
  const [products, sales] = await Promise.all([
    prisma.product.findMany({ where: { id: { in: productIds } }, select: { id: true, name: true } }),
    prisma.sale.findMany({ where: { id: { in: saleIds } }, select: { id: true, saleNumber: true } }),
  ])
  const names = new Map(products.map((p) => [p.id, p.name]))
  const numbers = new Map(sales.map((s) => [s.id, s.saleNumber]))

  const summary = new Map<string, { product: string; inQty: number; outQty: number; netQty: number }>()
  for (const [groups, key] of [[entries, 'inQty'], [exits, 'outQty']] as const) {
    for (const group of groups) {
      const row = summary.get(group.productId) ?? { product: names.get(group.productId) ?? '—', inQty: 0, outQty: 0, netQty: 0 }
      const quantity = group._sum.quantity ?? 0
      row[key] = Math.abs(quantity)
      row.netQty += quantity
      summary.set(group.productId, row)
    }
  }
  return {
    summary: [...summary.values()].sort((a, b) => a.product.localeCompare(b.product, 'es')),
    movements: rows.slice(0, limit).map((r) => ({
      date: r.createdAt,
      product: names.get(r.productId) ?? '—',
      type: r.type as StockMovementType,
      quantity: r.quantity,
      saleNumber: (r.saleId && numbers.get(r.saleId)) || null,
    })),
    truncated: rows.length > limit,
  }
}

async function figures(period: Period) {
  const [salesCount, vat, margin] = await Promise.all([
    prisma.sale.count({ where: salesOf(period) }),
    vatReport(period),
    marginReport(period),
  ])
  const totalGs = vat.totals.totalGs
  return {
    salesCount,
    totalGs,
    averageGs: salesCount ? Math.round(totalGs / salesCount) : 0,
    vatGs: vat.totals.vatGs,
    marginGs: margin.totals.marginGs,
  }
}

const METRICS = [
  ['salesCount', 'Cantidad de ventas'],
  ['totalGs', 'Total vendido'],
  ['averageGs', 'Ticket promedio'],
  ['vatGs', 'IVA'],
  ['marginGs', 'Margen (productos con costo)'],
] as const

export async function compareReport(period: Period) {
  const before = previousPeriod(period)
  const [current, previous] = await Promise.all([figures(period), figures(before)])
  return {
    previousPeriod: before,
    rows: METRICS.map(([metric, label]) => ({
      metric,
      label,
      current: current[metric],
      previous: previous[metric],
      changePct: previous[metric] ? percent(current[metric] - previous[metric], Math.abs(previous[metric])) : null,
    })),
  }
}

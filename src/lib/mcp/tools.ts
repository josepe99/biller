/**
 * The questions an AI client can ask. All of them only read, inside the company in context.
 * A "day" is a day in Paraguay, which has been UTC-3 all year since October 2024.
 */
import { z } from 'zod'
import { SaleStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { LIVE_ITEMS } from '@/lib/constants/sale-filters'

const OFFSET_MS = 3 * 3_600_000
const DAY_MS = 86_400_000
const MAX_DAYS = 366

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use dates as YYYY-MM-DD')
  .refine((value) => !Number.isNaN(Date.parse(value)), 'Not a real date')

const period = z
  .object({ from: date, to: date, limit: z.number().int().min(1).max(100).default(20) })
  .refine((p) => p.from <= p.to, '"from" must not be after "to"')
  .refine((p) => Date.parse(p.to) - Date.parse(p.from) < MAX_DAYS * DAY_MS, `At most ${MAX_DAYS} days`)

const stockQuery = z.object({
  threshold: z.number().int().min(0).default(5),
  limit: z.number().int().min(1).max(100).default(20),
})

/** Charged sales of the period (credit notes that refund a whole sale take it out). */
const salesOf = ({ from, to }: { from: string; to: string }) => ({
  status: SaleStatus.COMPLETED,
  createdAt: { gte: new Date(`${from}T00:00:00-03:00`), lte: new Date(`${to}T23:59:59.999-03:00`) },
  ...LIVE_ITEMS,
})

async function salesSummary(args: z.infer<typeof period>) {
  const sales = await prisma.sale.findMany({
    where: salesOf(args),
    select: { total: true, tax: true, discount: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  })
  const days = new Map<string, { date: string; salesCount: number; totalGs: number }>()
  let totalGs = 0
  let vatGs = 0
  let discountGs = 0
  for (const sale of sales) {
    const day = new Date(sale.createdAt.getTime() - OFFSET_MS).toISOString().slice(0, 10)
    const row = days.get(day) ?? { date: day, salesCount: 0, totalGs: 0 }
    row.salesCount++
    row.totalGs += sale.total
    days.set(day, row)
    totalGs += sale.total
    vatGs += sale.tax
    discountGs += sale.discount
  }
  return { salesCount: sales.length, totalGs, vatGs, discountGs, byDay: [...days.values()] }
}

async function topProducts(args: z.infer<typeof period>) {
  const rows = await prisma.saleItem.groupBy({
    by: ['productId'],
    where: { ...LIVE_ITEMS, sale: salesOf(args) },
    _sum: { quantity: true, total: true },
    orderBy: { _sum: { total: 'desc' } },
    take: args.limit,
  })
  const products = await prisma.product.findMany({
    where: { id: { in: rows.map((r) => r.productId) } },
    select: { id: true, name: true },
  })
  const names = new Map(products.map((p) => [p.id, p.name]))
  return {
    products: rows.map((r) => ({ name: names.get(r.productId) ?? '—', quantity: r._sum.quantity ?? 0, totalGs: r._sum.total ?? 0 })),
  }
}

async function salesByCashier(args: z.infer<typeof period>) {
  const rows = await prisma.sale.groupBy({
    by: ['userId'],
    where: salesOf(args),
    _count: { _all: true },
    _sum: { total: true },
    orderBy: { _sum: { total: 'desc' } },
    take: args.limit,
  })
  const users = await prisma.user.findMany({
    where: { id: { in: rows.map((r) => r.userId) } },
    select: { id: true, name: true, lastname: true },
  })
  const names = new Map(users.map((u) => [u.id, `${u.name} ${u.lastname}`]))
  return {
    cashiers: rows.map((r) => ({ name: names.get(r.userId) ?? '—', salesCount: r._count._all, totalGs: r._sum.total ?? 0 })),
  }
}

async function lowStock({ threshold, limit }: z.infer<typeof stockQuery>) {
  return {
    products: await prisma.product.findMany({
      where: { ...LIVE_ITEMS, stock: { lte: threshold } },
      select: { name: true, stock: true },
      orderBy: { stock: 'asc' },
      take: limit,
    }),
  }
}

const day = { type: 'string', description: 'YYYY-MM-DD (Paraguay)' }
const limit = { type: 'integer', minimum: 1, maximum: 100, default: 20 }
const periodSchema = { type: 'object' as const, properties: { from: day, to: day }, required: ['from', 'to'] }
const rankedSchema = { ...periodSchema, properties: { from: day, to: day, limit } }

interface Tool {
  description: string
  inputSchema: object
  run: (args: unknown) => Promise<unknown>
}

export const TOOLS: Record<string, Tool> = {
  sales_summary: {
    description: 'Number of sales, total, VAT and discounts in guaraníes for a period, also by day.',
    inputSchema: periodSchema,
    run: (args) => salesSummary(period.parse(args)),
  },
  top_products: {
    description: 'Best selling products of a period by amount. Partial credit notes are not subtracted.',
    inputSchema: rankedSchema,
    run: (args) => topProducts(period.parse(args)),
  },
  sales_by_cashier: {
    description: 'Sales count and amount per cashier in a period.',
    inputSchema: rankedSchema,
    run: (args) => salesByCashier(period.parse(args)),
  },
  low_stock: {
    description: 'Products with little stock left.',
    inputSchema: { type: 'object', properties: { threshold: { type: 'integer', minimum: 0, default: 5 }, limit } },
    run: (args) => lowStock(stockQuery.parse(args)),
  },
}

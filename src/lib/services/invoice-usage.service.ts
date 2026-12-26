/**
 * Counts the e-invoices of the company in context. Server only: it is called where a document is
 * issued, never with a number sent by a client.
 */
import { currentCompanyId, prisma } from '@/lib/prisma'
import { periodOf, quotaStatus } from '@/lib/plans/quota'
import { getEntitlements } from './entitlements.service'

const isDuplicate = (error: unknown) => (error as { code?: string })?.code === 'P2002'

/** Counts the sale's invoice in the month it is issued. Calling it again changes nothing. */
export async function recordInvoice(saleId: string, issuedAt = new Date()): Promise<void> {
  const sale = await prisma.sale.findFirst({ where: { id: saleId }, select: { id: true } })
  if (!sale) throw new Error('Sale not found')
  try {
    await prisma.invoiceUsage.create({ data: { saleId, period: periodOf(issuedAt) } })
  } catch (error) {
    if (!isDuplicate(error)) throw error
  }
}

export async function getInvoiceUsage(now = new Date()) {
  const period = periodOf(now)
  const [entitlements, used] = await Promise.all([
    getEntitlements(),
    prisma.invoiceUsage.count({ where: { companyId: await currentCompanyId(), period } }),
  ])
  return { period, ...quotaStatus(used, entitlements) }
}

export type InvoiceUsageSummary = Awaited<ReturnType<typeof getInvoiceUsage>>

import { quotaMessage } from '@/lib/plans/quota'
import { getInvoiceUsage } from '@/lib/services/invoice-usage.service'

/**
 * Server component: e-invoice usage of the month for the company of the session. The app layout
 * shows it as a warning near the limit; the admin page shows the count the rest of the time.
 */
export async function InvoiceQuotaNotice({ warningOnly }: { warningOnly: boolean }) {
  const usage = await getInvoiceUsage()
  const near = usage.level !== 'ok'
  if (warningOnly !== near) return null

  return (
    <p
      role={near ? 'status' : undefined}
      className={
        near
          ? 'bg-amber-100 px-4 py-2 text-center text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200'
          : 'px-4 pt-3 text-center text-sm text-muted-foreground'
      }
    >
      {quotaMessage(usage)}
    </p>
  )
}

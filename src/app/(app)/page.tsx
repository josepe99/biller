import { requirePageAccess } from '@/lib/utils/page-guard'
import { BillingWorkspace } from '@/components/features/billing/BillingWorkspace'
import { CloudPosApiProvider } from '@/components/features/billing/cloud-pos-api-provider'
import { loadBillingInitialData } from '@/lib/services/billing-page.service'

/**
 * POS (billing) page. Its data is resolved on the server, so the first HTML already shows the
 * open cash register, the restored cart and customer, the next invoice number and `?sale=`.
 * The interactive part (scanning, quantities, payment) runs in the client workspace.
 */
export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ sale?: string | string[] }>
}) {
  await requirePageAccess('sales:create')
  const { sale } = await searchParams
  const initial = await loadBillingInitialData(Array.isArray(sale) ? sale[0] : sale)
  return (
    <CloudPosApiProvider>
      <BillingWorkspace initial={initial} />
    </CloudPosApiProvider>
  )
}

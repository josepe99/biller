import { redirect } from 'next/navigation'
import { getEntitlements } from '@/lib/services/entitlements.service'

/** The page is a client component, so the plan is checked here on the server. */
export default async function TopCashiersLayout({ children }: { children: React.ReactNode }) {
  if (!(await getEntitlements()).fullReports) redirect('/admin/reports')
  return children
}

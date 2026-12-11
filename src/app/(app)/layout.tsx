import DashboardLayout from '@/components/layout/dashboard-layout'
import { getServerPermissions } from '@/lib/utils/server-auth'

/**
 * Shared app shell (sidebar + header). Living in a layout it is mounted once and persists across
 * navigations, so only the page content changes (no re-fetching of settings/permissions/low-stock
 * and no flash of the whole shell).
 *
 * Permissions are resolved on the server so the sidebar links are already in the first HTML.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const permissions = await getServerPermissions()
  return <DashboardLayout initialPermissions={permissions}>{children}</DashboardLayout>
}

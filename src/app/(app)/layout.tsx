import { redirect } from 'next/navigation'
import DashboardLayout from '@/components/layout/dashboard-layout'
import { getServerPermissionsOrNull } from '@/lib/utils/server-auth'
import { getEntitlements } from '@/lib/services/entitlements.service'
import { InvoiceQuotaNotice } from '@/components/features/plans/invoice-quota-notice'
import { accessFor } from '@/lib/utils/server-auth'

/**
 * Shared app shell (sidebar + header). Living in a layout it is mounted once and persists across
 * navigations, so only the page content changes (no re-fetching of settings/permissions/low-stock
 * and no flash of the whole shell).
 *
 * Permissions are resolved on the server so the sidebar links are already in the first HTML.
 */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const permissions = await getServerPermissionsOrNull()
  // The middleware only checks that the cookie exists; a stale/expired session lands here.
  if (permissions === null) redirect('/login')
  const { active } = await getEntitlements()
  return (
    <DashboardLayout initialPermissions={permissions}>
      {!active && (
        <p role="alert" className="bg-destructive px-4 py-2 text-center text-sm text-destructive-foreground">
          Tu suscripción está cancelada: podés ver y exportar tus datos, pero no modificarlos.
        </p>
      )}
      {accessFor(permissions, 'settings').read && <InvoiceQuotaNotice warningOnly />}
      {children}
    </DashboardLayout>
  )
}

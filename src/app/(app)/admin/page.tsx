import AdminModule from '@/components/features/admin/admin-module'
import { InvoiceQuotaNotice } from '@/components/features/plans/invoice-quota-notice'
import { accessFor, getServerPermissions } from '@/lib/utils/server-auth'

export const dynamic = "force-dynamic"

export default async function AdminPage() {
  // Permissions resolved on the server: the visible sections are in the first HTML
  const permissions = await getServerPermissions()
  return (
    <>
      {accessFor(permissions, 'settings').read && <InvoiceQuotaNotice warningOnly={false} />}
      <AdminModule permissions={permissions} />
    </>
  )
}

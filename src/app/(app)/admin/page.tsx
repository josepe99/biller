import AdminModule from '@/components/features/admin/admin-module'
import { getServerPermissions } from '@/lib/utils/server-auth'

export const dynamic = "force-dynamic"

export default async function AdminPage() {
  // Permissions resolved on the server: the visible sections are in the first HTML
  const permissions = await getServerPermissions()
  return <AdminModule permissions={permissions} />
}

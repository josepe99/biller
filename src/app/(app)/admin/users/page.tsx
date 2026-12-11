import { UsersPageClient } from "@/components/features/admin/users/users-page-client";
import { getAllUsersAction } from "@/lib/actions/userActions";
import { getAllRolesAction } from "@/lib/actions/roleActions";
import { getServerPermissions, getServerSessionId } from "@/lib/utils/server-auth";

export const dynamic = "force-dynamic";

export default async function UsersPage() {
  // Server-rendered: users, roles and permissions are in the first HTML (no fetch after load)
  const sessionId = await getServerSessionId();
  const [permissions, users, roles] = await Promise.all([
    getServerPermissions(),
    getAllUsersAction({ includeDeleted: true }),
    // Roles feed the user form; the action checks the session's permissions (throws if not allowed)
    sessionId ? getAllRolesAction(sessionId, false).catch(() => []) : Promise.resolve([]),
  ]);

  return <UsersPageClient initialUsers={users} initialRoles={roles} permissions={permissions} />;
}

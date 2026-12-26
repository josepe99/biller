import { UsersPageClient } from "@/components/features/admin/users/users-page-client";
import { getUsersPageAction } from "@/lib/actions/userActions";
import { getAllRolesAction } from "@/lib/actions/roleActions";
import { getEntitlements } from "@/lib/services/entitlements.service";
import { formatParaguayanCurrency } from "@/lib/utils";
import { accessFor, getServerPermissions, getServerSessionId } from "@/lib/utils/server-auth";
import { DEFAULT_PAGE_SIZE, buildPage, parsePositiveInt } from "@/lib/utils/pagination";
import type { UserPage } from "@/lib/datasources/user.datasource";

export const dynamic = "force-dynamic";

type SearchParams = {
  page?: string | string[];
  pageSize?: string | string[];
  search?: string | string[];
  status?: string | string[];
};
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function UsersPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  // Server-rendered: the users page, roles and permissions are in the first HTML (no fetch after load)
  const query = await searchParams;
  const search = first(query.search) ?? "";
  const status = first(query.status) === "inactive" ? "inactive" : "active";
  const page = parsePositiveInt(query.page);
  const pageSize = parsePositiveInt(query.pageSize);

  const sessionId = await getServerSessionId();
  const permissions = await getServerPermissions();
  const canRead = accessFor(permissions, "users").read;
  const emptyPage: UserPage = { ...buildPage([], 0, page ?? 1, pageSize ?? DEFAULT_PAGE_SIZE), counts: { active: 0, inactive: 0 } };

  const [{ planName, includedUsers, extraUserPriceGs }, users, roles] = await Promise.all([
    getEntitlements(),
    // The action resolves the session on the server and checks users:read / users:manage
    canRead ? getUsersPageAction({ page, pageSize, search, status }).catch(() => emptyPage) : Promise.resolve(emptyPage),
    // Roles feed the user form; the action checks the session's permissions (throws if not allowed)
    sessionId ? getAllRolesAction(sessionId, false).catch(() => []) : Promise.resolve([]),
  ]);

  return (
    <>
      {canRead && !search && (
        <p className="px-4 pt-3 text-center text-sm text-muted-foreground">
          Plan {planName}: {users.counts.active} de {includedUsers} usuarios activos.
          {extraUserPriceGs !== null &&
            (users.counts.active > includedUsers
              ? ` ${users.counts.active - includedUsers} extra, a ${formatParaguayanCurrency(extraUserPriceGs)} por mes cada uno.`
              : ` Cada usuario extra cuesta ${formatParaguayanCurrency(extraUserPriceGs)} por mes.`)}
        </p>
      )}
    <UsersPageClient
      users={users}
      status={status}
      search={search}
      initialRoles={roles}
      permissions={permissions}
    />
    </>
  );
}

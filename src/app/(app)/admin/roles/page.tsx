import { getRolesPageAction } from "@/lib/actions/roleActions";
import { getAllPermissions } from "@/lib/actions/permissionActions";
import { getEntitlements } from "@/lib/services/entitlements.service";
import { buildPage, parsePositiveInt } from "@/lib/utils/pagination";
import {
  accessFor,
  getServerPermissions,
  getServerSessionId,
} from "@/lib/utils/server-auth";
import { RolesPageClient } from "@/components/features/admin/roles/roles-page-client";
import type {
  PermissionOption,
  RoleWithPermissions,
} from "@/components/features/admin/roles/types";

// Read at request time: this page queries MongoDB and must not be prerendered.
export const dynamic = "force-dynamic";

type SearchParams = {
  page?: string | string[];
  pageSize?: string | string[];
  search?: string | string[];
};
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function RolesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const query = await searchParams;
  const search = first(query.search) ?? "";

  const permissions = await getServerPermissions();
  const access = accessFor(permissions, "roles");
  const canRead = access.read || permissions.includes("roles:get");
  const { customRoles } = await getEntitlements();
  const canCreate = access.create && customRoles;
  const canUpdate = access.update && customRoles;

  let list = buildPage<RoleWithPermissions>([], 0, 1, parsePositiveInt(query.pageSize) ?? 20);
  let loadError: string | null = null;
  let allPermissions: PermissionOption[] = [];

  if (canRead) {
    try {
      list = await getRolesPageAction({
        page: parsePositiveInt(query.page),
        pageSize: parsePositiveInt(query.pageSize),
        search,
      });
    } catch {
      loadError = "Error al cargar roles";
    }
  }

  if (canCreate || canUpdate) {
    // The permission catalog is only needed to create or edit roles.
    const sessionId = await getServerSessionId();
    allPermissions = sessionId ? await getAllPermissions(sessionId).catch(() => []) : [];
  }

  return (
    <>
      {!customRoles && (
        <p className="px-4 pt-3 text-center text-sm text-muted-foreground">Tu plan usa roles fijos.</p>
      )}
    <RolesPageClient
      list={list}
      search={search}
      allPermissions={allPermissions}
      canRead={canRead}
      canCreate={canCreate}
      canUpdate={canUpdate}
      loadError={loadError}
    />
    </>
  );
}

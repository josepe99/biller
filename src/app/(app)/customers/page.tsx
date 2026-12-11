import { CustomersPageClient } from "@/components/features/customers/customers-page-client";
import { getCustomersPage } from "@/lib/actions/customerActions";
import { accessFor, getServerPermissions } from "@/lib/utils/server-auth";
import { DEFAULT_PAGE_SIZE, normalizePagination, parsePositiveInt } from "@/lib/utils/pagination";

export const dynamic = "force-dynamic";

/** Server-rendered: the requested page of customers (?q=&page=&pageSize=) is in the first HTML. */
export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; page?: string | string[]; pageSize?: string | string[] }>;
}) {
  const [permissions, query] = await Promise.all([getServerPermissions(), searchParams]);
  const q = (Array.isArray(query.q) ? query.q[0] : query.q) ?? "";
  const { page, pageSize } = normalizePagination({
    page: parsePositiveInt(query.page),
    pageSize: parsePositiveInt(query.pageSize),
  });
  const canRead = accessFor(permissions, "customers").read;

  let initialPage: unknown = { items: [], totalCount: 0, page, pageSize: pageSize || DEFAULT_PAGE_SIZE, totalPages: 1 };
  if (canRead) {
    try {
      initialPage = await getCustomersPage(q, { page, pageSize });
    } catch {
      // keep the empty page
    }
  }

  return <CustomersPageClient initialPage={initialPage} initialQuery={q} permissions={permissions} />;
}

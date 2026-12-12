import Link from "next/link";
import { AdminListPage } from "@/components/features/admin/shared/admin-list-page";
import { getCheckoutsPageAction } from "@/lib/actions/checkoutActions";
import { canListCheckouts } from "@/lib/constants/checkout-permissions";
import { parsePositiveInt } from "@/lib/utils/pagination";
import { getServerPermissions } from "@/lib/utils/server-auth";

// Read at request time: this page queries MongoDB and must not be prerendered.
export const dynamic = "force-dynamic";

type SearchParams = {
  page?: string | string[];
  pageSize?: string | string[];
  search?: string | string[];
};
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const th = "px-3 py-2 text-left font-medium text-muted-foreground";

/** Checkouts (cajas) list: server-rendered, search and pagination live in the URL. */
export default async function AdminCheckoutsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const [query, permissions] = await Promise.all([searchParams, getServerPermissions()]);
  const canRead = canListCheckouts(permissions);
  const search = first(query.search) ?? "";
  const list = await getCheckoutsPageAction({
    page: parsePositiveInt(query.page),
    pageSize: parsePositiveInt(query.pageSize),
    search,
  });

  return (
    <AdminListPage
      backwardHref="/admin"
      header={{ title: "Gestión de Cajas" }}
      search={{ value: search, placeholder: "Buscar caja" }}
      list={list}
      noun="caja"
      canRead={canRead}
    >
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b">
              <th className={th}>Nombre</th>
              <th className={th}>Descripción</th>
              <th className={th}>Tipo</th>
            </tr>
          </thead>
          <tbody>
            {list.items.length === 0 ? (
              <tr>
                <td colSpan={3} className="py-8 text-center text-muted-foreground">
                  {search ? "Ninguna caja coincide con la búsqueda." : "No hay cajas registradas."}
                </td>
              </tr>
            ) : (
              list.items.map((checkout) => {
                const href = `/admin/checkouts/${checkout.id}`;
                return (
                  <tr key={checkout.id} className="border-b last:border-0 hover:bg-muted/50">
                    <td className="p-0">
                      <Link href={href} className="block px-3 py-2.5 font-medium">{checkout.name}</Link>
                    </td>
                    <td className="p-0">
                      <Link href={href} className="block px-3 py-2.5">{checkout.description || "-"}</Link>
                    </td>
                    <td className="p-0">
                      <Link href={href} className="block px-3 py-2.5">{checkout.isPrincipal ? "Caja Principal" : "-"}</Link>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </AdminListPage>
  );
}

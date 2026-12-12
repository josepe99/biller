import { getCashRegistersPage } from "@/lib/actions/cashRegisterActions";
import { parsePositiveInt } from "@/lib/utils/pagination";
import { AdminListPage } from "@/components/features/admin/shared/admin-list-page";
import { AdminFilterTabs } from "@/components/features/admin/shared/components/admin-filter-tabs";
import { getServerPermissions } from "@/lib/utils/server-auth";
import { Badge } from "@/components/ui/badge";
import { getCashRegisterStatusLabel } from "@/lib/constants/status-labels";
import { format } from "date-fns";
import Link from "next/link";

// Read at request time: this page queries MongoDB and must not be prerendered.
export const dynamic = "force-dynamic";

type SearchParams = {
  page?: string | string[];
  pageSize?: string | string[];
  search?: string | string[];
  status?: string | string[];
};
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const STATUS_FILTERS = [
  { value: "all", label: "Todas" },
  { value: "open", label: "Abiertas" },
  { value: "closed", label: "Cerradas" },
];

export default async function CheckoutRegistersPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const [query, permissions] = await Promise.all([searchParams, getServerPermissions()]);
  const canRead = permissions.includes("cashRegister:read") || permissions.includes("cashRegister:manage");
  const search = first(query.search) ?? "";
  const statusParam = first(query.status);
  const status = statusParam === "open" || statusParam === "closed" ? statusParam : "all";
  const result = await getCashRegistersPage({
    page: parsePositiveInt(query.page),
    pageSize: parsePositiveInt(query.pageSize),
    search,
    status: status === "open" ? "OPEN" : status === "closed" ? "CLOSED" : undefined,
  });
  const activeCashRegisters = result.items;

  return (
    <AdminListPage
      backwardHref="/admin"
      header={{ title: "Historial de Aperturas y Cierres de Cajas" }}
      filters={
        <AdminFilterTabs param="status" value={status} options={STATUS_FILTERS} ariaLabel="Estado de la caja" />
      }
      search={{ value: search, placeholder: "Buscar caja" }}
      list={result}
      noun="registro"
      canRead={canRead}
    >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-sm">
            <thead>
              <tr className="border-b">
                <th className="py-2 text-left">Caja</th>
                <th className="py-2 text-left">Estado</th>
                <th className="py-2 text-left">Apertura</th>
                <th className="py-2 text-left">Dinero Inicial</th>
                <th className="py-2 text-left">Cierre</th>
                <th className="py-2 text-left">Dinero al Cerrar</th>
              </tr>
            </thead>
            <tbody>
              {activeCashRegisters.map((reg) => {
                const href = `/cash-registers/${reg.id}`;
                return (
                  <tr
                    key={reg.id}
                    className="group border-b last:border-0 hover:bg-gray-50 dark:hover:bg-muted cursor-pointer"
                  >
                    <td className="p-0">
                      <Link
                        href={href}
                        className="block px-3 py-2 w-full h-full"
                      >
                        {reg.checkout?.name || "-"}
                      </Link>
                    </td>

                    <td className="p-0">
                      <Link
                        href={href}
                        className="block px-3 py-2 w-full h-full"
                      >
                        <Badge variant={reg.status === "OPEN" ? "default" : "destructive"}>
                          {getCashRegisterStatusLabel(reg.status)}
                        </Badge>
                      </Link>
                    </td>

                    <td className="p-0">
                      <Link
                        href={href}
                        className="block px-3 py-2 w-full h-full"
                      >
                        {reg.openedAt
                          ? format(new Date(reg.openedAt), "dd/MM/yyyy HH:mm")
                          : "-"}
                      </Link>
                    </td>

                    <td className="p-0">
                      <Link
                        href={href}
                        className="block px-3 py-2 w-full h-full"
                      >
                        {typeof reg.initialCash === "number"
                          ? reg.initialCash.toLocaleString("es-PY", {
                              style: "currency",
                              currency: "PYG",
                              maximumFractionDigits: 0,
                            })
                          : "-"}
                      </Link>
                    </td>

                    <td className="p-0">
                      <Link
                        href={href}
                        className="block px-3 py-2 w-full h-full"
                      >
                        {reg.closedAt
                          ? format(new Date(reg.closedAt), "dd/MM/yyyy HH:mm")
                          : "-"}
                      </Link>
                    </td>

                    <td className="p-0">
                      <Link
                        href={href}
                        className="block px-3 py-2 w-full h-full"
                      >
                        {(() => {
                          // Cash counted at close = expected cash - difference (both stored per payment method)
                          const expected = (reg.expectedMoney as Record<string, number> | null)?.cash;
                          const missing = (reg.missingMoney as Record<string, number> | null)?.cash ?? 0;
                          return reg.status === "CLOSED" && typeof expected === "number"
                            ? (expected - missing).toLocaleString("es-PY", {
                                style: "currency",
                                currency: "PYG",
                                maximumFractionDigits: 0,
                              })
                            : "-";
                        })()}
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
    </AdminListPage>
  );
}

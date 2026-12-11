import { getCashRegistersPage } from "@/lib/actions/cashRegisterActions";
import { parsePositiveInt } from "@/lib/utils/pagination";
import { UrlPagination } from "@/components/ui/url-pagination";
import { Badge } from "@/components/ui/badge";
import { getCashRegisterStatusLabel } from "@/lib/constants/status-labels";
import { format } from "date-fns";
import Link from "next/link";

// Read at request time: this page queries MongoDB and must not be prerendered.
export const dynamic = "force-dynamic";

export default async function CheckoutRegistersPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string | string[]; pageSize?: string | string[] }>;
}) {
  const query = await searchParams;
  const result = await getCashRegistersPage({
    page: parsePositiveInt(query.page),
    pageSize: parsePositiveInt(query.pageSize),
  });
  const activeCashRegisters = result.items;

  return (
    <>
      <div className="mx-auto p-3 sm:p-6">
        <h1 className="text-xl sm:text-2xl font-bold mb-4 sm:mb-6">
          Historial de Aperturas y Cierres de Cajas
        </h1>
        <div className="bg-white dark:bg-card rounded shadow p-2 sm:p-4 overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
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
          <UrlPagination
            page={result.page}
            pageSize={result.pageSize}
            totalCount={result.totalCount}
            noun="registro"
          />
        </div>
      </div>
    </>
  );
}

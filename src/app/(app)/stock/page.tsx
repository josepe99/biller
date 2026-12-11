import InventoryModule from "@/components/features/inventory/inventory-module";
import { getProductsPageAction } from "@/lib/actions/productActions";
import { accessFor, getServerPermissions } from "@/lib/utils/server-auth";
import { normalizePagination, parsePositiveInt, type Paginated } from "@/lib/utils/pagination";
import type { Product } from "@/lib/types";

export const dynamic = "force-dynamic";

type SearchParams = {
  search?: string | string[];
  category?: string | string[];
  stock?: string | string[];
  page?: string | string[];
  pageSize?: string | string[];
};
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Server-rendered: products and permissions are in the first HTML, no client fetch / skeleton wait. */
export default async function StockPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const [permissions, query] = await Promise.all([getServerPermissions(), searchParams]);
  const access = accessFor(permissions, "products");

  const stock = first(query.stock);
  const search = first(query.search) ?? "";
  const category = first(query.category) ?? "Todas";
  const { page, pageSize } = normalizePagination({
    page: parsePositiveInt(query.page),
    pageSize: parsePositiveInt(query.pageSize),
  });

  let initialPage: Paginated<Product> = { items: [], totalCount: 0, page, pageSize, totalPages: 1 };
  let error: string | null = null;
  if (access.read) {
    try {
      initialPage = (await getProductsPageAction({
        page,
        pageSize,
        search,
        category: category !== "Todas" ? category : undefined,
        stock: stock === "low" || stock === "ok" ? stock : undefined,
      })) as Paginated<Product>;
    } catch (err) {
      console.error("Error loading products:", err);
      error = "Error al cargar productos.";
    }
  }

  return (
    <>
      {/* Absolutely fills the content area (same padding as <main>), so the table gets ALL the
          available height regardless of percentage-height quirks. Scrolls only on very short screens. */}
      <div className="absolute inset-0 flex flex-col overflow-auto p-3 md:p-6">
        {error && (
          <div className="mb-3 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </div>
        )}
        <InventoryModule
          initialPage={initialPage}
          initialFilters={{
            search,
            category,
            stock: stock === "low" ? "Bajo" : stock === "ok" ? "Suficiente" : "Todos",
          }}
          canCreate={access.create}
          canRead={access.read}
          canUpdate={access.update}
          canDelete={access.delete}
        />
      </div>
    </>
  );
}

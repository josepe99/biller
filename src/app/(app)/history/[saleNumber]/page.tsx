import { requirePageAccess } from '@/lib/utils/page-guard'
import { notFound } from 'next/navigation';
import { getSaleBySaleNumber, getInvoiceCashiersAction } from '@/lib/actions/saleActions';
import { SaleController } from '@/lib/controllers/sale.controller';
import { getCurrentUserId } from '@/lib/utils/current-user';
import { SaleDetailClient } from '@/components/features/sales/SaleDetailClient';
import {
  ALL_CASHIERS,
  buildSaleLink,
  dayRange,
  isValidDate,
} from '@/lib/utils/sale-navigation';

type SearchParams = { cashier?: string | string[]; date?: string | string[] };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function SaleDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ saleNumber: string }>;
  searchParams: Promise<SearchParams>;
}) {
  await requirePageAccess('sales:read')
  const { saleNumber } = await params;
  const query = await searchParams;

  const sale = await getSaleBySaleNumber(saleNumber);
  if (!sale) return notFound();

  // Review filters: default to every cashier; editable from the UI (kept in the URL).
  const currentUserId = await getCurrentUserId();
  const cashierParam = first(query.cashier);
  const cashier = cashierParam || ALL_CASHIERS;
  const dateParam = first(query.date);
  const date = isValidDate(dateParam) ? dateParam : '';

  const { previous, next } = await new SaleController().getNeighbors(
    { id: sale.id, createdAt: sale.createdAt },
    {
      userId: cashier === ALL_CASHIERS ? undefined : cashier,
      ...(date ? dayRange(date) : {}),
    }
  );

  const cashiers = await getInvoiceCashiersAction();
  if (currentUserId && !cashiers.some((c) => c.id === currentUserId)) {
    cashiers.unshift({ id: currentUserId, name: 'Mi usuario', lastname: null });
  }

  // Never ship the user's password hash to the browser.
  const safeSale = {
    ...sale,
    user: sale.user ? { name: sale.user.name } : null,
  };

  const filters = { cashier, date };

  return (
    <SaleDetailClient
      initialSale={safeSale as any}
      saleNumber={saleNumber}
      beforeLink={previous ? buildSaleLink(previous, filters) : undefined}
      nextLink={next ? buildSaleLink(next, filters) : null}
      previousSaleNumber={previous}
      nextSaleNumber={next}
      filters={filters}
      cashiers={cashiers}
      currentUserId={currentUserId}
    />
  );
}

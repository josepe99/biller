'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { ALL_CASHIERS, buildSaleLink, type SaleReviewFilters as Filters } from '@/lib/utils/sale-navigation';

interface CashierOption {
  id: string;
  name: string;
  lastname: string | null;
}

interface Props {
  saleNumber: string;
  filters: Filters;
  cashiers: CashierOption[];
  currentUserId: string | null;
}

/**
 * Filters used by the Anterior / Siguiente buttons (compact, one line). Defaults to the
 * logged-in user (daily review); changing them keeps you on the same invoice.
 */
export function SaleReviewFilters({ saleNumber, filters, cashiers, currentUserId }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const apply = (next: Partial<Filters>) => {
    const merged = { ...filters, ...next };
    startTransition(() => router.replace(buildSaleLink(saleNumber, merged)));
  };

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-xs text-muted-foreground">Navegar facturas de</span>
      <select
        id="review-cashier"
        aria-label="Cajero"
        value={filters.cashier}
        disabled={pending}
        onChange={(e) => apply({ cashier: e.target.value })}
        className="h-9 max-w-[12.5rem] rounded-md border bg-background px-2 text-sm"
      >
        <option value={ALL_CASHIERS}>Todos los cajeros</option>
        {cashiers.map((c) => (
          <option key={c.id} value={c.id}>
            {[c.name, c.lastname].filter(Boolean).join(' ')}
            {c.id === currentUserId ? ' (yo)' : ''}
          </option>
        ))}
      </select>
      <Input
        id="review-date"
        type="date"
        aria-label="Día"
        value={filters.date}
        disabled={pending}
        onChange={(e) => apply({ date: e.target.value })}
        className="h-9 w-[9.375rem]"
      />
      {filters.date && (
        <Button type="button" variant="ghost" size="sm" className="h-9" onClick={() => apply({ date: '' })} disabled={pending}>
          Todos los días
        </Button>
      )}
      {pending && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Actualizando" />}
    </div>
  );
}

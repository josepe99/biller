import { ArrowLeft, ArrowRight, History, Receipt, User } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { formatLongDateTime } from '@/lib/utils/date-format';
import React from 'react';

interface BillingHeaderProps {
  /** true while browsing a processed invoice (read-only) */
  isViewing: boolean;
  /** an older invoice exists (always true from the current sale until we know better) */
  canGoPrevious: boolean;
  /** browsing an invoice: Siguiente opens the newer one, or the current sale after the newest */
  canGoNext: boolean;
  navLoading: boolean;
  onPrevious: () => void;
  onNext: () => void;
  onCurrent: () => void;
  displayData: any;
}

/** Compact one-line header: invoice info on the left, navigation on the right. */
export function BillingHeader({
  isViewing,
  canGoPrevious,
  canGoNext,
  navLoading,
  onPrevious,
  onNext,
  onCurrent,
  displayData,
}: BillingHeaderProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b px-3 py-2">
      <div className="flex min-w-0 flex-col gap-0.5 text-sm">
        {/* Date of the processed invoice, on its own line above the number */}
        {!displayData.isCurrentSale && displayData.date && (
          <span className="text-muted-foreground">
            {formatLongDateTime(displayData.date)}
          </span>
        )}
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <span className="flex items-center gap-1 font-semibold">
            <Receipt className="h-4 w-4 text-orange-500" />
            <span className="font-mono">{displayData.invoiceNumber || '—'}</span>
          </span>
          <span className="flex items-center gap-1 text-muted-foreground">
            <User className="h-4 w-4" />
            {displayData.cashier}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="sm"
          className="h-8 px-2 text-blue-600 hover:text-blue-700 dark:text-blue-400"
          onClick={onPrevious}
          disabled={!canGoPrevious || navLoading}
          title={canGoPrevious ? 'Factura anterior' : 'No hay facturas anteriores'}
        >
          <ArrowLeft className="h-4 w-4 sm:mr-1" />
          <span className="hidden sm:inline">Anterior</span>
        </Button>
        {/* Always rendered so the three options never shift; disabled while already on the current sale */}
        <Button
          variant="ghost"
          size="sm"
          className="h-8 px-2 text-green-600 hover:text-green-700 dark:text-green-400"
          onClick={onCurrent}
          disabled={!isViewing || navLoading}
          title={isViewing ? 'Volver a la venta actual' : 'Ya estás en la venta actual'}
        >
          Actual
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="h-8 px-2 text-blue-600 hover:text-blue-700 dark:text-blue-400"
          onClick={onNext}
          disabled={!isViewing || !canGoNext || navLoading}
          title={isViewing ? 'Factura siguiente (o la venta actual)' : 'Ya estás en la venta actual'}
        >
          <span className="hidden sm:inline">Siguiente</span>
          <ArrowRight className="h-4 w-4 sm:ml-1" />
        </Button>
        <Button asChild variant="ghost" size="sm" className="h-8 px-2" title="Historial de ventas">
          <Link href="/history">
            <History className="h-4 w-4 sm:mr-1" />
            <span className="hidden sm:inline">Historial</span>
          </Link>
        </Button>
      </div>
    </div>
  );
}

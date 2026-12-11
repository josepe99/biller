import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { ScanLine, Trash2 } from 'lucide-react';
import React from 'react';

const formatPYG = (value: number) => {
  return value.toLocaleString('es-PY', {
    style: 'currency',
    currency: 'PYG',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
};

const MAX_QUANTITY = 99999;

/**
 * [-] [ input ] [+]. The input can be typed freely (it may be empty while typing without
 * removing the item); a valid number applies on blur/Enter, an empty/invalid value reverts.
 * Minimum is 1: use the trash button to remove a line.
 */
function QuantityStepper({
  value,
  onChange,
  readOnly = false,
}: {
  value: number;
  onChange: (q: number) => void;
  /** Same look as the editable control, but not interactive (processed invoices). */
  readOnly?: boolean;
}) {
  const current = Number.isFinite(value) ? value : 1;
  const [draft, setDraft] = React.useState<string | null>(null);

  const commit = (q: number) => onChange(Math.min(MAX_QUANTITY, Math.max(1, q)));

  return (
    <div className="flex items-center gap-1">
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="h-8 w-8 shrink-0 text-base"
        onClick={() => { setDraft(null); commit(current - 1); }}
        disabled={readOnly || current <= 1}
        aria-label="Disminuir cantidad"
      >
        −
      </Button>
      <Input
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        value={draft ?? String(current)}
        readOnly={readOnly}
        tabIndex={readOnly ? -1 : undefined}
        onFocus={e => e.target.select()}
        onChange={e => setDraft(e.target.value.replace(/\D/g, ''))}
        onBlur={() => {
          // Applied when leaving the field (or Enter), not per keystroke: typing "15" over "5"
          // must not go through "1" (a decrease, which asks for an admin password).
          const parsed = parseInt(draft ?? '', 10);
          if (!isNaN(parsed) && parsed >= 1 && parsed !== current) commit(parsed);
          setDraft(null);
        }}
        onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
        className="h-8 w-14 px-1 text-center"
        aria-label="Cantidad"
      />
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="h-8 w-8 shrink-0 text-base"
        onClick={() => { setDraft(null); commit(current + 1); }}
        disabled={readOnly}
        aria-label="Aumentar cantidad"
      >
        +
      </Button>
    </div>
  );
}

interface BillingTableProps {
  items: any[];
  isCurrentSale: boolean;
  lastAddedProductId: string | null;
  handleQuantityChange: (id: string, newQuantity: number) => void;
  handleRemoveItem: (id: string) => void;
}

const th = 'sticky top-0 z-10 bg-card px-3 py-2 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground shadow-[inset_0_-1px_0_hsl(var(--border))]';

/** Dense, borderless product list. The header stays visible while the rows scroll. */
export function BillingTable({
  items,
  isCurrentSale,
  lastAddedProductId,
  handleQuantityChange,
  handleRemoveItem,
}: BillingTableProps) {
  if (items.length === 0) {
    return (
      <div className="flex min-h-[13.75rem] flex-1 flex-col items-center justify-center gap-2 px-4 text-center text-muted-foreground">
        <ScanLine className="h-10 w-10 opacity-40" />
        <p className="text-sm">
          {isCurrentSale
            ? 'Escanea o busca un producto para comenzar.'
            : 'No hay artículos en esta factura.'}
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-[13.75rem] flex-1 overflow-auto">
      <table className="w-full text-sm">
        <thead>
          <tr>
            <th className={`${th} hidden w-[6.875rem] md:table-cell`}>Código</th>
            <th className={th}>Artículo</th>
            <th className={`${th} w-[7.5rem] text-right`}>Importe</th>
            <th className={`${th} hidden w-[3.5rem] text-center sm:table-cell`}>IVA</th>
            <th className={`${th} w-[9.375rem] text-center`}>Cant.</th>
            <th className={`${th} w-[3rem]`} aria-label="Quitar" />
          </tr>
        </thead>
        <tbody className="divide-y">
          {items.map((item: any) => (
            <tr
              key={item.id}
              className={`transition-colors duration-500 ${
                lastAddedProductId === item.id ? 'bg-orange-50 dark:bg-orange-500/10' : 'hover:bg-muted/40'
              }`}
            >
              <td className="hidden px-3 py-1.5 font-mono text-xs text-muted-foreground md:table-cell">{item.barcode}</td>
              <td className="px-3 py-1.5 font-medium">{item.name}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">
                {item.discountPercent > 0 ? (
                  // Discounted product: old price struck through, only the new price in red
                  <div className="flex flex-col items-end leading-tight">
                    <span className="text-xs text-muted-foreground line-through">{formatPYG(item.price)}</span>
                    <span className="font-semibold text-red-600 dark:text-red-400">
                      {formatPYG(item.unitPriceWithIVA)}
                    </span>
                  </div>
                ) : (
                  formatPYG(item.unitPriceWithIVA || item.unitPrice || 0)
                )}
              </td>
              <td className="hidden px-3 py-1.5 text-center sm:table-cell">
                <Badge variant={item.ivaType === 'IVA 5%' || item.iva === 5 ? 'secondary' : 'default'} className="px-1.5 text-xs">
                  {item.ivaType === 'IVA 5%' || item.iva === 5 ? '5' : '10'}
                </Badge>
              </td>
              <td className="px-3 py-1.5 text-center">
                <div className="flex items-center justify-center gap-1">
                  <QuantityStepper
                    value={item.quantity}
                    readOnly={!isCurrentSale}
                    onChange={(q) => handleQuantityChange(item.id, q)}
                  />
                  <span className="hidden text-xs text-muted-foreground xl:inline">{item.unity}</span>
                </div>
              </td>
              <td className="px-1 py-1.5 text-center">
                {/* Kept (hidden) when viewing a processed invoice so the columns don't shift */}
                <Button
                  variant="ghost"
                  size="icon"
                  className={`h-8 w-8 ${isCurrentSale ? '' : 'invisible'}`}
                  onClick={() => handleRemoveItem(item.id)}
                  aria-label="Quitar artículo"
                  tabIndex={isCurrentSale ? undefined : -1}
                >
                  <Trash2 className="h-4 w-4 text-red-500" />
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

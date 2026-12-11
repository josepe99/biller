import React from 'react';
import { Mail } from 'lucide-react';
import { useInvoiceEmailConfigured } from '@/hooks/billing/useInvoiceEmail';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { getSaleStatusLabel } from '@/lib/constants/status-labels';
import { CustomerInfo, SelectedCustomer } from './CustomerInfo';
import { PaymentMethodsDialog } from './PaymentMethodsDialog';
import { ReprintInvoiceButton } from './ReprintInvoiceButton';

interface BillingSummaryProps {
  displayData: any;
  cart: any[];
  iva5PercentAmount: number;
  iva10PercentAmount: number;
  total: number;
  customerRuc: string;
  customerInfo: any;
  handleCustomerRucChange: (ruc: string) => void;
  isPaymentModalOpen: boolean;
  setIsPaymentModalOpen: (open: boolean) => void;
  isCancelModalOpen: boolean;
  setIsCancelModalOpen: (open: boolean) => void;
  handleConfirmPayment: (payments: { method: string; amount: number }[]) => void;
  handleConfirmCancel: () => void;
  currentInvoiceNumber: string;
  formatParaguayanCurrency: (n: number) => string;
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="truncate text-sm font-medium tabular-nums">{value}</p>
    </div>
  );
}

/**
 * Right-hand panel. Editing a sale and browsing a processed invoice use the SAME layout
 * (customer block, 2x2 figures, total, action button); the processed one just isn't interactive.
 */
export function BillingSummary({
  displayData,
  cart,
  iva5PercentAmount,
  iva10PercentAmount,
  total,
  customerRuc,
  customerInfo,
  handleCustomerRucChange,
  isPaymentModalOpen,
  setIsPaymentModalOpen,
  handleConfirmPayment,
  currentInvoiceNumber,
  formatParaguayanCurrency,
}: BillingSummaryProps) {
  const hasOpenCashRegister = displayData.hasOpenCashRegister ?? true;
  const isCurrent = displayData.isCurrentSale;

  // The "sent by email" notice only shows when the mailbox is configured in the database
  const emailConfigured = useInvoiceEmailConfigured();

  // Figures: live cart when editing, or derived from the processed invoice's lines
  const lines: any[] = isCurrent ? cart : displayData.items ?? [];
  const lineTotal = (item: any) =>
    isCurrent ? item.lineTotalWithIVA : (item.unitPriceWithIVA ?? item.unitPrice ?? 0) * (item.quantity ?? 0);
  // Editing: Subtotal is at list prices and Descuento the savings, so Subtotal - Descuento = Total
  const discountSavings = isCurrent ? lines.reduce((s, i) => s + (i.lineDiscountAmount ?? 0), 0) : 0;
  const subtotal = lines.reduce((sum, item) => sum + lineTotal(item), 0) + discountSavings;
  const iva5 = isCurrent
    ? iva5PercentAmount
    : lines.filter((i) => i.ivaType === 'IVA 5%').reduce((s, i) => s + lineTotal(i) / 21, 0);
  const iva10 = isCurrent
    ? iva10PercentAmount
    : lines.filter((i) => i.ivaType !== 'IVA 5%').reduce((s, i) => s + lineTotal(i) / 11, 0);
  const discount = isCurrent ? discountSavings : displayData.discount ?? 0;

  return (
    <div className="flex flex-1 flex-col gap-3">
      <div className="m-3">
        {isCurrent ? (
          <CustomerInfo
            customerRuc={customerRuc}
            customerInfo={customerInfo}
            handleCustomerRucChange={handleCustomerRucChange}
          />
        ) : displayData.customerName || displayData.customerRuc ? (
          // Same big customer block as the editable view, without Cambiar / Quitar
          <SelectedCustomer name={displayData.customerName || 'Sin nombre'} ruc={displayData.customerRuc} />
        ) : (
          <div>
            <label className="text-xs text-muted-foreground">Cliente · RUC (opcional)</label>
            <div className="mt-1 flex items-center gap-2">
              <Input placeholder="Sin cliente" disabled className="flex-1 text-sm" />
              <Button type="button" disabled className="flex h-9 w-9 items-center justify-center">+</Button>
            </div>
          </div>
        )}
      </div>

      {isCurrent && emailConfigured && customerInfo?.email && (
        <p className="flex items-start gap-1.5 rounded-md bg-blue-50 px-2 py-1.5 text-xs text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
          <Mail className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            La factura será enviada por correo a{' '}
            <span className="break-all font-medium">{customerInfo.email}</span>
          </span>
        </p>
      )}

      <div className="m-3">
        <div className={`grid grid-cols-2 gap-x-3 gap-y-2 ${isCurrent && emailConfigured && customerInfo?.email ? '' : 'border-t pt-3'}`}>
          <Figure label="Subtotal" value={formatParaguayanCurrency(subtotal)} />
          <Figure label="Descuento" value={discount ? formatParaguayanCurrency(discount) : 'Gs 0'} />
          <Figure label="IVA 5%" value={formatParaguayanCurrency(iva5)} />
          <Figure label="IVA 10%" value={formatParaguayanCurrency(iva10)} />
        </div>
      </div>

      {/* Total + action, always at the bottom of the panel (and sticky on small screens) */}
      <div className="sticky bottom-0 mt-auto space-y-2 border-t bg-card pt-3">
        <div className="flex items-baseline justify-between m-3">
          <span className="text-sm text-muted-foreground">
            Total
            {!isCurrent && <> · {getSaleStatusLabel(displayData.status)}</>}
          </span>
          <span className="text-3xl font-bold tabular-nums text-orange-500">
            {formatParaguayanCurrency(displayData.total)}
          </span>
        </div>
      </div>
      <div className="m-3">
        {isCurrent ? (
          <PaymentMethodsDialog
            open={isPaymentModalOpen}
            setOpen={setIsPaymentModalOpen}
            total={total}
            currentInvoiceNumber={currentInvoiceNumber}
            formatParaguayanCurrency={formatParaguayanCurrency}
            onConfirm={handleConfirmPayment}
            cartIsEmpty={cart.length === 0}
            customer={customerInfo}
            checkoutClosed={typeof displayData.checkoutClosed !== 'undefined' ? displayData.checkoutClosed : false}
            cashRegisterOpen={hasOpenCashRegister}
          />
        ) : (
          // Same size/position as "Cobrar"
          <ReprintInvoiceButton />
        )}
      </div>
    </div>
  );
}

import React, { useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { AlertTriangle, CheckCircle2, Loader2, Mail, Plus, Printer, Receipt, User, X } from 'lucide-react';
import { GsIcon } from '@/components/ui/gs-icon';
import { getPaymentMethodLabel } from '@/lib/constants/payment-methods';
import { usePosApi } from '@biller/pos-core/react';
import type { PosTerminalPublicConfig } from '@biller/pos-core';
import { POS_METHODS } from '@/lib/constants/pos';
import { useInvoiceEmailConfigured } from '@/hooks/billing/useInvoiceEmail';

type LineStatus = { state: 'waiting' | 'approved' | 'declined' | 'error' | 'unknown' | 'manual'; message?: string };

const PAYMENT_METHODS = [
  'CASH',
  'DEBIT_CARD',
  'CREDIT_CARD',
  'TIGO_MONEY',
  'PERSONAL_PAY',
  'BANK_TRANSFER',
  'QR_PAYMENT',
  'CRYPTO',
  'CHEQUE',
  'OTHER',
].map((value) => ({ value, label: getPaymentMethodLabel(value) }));

// Common bills offered as quick "amount received" buttons for cash
const BILLS = [10000, 20000, 50000, 100000, 200000, 500000];

interface Payment {
  method: string;
  amount: number;
  voucherIdentifier?: string; // Identificador de comprobante para pagos no efectivos
}

interface PaymentMethodsDialogProps {
  open: boolean;
  setOpen: (open: boolean) => void;
  total: number;
  currentInvoiceNumber: string;
  formatParaguayanCurrency: (n: number) => string;
  onConfirm: (payments: Payment[], shouldPrint?: boolean) => void;
  cartIsEmpty?: boolean;
  checkoutClosed?: boolean;
  cashRegisterOpen?: boolean;
  customer?: {
    name?: string;
    ruc?: string;
    email?: string | null;
  };
}

export function PaymentMethodsDialog({
  open,
  setOpen,
  total,
  currentInvoiceNumber,
  formatParaguayanCurrency,
  onConfirm,
  cartIsEmpty,
  checkoutClosed,
  cashRegisterOpen,
  customer,
}: PaymentMethodsDialogProps) {
  const api = usePosApi();
  const [payments, setPayments] = useState<Payment[]>([
    { method: 'CASH', amount: total }
  ]);

  const emailConfigured = useInvoiceEmailConfigured();
  const willEmail = emailConfigured && !!customer?.email;

  // POS terminal config (no keys): which methods are charged automatically
  const [pos, setPos] = useState<PosTerminalPublicConfig | null>(null);
  const [statuses, setStatuses] = useState<Record<number, LineStatus>>({});
  const [charging, setCharging] = useState(false);

  React.useEffect(() => {
    // Reset payments when dialog opens
    if (open) {
      setPayments([{ method: 'CASH', amount: total }]);
      setStatuses({});
      setCharging(false);
      api.settings.posTerminal().then(setPos).catch(() => setPos(null));
    }
  }, [open, total]);

  const usesTerminal = (method: string) =>
    !!pos?.enabled && (POS_METHODS as readonly string[]).includes(method) && !!(pos.methods as Record<string, boolean>)[method];
  const setStatus = (idx: number, status?: LineStatus) =>
    setStatuses((prev) => {
      const next = { ...prev };
      if (status) next[idx] = status;
      else delete next[idx];
      return next;
    });

  const totalPaid = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const remaining = total - totalPaid;
  // Change is only given if totalPaid > total and at least one payment is cash
  const hasCash = payments.some(p => p.method === 'CASH');
  const change = hasCash && totalPaid > total ? totalPaid - total : 0;
  const isCashRegisterOpen = cashRegisterOpen ?? true;
  const canConfirm = totalPaid >= total && payments.every(p => p.amount && p.amount > 0);

  const addPayment = () =>
    setPayments([...payments, { method: 'CASH', amount: Math.max(remaining, 0) }]);
  const removePayment = (idx: number) => {
    setPayments(payments.filter((_, i) => i !== idx));
    setStatuses({}); // indexes shift: re-validate on the next confirm
  };
  // Helper to parse Paraguayan formatted numbers (e.g. 50.000)
  function parseParaguayanNumber(str: string): number {
    // Remove dots (thousand separators), replace comma with dot (decimal)
    return Number(str.replace(/\./g, '').replace(',', '.')) || 0;
  }
  // Update payment method or amount
  type PaymentField = 'method' | 'amount' | 'voucherIdentifier';
  const updatePayment = (idx: number, field: PaymentField, value: any) => {
    setPayments(payments.map((p, i) => i === idx ? { ...p, [field]: value } : p));
    // Changing the method/amount invalidates a previous terminal result for that line
    if (field === 'method' || field === 'amount') setStatus(idx);
  };

  const finalize = (finalPayments: Payment[], shouldPrint: boolean) => {
    onConfirm(finalPayments, shouldPrint);
    setPayments([{ method: 'CASH', amount: total }]); // Reset form
    setStatuses({});
    setOpen(false);
  };

  /**
   * Charges every terminal-enabled line (credit/debit/QR) on the POS one after another, stores the
   * approval code as the voucher, and only then confirms the sale. Stops at the first failure.
   */
  const handleConfirm = async (shouldPrint: boolean = false) => {
    if (charging) return;
    const working = [...payments];
    setCharging(true);
    for (let i = 0; i < working.length; i++) {
      const p = working[i];
      const status = statuses[i];
      if (!usesTerminal(p.method) || status?.state === 'approved' || status?.state === 'manual') continue;

      setStatus(i, { state: 'waiting' });
      const result = await api.settings
        .chargeWithTerminal({
          method: p.method,
          amount: p.amount,
          invoiceNumber: currentInvoiceNumber,
          slot: working.slice(0, i).filter((o) => o.method === p.method && o.amount === p.amount).length,
        })
        .catch(() => ({
          status: 'unknown' as const,
          authorizationCode: undefined,
          reference: undefined,
          message: 'Se perdió la conexión y no sabemos si se cobró.',
        }));
      if (result.status === 'approved') {
        working[i] = { ...p, voucherIdentifier: result.authorizationCode || result.reference || p.voucherIdentifier };
        setPayments([...working]);
        setStatus(i, { state: 'approved', message: result.authorizationCode });
      } else {
        setStatus(i, { state: result.status, message: result.message });
        setCharging(false);
        return;
      }
    }
    setCharging(false);
    finalize(working, shouldPrint);
  };

  // Quick amounts for the first cash line: exact + the 3 smallest bills that cover the total
  const quickAmounts = [total, ...BILLS.filter((b) => b > total).slice(0, 3)];
  const firstCashIdx = payments.findIndex((p) => p.method === 'CASH');

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!charging) setOpen(v); }}>
      <DialogTrigger asChild>
        <Button className="h-16 w-full bg-orange-500 text-2xl font-bold hover:bg-orange-600" disabled={!!cartIsEmpty || !!checkoutClosed || !isCashRegisterOpen}>
          <GsIcon className="mr-2 h-8 w-8" /> Cobrar
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-xl">Confirmar pago</DialogTitle>
          <DialogDescription className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="flex items-center gap-1">
              <Receipt className="h-4 w-4" />
              <span className="font-mono font-medium text-foreground">{currentInvoiceNumber}</span>
            </span>
            <span className="flex items-center gap-1">
              <User className="h-4 w-4" />
              <span className="font-medium text-foreground">{customer?.name || 'Sin cliente'}</span>
              <span>· RUC: {customer?.ruc || 'Sin RUC'}</span>
            </span>
          </DialogDescription>
        </DialogHeader>

        {willEmail && (
          <div
            role="note"
            className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200"
          >
            <Mail className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              <strong>Atención:</strong> la factura será enviada por correo a{' '}
              <span className="break-all font-medium">{customer?.email}</span>. Verifica que el correo sea correcto
              antes de confirmar.
            </p>
          </div>
        )}

        {/* Amount to collect */}
        <div className="rounded-lg bg-orange-50 px-4 py-3 text-center dark:bg-orange-500/10">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">Total a cobrar</p>
          <p className="text-4xl font-bold tabular-nums text-orange-500">{formatParaguayanCurrency(total)}</p>
        </div>

        {/* Payment lines */}
        <div className="space-y-3">
          {payments.map((p, idx) => (
            <div key={idx} className="rounded-lg border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Método de pago"
                  className="h-11 min-w-[10.625rem] flex-1 rounded-md border bg-background px-3 text-base"
                  value={p.method}
                  onChange={e => updatePayment(idx, 'method', e.target.value)}
                >
                  {PAYMENT_METHODS.map(m => (
                    <option key={m.value} value={m.value}>{m.label}</option>
                  ))}
                </select>
                <div className="relative w-full sm:w-52">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">Gs</span>
                  <Input
                    type="text"
                    inputMode="numeric"
                    value={formatParaguayanCurrency(Number.isNaN(p.amount) ? 0 : p.amount).replace(/^\D+/, '')}
                    onChange={e => {
                      const raw = e.target.value.replace(/[^\d.,]/g, '');
                      updatePayment(idx, 'amount', parseParaguayanNumber(raw));
                    }}
                    onBlur={e => {
                      updatePayment(idx, 'amount', parseParaguayanNumber(e.target.value));
                    }}
                    onFocus={e => e.target.select()}
                    className="h-11 pl-9 text-right text-lg font-semibold tabular-nums"
                    placeholder="Monto"
                    aria-label="Monto"
                  />
                </div>
                {payments.length > 1 && (
                  <Button variant="ghost" size="icon" className="h-11 w-11" onClick={() => removePayment(idx)} aria-label="Quitar método">
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>

              {/* Voucher / reference for non-cash methods */}
              {p.method !== 'CASH' && (
                <Input
                  type="text"
                  value={p.voucherIdentifier || ''}
                  onChange={e => updatePayment(idx, 'voucherIdentifier', e.target.value)}
                  className="mt-2 h-10"
                  placeholder="N° de comprobante / referencia"
                />
              )}

              {/* Terminal status for this line */}
              {usesTerminal(p.method) && !statuses[idx] && (
                <p className="mt-2 text-xs text-muted-foreground">
                  Se cobrará automáticamente en el terminal al confirmar.
                </p>
              )}
              {statuses[idx]?.state === 'waiting' && (
                <p className="mt-2 flex items-center gap-2 text-sm text-blue-600 dark:text-blue-400">
                  <Loader2 className="h-4 w-4 animate-spin" /> Esperando aprobación en el terminal…
                </p>
              )}
              {statuses[idx]?.state === 'approved' && (
                <p className="mt-2 flex items-center gap-2 text-sm text-green-600 dark:text-green-400">
                  <CheckCircle2 className="h-4 w-4" /> Aprobado{statuses[idx]?.message ? ` · código ${statuses[idx]?.message}` : ''}
                </p>
              )}
              {statuses[idx]?.state === 'manual' && (
                <p className="mt-2 text-sm text-muted-foreground">Registro manual: ingresa el comprobante arriba.</p>
              )}
              {['declined', 'error', 'unknown'].includes(statuses[idx]?.state ?? '') && (
                <div className="mt-2 rounded-md bg-red-50 p-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">
                  <p className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{statuses[idx]?.message || 'El terminal no pudo procesar el pago.'}</span>
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" className="h-8" disabled={charging} onClick={() => setStatus(idx)}>
                      {statuses[idx]?.state === 'unknown' ? 'Consultar de nuevo' : 'Reintentar'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8"
                      disabled={charging}
                      onClick={() => setStatus(idx, { state: 'manual' })}
                    >
                      Registrar manualmente
                    </Button>
                  </div>
                </div>
              )}

              {/* Quick "received" amounts for the first cash line */}
              {idx === firstCashIdx && p.method === 'CASH' && (
                <div className="flex flex-wrap gap-2">
                  {quickAmounts.map((amount, i) => (
                    <Button
                      key={amount}
                      type="button"
                      variant={p.amount === amount ? 'default' : 'outline'}
                      size="sm"
                      className="h-8"
                      onClick={() => updatePayment(idx, 'amount', amount)}
                    >
                      {i === 0 ? 'Exacto' : formatParaguayanCurrency(amount)}
                    </Button>
                  ))}
                </div>
              )}
            </div>
          ))}
          <Button variant="outline" size="sm" onClick={addPayment} className="gap-1">
            <Plus className="h-4 w-4" /> Agregar método
          </Button>
        </div>

        {/* Summary */}
        <div className="grid grid-cols-2 gap-3 rounded-lg border p-3 sm:grid-cols-3">
          <div>
            <p className="text-xs text-muted-foreground">Total ingresado</p>
            <p className="text-lg font-semibold tabular-nums">{formatParaguayanCurrency(totalPaid)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Total a pagar</p>
            <p className="text-lg font-semibold tabular-nums">{formatParaguayanCurrency(total)}</p>
          </div>
          <div className="col-span-2 sm:col-span-1">
            {remaining > 0 ? (
              <>
                <p className="text-xs text-red-600 dark:text-red-400">Falta</p>
                <p className="text-lg font-bold tabular-nums text-red-600 dark:text-red-400">{formatParaguayanCurrency(remaining)}</p>
              </>
            ) : (
              <>
                <p className="text-xs text-green-600 dark:text-green-400">Cambio</p>
                <p className="text-lg font-bold tabular-nums text-green-600 dark:text-green-400">
                  {formatParaguayanCurrency(change)}
                </p>
              </>
            )}
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={() => setOpen(false)} disabled={charging}>Cancelar</Button>
          <Button
            onClick={() => handleConfirm(false)}
            className="h-11 bg-orange-500 hover:bg-orange-600"
            disabled={!canConfirm || charging}
          >
            {charging ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Procesando…
              </>
            ) : (
              'Confirmar pago'
            )}
          </Button>
          <Button
            onClick={() => handleConfirm(true)}
            className="h-11 bg-blue-500 hover:bg-blue-600"
            disabled={!canConfirm || charging}
          >
            <Printer className="mr-2 h-4 w-4" />
            Confirmar e imprimir
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

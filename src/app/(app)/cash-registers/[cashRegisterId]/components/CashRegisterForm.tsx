"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Banknote,
  CalendarClock,
  Download,
  Hash,
  Landmark,
  Scale,
  Store,
  User,
  Wallet,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { toast } from "@/hooks/use-toast";
import { updateCashRegister } from "@/lib/actions/cashRegisterActions";
import { generateCashRegisterDetailPDF } from "@/lib/actions/pdf.actions";
import { formatParaguayanCurrency } from "@/lib/utils";
import { getPaymentMethodLabel } from "@/lib/constants/payment-methods";
import { getCashRegisterStatusLabel } from "@/lib/constants/status-labels";

type MoneyItem = { method: string; amount: any };

type CashRegister = {
  id: string;
  status: string;
  openedBy?: { name?: string };
  openedById?: string;
  openedAt?: string;
  closedAt?: string;
  checkout?: { id?: string; name?: string };
  checkoutName?: string;
  closedBy?: { name?: string } | string | null;
  initialCash: number;
  expectedMoney?: any;
  missingMoney?: any;
  openingNotes?: string;
  closingNotes?: string;
  expectedMoneyList?: MoneyItem[];
  missingMoneyList?: MoneyItem[];
};

type EditableFields = Record<string, boolean>;

interface CashRegisterFormProps {
  cashRegister: CashRegister;
  editableFields: EditableFields;
}

const STATUS_STYLES: Record<string, string> = {
  OPEN: "bg-green-100 text-green-700 dark:bg-green-500/20 dark:text-green-300",
  CLOSED: "bg-gray-100 text-gray-700 dark:bg-muted dark:text-gray-300",
  SUSPENDED: "bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300",
};

const dateTime = new Intl.DateTimeFormat("es-PY", { dateStyle: "medium", timeStyle: "short" });
const formatDate = (value?: string) => {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "—" : dateTime.format(d);
};
const money = (n: number) => formatParaguayanCurrency(n);
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

function Stat({
  icon: Icon,
  label,
  value,
  hint,
  tone = "default",
}: {
  icon: React.ElementType;
  label: string;
  value: string;
  hint?: string;
  tone?: "default" | "good" | "bad";
}) {
  const toneClass =
    tone === "good"
      ? "text-green-600 dark:text-green-400"
      : tone === "bad"
        ? "text-red-600 dark:text-red-400"
        : "";
  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Icon className="h-4 w-4" /> {label}
        </div>
        <p className={`mt-2 text-xl font-bold tabular-nums sm:text-2xl ${toneClass}`}>{value}</p>
        {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}

function Info({ icon: Icon, label, value, mono }: { icon: React.ElementType; label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-start gap-3">
      <div className="mt-0.5 rounded-md bg-muted p-2 text-muted-foreground">
        <Icon className="h-4 w-4" />
      </div>
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className={`break-words text-sm font-medium ${mono ? "font-mono text-xs" : ""}`}>{value || "—"}</p>
      </div>
    </div>
  );
}

export default function CashRegisterForm({ cashRegister, editableFields }: CashRegisterFormProps) {
  const [pdfLoading, setPdfLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState({
    openingNotes: cashRegister.openingNotes ?? "",
    closingNotes: cashRegister.closingNotes ?? "",
  });
  const [notes, setNotes] = useState(saved);

  const isClosed = cashRegister.status === "CLOSED";
  const status = {
    label: getCashRegisterStatusLabel(cashRegister.status),
    className: STATUS_STYLES[cashRegister.status] ?? "bg-muted",
  };
  const checkoutName = cashRegister.checkout?.name ?? cashRegister.checkoutName ?? "Caja";
  const closedByName =
    typeof cashRegister.closedBy === "string" ? cashRegister.closedBy : cashRegister.closedBy?.name ?? "";

  // Per payment method: expected vs. actual (expected - missing). Positive missing = faltante.
  const rows = useMemo(() => {
    const expected = new Map((cashRegister.expectedMoneyList ?? []).map((i) => [i.method, num(i.amount)]));
    const missing = new Map((cashRegister.missingMoneyList ?? []).map((i) => [i.method, num(i.amount)]));
    const methods = Array.from(new Set([...expected.keys(), ...missing.keys()]));
    return methods.map((method) => {
      const exp = expected.get(method) ?? 0;
      const miss = missing.get(method) ?? 0;
      return { method, expected: exp, actual: exp - miss, diff: miss };
    });
  }, [cashRegister.expectedMoneyList, cashRegister.missingMoneyList]);

  const totals = useMemo(
    () => ({
      expected: rows.reduce((s, r) => s + r.expected, 0),
      actual: rows.reduce((s, r) => s + r.actual, 0),
      diff: rows.reduce((s, r) => s + r.diff, 0),
    }),
    [rows]
  );

  const cashRow = rows.find((r) => r.method === "cash");
  const cashDiff = cashRow?.diff ?? 0;

  const dirty = notes.openingNotes !== saved.openingNotes || notes.closingNotes !== saved.closingNotes;
  const canEditNotes = !!(editableFields.openingNotes || editableFields.closingNotes);

  async function handleSaveNotes() {
    setSaving(true);
    try {
      const data: Record<string, string> = {};
      if (editableFields.openingNotes) data.openingNotes = notes.openingNotes;
      if (editableFields.closingNotes) data.closingNotes = notes.closingNotes;
      await updateCashRegister(cashRegister.id, data);
      setSaved(notes);
      toast({ title: "Guardado", description: "Las notas fueron actualizadas." });
    } catch (error) {
      console.error("Error saving notes:", error);
      toast({ title: "Error", description: "No se pudieron guardar las notas.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  }

  const handleDownloadPDF = async () => {
    setPdfLoading(true);
    try {
      const result = await generateCashRegisterDetailPDF(cashRegister.id);
      if (!result || !result.dataUrl) throw new Error("No se recibio el PDF");
      const link = document.createElement("a");
      link.href = result.dataUrl;
      link.download = result.fileName;
      link.rel = "noopener";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (error) {
      console.error("Error al generar el PDF de la caja:", error);
      toast({ title: "Error", description: "No se pudo generar el PDF de la caja.", variant: "destructive" });
    } finally {
      setPdfLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-4 sm:space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Link href="/cash-registers" aria-label="Volver al historial de cajas">
            <Button
              variant="outline"
              size="icon"
              className="border-orange-200 text-orange-600 hover:bg-orange-50 dark:border-orange-500/40 dark:text-orange-400 dark:hover:bg-orange-500/10"
            >
              <ArrowLeft className="h-5 w-5" />
            </Button>
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-bold text-orange-500 sm:text-2xl">{checkoutName}</h1>
            <p className="text-xs text-muted-foreground">Detalle de apertura y cierre de caja</p>
          </div>
          <Badge className={`${status.className} border-0`}>{status.label}</Badge>
        </div>
        <Button variant="outline" size="sm" onClick={handleDownloadPDF} disabled={pdfLoading}>
          <Download className="mr-2 h-4 w-4" />
          {pdfLoading ? "Generando PDF..." : "Descargar PDF"}
        </Button>
      </div>

      {/* Key figures (cash) */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon={Wallet} label="Efectivo inicial" value={money(num(cashRegister.initialCash))} />
        <Stat
          icon={Banknote}
          label="Efectivo esperado"
          value={money(cashRow?.expected ?? 0)}
          hint="Incluye el efectivo inicial"
        />
        <Stat
          icon={Landmark}
          label="Efectivo real al cierre"
          value={isClosed ? money(cashRow?.actual ?? 0) : "—"}
          tone={isClosed ? "good" : "default"}
        />
        <Stat
          icon={Scale}
          label="Diferencia en efectivo"
          value={!isClosed ? "—" : cashDiff === 0 ? "Sin diferencia" : money(Math.abs(cashDiff))}
          hint={!isClosed ? undefined : cashDiff > 0 ? "Faltante" : cashDiff < 0 ? "Sobrante" : undefined}
          tone={!isClosed || cashDiff === 0 ? "default" : "bad"}
        />
      </div>

      {/* General info */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Información general</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Info icon={Store} label="Caja" value={checkoutName} />
          <Info icon={User} label="Abierta por" value={cashRegister.openedBy?.name || cashRegister.openedById || ""} />
          <Info icon={CalendarClock} label="Apertura" value={formatDate(cashRegister.openedAt)} />
          <Info icon={User} label="Cerrada por" value={closedByName} />
          <Info icon={CalendarClock} label="Cierre" value={formatDate(cashRegister.closedAt)} />
          <Info icon={Hash} label="ID" value={cashRegister.id} mono />
        </CardContent>
      </Card>

      {/* Breakdown by payment method */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Desglose por método de pago</CardTitle>
        </CardHeader>
        <CardContent className="p-0 sm:px-6 sm:pb-6">
          {rows.length === 0 ? (
            <p className="px-6 pb-6 text-sm text-muted-foreground sm:px-0 sm:pb-0">
              No hay movimientos registrados para esta caja.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Método</TableHead>
                  <TableHead className="text-right">Esperado</TableHead>
                  <TableHead className="text-right">Real</TableHead>
                  <TableHead className="text-right">Diferencia</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.method}>
                    <TableCell className="font-medium">{getPaymentMethodLabel(r.method)}</TableCell>
                    <TableCell className="text-right tabular-nums">{money(r.expected)}</TableCell>
                    <TableCell className="text-right tabular-nums">{isClosed ? money(r.actual) : "—"}</TableCell>
                    <TableCell
                      className={`text-right tabular-nums ${
                        isClosed && r.diff !== 0 ? "font-semibold text-red-600 dark:text-red-400" : "text-muted-foreground"
                      }`}
                    >
                      {isClosed ? (r.diff === 0 ? "—" : `${r.diff > 0 ? "−" : "+"}${money(Math.abs(r.diff))}`) : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell className="font-semibold">Total</TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">{money(totals.expected)}</TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">
                    {isClosed ? money(totals.actual) : "—"}
                  </TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">
                    {isClosed && totals.diff !== 0 ? `${totals.diff > 0 ? "−" : "+"}${money(Math.abs(totals.diff))}` : "—"}
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Notes */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Notas</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="openingNotes">Notas de apertura</Label>
              <Textarea
                id="openingNotes"
                rows={4}
                placeholder={editableFields.openingNotes ? "Escribe una nota de apertura..." : "Sin notas de apertura"}
                value={notes.openingNotes}
                disabled={!editableFields.openingNotes}
                onChange={(e) => setNotes((n) => ({ ...n, openingNotes: e.target.value }))}
                className="resize-y"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="closingNotes">Notas de cierre</Label>
              <Textarea
                id="closingNotes"
                rows={4}
                placeholder={editableFields.closingNotes ? "Escribe una nota de cierre..." : "Sin notas de cierre"}
                value={notes.closingNotes}
                disabled={!editableFields.closingNotes}
                onChange={(e) => setNotes((n) => ({ ...n, closingNotes: e.target.value }))}
                className="resize-y"
              />
            </div>
          </div>
          {canEditNotes && (
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setNotes(saved)} disabled={!dirty || saving}>
                Descartar
              </Button>
              <Button
                onClick={handleSaveNotes}
                disabled={!dirty || saving}
                className="bg-orange-500 text-white hover:bg-orange-600"
              >
                {saving ? "Guardando..." : "Guardar notas"}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

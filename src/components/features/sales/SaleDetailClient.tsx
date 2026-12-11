"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowLeft, Download, StickyNote, User } from "lucide-react";
import { getSaleBySaleNumber } from "@/lib/actions/saleActions";
import { generateInvoiceDetailPDF } from "@/lib/actions/pdf.actions";
import { SaleNavigation } from "@/components/features/sales/SaleNavigation";
import { SaleInvoiceItems } from "@/components/features/sales/SaleInvoiceItems";
import { SaleEditModal } from "@/components/features/sales/SaleEditModal";
import { SaleReviewFilters } from "@/components/features/sales/SaleReviewFilters";
import { SelectedCustomer } from "@/components/features/billing/ui/CustomerInfo";
import { buildHistoryLink, type SaleReviewFilters as SaleReviewFiltersValue } from "@/lib/utils/sale-navigation";
import { SaleDetailWrapper } from "@/components/auth/sale-detail-wrapper";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { getSaleStatusLabel } from "@/lib/constants/status-labels";
import { formatLongDateTime } from "@/lib/utils/date-format";
import { friendlyActionError } from "@/lib/utils/action-error";

interface Sale {
  id: string;
  saleNumber: string;
  createdAt: Date;
  subtotal: number;
  tax: number;
  discount?: number | null;
  total: number;
  status: string;
  notes?: string | null;
  user?: { name: string } | null;
  customer?: { name: string; ruc: string | null; phone?: string | null } | null;
  saleItems: any[];
}

interface SaleDetailClientProps {
  initialSale: Sale;
  saleNumber: string;
  beforeLink?: string;
  nextLink?: string | null;
  previousSaleNumber?: string | null;
  nextSaleNumber?: string | null;
  filters: SaleReviewFiltersValue;
  cashiers: { id: string; name: string; lastname: string | null }[];
  currentUserId: string | null;
}

const STATUS_VARIANT: Record<string, "default" | "secondary" | "destructive" | "outline"> = {
  COMPLETED: "default",
  PENDING: "secondary",
  CANCELLED: "destructive",
  REFUNDED: "outline",
};

const currency = new Intl.NumberFormat("es-PY", {
  style: "currency",
  currency: "PYG",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});
const money = (n: number) => currency.format(Math.round(n));

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="truncate text-base font-medium tabular-nums">{value}</p>
    </div>
  );
}

export function SaleDetailClient({
  initialSale,
  saleNumber,
  beforeLink,
  nextLink,
  previousSaleNumber,
  nextSaleNumber,
  filters,
  cashiers,
  currentUserId,
}: SaleDetailClientProps) {
  const router = useRouter();
  const [sale, setSale] = useState<Sale>(initialSale);
  const [isLoading, setIsLoading] = useState(false);
  const [pdfLoading, setPdfLoading] = useState(false);

  const handleUpdate = async () => {
    setIsLoading(true);
    try {
      const updatedSale = await getSaleBySaleNumber(saleNumber);
      if (updatedSale) {
        setSale(updatedSale as unknown as Sale);
      }
      router.refresh();
    } catch (error) {
      console.error("Error refreshing sale data:", error);
      toast({
        variant: "destructive",
        title: "No se pudo actualizar la factura",
        description: friendlyActionError(error),
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleDownloadPDF = async () => {
    setPdfLoading(true);
    try {
      const result = await generateInvoiceDetailPDF(sale.saleNumber);
      if (!result || !result.dataUrl) {
        throw new Error("No se recibio el PDF");
      }

      const { dataUrl, fileName } = result;
      const link = document.createElement("a");
      link.href = dataUrl;
      link.download = fileName;
      link.rel = "noopener";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (error) {
      console.error("Error al generar el PDF de la factura:", error);
      toast({
        variant: "destructive",
        title: "No se pudo generar el PDF",
        description: friendlyActionError(error, "Ocurrió un error al generar el PDF de la factura."),
      });
    } finally {
      setPdfLoading(false);
    }
  };

  // ---- Figures (same breakdown as the billing screen) ----
  const items = sale.saleItems ?? [];
  const lineTotal = (i: any) => Number(i.total ?? (i.unitPrice ?? 0) * (i.quantity ?? 0));
  const iva5 = items.filter((i) => i.product?.iva === 5).reduce((s, i) => s + lineTotal(i) / 21, 0);
  const iva10 = items.filter((i) => i.product?.iva !== 5).reduce((s, i) => s + lineTotal(i) / 11, 0);
  const itemSavings = items.reduce(
    (s, i) => s + (i.listPrice != null ? Math.max(i.listPrice - (i.unitPrice ?? 0), 0) * (i.quantity ?? 0) : 0),
    0
  );
  const discount = Number(sale.discount ?? 0) || itemSavings;
  const subtotal = sale.total + discount; // at list prices: Subtotal - Descuento = Total

  if (isLoading) {
    return (
      <SaleDetailWrapper>
        <div className="flex h-64 items-center justify-center">
          <div className="text-center">
            <div className="mx-auto mb-4 h-8 w-8 animate-spin rounded-full border-b-2 border-orange-500" />
            <p className="text-muted-foreground">Actualizando datos de la factura...</p>
          </div>
        </div>
      </SaleDetailWrapper>
    );
  }

  return (
    <SaleDetailWrapper>
      {/* Fills the whole content area (width and height) */}
      <div className="absolute inset-0 flex flex-col gap-3 overflow-auto p-3 md:p-6">
        {/* Title bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <Button asChild variant="ghost" size="icon" className="h-9 w-9 shrink-0" aria-label="Volver al historial">
              <Link href={buildHistoryLink(filters, currentUserId)} title="Volver al historial">
                <ArrowLeft className="h-5 w-5" />
              </Link>
            </Button>
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">Factura</p>
              <h1 className="font-mono text-xl font-semibold leading-tight sm:text-2xl">{sale.saleNumber}</h1>
            </div>
            <Badge variant={STATUS_VARIANT[sale.status] ?? "secondary"} className="text-sm">
              {getSaleStatusLabel(sale.status)}
            </Badge>
            <span className="text-sm text-muted-foreground">{formatLongDateTime(sale.createdAt)}</span>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" className="h-9" onClick={handleDownloadPDF} disabled={pdfLoading}>
              <Download className="mr-2 h-4 w-4" />
              {pdfLoading ? "Generando PDF..." : "Descargar PDF"}
            </Button>
            <SaleEditModal
              saleId={sale.id}
              saleNumber={sale.saleNumber}
              currentStatus={sale.status}
              currentNotes={sale.notes}
              onUpdate={handleUpdate}
            />
          </div>
        </div>

        {/* Navigation + review filters, one line */}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <SaleNavigation
            beforeLink={beforeLink}
            nextLink={nextLink}
            previousSaleNumber={previousSaleNumber}
            nextSaleNumber={nextSaleNumber}
          />
          <SaleReviewFilters
            saleNumber={sale.saleNumber}
            filters={filters}
            cashiers={cashiers}
            currentUserId={currentUserId}
          />
        </div>

        {/* Body: items (left, scrolls) | invoice data and totals (right) */}
        <div className="grid min-h-[320px] flex-1 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1fr)_380px]">
          <section className="flex min-h-[280px] min-w-0 flex-col overflow-hidden rounded-lg border">
            <SaleInvoiceItems items={items} />
          </section>

          <aside className="flex min-h-0 flex-col gap-4 overflow-auto rounded-lg border p-4">
            {sale.customer ? (
              <SelectedCustomer name={sale.customer.name} ruc={sale.customer.ruc} phone={sale.customer.phone} />
            ) : (
              <div className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">Sin cliente</div>
            )}

            <div className="space-y-1.5 text-sm">
              <p className="flex items-center gap-2 text-muted-foreground">
                <User className="h-4 w-4" /> Cajero:
                <span className="font-medium text-foreground">{sale.user?.name ?? "—"}</span>
              </p>
              {sale.notes && (
                <p className="flex items-start gap-2 text-muted-foreground">
                  <StickyNote className="mt-0.5 h-4 w-4 shrink-0" />
                  <span className="whitespace-pre-wrap text-foreground">{sale.notes}</span>
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-x-4 gap-y-3 border-t pt-4">
              <Figure label="Subtotal" value={money(subtotal)} />
              <Figure label="Descuento" value={discount ? money(discount) : "Gs 0"} />
              <Figure label="IVA 5%" value={money(iva5)} />
              <Figure label="IVA 10%" value={money(iva10)} />
            </div>

            <div className="mt-auto border-t pt-4">
              <div className="flex items-baseline justify-between">
                <span className="text-sm text-muted-foreground">Total</span>
                <span className="text-3xl font-bold tabular-nums text-orange-500">{money(sale.total)}</span>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </SaleDetailWrapper>
  );
}

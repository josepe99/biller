"use client";

import { SALE_STATUS_LABELS } from "@/lib/constants/status-labels";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type {
  InvoiceCashierOption,
  InvoiceListItem,
  InvoiceStatus,
} from "@/lib/types/invoices";
import {
  getInvoiceCashiersAction,
  getInvoicesAction,
} from "@/lib/actions/saleActions";
import {
  ChevronLeft,
  Filter,
  Loader2,
  RefreshCcw,
  Search,
  Lock,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useCallback, useEffect, useMemo, useState } from "react";
import { INVOICE_STATUS_OPTIONS } from "@/lib/types/invoices";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { TablePagination } from "@/components/ui/table-pagination";
import { DEFAULT_PAGE_SIZE } from "@/lib/utils/pagination";
import { generateInvoiceListPDF } from "@/lib/actions/pdf.actions";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRouter } from "next/navigation";
import Link from "next/link";

interface InvoiceManagementProps {
  standalone?: boolean;
}


const STATUS_LABELS = SALE_STATUS_LABELS as Record<InvoiceStatus, string>;

const STATUS_BADGE_VARIANT: Record<
  InvoiceStatus,
  "default" | "secondary" | "destructive" | "outline"
> = {
  COMPLETED: "default",
  PENDING: "secondary",
  CANCELLED: "destructive",
  REFUNDED: "outline",
};

const initialFilters = {
  cashierId: null as string | null,
  statuses: [] as InvoiceStatus[],
  dateFrom: null as string | null,
  dateTo: null as string | null,
  minTotal: null as number | null,
  maxTotal: null as number | null,
  search: "",
};

type FiltersState = typeof initialFilters;

function formatCurrency(value: number) {
  return value.toLocaleString("es-PY", {
    style: "currency",
    currency: "PYG",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
}

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "-";
  }
  return date.toLocaleString("es-PY", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function InvoiceManagement({
  standalone,
}: InvoiceManagementProps) {
  const [pdfLoading, setPdfLoading] = useState(false);
  const { permissions, isAuthenticated, isLoading } = useAuth();
  const router = useRouter();
  const canRead = permissions.includes("sales:manage");

  // Redirect if not authenticated
  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.push("/login");
    }
  }, [isLoading, isAuthenticated, router]);

  const [filters, setFilters] = useState<FiltersState>(initialFilters);
  const [cashiers, setCashiers] = useState<InvoiceCashierOption[]>([]);
  const [invoices, setInvoices] = useState<InvoiceListItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const pageRange = useMemo(() => {
    if (totalCount === 0) {
      return { from: 0, to: 0 };
    }
    const from = (page - 1) * pageSize + 1;
    const to = Math.min(page * pageSize, totalCount);
    return { from, to };
  }, [page, pageSize, totalCount]);

  const resetFilters = useCallback(() => {
    setFilters(initialFilters);
    setPage(1);
  }, []);

  const toggleStatus = useCallback((status: InvoiceStatus) => {
    setFilters((prev) => {
      const exists = prev.statuses.includes(status);
      const nextStatuses = exists
        ? prev.statuses.filter((item) => item !== status)
        : [...prev.statuses, status];
      return { ...prev, statuses: nextStatuses };
    });
    setPage(1);
  }, []);

  const updateFilter = useCallback(
    <K extends keyof FiltersState>(key: K, value: FiltersState[K]) => {
      setFilters((prev) => ({
        ...prev,
        [key]: value,
      }));
      setPage(1);
    },
    []
  );

  useEffect(() => {
    if (!canRead) {
      return;
    }

    let active = true;
    getInvoiceCashiersAction()
      .then((data) => {
        if (active) {
          setCashiers(data);
        }
      })
      .catch(() => {
        if (active) {
          setCashiers([]);
        }
      });

    return () => {
      active = false;
    };
  }, [canRead]);

  useEffect(() => {
    if (!canRead) {
      setLoading(false);
      setInvoices([]);
      return;
    }

    let active = true;
    setLoading(true);
    setError(null);

    const query = {
      cashierId: filters.cashierId || undefined,
      statuses: filters.statuses.length > 0 ? filters.statuses : undefined,
      dateFrom: filters.dateFrom || undefined,
      dateTo: filters.dateTo || undefined,
      minTotal: filters.minTotal ?? undefined,
      maxTotal: filters.maxTotal ?? undefined,
      search:
        filters.search && filters.search.trim().length > 0
          ? filters.search.trim()
          : undefined,
      limit: pageSize,
      offset: (page - 1) * pageSize,
    };

    getInvoicesAction(query)
      .then((response) => {
        if (!active) {
          return;
        }
        setInvoices(response.invoices);
        setTotalCount(response.totalCount);
      })
      .catch(() => {
        if (active) {
          setError("Error al cargar las facturas. Intenta de nuevo.");
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [canRead, filters, page, pageSize]);

  const handleRefresh = () => {
    setPage(1);
    setFilters((prev) => ({ ...prev }));
  };

  const renderContent = () => {
    if (error) {
      return <p className="text-sm text-red-500">{error}</p>;
    }

    if (!loading && invoices.length === 0) {
      return (
        <p className="text-sm text-muted-foreground">
          No hay facturas para los filtros seleccionados.
        </p>
      );
    }

    return (
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Factura</TableHead>
              <TableHead>Cajero</TableHead>
              <TableHead>Cliente</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead>Fecha</TableHead>
              <TableHead>Caja</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading
              ? Array.from({ length: 5 }).map((_, index) => (
                  <TableRow key={`loading-${index}`}>
                    <TableCell colSpan={7} className="py-6">
                      <div className="flex items-center justify-center text-muted-foreground text-sm">
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />{" "}
                        Cargando facturas...
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              : invoices.map((invoice) => (
                  <TableRow
                    key={invoice.id}
                    role="button"
                    tabIndex={0}
                    onClick={() =>
                      router.push(`/history/${encodeURIComponent(invoice.saleNumber)}`)
                    }
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        router.push(
                          `/history/${encodeURIComponent(invoice.saleNumber)}`
                        );
                      }
                    }}
                    className="hover:bg-muted cursor-pointer"
                  >
                    <TableCell className="font-medium">
                      {invoice.saleNumber}
                    </TableCell>
                    <TableCell>
                      {invoice.cashier.name}
                      {invoice.cashier.lastname
                        ? ` ${invoice.cashier.lastname}`
                        : ""}
                    </TableCell>
                    <TableCell>
                      {invoice.customer?.name || "-"}
                      {invoice.customer?.ruc ? (
                        <span className="block text-xs text-muted-foreground">
                          RUC: {invoice.customer.ruc}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <Badge variant={STATUS_BADGE_VARIANT[invoice.status]}>
                        {STATUS_LABELS[invoice.status]}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right font-semibold">
                      {formatCurrency(invoice.total)}
                    </TableCell>
                    <TableCell>{formatDate(invoice.createdAt)}</TableCell>
                    <TableCell>{invoice.checkout?.name || "-"}</TableCell>
                  </TableRow>
                ))}
          </TableBody>
        </Table>
      </div>
    );
  };

  // Show loading state while checking authentication
  if (isLoading) {
    return (
      <Card className="h-full flex flex-col">
        <CardContent className="flex items-center justify-center p-8">
          <div className="text-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-orange-500 mx-auto mb-4"></div>
            <p className="text-muted-foreground">Verificando permisos...</p>
          </div>
        </CardContent>
      </Card>
    );
  }

  // Show permission denied if user doesn't have read access
  if (!isAuthenticated || !canRead) {
    return (
      <Card className="h-full flex flex-col">
        <CardHeader className="flex flex-col gap-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              {standalone ? (
                <Link href="/admin">
                  <Button variant="ghost" size="sm">
                    <ChevronLeft className="mr-1 h-4 w-4" /> Volver
                  </Button>
                </Link>
              ) : null}
              <CardTitle>Facturas</CardTitle>
            </div>
          </div>
        </CardHeader>
        <CardContent className="flex items-center justify-center p-8">
          <div className="text-center">
            <Lock className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
            <h3 className="text-lg font-semibold mb-2">Acceso denegado</h3>
            <p className="text-muted-foreground">
              No tienes permisos para ver las facturas. Necesitas el permiso
              'sales:read' o 'sales:manage'.
            </p>
          </div>
        </CardContent>
      </Card>
    );
  }

  const advancedActiveCount = [
    filters.dateFrom,
    filters.dateTo,
    filters.minTotal,
    filters.maxTotal,
  ].filter((v) => v !== null && v !== "").length;
  const hasActiveFilters =
    advancedActiveCount > 0 ||
    filters.statuses.length > 0 ||
    !!filters.cashierId ||
    filters.search.trim().length > 0;

  // Handler para descargar PDF con los datos actuales
  const handleDownloadPDF = async () => {
    setPdfLoading(true);
    try {
      const result = await generateInvoiceListPDF({
        filters,
        invoices,
        totalCount,
        page,
        pageRange,
      });

      if (!result || !result.dataUrl) {
        throw new Error("No se recibio el PDF");
      }

      const link = document.createElement("a");
      link.href = result.dataUrl;
      link.download = result.fileName;
      link.rel = "noopener";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      console.error("Error al generar el PDF", err);
      alert("Error al generar el PDF");
    }
    setPdfLoading(false);
  };

  return (
    <Card className="h-full flex flex-col">
      <CardHeader className="flex flex-col gap-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            {standalone ? (
              <Link href="/admin">
                <Button variant="ghost" size="sm">
                  <ChevronLeft className="mr-1 h-4 w-4" /> Volver
                </Button>
              </Link>
            ) : null}
            <CardTitle>Facturas</CardTitle>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleRefresh}
              disabled={loading}
            >
              <RefreshCcw className="mr-2 h-4 w-4" />
              Actualizar
            </Button>
            <Button
              variant="default"
              size="sm"
              onClick={handleDownloadPDF}
              disabled={pdfLoading || loading || invoices.length === 0}
            >
              {pdfLoading ? "Generando PDF..." : "Descargar PDF"}
            </Button>
          </div>
        </div>
        {/* Minimal filters (always visible) */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[12.5rem] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="search"
              aria-label="Buscar factura, cliente o RUC"
              placeholder="Buscar factura, cliente o RUC"
              value={filters.search}
              onChange={(event) => updateFilter("search", event.target.value)}
              className="h-9 pl-8"
            />
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="h-9 justify-between gap-2" aria-label="Filtrar por estado">
                <Filter className="h-4 w-4" />
                {filters.statuses.length > 0
                  ? `Estado (${filters.statuses.length})`
                  : "Estado: Todos"}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56">
              {INVOICE_STATUS_OPTIONS.map((status) => (
                <DropdownMenuCheckboxItem
                  key={status}
                  checked={filters.statuses.includes(status)}
                  onCheckedChange={() => toggleStatus(status)}
                >
                  {STATUS_LABELS[status]}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <Select
            value={filters.cashierId ?? "all"}
            onValueChange={(value) =>
              updateFilter("cashierId", value === "all" ? null : value)
            }
          >
            <SelectTrigger className="h-9 w-[10.625rem]" aria-label="Filtrar por cajero">
              <SelectValue placeholder="Cajero: Todos" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Cajero: Todos</SelectItem>
              {cashiers.map((cashier) => (
                <SelectItem key={cashier.id} value={cashier.id}>
                  {cashier.name}
                  {cashier.lastname ? ` ${cashier.lastname}` : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Button
            variant={showAdvanced ? "secondary" : "outline"}
            size="sm"
            className="h-9 gap-2"
            onClick={() => setShowAdvanced((v) => !v)}
            aria-expanded={showAdvanced}
            aria-controls="advanced-filters"
          >
            <SlidersHorizontal className="h-4 w-4" />
            Más filtros
            {advancedActiveCount > 0 && (
              <Badge className="h-5 min-w-5 justify-center rounded-full px-1.5 text-xs">
                {advancedActiveCount}
              </Badge>
            )}
          </Button>

          {hasActiveFilters && (
            <Button
              variant="ghost"
              size="sm"
              className="h-9 gap-1 text-muted-foreground"
              onClick={resetFilters}
              disabled={loading}
            >
              <X className="h-4 w-4" /> Limpiar
            </Button>
          )}
        </div>

        {/* Extra filters (collapsed by default) */}
        {showAdvanced && (
          <div
            id="advanced-filters"
            className="grid grid-cols-1 gap-3 rounded-lg border bg-muted/30 p-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            <div className="space-y-1">
              <Label htmlFor="date-from" className="text-xs text-muted-foreground">Fecha desde</Label>
              <Input
                id="date-from"
                type="date"
                className="h-9"
                value={filters.dateFrom ?? ""}
                onChange={(event) =>
                  updateFilter("dateFrom", event.target.value || null)
                }
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="date-to" className="text-xs text-muted-foreground">Fecha hasta</Label>
              <Input
                id="date-to"
                type="date"
                className="h-9"
                value={filters.dateTo ?? ""}
                onChange={(event) =>
                  updateFilter("dateTo", event.target.value || null)
                }
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="min-total" className="text-xs text-muted-foreground">Monto mínimo (Gs)</Label>
              <Input
                id="min-total"
                type="number"
                min={0}
                className="h-9"
                value={filters.minTotal ?? ""}
                onChange={(event) => {
                  const value = event.target.value;
                  updateFilter("minTotal", value === "" ? null : Number(value));
                }}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="max-total" className="text-xs text-muted-foreground">Monto máximo (Gs)</Label>
              <Input
                id="max-total"
                type="number"
                min={0}
                className="h-9"
                value={filters.maxTotal ?? ""}
                onChange={(event) => {
                  const value = event.target.value;
                  updateFilter("maxTotal", value === "" ? null : Number(value));
                }}
              />
            </div>
          </div>
        )}
        <TablePagination
          page={page}
          pageSize={pageSize}
          totalCount={totalCount}
          disabled={loading}
          noun="factura"
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      </CardHeader>
      <CardContent className="flex-1 overflow-auto">
        {renderContent()}
      </CardContent>
    </Card>
  );
}




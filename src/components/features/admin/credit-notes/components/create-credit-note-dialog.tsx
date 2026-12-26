"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
  createCreditNoteAction,
  getCreditNoteByIdAction,
  getReturnedQuantitiesAction,
  getSuggestedCreditNoteNumberAction,
} from "@/lib/actions/creditNoteActions";
import { getSaleBySaleNumber, searchSalesAction } from "@/lib/actions/saleActions";
import { Loader2, Search } from "lucide-react";
import { formatCurrency, type CreditNoteRecord } from "./credit-note-utils";

type SaleRecord = Awaited<ReturnType<typeof getSaleBySaleNumber>>;

type SaleSearchRecord = Awaited<ReturnType<typeof searchSalesAction>> extends Array<infer S>
  ? S
  : never;

interface CreditNoteFormItem {
  saleItemId: string;
  productId: string;
  productName: string;
  maxQuantity: number;
  quantity: number;
  unitPrice: number;
  reason?: string;
}

interface CreateCreditNoteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  issuedById: string | null;
  onCreated: (creditNote: CreditNoteRecord) => void;
  canCreate: boolean;
}

export function CreateCreditNoteDialog({
  open,
  onOpenChange,
  issuedById,
  onCreated,
  canCreate,
}: CreateCreditNoteDialogProps) {
  const [saleNumber, setSaleNumber] = useState("");
  const [sale, setSale] = useState<SaleRecord | null>(null);
  const [items, setItems] = useState<CreditNoteFormItem[]>([]);
  const [creditNoteNumber, setCreditNoteNumber] = useState("");
  const [reason, setReason] = useState("");
  const [loadingSale, setLoadingSale] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSearchingSale, setIsSearchingSale] = useState(false);
  const [searchResults, setSearchResults] = useState<SaleSearchRecord[] | null>(null);

  useEffect(() => {
    if (!open) {
      setSaleNumber("");
      setSale(null);
      setItems([]);
      setCreditNoteNumber("");
      setReason("");
      setError(null);
      setIsSubmitting(false);
      setSearchResults(null);
    }
  }, [open]);

  const selectedItems = useMemo(
    () => items.filter((item) => item.quantity > 0),
    [items]
  );

  const total = useMemo(
    () => selectedItems.reduce((acc, item) => acc + item.quantity * item.unitPrice, 0),
    [selectedItems]
  );

  const handleLoadSale = useCallback(
    async (saleNumberToLoad: string) => {
      if (!saleNumberToLoad) {
        setError("Debes ingresar un número de factura o venta.");
        return;
      }
      setLoadingSale(true);
      setError(null);
      try {
        const fetchedSale = await getSaleBySaleNumber(saleNumberToLoad.trim());
        if (!fetchedSale) {
          setSale(null);
          setItems([]);
          setCreditNoteNumber("");
          setError("No se encontró una venta con ese número.");
          return;
        }
        const returned = await getReturnedQuantitiesAction(fetchedSale.id);
        const left = (saleItem: { id: string; quantity: number }) => Math.max(saleItem.quantity - (returned[saleItem.id] ?? 0), 0);
        setSale(fetchedSale);
        setItems(
          (fetchedSale.saleItems ?? []).map((saleItem) => ({
            saleItemId: saleItem.id,
            productId: saleItem.productId,
            productName: saleItem.product?.name ?? "Producto",
            maxQuantity: left(saleItem),
            quantity: left(saleItem),
            unitPrice: saleItem.unitPrice,
            reason: "",
          }))
        );
        const suggested = await getSuggestedCreditNoteNumberAction(fetchedSale.id);
        setCreditNoteNumber(suggested);
      } catch (err) {
        console.error(err);
        setSale(null);
        setItems([]);
        setCreditNoteNumber("");
        setError("No se pudo cargar la venta seleccionada.");
      } finally {
        setLoadingSale(false);
      }
    },
    []
  );

  const handleSearchSales = useCallback(
    async () => {
      if (!saleNumber.trim()) {
        setSearchResults(null);
        return;
      }
      setIsSearchingSale(true);
      try {
        const results = await searchSalesAction(saleNumber.trim(), 10);
        setSearchResults(results ?? []);
      } catch (err) {
        console.error(err);
        setSearchResults([]);
        setError("Ocurrió un error al buscar ventas.");
      } finally {
        setIsSearchingSale(false);
      }
    },
    [saleNumber]
  );

  const updateItemQuantity = (saleItemId: string, value: number) => {
    setItems((prev) =>
      prev.map((item) =>
        item.saleItemId === saleItemId
          ? {
              ...item,
              quantity: Math.min(Math.max(value, 0), item.maxQuantity),
            }
          : item
      )
    );
  };

  const updateItemReason = (saleItemId: string, value: string) => {
    setItems((prev) =>
      prev.map((item) =>
        item.saleItemId === saleItemId
          ? {
              ...item,
              reason: value,
            }
          : item
      )
    );
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    if (!issuedById) {
      setError("No se pudo identificar al usuario emisor.");
      return;
    }

    if (!sale) {
      setError("Debes seleccionar una venta válida antes de crear la nota de crédito.");
      return;
    }

    if (!selectedItems.length) {
      setError("Selecciona al menos un ítem para crear la nota de crédito.");
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await createCreditNoteAction({
        saleId: sale.id,
        issuedById,
        creditNoteNumber: creditNoteNumber || undefined,
        reason: reason || undefined,
        items: selectedItems.map((item) => ({
          saleItemId: item.saleItemId,
          productId: item.productId,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          total: item.unitPrice * item.quantity,
          reason: item.reason || undefined,
        })),
      });

      if (!created) {
        setError("No se pudo crear la nota de crédito.");
        toast({
          variant: "destructive",
          title: "No se pudo crear la nota de crédito",
          description: `Factura ${sale.saleNumber}: el servidor no devolvió la nota.`,
        });
        return;
      }

      if ("error" in created) {
        setError(created.error);
        toast({ variant: "destructive", title: "No se pudo crear la nota de crédito", description: created.error });
        return;
      }

      const createdRecord = await getCreditNoteByIdAction(created.id);
      if (createdRecord) {
        onCreated(createdRecord as CreditNoteRecord);
      }
      toast({
        title: "Nota de crédito creada",
        description: `Nota ${created.creditNoteNumber ?? creditNoteNumber} · Factura ${sale.saleNumber}`,
      });
      onOpenChange(false);
    } catch (err) {
      console.error(err);
      const message = err instanceof Error ? err.message : "Error al crear la nota de crédito.";
      setError(message);
      toast({ variant: "destructive", title: "No se pudo crear la nota de crédito", description: message });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>Nueva Nota de Crédito</DialogTitle>
          <DialogDescription>
            Selecciona una venta y los ítems a acreditar para generar la nota.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="saleNumber">Venta / Factura</Label>
              <div className="flex gap-2">
                <Input
                  id="saleNumber"
                  value={saleNumber}
                  onChange={(event) => setSaleNumber(event.target.value)}
                  placeholder="Ingresa el número de factura"
                  disabled={loadingSale || isSubmitting}
                />
                <Button
                  type="button"
                  variant="secondary"
                  disabled={loadingSale || isSubmitting}
                  onClick={() => handleLoadSale(saleNumber)}
                >
                  {loadingSale ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                </Button>
              </div>
              <Button
                type="button"
                variant="ghost"
                className="justify-start"
                disabled={loadingSale || isSubmitting || isSearchingSale}
                onClick={handleSearchSales}
              >
                {isSearchingSale ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Search className="mr-2 h-4 w-4" />}Buscar ventas
              </Button>
              {searchResults && searchResults.length > 0 && (
                <div className="rounded border bg-muted/30 p-2 space-y-1">
                  <p className="text-xs text-muted-foreground">Resultados:</p>
                  {searchResults.map((result) => (
                    <Button
                      key={result.id}
                      type="button"
                      variant="link"
                      className="h-auto px-0 text-left"
                      onClick={() => {
                        setSaleNumber(result.saleNumber ?? "");
                        handleLoadSale(result.saleNumber ?? "");
                      }}
                    >
                      {(result.saleNumber ?? "-") + " - " + (result.customer?.name ?? "Sin cliente")}
                    </Button>
                  ))}
                </div>
              )}
            </div>

            <Separator />

            <div className="grid gap-2 md:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor="creditNoteNumber">Número de nota de crédito</Label>
                <Input
                  id="creditNoteNumber"
                  value={creditNoteNumber}
                  onChange={(event) => setCreditNoteNumber(event.target.value)}
                  placeholder="Se generará automáticamente si se deja en blanco"
                  disabled={isSubmitting}
                />
              </div>
              <div className="grid gap-2">
                <Label>Total a acreditar</Label>
                <Input value={formatCurrency(total)} disabled readOnly className="font-semibold" />
              </div>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="generalReason">Motivo general (opcional)</Label>
              <Textarea
                id="generalReason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                rows={3}
                placeholder="Describe el motivo general de la nota de crédito"
                disabled={isSubmitting}
              />
            </div>

            <div className="grid gap-2">
              <Label>Ítems a acreditar</Label>
              {items.length === 0 ? (
                <div className="rounded border border-dashed p-6 text-center text-muted-foreground">
                  {sale
                    ? "La venta seleccionada no tiene ítems."
                    : "Busca y selecciona una venta para mostrar los ítems."}
                </div>
              ) : (
                <ScrollArea className="h-64 border rounded-md">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Producto</TableHead>
                        <TableHead className="w-32">Cantidad</TableHead>
                        <TableHead className="w-32">Máx.</TableHead>
                        <TableHead className="w-32">Precio</TableHead>
                        <TableHead className="w-32">Subtotal</TableHead>
                        <TableHead>Motivo</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {items.map((item) => (
                        <TableRow key={item.saleItemId}>
                          <TableCell className="font-medium">
                            <div>{item.productName}</div>
                            <div className="text-xs text-muted-foreground">ID: {item.saleItemId}</div>
                          </TableCell>
                          <TableCell>
                            <Input
                              type="number"
                              min={0}
                              max={item.maxQuantity}
                              value={item.quantity}
                              onChange={(event) =>
                                updateItemQuantity(item.saleItemId, Number(event.target.value))
                              }
                              disabled={isSubmitting}
                            />
                          </TableCell>
                          <TableCell>{item.maxQuantity}</TableCell>
                          <TableCell>{formatCurrency(item.unitPrice)}</TableCell>
                          <TableCell>{formatCurrency(item.unitPrice * item.quantity)}</TableCell>
                          <TableCell>
                            <Textarea
                              rows={2}
                              value={item.reason ?? ""}
                              placeholder="Motivo específico (opcional)"
                              onChange={(event) => updateItemReason(item.saleItemId, event.target.value)}
                              disabled={isSubmitting}
                            />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </ScrollArea>
              )}
            </div>
          </div>
          {error && <p className="text-sm text-red-500">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
              Cancelar
            </Button>
            <Button type="submit" disabled={isSubmitting || !canCreate}>
              {isSubmitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Guardando...
                </>
              ) : (
                <>Crear nota de crédito</>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

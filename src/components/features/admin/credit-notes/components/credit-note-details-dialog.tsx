"use client";

import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { getCreditNoteStatusLabel } from "@/lib/constants/status-labels";
import { formatShortDateTime } from "@/lib/utils/date-format";
import { formatCurrency, statusBadgeVariant, type CreditNoteRecord } from "./credit-note-utils";

interface CreditNoteDetailsDialogProps {
  note: CreditNoteRecord | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function CreditNoteDetailsDialog({ note, open, onOpenChange }: CreditNoteDetailsDialogProps) {
  if (!note) {
    return null;
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Detalle de nota de crédito</DialogTitle>
          <DialogDescription>
            {note.creditNoteNumber} — {note.sale?.saleNumber ?? "Sin número de venta"}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-2 md:grid-cols-2">
            <div>
              <p className="text-sm text-muted-foreground">Cliente</p>
              <p className="font-medium">{note.sale?.customer?.name ?? "Sin cliente"}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Emitido por</p>
              <p className="font-medium">{note.issuedBy?.name ?? "-"}</p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Fecha</p>
              <p className="font-medium">
                {formatShortDateTime(note.issuedAt)}
              </p>
            </div>
            <div>
              <p className="text-sm text-muted-foreground">Estado</p>
              <Badge variant={statusBadgeVariant(note.status)}>{getCreditNoteStatusLabel(note.status)}</Badge>
            </div>
          </div>
          {note.reason && (
            <div>
              <p className="text-sm text-muted-foreground mb-1">Motivo general</p>
              <p>{note.reason}</p>
            </div>
          )}
          <ScrollArea className="h-60 border rounded-md">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Producto</TableHead>
                  <TableHead className="w-24">Cantidad</TableHead>
                  <TableHead className="w-24">Precio</TableHead>
                  <TableHead className="w-28">Subtotal</TableHead>
                  <TableHead>Motivo</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(note.items ?? []).map((item) => (
                  <TableRow key={item.id}>
                    <TableCell className="font-medium">{item.product?.name ?? "Producto"}</TableCell>
                    <TableCell>{item.quantity}</TableCell>
                    <TableCell>{formatCurrency(item.unitPrice)}</TableCell>
                    <TableCell>{formatCurrency(item.total)}</TableCell>
                    <TableCell>{item.reason ?? "-"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollArea>
          <div className="text-right font-semibold">
            Total acreditado: {formatCurrency(note.total)}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

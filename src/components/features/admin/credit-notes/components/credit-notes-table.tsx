"use client";

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getCreditNoteStatusLabel } from "@/lib/constants/status-labels";
import { CreditNoteStatus } from "@prisma/client";
import { Ban, Eye } from "lucide-react";
import { formatShortDateTime } from "@/lib/utils/date-format";
import { formatCurrency, statusBadgeVariant, type CreditNoteRecord } from "./credit-note-utils";

interface CreditNotesTableProps {
  notes: CreditNoteRecord[];
  canUpdate: boolean;
  /** true when a search or filter is applied (changes the empty message) */
  filtered: boolean;
  onView: (note: CreditNoteRecord) => void;
  onCancel: (note: CreditNoteRecord) => void;
}

/** Credit notes table; grows with its rows (no internal vertical scroll). */
export function CreditNotesTable({ notes, canUpdate, filtered, onView, onCancel }: CreditNotesTableProps) {
  if (notes.length === 0) {
    return (
      <div className="py-12 text-center text-muted-foreground">
        {filtered ? "No se encontraron notas de crédito." : "No se registraron notas de crédito todavía."}
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Número</TableHead>
            <TableHead>Venta</TableHead>
            <TableHead>Cliente</TableHead>
            <TableHead>Total</TableHead>
            <TableHead>Estado</TableHead>
            <TableHead>Emisión</TableHead>
            <TableHead className="w-40 text-center">Acciones</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {notes.map((note) => (
            <TableRow key={note.id}>
              <TableCell className="font-mono">{note.creditNoteNumber}</TableCell>
              <TableCell>{note.sale?.saleNumber ?? "-"}</TableCell>
              <TableCell>{note.sale?.customer?.name ?? "Sin cliente"}</TableCell>
              <TableCell className="font-semibold">{formatCurrency(note.total)}</TableCell>
              <TableCell>
                <Badge variant={statusBadgeVariant(note.status)}>{getCreditNoteStatusLabel(note.status)}</Badge>
              </TableCell>
              <TableCell>{formatShortDateTime(note.issuedAt)}</TableCell>
              <TableCell>
                <div className="flex justify-center gap-2">
                  <Button variant="ghost" size="icon" aria-label="Ver nota de crédito" onClick={() => onView(note)}>
                    <Eye className="h-4 w-4" />
                  </Button>
                  {canUpdate && note.status !== CreditNoteStatus.CANCELLED && (
                    <Button variant="ghost" size="icon" aria-label="Anular nota de crédito" onClick={() => onCancel(note)}>
                      <Ban className="h-4 w-4 text-red-500" />
                    </Button>
                  )}
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

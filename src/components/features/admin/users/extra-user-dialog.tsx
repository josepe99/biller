"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface ExtraUserDialogProps {
  /** Explanation of the charge sent by the server; null keeps the dialog closed */
  message: string | null;
  isSaving: boolean;
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}

export function ExtraUserDialog({ message, isSaving, onCancel, onConfirm }: ExtraUserDialogProps) {
  return (
    <Dialog open={message !== null} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Usuario extra con costo</DialogTitle>
          <DialogDescription>{message}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel} disabled={isSaving}>
            Cancelar
          </Button>
          <Button onClick={onConfirm} disabled={isSaving}>
            {isSaving ? "Guardando..." : "Aceptar el cobro"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

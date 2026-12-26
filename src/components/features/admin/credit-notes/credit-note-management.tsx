"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAuth } from "@/components/auth/auth-provider";
import { AdminListPage } from "@/components/features/admin/shared/admin-list-page";
import { AdminFilterTabs } from "@/components/features/admin/shared/components/admin-filter-tabs";
import { getCreditNoteByIdAction, updateCreditNoteStatusAction } from "@/lib/actions/creditNoteActions";
import type { Paginated } from "@/lib/utils/pagination";
import { CreditNoteStatus } from "@prisma/client";
import { Loader2, Plus, RefreshCcw } from "lucide-react";
import { CreateCreditNoteDialog } from "./components/create-credit-note-dialog";
import { CreditNoteDetailsDialog } from "./components/credit-note-details-dialog";
import { CreditNotesTable } from "./components/credit-notes-table";
import { CREDIT_NOTE_STATUS_FILTERS, type CreditNoteRecord } from "./components/credit-note-utils";

export type { CreditNoteRecord } from "./components/credit-note-utils";

interface CreditNoteManagementProps {
  /** Page of credit notes loaded on the server from the URL */
  list: Paginated<CreditNoteRecord>;
  /** Current `?search=` value */
  search: string;
  /** Current `?status=` tab value */
  status: string;
  canRead: boolean;
  canCreate: boolean;
  canUpdate: boolean;
  error?: string | null;
  /** Rendered as its own page: shows the back arrow to /admin */
  standalone?: boolean;
}

export default function CreditNoteManagement({
  list,
  search,
  status,
  canRead,
  canCreate,
  canUpdate,
  error: loadError,
  standalone = false,
}: CreditNoteManagementProps) {
  const router = useRouter();
  const { user } = useAuth();
  const [isRefreshing, startRefresh] = useTransition();

  const [error, setError] = useState<string | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [selectedNote, setSelectedNote] = useState<CreditNoteRecord | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [noteToCancel, setNoteToCancel] = useState<CreditNoteRecord | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);

  /** Re-run the server page with the current URL (page, search, filter) */
  const refresh = () => startRefresh(() => router.refresh());

  const handleViewDetails = (note: CreditNoteRecord) => {
    setSelectedNote(note);
    setDetailsOpen(true);
  };

  const handleCancelNote = async () => {
    if (!noteToCancel) {
      return;
    }
    setIsCancelling(true);
    try {
      const updated = await updateCreditNoteStatusAction(
        noteToCancel.id,
        CreditNoteStatus.CANCELLED,
        noteToCancel.reason ?? undefined
      );
      if (updated && "error" in updated) throw new Error(updated.error);
      refresh();
      setNoteToCancel(null);
      toast({ title: "Nota de crédito anulada", description: `Nota ${noteToCancel.creditNoteNumber}` });
      if (updated) {
        const updatedRecord = await getCreditNoteByIdAction(noteToCancel.id);
        if (updatedRecord) {
          setSelectedNote(updatedRecord as CreditNoteRecord);
        }
      }
    } catch (err) {
      console.error(err);
      setError("No se pudo cancelar la nota de crédito.");
      toast({
        variant: "destructive",
        title: "No se pudo anular la nota de crédito",
        description: err instanceof Error ? err.message : `Nota ${noteToCancel.creditNoteNumber}`,
      });
    } finally {
      setIsCancelling(false);
    }
  };

  return (
    <>
      <AdminListPage
        backwardHref={standalone ? "/admin" : undefined}
        header={{ title: "Notas de crédito" }}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={refresh} disabled={isRefreshing}>
              {isRefreshing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCcw className="mr-2 h-4 w-4" />}Recargar
            </Button>
            {canCreate && (
              <Button size="sm" onClick={() => setIsCreateOpen(true)}>
                <Plus className="mr-2 h-4 w-4" /> Nueva nota de crédito
              </Button>
            )}
          </div>
        }
        filters={
          <AdminFilterTabs
            param="status"
            value={status}
            options={CREDIT_NOTE_STATUS_FILTERS}
            ariaLabel="Estado de la nota de crédito"
          />
        }
        search={{ value: search, placeholder: "Buscar por número, venta, cliente o RUC" }}
        list={list}
        noun="nota de crédito"
        nounPlural="notas de crédito"
        canRead={canRead}
        error={error ?? loadError}
      >
        <CreditNotesTable
          notes={list.items}
          canUpdate={canUpdate}
          filtered={Boolean(search) || status !== CREDIT_NOTE_STATUS_FILTERS[0].value}
          onView={handleViewDetails}
          onCancel={setNoteToCancel}
        />
      </AdminListPage>

      <CreateCreditNoteDialog
        open={isCreateOpen}
        onOpenChange={setIsCreateOpen}
        issuedById={user?.id ?? null}
        // New notes are listed first; reload the server page so it shows up
        onCreated={() => refresh()}
        canCreate={canCreate}
      />

      <CreditNoteDetailsDialog
        note={selectedNote}
        open={detailsOpen}
        onOpenChange={(open) => {
          setDetailsOpen(open);
          if (!open) {
            setSelectedNote(null);
          }
        }}
      />

      <AlertDialog open={noteToCancel !== null} onOpenChange={(open) => !open && setNoteToCancel(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancelar nota de crédito</AlertDialogTitle>
            <AlertDialogDescription>
              ¿Confirma que deseas cancelar la nota de crédito {noteToCancel?.creditNoteNumber}? Esta acción no se puede deshacer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isCancelling}>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleCancelNote} disabled={isCancelling} className="bg-red-600 hover:bg-red-700">
              {isCancelling ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Confirmar cancelación
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

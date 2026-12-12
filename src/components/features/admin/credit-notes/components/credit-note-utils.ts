import { CreditNoteStatus } from "@prisma/client";
import type { getCreditNotesPageAction } from "@/lib/actions/creditNoteActions";

/** One row of the credit notes list (with sale, customer, issuer and items). */
export type CreditNoteRecord = Awaited<ReturnType<typeof getCreditNotesPageAction>>["items"][number];

export function formatCurrency(value?: number | null) {
  if (typeof value !== "number" || Number.isNaN(value)) {
    return "-";
  }
  return value.toLocaleString("es-PY", {
    style: "currency",
    currency: "PYG",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
}

export function statusBadgeVariant(status: CreditNoteStatus) {
  switch (status) {
    case CreditNoteStatus.CANCELLED:
      return "destructive" as const;
    case CreditNoteStatus.DRAFT:
      return "secondary" as const;
    default:
      return "default" as const;
  }
}

/**
 * `?status=` tabs of the credit notes list; the first one is the default and is not written to the URL.
 * Lives here (not in a client module) so the server page can read it too.
 */
export const CREDIT_NOTE_STATUS_FILTERS = [
  { value: "all", label: "Todas" },
  { value: "issued", label: "Emitidas" },
  { value: "draft", label: "Borradores" },
  { value: "cancelled", label: "Anuladas" },
];

/** URL tab value -> Prisma status (`undefined` = all). */
export const CREDIT_NOTE_STATUS_BY_FILTER: Record<string, CreditNoteStatus | undefined> = {
  issued: CreditNoteStatus.ISSUED,
  draft: CreditNoteStatus.DRAFT,
  cancelled: CreditNoteStatus.CANCELLED,
};

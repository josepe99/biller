"use server";

import { requireAccess } from '@/lib/utils/guard'
import { CreditNoteController } from "@/lib/controllers/creditNote.controller";
import { CreditNoteStatus } from "@prisma/client";
import type { CreditNotePageParams } from "@/lib/datasources/creditNote.datasource";

const creditNoteController = new CreditNoteController();

export async function getCreditNotesAction(limit = 50, offset = 0) {
  await requireAccess('creditNotes:read')
  return creditNoteController.getAllDetailed(limit, offset);
}

/**
 * Paginated credit notes: `{ items, totalCount, page, pageSize, totalPages }`.
 * The user is resolved from the session cookie on the server and must have `creditNotes:read`.
 */
export async function getCreditNotesPageAction(params: CreditNotePageParams = {}) {
  await requireAccess('creditNotes:read')
  return creditNoteController.getPageDetailed({
    page: params.page,
    pageSize: params.pageSize,
    search: params.search,
    // Untrusted input: only accept a real status value
    status: Object.values(CreditNoteStatus).includes(params.status as CreditNoteStatus) ? params.status : undefined,
  });
}

export async function getCreditNoteByIdAction(id: string) {
  await requireAccess('creditNotes:read')
  return creditNoteController.getByIdDetailed(id);
}

export async function searchCreditNotesAction(term: string, limit = 20) {
  await requireAccess('creditNotes:read')
  return creditNoteController.search(term, limit);
}

export async function createCreditNoteAction(data: Parameters<CreditNoteController["create"]>[0]) {
  const actor = await requireAccess('creditNotes:create')
  data = { ...data, issuedById: actor.id }
  return creditNoteController.create(data);
}

export async function updateCreditNoteStatusAction(id: string, status: CreditNoteStatus, reason?: string) {
  await requireAccess('creditNotes:update')
  return creditNoteController.updateStatus(id, { status, reason });
}

export async function getSuggestedCreditNoteNumberAction(saleId: string) {
  await requireAccess('creditNotes:create')
  return creditNoteController.getSuggestedNumberForSale(saleId);
}

import CreditNoteManagement from "@/components/features/admin/credit-notes/credit-note-management";
import {
  CREDIT_NOTE_STATUS_BY_FILTER,
  CREDIT_NOTE_STATUS_FILTERS,
  type CreditNoteRecord,
} from "@/components/features/admin/credit-notes/components/credit-note-utils";
import { getCreditNotesPageAction } from "@/lib/actions/creditNoteActions";
import { buildPage, normalizePagination, parsePositiveInt, type Paginated } from "@/lib/utils/pagination";
import { accessFor, getServerPermissions } from "@/lib/utils/server-auth";

// Read at request time: this page queries MongoDB and must not be prerendered.
export const dynamic = "force-dynamic";

type SearchParams = {
  page?: string | string[];
  pageSize?: string | string[];
  search?: string | string[];
  status?: string | string[];
};
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function CreditNotesPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const query = await searchParams;
  const search = first(query.search) ?? "";
  const statusParam = first(query.status) ?? "";
  const status = Object.hasOwn(CREDIT_NOTE_STATUS_BY_FILTER, statusParam) ? statusParam : CREDIT_NOTE_STATUS_FILTERS[0].value;
  const pagination = { page: parsePositiveInt(query.page), pageSize: parsePositiveInt(query.pageSize) };

  const access = accessFor(await getServerPermissions(), "creditNotes");

  // Empty page as fallback (no permission or load error)
  const { page, pageSize } = normalizePagination(pagination);
  let list: Paginated<CreditNoteRecord> = buildPage<CreditNoteRecord>([], 0, page, pageSize);
  let error: string | null = null;
  if (access.read) {
    try {
      list = await getCreditNotesPageAction({
        ...pagination,
        search,
        status: CREDIT_NOTE_STATUS_BY_FILTER[status],
      });
    } catch (err) {
      console.error(err);
      error = "No se pudieron cargar las notas de crédito.";
    }
  }

  return (
    <CreditNoteManagement
      standalone
      list={list}
      search={search}
      status={status}
      canRead={access.read}
      canCreate={access.create}
      canUpdate={access.update}
      error={error}
    />
  );
}

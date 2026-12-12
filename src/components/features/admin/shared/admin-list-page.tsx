import type { ReactNode } from 'react'
import { Lock } from 'lucide-react'
import { PageHeader } from '@/components/layout/page-header'
import { UrlPagination } from '@/components/ui/url-pagination'
import type { Paginated } from '@/lib/utils/pagination'
import { AdminSearchInput, type AdminSearchProps } from './components/admin-search-input'

export interface AdminListPageProps<T> {
  /** Back arrow target */
  backwardHref?: string
  header: { title: string; subtitle?: string }
  /** Right side of the header, e.g. the "Nuevo…" button or link */
  action?: ReactNode
  /** Module-specific filters (tabs, selects...), shown next to the search box */
  filters?: ReactNode
  /** Search box bound to `?search=`; omit to hide it */
  search?: AdminSearchProps
  /** Current page of rows plus its pagination data */
  list: Paginated<T>
  /** Singular noun for "Mostrando 1-20 de N <noun>s" */
  noun: string
  nounPlural?: string
  /** false = show a "no permission" message instead of the list */
  canRead?: boolean
  error?: string | null
  /** The table (or any list) rendering `list.items` */
  children: ReactNode
}

/**
 * Shared layout of the admin list screens (users, roles, categories, credit notes, cajas):
 * header with back arrow and action, filters + search, the list, and URL pagination.
 * Everything lives in the URL, so the server page reads it and renders the right page.
 */
export function AdminListPage<T>({
  backwardHref,
  header,
  action,
  filters,
  search,
  list,
  noun,
  nounPlural,
  canRead = true,
  error,
  children,
}: AdminListPageProps<T>) {
  return (
    <div className="flex flex-col p-3">
      <PageHeader title={header.title} subtitle={header.subtitle} backHref={backwardHref} actions={action} />

      {!canRead ? (
        <div className="py-12 text-center text-muted-foreground">
          <Lock className="mx-auto mb-3 h-10 w-10" />
          <p className="text-sm">No tienes permisos para ver esta sección.</p>
        </div>
      ) : (
        <>
          {(filters || search) && (
            <div className="mb-3 flex flex-wrap items-center gap-2">
              {filters}
              {search && <AdminSearchInput {...search} />}
            </div>
          )}

          {error && (
            <div className="mb-3 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</div>
          )}

          {/* List view: rows are separated by horizontal lines only, no outer frame */}
          <div>{children}</div>

          <UrlPagination
            page={list.page}
            pageSize={list.pageSize}
            totalCount={list.totalCount}
            noun={noun}
            nounPlural={nounPlural}
          />
        </>
      )}
    </div>
  )
}

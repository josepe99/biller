import { Skeleton } from '@/components/ui/skeleton'

/**
 * Shown instantly (inside the persistent shell) while a page's server data loads,
 * so navigating feels immediate.
 */
export default function Loading() {
  return (
    <div className="mx-auto p-3 sm:p-6 space-y-4" aria-busy="true" aria-label="Cargando">
      <Skeleton className="h-8 w-64" />
      <div className="rounded-lg border bg-card p-3 sm:p-4 space-y-3">
        <div className="flex flex-wrap gap-3">
          <Skeleton className="h-9 w-full sm:w-64" />
          <Skeleton className="h-9 w-32" />
          <Skeleton className="h-9 w-32" />
        </div>
        {Array.from({ length: 8 }).map((_, i) => (
          <Skeleton key={i} className="h-10 w-full" />
        ))}
      </div>
    </div>
  )
}

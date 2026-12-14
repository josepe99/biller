import { cn } from "@/lib/utils"

function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("animate-pulse rounded-md bg-muted", className)}
      {...props}
    />
  )
}

/** Placeholder for a list / table while its data loads (use instead of spinners or "Cargando..." text). */
function RowsSkeleton({
  rows = 6,
  className,
  rowClassName,
}: {
  rows?: number
  className?: string
  rowClassName?: string
}) {
  return (
    <div className={cn("space-y-3", className)} aria-busy="true" aria-label="Cargando">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className={cn("h-10 w-full", rowClassName)} />
      ))}
    </div>
  )
}

export { Skeleton, RowsSkeleton }

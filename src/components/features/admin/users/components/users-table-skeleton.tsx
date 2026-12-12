import { Skeleton } from "@/components/ui/skeleton";

/** Placeholder rows while the users list reloads. */
export function UsersTableSkeleton() {
  return (
    <div className="space-y-2 p-3">
      {[...Array(5)].map((_, index) => (
        <div key={index} className="flex items-center gap-4">
          <Skeleton className="h-6 w-1/4" />
          <Skeleton className="h-6 w-1/3" />
          <Skeleton className="h-6 w-1/4" />
          <Skeleton className="h-8 w-16" />
        </div>
      ))}
    </div>
  );
}

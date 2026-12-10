import { Skeleton } from "@/components/ui/skeleton"

export function PageSkeleton({ stats = true }: { stats?: boolean }) {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="Cargando contenido">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-7 w-64" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      {stats && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-32 rounded-tarjeta" />
          ))}
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-3">
        <Skeleton className="h-80 rounded-tarjeta lg:col-span-2" />
        <Skeleton className="h-80 rounded-tarjeta" />
      </div>
      <div className="flex flex-col gap-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-12 w-full" />
        ))}
      </div>
    </div>
  )
}

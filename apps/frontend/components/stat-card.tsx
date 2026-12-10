import type { LucideIcon } from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { cn } from "@/lib/utils"

/** Indicador compacto: etiqueta con su icono, cifra en Unbounded y una línea de contexto, todo alineado a la izquierda. */
export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  trend,
}: {
  label: string
  value: string
  hint: string
  icon: LucideIcon
  trend?: { value: string; positive: boolean }
}) {
  return (
    <Card size="sm" className="gap-0">
      <CardContent className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[13px] text-muted-foreground">{label}</span>
          <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        </div>
        <span className="font-display text-2xl leading-none font-medium tabular-nums break-words">{value}</span>
        <p className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
          {trend && (
            <span
              className={cn(
                "shrink-0 font-medium whitespace-nowrap tabular-nums",
                trend.positive
                  ? "text-[color-mix(in_oklch,var(--success),black_28%)] dark:text-success"
                  : "text-[color-mix(in_oklch,var(--destructive),black_22%)] dark:text-destructive",
              )}
            >
              {trend.value}
            </span>
          )}
          <span>{hint}</span>
        </p>
      </CardContent>
    </Card>
  )
}

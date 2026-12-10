import Link from "next/link"
import { ShieldAlert } from "lucide-react"
import { cn } from "@/lib/utils"
import { ETIQUETA_NIVEL_RIESGO, type NivelFiltroRiesgo, type ResumenRiesgoApi } from "@/lib/seguimiento/tipos"

const FILAS: { nivel: NivelFiltroRiesgo; clave: keyof ResumenRiesgoApi; criterio: string }[] = [
  { nivel: "alto", clave: "alto", criterio: "En alguna asignatura ya no alcanza la nota mínima" },
  { nivel: "medio", clave: "medio", criterio: "Aún puede aprobar, con rendimiento bajo el mínimo" },
  { nivel: "bajo", clave: "bajo", criterio: "Rendimiento al nivel del mínimo" },
  { nivel: "sin-calcular", clave: "sinCalcular", criterio: "Sin base suficiente (plan incompleto o sin evaluación)" },
]

/** Riesgo académico de las matrículas vigentes (D-421) en una sola franja esmerilada: nivel · matrículas · criterio · enlace. */
export function FranjaRiesgo({ riesgo }: { riesgo: ResumenRiesgoApi }) {
  return (
    <section aria-labelledby="riesgo-panel" className="esmerilado min-w-0 rounded-capa p-4 md:px-5">
      <h2 id="riesgo-panel" className="mb-1 flex items-center gap-2 text-base font-medium">
        <ShieldAlert className="size-4 text-muted-foreground" aria-hidden />
        Riesgo académico de las matrículas vigentes
      </h2>
      <ul className="divide-y divide-foreground/10">
        {FILAS.map((f) => (
          <li key={f.nivel} className="grid grid-cols-[1fr_auto] items-baseline gap-x-4 gap-y-0.5 py-2.5 md:grid-cols-[9rem_3rem_1fr_auto]">
            <span className={cn("text-sm font-semibold", f.nivel === "alto" && "text-[color-mix(in_oklch,var(--destructive),black_22%)] dark:text-destructive")}>
              {f.nivel === "sin-calcular" ? ETIQUETA_NIVEL_RIESGO[f.nivel] : `Riesgo ${ETIQUETA_NIVEL_RIESGO[f.nivel].toLowerCase()}`}
            </span>
            <span className="text-right font-display text-lg leading-none font-medium tabular-nums md:text-left">{riesgo[f.clave]}</span>
            <span className="col-span-2 text-xs text-muted-foreground md:col-span-1 md:text-sm">{f.criterio}</span>
            <Link
              href={`/estudiantes?riesgo=${f.nivel}`}
              className="col-span-2 inline-flex min-h-9 items-center text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none md:col-span-1"
            >
              Ver estudiantes
              <span className="sr-only">: {ETIQUETA_NIVEL_RIESGO[f.nivel].toLowerCase()}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

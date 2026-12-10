import Link from "next/link"
import { CheckCircle2, Circle } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import type { ConfiguracionInicialApi } from "@/lib/institucion/tipos"

/** Lista de comprobación de §18 (D-373): informa y enlaza a cada pantalla; no bloquea nada (D-374). */
export function ListaConfiguracionInicial({ configuracion }: { configuracion: ConfiguracionInicialApi }) {
  const primeroPendiente = configuracion.pasos.findIndex((p) => !p.completo)
  return (
    <ol className="divide-y rounded-tarjeta esmerilado" aria-label="Pasos de la configuración inicial">
      {configuracion.pasos.map((p, i) => (
        <li key={p.clave} aria-current={i === primeroPendiente ? "step" : undefined} className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            {p.completo ? <CheckCircle2 className="mt-0.5 size-5 shrink-0" aria-hidden /> : <Circle className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />}
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium">
                {i + 1}. {p.etiqueta}
              </span>
              <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <Badge variant={p.completo ? "secondary" : "outline"}>{p.completo ? "Completo" : "Falta"}</Badge>
                {p.cantidad !== null && <span>{p.cantidad === 1 ? "1 registro activo" : `${p.cantidad} registros activos`}</span>}
              </span>
            </div>
          </div>
          <Button variant={p.completo ? "outline" : "default"} className="min-h-11" render={<Link href={p.ruta} />}>
            {p.completo ? "Revisar" : "Completar"}
            <span className="sr-only">{` ${p.etiqueta}`}</span>
          </Button>
        </li>
      ))}
    </ol>
  )
}

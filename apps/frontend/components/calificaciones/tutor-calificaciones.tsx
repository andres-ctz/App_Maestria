import Link from "next/link"
import { Inbox } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { ToneBadge } from "@/components/status/status-badge"
import { EstadoCursoBadge } from "@/components/cursos/cursos-lista"
import { claseEnlace } from "@/components/evaluaciones/comunes"
import { textoXdeY, type PlanApi } from "@/lib/calificaciones/tipos"
import type { IndiceEvaluacionesApi } from "@/lib/evaluaciones/tipos"

/** Estado del plan por asignatura: `undefined` si no se pudo consultar; `null` si todavía no tiene plan. */
export type PlanesPorAsignatura = Record<string, PlanApi | null | undefined>

/** Asignaturas que alcanza el tutor, con el estado de su plan de calificación (§12.2). */
export function TutorCalificacionesIndice({ cursos, planes }: { cursos: IndiceEvaluacionesApi["cursos"]; planes: PlanesPorAsignatura }) {
  const conAsignaturas = cursos.filter((c) => c.asignaturas.length > 0)
  if (conAsignaturas.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Inbox />
          </EmptyMedia>
          <EmptyTitle>Todavía no tienes asignaturas</EmptyTitle>
          <EmptyDescription>Cuando el administrador te asigne a un curso o a una asignatura, podrás armar su plan de calificación aquí.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <div className="flex flex-col gap-4">
      {conAsignaturas.map((c) => (
        <Card key={c.id}>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2">
              <h2 className="break-words">{c.nombre}</h2>
              <EstadoCursoBadge estado={c.estado} etiqueta={c.estadoEtiqueta} />
            </CardTitle>
            {c.soloLectura && <CardDescription>Solo lectura por el estado del curso.</CardDescription>}
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col divide-y rounded-lg border">
              {c.asignaturas.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <div className="flex min-w-0 flex-col gap-1">
                    <Link href={`/tutor/calificaciones/${encodeURIComponent(a.id)}`} className={`${claseEnlace} inline-flex min-h-11 items-center text-sm font-medium break-words`}>
                      {a.nombre}
                    </Link>
                    <EstadoDelPlan plan={planes[a.id]} />
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}

function EstadoDelPlan({ plan }: { plan: PlanApi | null | undefined }) {
  if (plan === undefined) return <span className="text-xs text-muted-foreground">No se pudo consultar el plan.</span>
  if (plan === null) return <span className="text-xs text-muted-foreground">Sin plan de calificación</span>
  return (
    <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <ToneBadge tone={plan.completo ? "success" : "warning"}>{plan.completo ? "Plan completo" : "Plan incompleto"}</ToneBadge>
      <span className="tabular-nums">{textoXdeY(plan.usados, plan.totalPuntos)}</span>
    </span>
  )
}

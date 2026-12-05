import Link from "next/link"
import { Inbox } from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { ToneBadge } from "@/components/status/status-badge"
import { EntregasPorRevisar } from "@/components/actividades/entregas-por-revisar"
import { etiquetaMotivoPorRevisar, type EvaluacionPorRevisarApi, type PorRevisarApi } from "@/lib/evaluaciones/tipos"
import { agruparPorRevisar, etiquetaTipoPorRevisar, rutaEvaluacionTutor, rutaIntentoTutor, TIPOS_POR_REVISAR, textoSinRendir, type TipoPorRevisar } from "@/lib/evaluaciones/por-revisar"

const claseEnlace =
  "rounded-sm text-sm font-medium break-words underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:underline focus-visible:outline-none"

/** Sección de calificaciones del detalle de la evaluación del tutor. */
const ANCLA_CALIFICACIONES = "#estudiantes-y-calificaciones"

/** Bandeja «Por revisar» (D-216, D-220): entregas de actividades y evaluaciones, con filtro por tipo (D-225). */
export function BandejaPorRevisar({ datos, tipo }: { datos: PorRevisarApi; tipo: TipoPorRevisar }) {
  const verActividades = tipo !== "evaluaciones"
  const verEvaluaciones = tipo !== "actividades"
  const entregas = verActividades ? datos.entregas : []
  const evaluaciones = verEvaluaciones ? agruparPorRevisar(datos.evaluaciones) : []
  return (
    <div className="flex flex-col gap-4">
      <nav aria-label="Filtrar por tipo" className="flex flex-wrap gap-2">
        {TIPOS_POR_REVISAR.map((t) => (
          <Link
            key={t}
            href={t === "todo" ? "/tutor/por-revisar" : `/tutor/por-revisar?tipo=${t}`}
            aria-current={t === tipo ? "page" : undefined}
            className={`inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-medium focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none ${
              t === tipo ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted"
            }`}
          >
            {etiquetaTipoPorRevisar[t]}
          </Link>
        ))}
      </nav>

      {entregas.length === 0 && evaluaciones.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Inbox />
            </EmptyMedia>
            <EmptyTitle>No tienes nada por revisar</EmptyTitle>
            <EmptyDescription>
              {tipo === "todo"
                ? "Cuando tus estudiantes envíen entregas o rindan evaluaciones con preguntas abiertas, aparecerán aquí hasta que las califiques."
                : `No hay ${tipo === "actividades" ? "entregas de actividades" : "evaluaciones"} pendientes. Prueba con «Todo» para ver el resto.`}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          {verActividades && entregas.length > 0 && (
            <section aria-labelledby="por-revisar-actividades" className="flex flex-col gap-2">
              <h2 id="por-revisar-actividades" className="text-lg font-semibold tracking-tight">
                Actividades
              </h2>
              <EntregasPorRevisar entregas={entregas} />
            </section>
          )}
          {verEvaluaciones && evaluaciones.length > 0 && (
            <section aria-labelledby="por-revisar-evaluaciones" className="flex flex-col gap-2">
              <h2 id="por-revisar-evaluaciones" className="text-lg font-semibold tracking-tight">
                Evaluaciones
              </h2>
              <ul aria-label="Evaluaciones por revisar" className="flex flex-col gap-2">
                {evaluaciones.map((e) => (
                  <li key={e.clave}>
                    {e.clase === "sin-rendir" ? (
                      <TarjetaSinRendir e={e} />
                    ) : (
                      <TarjetaEvaluacion item={e.item} />
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  )
}

function TarjetaEvaluacion({ item: e }: { item: EvaluacionPorRevisarApi }) {
  const pendientes = e.pendientes > 0 ? `${e.pendientes} ${e.pendientes === 1 ? "pregunta abierta" : "preguntas abiertas"} por revisar` : null
  return (
    <Card size="sm">
      <CardContent className="flex min-w-0 flex-col gap-1.5 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <Link href={e.intentoId ? rutaIntentoTutor(e.asignatura.id, e.evaluacion.id, e.intentoId) : rutaEvaluacionTutor(e.asignatura.id, e.evaluacion.id)} className={claseEnlace}>
            {e.sujeto} · {e.evaluacion.titulo}
          </Link>
          <span className="text-xs break-words text-muted-foreground">
            {e.asignatura.nombre} · {e.curso.nombre}
          </span>
          <span className="text-xs text-muted-foreground tabular-nums">
            {e.ultimoEnvio ? `Último envío el ${e.ultimoEnvio.texto}` : "No rindió"} · {e.intentos} {e.intentos === 1 ? "intento" : "intentos"} · cierra el {e.evaluacion.cierre.texto}
            {pendientes ? ` · ${pendientes}` : ""}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <ToneBadge tone={e.motivo === "intento-posterior" ? "info" : "warning"}>{etiquetaMotivoPorRevisar[e.motivo]}</ToneBadge>
          <ToneBadge tone="neutral">Evaluación</ToneBadge>
        </div>
      </CardContent>
    </Card>
  )
}

function TarjetaSinRendir({ e }: { e: Extract<ReturnType<typeof agruparPorRevisar>[number], { clase: "sin-rendir" }> }) {
  return (
    <Card size="sm">
      <CardContent className="flex min-w-0 flex-col gap-1.5 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <Link href={`${rutaEvaluacionTutor(e.asignatura.id, e.evaluacion.id)}${ANCLA_CALIFICACIONES}`} className={claseEnlace}>
            {textoSinRendir(e.estudiantes)} · {e.evaluacion.titulo}
          </Link>
          <span className="text-xs break-words text-muted-foreground">
            {e.asignatura.nombre} · {e.curso.nombre}
          </span>
          <span className="text-xs text-muted-foreground tabular-nums">Cerró el {e.evaluacion.cierre.texto}. Regístralos como «No rendida» en las calificaciones.</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <ToneBadge tone="warning">{etiquetaMotivoPorRevisar["sin-rendir"]}</ToneBadge>
          <ToneBadge tone="neutral">Evaluación</ToneBadge>
        </div>
      </CardContent>
    </Card>
  )
}

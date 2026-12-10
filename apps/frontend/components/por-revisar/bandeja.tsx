import Link from "next/link"
import { Inbox } from "lucide-react"
import { SegmentadoEnlaces } from "@/components/filtros/segmentado-enlaces"
import { FilaPorRevisar, PanelPorRevisar } from "@/components/por-revisar/fila"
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
      <SegmentadoEnlaces
        etiqueta="Filtrar por tipo"
        opciones={TIPOS_POR_REVISAR.map((t) => ({
          href: t === "todo" ? "/tutor/por-revisar" : `/tutor/por-revisar?tipo=${t}`,
          etiqueta: etiquetaTipoPorRevisar[t],
          activa: t === tipo,
        }))}
      />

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
              <PanelPorRevisar etiqueta="Evaluaciones por revisar">
                {evaluaciones.map((e) => (e.clase === "sin-rendir" ? <TarjetaSinRendir key={e.clave} e={e} /> : <TarjetaEvaluacion key={e.clave} item={e.item} />))}
              </PanelPorRevisar>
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
    <FilaPorRevisar
      titulo={
        <Link href={e.intentoId ? rutaIntentoTutor(e.asignatura.id, e.evaluacion.id, e.intentoId) : rutaEvaluacionTutor(e.asignatura.id, e.evaluacion.id)} className={claseEnlace}>
          {e.sujeto} · {e.evaluacion.titulo}
        </Link>
      }
      linea2={`${e.asignatura.nombre} · ${e.curso.nombre} · ${e.ultimoEnvio ? `Último envío el ${e.ultimoEnvio.texto}` : "No rindió"} · ${e.intentos} ${e.intentos === 1 ? "intento" : "intentos"} · cierra el ${e.evaluacion.cierre.texto}${pendientes ? ` · ${pendientes}` : ""}`}
      pastillas={
        <>
          <ToneBadge tone={e.motivo === "intento-posterior" ? "info" : "warning"}>{etiquetaMotivoPorRevisar[e.motivo]}</ToneBadge>
          <ToneBadge tone="neutral">Evaluación</ToneBadge>
        </>
      }
    />
  )
}

function TarjetaSinRendir({ e }: { e: Extract<ReturnType<typeof agruparPorRevisar>[number], { clase: "sin-rendir" }> }) {
  return (
    <FilaPorRevisar
      titulo={
        <Link href={`${rutaEvaluacionTutor(e.asignatura.id, e.evaluacion.id)}${ANCLA_CALIFICACIONES}`} className={claseEnlace}>
          {textoSinRendir(e.estudiantes)} · {e.evaluacion.titulo}
        </Link>
      }
      linea2={`${e.asignatura.nombre} · ${e.curso.nombre} · Cerró el ${e.evaluacion.cierre.texto}. Regístralos como «No rendida» en las calificaciones.`}
      pastillas={
        <>
          <ToneBadge tone="warning">{etiquetaMotivoPorRevisar["sin-rendir"]}</ToneBadge>
          <ToneBadge tone="neutral">Evaluación</ToneBadge>
        </>
      }
    />
  )
}

import Link from "next/link"
import { Inbox } from "lucide-react"
import { FilaPorRevisar, PanelPorRevisar } from "@/components/por-revisar/fila"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { ToneBadge } from "@/components/status/status-badge"
import { etiquetaModalidad, type EntregaPorRevisarApi } from "@/lib/actividades/tipos"

const rutaActividad = (e: EntregaPorRevisarApi) => `/tutor/actividades/${encodeURIComponent(e.asignatura.id)}/${encodeURIComponent(e.actividad.id)}`

/**
 * «Entregas por revisar» (D-141): entregas con intentos sin calificar o con un intento posterior al que cuenta, de las más antiguas
 * a las más recientes. Cada una lleva a su actividad, donde se califica.
 */
export function EntregasPorRevisar({ entregas }: { entregas: EntregaPorRevisarApi[] }) {
  if (entregas.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Inbox />
          </EmptyMedia>
          <EmptyTitle>No hay entregas por revisar</EmptyTitle>
          <EmptyDescription>Cuando tus estudiantes envíen un intento, aparecerá aquí hasta que lo califiques.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm tabular-nums">
        {entregas.length === 1 ? "1 entrega por revisar" : `${entregas.length} entregas por revisar`}, de la que lleva más tiempo esperando a la más reciente.
      </p>
      <PanelPorRevisar etiqueta="Entregas por revisar">
        {entregas.map((e) => (
          <FilaPorRevisar
            key={e.entregaId}
            titulo={
              <Link
                href={rutaActividad(e)}
                className="rounded-sm text-sm font-medium break-words underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:underline focus-visible:outline-none"
              >
                {e.sujeto} · {e.actividad.titulo}
              </Link>
            }
            linea2={`${e.asignatura.nombre} · ${e.curso.nombre} · Último envío el ${e.ultimoEnvio.texto} · ${e.intentos} ${e.intentos === 1 ? "intento" : "intentos"} · vence el ${e.actividad.fechaVencimiento.texto}`}
            pastillas={
              <>
                <ToneBadge tone={e.motivo === "sin-calificar" ? "warning" : "info"}>{e.motivo === "sin-calificar" ? "Sin calificar" : "Intento nuevo tras calificar"}</ToneBadge>
                <ToneBadge tone="neutral">{etiquetaModalidad[e.actividad.modalidad]}</ToneBadge>
              </>
            }
          />
        ))}
      </PanelPorRevisar>
    </div>
  )
}

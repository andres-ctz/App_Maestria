import { ZONA_HORARIA, ETIQUETA_ZONA } from "@/lib/config/region"
import { CalendarClock, Info } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ToneBadge } from "@/components/status/status-badge"
import { TextoLargo } from "@/components/actividades/comunes"
import {
  etiquetaEstadoSolicitud,
  etiquetaTipoPlazo,
  resumenDestinatarios,
  textoPlazoSolicitud,
  textoResolucion,
  tituloDeSolicitud,
  toneEstadoSolicitud,
  type PlazosDeActividadApi,
  type PlazosDeEvaluacionApi,
  type SolicitudPlazoApi,
} from "@/lib/actividades/plazos"
import { textoDuracion } from "@/lib/evaluaciones/tipos"
import { nombrePersona } from "@/lib/actividades/tipos"

type Abrir = (e: React.MouseEvent<HTMLElement>) => void

const claseBoton = "min-h-11 sm:min-h-0"

export interface AccionesSolicitudPlazo {
  onCancelar?: (s: SolicitudPlazoApi) => Abrir
  onAprobar?: (s: SolicitudPlazoApi) => Abrir
  onRechazar?: (s: SolicitudPlazoApi) => Abrir
}

/**
 * Una solicitud de plazo con su estado, destinatarios y resolución. Los botones salen de lo que el backend dice que se puede hacer
 * hoy (`puedeCancelar`, `puedeAprobar`, `puedeRechazar`); el backend los vuelve a validar al escribir.
 */
export function SolicitudPlazoItem({ s, acciones, conActividad }: { s: SolicitudPlazoApi; acciones: AccionesSolicitudPlazo; conActividad?: React.ReactNode }) {
  const resolucion = textoResolucion(s)
  const titulo = tituloDeSolicitud(s)
  return (
    <li className="flex min-w-0 flex-col gap-2 p-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <ToneBadge tone={toneEstadoSolicitud[s.estado]}>{etiquetaEstadoSolicitud[s.estado]}</ToneBadge>
        <ToneBadge tone="neutral">{etiquetaTipoPlazo[s.tipo]}</ToneBadge>
        {s.directa && <ToneBadge tone="info">Concesión directa</ToneBadge>}
      </div>
      {conActividad}
      <p className="text-sm font-medium break-words tabular-nums">
        {textoPlazoSolicitud(s)} · {resumenDestinatarios(s)}
      </p>
      {s.destinatarios.length > 1 && (
        <details className="text-xs">
          <summary className="w-fit cursor-pointer rounded-sm text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
            Ver {s.destinatarios.length} {s.actividad?.modalidad === "grupal" ? "grupos" : "estudiantes"}
          </summary>
          <ul className="mt-1 flex max-h-40 flex-col gap-0.5 overflow-y-auto pl-4" aria-label="Destinatarios">
            {s.destinatarios.map((d) => (
              <li key={d.matriculaId ?? d.grupoId ?? d.nombre} className="list-disc break-words">
                {d.nombre}
              </li>
            ))}
          </ul>
        </details>
      )}
      <p className="text-xs break-words text-muted-foreground tabular-nums">
        {s.directa ? "Registrada" : "Pedida"} por {nombrePersona(s.solicitadoPor)} el {s.solicitadoEn.texto}
        {s.vencimientoAnterior ? ` · el plazo general era ${s.vencimientoAnterior.texto}` : ""}
      </p>
      <div className="flex flex-col gap-0.5">
        <span className="text-xs text-muted-foreground">Motivo</span>
        <TextoLargo>{s.motivo}</TextoLargo>
      </div>
      {resolucion && (
        <p className="text-xs break-words text-muted-foreground tabular-nums">
          {resolucion}
          {s.motivoResolucion ? ` · «${s.motivoResolucion}»` : ""}
        </p>
      )}
      {(s.puedeCancelar || s.puedeAprobar || s.puedeRechazar) && (
        <div className="flex flex-wrap gap-2">
          {s.puedeAprobar && acciones.onAprobar && (
            <Button size="sm" className={claseBoton} aria-label={`Aprobar la solicitud de ${etiquetaTipoPlazo[s.tipo].toLowerCase()} de ${titulo}`} onClick={acciones.onAprobar(s)}>
              Aprobar
            </Button>
          )}
          {s.puedeRechazar && acciones.onRechazar && (
            <Button size="sm" variant="outline" className={claseBoton} aria-label={`Rechazar la solicitud de ${etiquetaTipoPlazo[s.tipo].toLowerCase()} de ${titulo}`} onClick={acciones.onRechazar(s)}>
              Rechazar
            </Button>
          )}
          {s.puedeCancelar && acciones.onCancelar && (
            <Button size="sm" variant="outline" className={claseBoton} aria-label={`Cancelar tu solicitud de ${etiquetaTipoPlazo[s.tipo].toLowerCase()} ${textoPlazoSolicitud(s).toLowerCase()}`} onClick={acciones.onCancelar(s)}>
              Cancelar solicitud
            </Button>
          )}
        </div>
      )}
    </li>
  )
}

/** D-261, por si el backend no envía su aclaración. */
const NOTA_TIEMPO = "«Más tiempo» no alarga el cierre: el intento termina al cumplirse la duración o la hora de cierre de la persona, lo que ocurra antes. Si hace falta, pide también una extensión."

const esDeEvaluacion = (p: PlazosDeActividadApi | PlazosDeEvaluacionApi): p is PlazosDeEvaluacionApi => "evaluacion" in p

/**
 * «Plazos y extensiones» en el detalle de una actividad o de una evaluación (`objeto`): el plazo general (original y vigente), las
 * solicitudes y el botón para pedir (tutor) o conceder (administración) más plazo. En una evaluación añade la nota de D-261 y el
 * estado por estudiante.
 */
export function SeccionPlazos({
  plazos,
  modo,
  error,
  onNueva,
  acciones,
  objeto = "actividad",
}: {
  plazos: PlazosDeActividadApi | PlazosDeEvaluacionApi | null
  modo: "tutor" | "gestion"
  error: string | null
  onNueva: Abrir
  acciones: AccionesSolicitudPlazo
  objeto?: "actividad" | "evaluacion"
}) {
  const evaluacion = objeto === "evaluacion"
  const original = plazos ? (esDeEvaluacion(plazos) ? plazos.evaluacion.fechaCierre : plazos.actividad.fechaVencimiento) : null
  const vigente = plazos ? (esDeEvaluacion(plazos) ? plazos.evaluacion.cierreVigente : plazos.actividad.vencimientoVigente) : null
  const sujetos = plazos && esDeEvaluacion(plazos) ? plazos.sujetos : []
  return (
    <Card id={evaluacion ? "plazos" : undefined} className={evaluacion ? "scroll-mt-20" : undefined}>
      <CardHeader>
        <CardTitle>
          <h2>{evaluacion ? "Plazos" : "Plazos y extensiones"}</h2>
        </CardTitle>
        <CardDescription>
          {modo === "tutor" ? "Pide más plazo para quien lo necesite; un coordinador o administrador lo aprueba." : "Aprueba, rechaza o concede más plazo."} Las horas se muestran en {ETIQUETA_ZONA} ({ZONA_HORARIA}).
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : plazos && original && vigente ? (
          <>
            <dl className="grid gap-3 sm:grid-cols-2">
              <Dato t={evaluacion ? "Cierre original" : "Vencimiento original"} v={original.texto} />
              <Dato t={evaluacion ? "Cierre general vigente" : "Plazo general vigente"} v={vigente.texto} extendido={vigente.iso > original.iso} />
            </dl>
            {plazos.aviso && (
              <Alert role="note">
                <CalendarClock />
                <AlertDescription>{plazos.aviso}</AlertDescription>
              </Alert>
            )}
            {evaluacion && (
              <Alert role="note">
                <Info />
                <AlertDescription>{esDeEvaluacion(plazos) && plazos.notaTiempo ? plazos.notaTiempo : NOTA_TIEMPO}</AlertDescription>
              </Alert>
            )}
            {((modo === "tutor" && plazos.permisos.solicitar) || (modo === "gestion" && plazos.permisos.conceder)) && (
              <div>
                <Button variant="outline" size="sm" className={claseBoton} onClick={onNueva}>
                  <CalendarClock data-icon="inline-start" />
                  {evaluacion ? (modo === "tutor" ? "Solicitar plazo o más tiempo" : "Conceder plazo o más tiempo") : modo === "tutor" ? "Solicitar extensión o reapertura" : "Conceder extensión o reapertura"}
                </Button>
              </div>
            )}
            {evaluacion && sujetos.length > 0 && (
              <details className="text-sm">
                <summary className="flex min-h-11 w-fit cursor-pointer items-center rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:min-h-0">Estado por estudiante ({sujetos.length})</summary>
                <ul aria-label="Estado de los plazos por estudiante" className="mt-1 flex max-h-72 flex-col divide-y overflow-y-auto rounded-lg border">
                  {sujetos.map((x) => (
                    <li key={x.matriculaId ?? x.nombre} className="flex min-w-0 flex-col gap-1 p-2">
                      <span className="text-sm font-medium break-words">{x.nombre}</span>
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground tabular-nums">
                        Cierre: {x.plazo.texto}
                        {x.extendido && <ToneBadge tone="info">Extendido</ToneBadge>}
                        {x.abierto && x.extendido && <ToneBadge tone="success">Plazo abierto</ToneBadge>}
                        {(x.minutosAdicionales ?? 0) > 0 && <ToneBadge tone="info">Tiempo adicional: {x.minutosAdicionales} min</ToneBadge>}
                        {x.duracionMinutos != null && <span>Duración: {textoDuracion(x.duracionMinutos)}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {plazos.solicitudes.length === 0 ? (
              <p className="text-sm text-muted-foreground">Todavía no hay solicitudes de plazo en esta {evaluacion ? "evaluación" : "actividad"}.</p>
            ) : (
              <ul aria-label="Solicitudes de plazo" className="flex flex-col divide-y rounded-lg border">
                {plazos.solicitudes.map((s) => (
                  <SolicitudPlazoItem key={s.id} s={s} acciones={acciones} />
                ))}
              </ul>
            )}
          </>
        ) : null}
      </CardContent>
    </Card>
  )
}

function Dato({ t, v, extendido }: { t: string; v: string; extendido?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{t}</dt>
      <dd className="flex flex-wrap items-center gap-1.5 text-sm font-medium break-words tabular-nums">
        {v}
        {extendido && <ToneBadge tone="info">Extendido</ToneBadge>}
      </dd>
    </div>
  )
}

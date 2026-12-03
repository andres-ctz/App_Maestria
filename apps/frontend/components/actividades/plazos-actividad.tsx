import { CalendarClock } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ToneBadge } from "@/components/status/status-badge"
import { TextoLargo } from "@/components/actividades/comunes"
import { etiquetaEstadoSolicitud, etiquetaTipoPlazo, resumenDestinatarios, textoResolucion, toneEstadoSolicitud, type PlazosDeActividadApi, type SolicitudPlazoApi } from "@/lib/actividades/plazos"
import { nombrePersona } from "@/lib/actividades/tipos"

type Abrir = (e: React.MouseEvent<HTMLElement>) => void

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
  return (
    <li className="flex min-w-0 flex-col gap-2 p-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <ToneBadge tone={toneEstadoSolicitud[s.estado]}>{etiquetaEstadoSolicitud[s.estado]}</ToneBadge>
        <ToneBadge tone="neutral">{etiquetaTipoPlazo[s.tipo]}</ToneBadge>
        {s.directa && <ToneBadge tone="info">Concesión directa</ToneBadge>}
      </div>
      {conActividad}
      <p className="text-sm font-medium break-words tabular-nums">
        Hasta el {s.nuevaFecha.texto} · {resumenDestinatarios(s)}
      </p>
      {s.destinatarios.length > 1 && (
        <details className="text-xs">
          <summary className="w-fit cursor-pointer rounded-sm text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
            Ver {s.destinatarios.length} {s.actividad.modalidad === "grupal" ? "grupos" : "estudiantes"}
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
            <Button size="sm" aria-label={`Aprobar la solicitud de ${etiquetaTipoPlazo[s.tipo].toLowerCase()} de ${s.actividad.titulo}`} onClick={acciones.onAprobar(s)}>
              Aprobar
            </Button>
          )}
          {s.puedeRechazar && acciones.onRechazar && (
            <Button size="sm" variant="outline" aria-label={`Rechazar la solicitud de ${etiquetaTipoPlazo[s.tipo].toLowerCase()} de ${s.actividad.titulo}`} onClick={acciones.onRechazar(s)}>
              Rechazar
            </Button>
          )}
          {s.puedeCancelar && acciones.onCancelar && (
            <Button size="sm" variant="outline" aria-label={`Cancelar tu solicitud de ${etiquetaTipoPlazo[s.tipo].toLowerCase()} hasta el ${s.nuevaFecha.texto}`} onClick={acciones.onCancelar(s)}>
              Cancelar solicitud
            </Button>
          )}
        </div>
      )}
    </li>
  )
}

/**
 * «Plazos y extensiones» en el detalle de una actividad: el plazo general (original y vigente), las solicitudes y el botón para
 * pedir (tutor) o conceder (administración) más plazo.
 */
export function SeccionPlazos({
  plazos,
  modo,
  error,
  onNueva,
  acciones,
}: {
  plazos: PlazosDeActividadApi | null
  modo: "tutor" | "gestion"
  error: string | null
  onNueva: Abrir
  acciones: AccionesSolicitudPlazo
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Plazos y extensiones</h2>
        </CardTitle>
        <CardDescription>
          {modo === "tutor" ? "Pide más plazo para quien lo necesite; un coordinador o administrador lo aprueba." : "Aprueba, rechaza o concede más plazo."} Las horas son de Ecuador (America/Guayaquil).
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : plazos ? (
          <>
            <dl className="grid gap-3 sm:grid-cols-2">
              <Dato t="Vencimiento original" v={plazos.actividad.fechaVencimiento.texto} />
              <Dato t="Plazo general vigente" v={plazos.actividad.vencimientoVigente.texto} extendido={plazos.actividad.vencimientoVigente.iso > plazos.actividad.fechaVencimiento.iso} />
            </dl>
            {plazos.aviso && (
              <Alert role="note">
                <CalendarClock />
                <AlertDescription>{plazos.aviso}</AlertDescription>
              </Alert>
            )}
            {((modo === "tutor" && plazos.permisos.solicitar) || (modo === "gestion" && plazos.permisos.conceder)) && (
              <div>
                <Button variant="outline" size="sm" onClick={onNueva}>
                  <CalendarClock data-icon="inline-start" />
                  {modo === "tutor" ? "Solicitar extensión o reapertura" : "Conceder extensión o reapertura"}
                </Button>
              </div>
            )}
            {plazos.solicitudes.length === 0 ? (
              <p className="text-sm text-muted-foreground">Todavía no hay solicitudes de plazo en esta actividad.</p>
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

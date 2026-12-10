"use client"

import { ZONA_HORARIA, ETIQUETA_ZONA } from "@/lib/config/region"
import { useState } from "react"
import { Archive, Ban, CalendarClock, Download, History, Info, Pencil, Plus, Send, Trash2, Undo2 } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent } from "@/components/ui/dialog"
import { ToneBadge } from "@/components/status/status-badge"
import { EstadoCursoBadge } from "@/components/cursos/cursos-lista"
import { DisponibilidadBadge, TextoLargo, useDialogos } from "@/components/actividades/comunes"
import { DialogoAgregarAdjunto, DialogoEntrega, DialogoEstadoActividad, DialogoPublicarCalificaciones, DialogoQuitarAdjunto, DialogoSinEntrega } from "@/components/actividades/dialogos-tutor"
import { DialogoCancelarPlazo, DialogoPlazo, DialogoResolverPlazo } from "@/components/actividades/dialogos-plazos"
import { EntregasActividad } from "@/components/actividades/entregas-actividad"
import { DialogoActividad } from "@/components/actividades/formulario-actividad"
import { SeccionPlazos } from "@/components/actividades/plazos-actividad"
import type { PlazosDeActividadApi, SolicitudPlazoApi } from "@/lib/actividades/plazos"
import {
  MAX_ADJUNTOS,
  etiquetaCampo,
  etiquetaModalidad,
  etiquetaRegistro,
  tamanoLegible,
  diaLegible,
  urlDescargaAdjunto,
  type AccionActividad,
  type ActividadTutorApi,
  type AdjuntoApi,
  type EntregasDeActividadApi,
  type SujetoEntregaApi,
} from "@/lib/actividades/tipos"

type Dialogo =
  | { t: "editar" }
  | { t: "estado"; accion: AccionActividad }
  | { t: "agregarAdjunto" }
  | { t: "quitarAdjunto"; adjunto: AdjuntoApi }
  | { t: "entrega"; sujeto: SujetoEntregaApi }
  | { t: "publicarCalificaciones" }
  | { t: "sinEntrega"; sujeto: SujetoEntregaApi | null }
  | { t: "plazo" }
  | { t: "cancelarPlazo"; solicitud: SolicitudPlazoApi }
  | { t: "resolverPlazo"; solicitud: SolicitudPlazoApi; accion: "aprobar" | "rechazar" }

const claseResumen = "flex cursor-pointer items-center gap-2 rounded-sm text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
const claseEnlace = "inline-flex min-w-0 items-center gap-1.5 rounded-sm text-sm font-medium break-all text-primary underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"

/**
 * Detalle de una actividad. Con `gestiona` (tutor con alcance y curso gestionable) muestra los botones de escritura que
 * `permisos` permite; sin él (administrador, coordinador o curso en solo lectura) es solo consulta y no hay ningún botón.
 */
export function ActividadDetalle({
  actividad: a,
  entregas,
  errorEntregas,
  conjuntos,
  gestiona,
  plazos = null,
  errorPlazos = null,
  modoPlazos,
}: {
  actividad: ActividadTutorApi
  entregas: EntregasDeActividadApi | null
  errorEntregas: string | null
  conjuntos: { id: string; nombre: string }[]
  gestiona: boolean
  /** Plazos y extensiones (fase C). Sin `modoPlazos` la sección no se muestra. */
  plazos?: PlazosDeActividadApi | null
  errorPlazos?: string | null
  modoPlazos?: "tutor" | "gestion"
}) {
  const dlg = useDialogos<Dialogo>()
  const [ocupado, setOcupado] = useState(false)
  const p = a.permisos
  const puede = gestiona && p.gestion && !a.soloLectura
  const vigentes = a.adjuntos.filter((x) => x.vigente)
  const retirados = a.adjuntos.filter((x) => !x.vigente)
  const d = dlg.d

  return (
    <article aria-labelledby="titulo-actividad" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 id="titulo-actividad" ref={dlg.encabezado} tabIndex={-1} className="text-2xl font-semibold tracking-tight text-balance break-words outline-none">
            {a.titulo}
          </h1>
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span className="break-words">
              {a.asignatura.nombre} · {a.curso.nombre}
            </span>
            <EstadoCursoBadge estado={a.curso.estado} etiqueta={a.curso.estadoEtiqueta} />
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <DisponibilidadBadge disponibilidad={a.disponibilidad} />
            <ToneBadge tone={a.modalidad === "grupal" ? "info" : "neutral"}>{etiquetaModalidad[a.modalidad]}</ToneBadge>
          </div>
        </div>
        {puede && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={dlg.abrir({ t: "editar" })}>
              <Pencil data-icon="inline-start" />
              Editar
            </Button>
            {p.publicar && (
              <Button onClick={dlg.abrir({ t: "estado", accion: "publicar" })}>
                <Send data-icon="inline-start" />
                Publicar
              </Button>
            )}
            {p.retirarPublicacion && (
              <Button variant="outline" onClick={dlg.abrir({ t: "estado", accion: "retirar" })}>
                <Undo2 data-icon="inline-start" />
                Retirar publicación
              </Button>
            )}
            {p.borrar && (
              <Button variant="ghost" onClick={dlg.abrir({ t: "estado", accion: "borrar" })}>
                <Trash2 data-icon="inline-start" />
                Borrar borrador
              </Button>
            )}
          </div>
        )}
      </div>

      {(a.soloLectura || !gestiona) && (
        <Alert role="note">
          <Ban />
          <AlertTitle>Solo consulta</AlertTitle>
          <AlertDescription>
            {gestiona ? `Con el curso en estado «${a.curso.estadoEtiqueta}» solo puedes consultar la actividad, sus entregas y los archivos.` : "Puedes consultar la actividad, sus entregas y descargar los archivos; no puedes cambiarlos."}
          </AlertDescription>
        </Alert>
      )}
      {a.avisos.map((aviso) => (
        <Alert key={aviso} role="note">
          <Info />
          <AlertDescription>{aviso}</AlertDescription>
        </Alert>
      ))}

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Datos de la actividad</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <dl className="grid gap-3 sm:grid-cols-2">
            <Dato t="Se publica el" v={a.fechaPublicacion.texto} />
            <Dato t={a.vencimientoVigente.iso !== a.fechaVencimiento.iso ? "Vencimiento original" : "Vence el"} v={a.fechaVencimiento.texto} />
            {a.vencimientoVigente.iso !== a.fechaVencimiento.iso && <Dato t="Plazo general vigente" v={a.vencimientoVigente.texto} />}
            <Dato t="Intentos permitidos" v={String(a.intentosMaximos)} />
            <Dato t="Modalidad" v={a.conjunto ? `${etiquetaModalidad[a.modalidad]} · ${a.conjunto.nombre}${a.conjunto.archivado ? " (conjunto archivado)" : ""}` : etiquetaModalidad[a.modalidad]} />
            <Dato t="Creada por" v={a.creadoPor} />
            <Dato t="Última actualización" v={a.actualizadaEn.texto} />
          </dl>
          <p className="text-xs text-muted-foreground">Las horas se muestran en {ETIQUETA_ZONA} ({ZONA_HORARIA}).</p>
          <Bloque titulo="Descripción" texto={a.descripcion} />
          <Bloque titulo="Instrucciones" texto={a.instrucciones} />
        </CardContent>
      </Card>

      {modoPlazos && (
        <SeccionPlazos
          plazos={plazos}
          modo={modoPlazos}
          error={errorPlazos}
          onNueva={dlg.abrir({ t: "plazo" })}
          acciones={{
            onCancelar: (solicitud) => dlg.abrir({ t: "cancelarPlazo", solicitud }),
            onAprobar: (solicitud) => dlg.abrir({ t: "resolverPlazo", solicitud, accion: "aprobar" }),
            onRechazar: (solicitud) => dlg.abrir({ t: "resolverPlazo", solicitud, accion: "rechazar" }),
          }}
        />
      )}

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Adjuntos ({vigentes.length})</h2>
          </CardTitle>
          <CardDescription>Material que ven los estudiantes cuando la actividad es visible.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {vigentes.length === 0 ? (
            <p className="text-sm text-muted-foreground">La actividad no tiene adjuntos.</p>
          ) : (
            <ul aria-label="Adjuntos vigentes" className="flex flex-col divide-y rounded-md border">
              {vigentes.map((x) => (
                <li key={x.archivoId} className="flex min-w-0 flex-col gap-1.5 p-2 sm:flex-row sm:items-center sm:justify-between">
                  <a href={urlDescargaAdjunto(a.id, x.archivoId)} className={claseEnlace} aria-label={`Descargar ${x.nombre}`}>
                    <Download className="size-3.5 shrink-0" aria-hidden />
                    {x.nombre}
                  </a>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                      {x.formato.toUpperCase()} · {tamanoLegible(x.tamano)}
                    </span>
                    {puede && (
                      <Button size="sm" variant="ghost" aria-label={`Quitar el adjunto ${x.nombre}`} onClick={dlg.abrir({ t: "quitarAdjunto", adjunto: x })}>
                        <Trash2 data-icon="inline-start" />
                        Quitar
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {puede && (
            <div>
              <Button variant="outline" size="sm" disabled={vigentes.length >= MAX_ADJUNTOS} onClick={dlg.abrir({ t: "agregarAdjunto" })}>
                <Plus data-icon="inline-start" />
                Agregar adjunto
              </Button>
              {vigentes.length >= MAX_ADJUNTOS && <p className="mt-1 text-xs text-muted-foreground">Llegaste al máximo de {MAX_ADJUNTOS} adjuntos.</p>}
            </div>
          )}
          {retirados.length > 0 && (
            <details className="rounded-lg border p-3">
              <summary className={claseResumen}>
                <Archive className="size-4 shrink-0" aria-hidden />
                Adjuntos retirados ({retirados.length})
              </summary>
              <ul aria-label="Adjuntos retirados" className="mt-3 flex flex-col divide-y rounded-md border">
                {retirados.map((x) => (
                  <li key={x.archivoId} className="flex min-w-0 flex-col gap-0.5 p-2">
                    <a href={urlDescargaAdjunto(a.id, x.archivoId)} className={claseEnlace} aria-label={`Descargar ${x.nombre} (retirado)`}>
                      <Download className="size-3.5 shrink-0" aria-hidden />
                      {x.nombre}
                    </a>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {x.formato.toUpperCase()} · {tamanoLegible(x.tamano)} · retirado{x.retiradoEn ? ` el ${diaLegible(x.retiradoEn)}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Entregas</h2>
          </CardTitle>
          <CardDescription>
            {a.totalIntentos} {a.totalIntentos === 1 ? "intento enviado" : "intentos enviados"} en total · cada {a.modalidad === "grupal" ? "grupo" : "estudiante"} puede enviar hasta {a.intentosMaximos} {a.intentosMaximos === 1 ? "intento" : "intentos"}.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {errorEntregas ? (
            <Alert variant="destructive">
              <AlertDescription>{errorEntregas}</AlertDescription>
            </Alert>
          ) : entregas && (a.disponibilidad === "borrador" || a.disponibilidad === "programada") && entregas.sujetos.every((s) => s.intentosUsados === 0) ? (
            <p className="text-sm text-muted-foreground">La actividad todavía no es visible: aún no recibe entregas.</p>
          ) : entregas ? (
            <EntregasActividad
              entregas={entregas}
              onVer={(s) => dlg.abrir({ t: "entrega", sujeto: s })}
              onPublicar={gestiona && entregas.calificaciones.puedeCalificar ? dlg.abrir({ t: "publicarCalificaciones" }) : undefined}
              onSinEntrega={gestiona && entregas.calificaciones.puedeCalificar ? (s) => dlg.abrir({ t: "sinEntrega", sujeto: s }) : undefined}
            />
          ) : null}
        </CardContent>
      </Card>

      {a.historial.length > 0 && (
        <details className="rounded-tarjeta esmerilado p-3">
          <summary className={claseResumen}>
            <History className="size-4 shrink-0" aria-hidden />
            Historial de cambios ({a.historial.length})
          </summary>
          <ul className="mt-3 flex flex-col divide-y rounded-md border">
            {a.historial.map((h) => (
              <li key={h.version} className="flex flex-col gap-0.5 p-2 text-xs">
                <span className="text-sm font-medium break-words">
                  Versión {h.version} · {h.cambiadoEn.texto}
                </span>
                <span className="break-words text-muted-foreground">
                  {h.cambiadoPor} cambió: {h.campos.map(etiquetaCampo).join(", ") || "sin detalle"}
                </span>
                {h.motivo && (
                  <span className="break-words">
                    <span className="text-muted-foreground">Motivo: </span>
                    {h.motivo}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}

      {a.registroDisponibilidad.length > 0 && (
        <details className="rounded-tarjeta esmerilado p-3">
          <summary className={claseResumen}>
            <CalendarClock className="size-4 shrink-0" aria-hidden />
            Registro de disponibilidad ({a.registroDisponibilidad.length})
          </summary>
          <ul className="mt-3 flex flex-col divide-y rounded-md border">
            {a.registroDisponibilidad.map((r) => (
              <li key={`${r.tipo}-${r.ciclo}`} className="flex flex-col gap-0.5 p-2 text-xs">
                <span className="text-sm font-medium">
                  {etiquetaRegistro(r.tipo)} · {r.efectivoEn.texto}
                </span>
                <span className="break-words text-muted-foreground">
                  {r.origen === "sistema" ? "Registrado por el sistema" : `Registrado por ${r.actor ?? "un usuario"}`}
                </span>
                {r.motivo && (
                  <span className="break-words">
                    <span className="text-muted-foreground">Motivo: </span>
                    {r.motivo}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}

      <Dialog open={dlg.abierto} onOpenChange={(o) => !o && !ocupado && dlg.cerrar()}>
        <DialogContent className={`max-h-[90dvh] overflow-y-auto ${d?.t === "entrega" ? "sm:max-w-2xl" : "sm:max-w-lg"}`} showCloseButton={!ocupado} finalFocus={dlg.enfocarFinal}>
          {d?.t === "editar" && <DialogoActividad key={dlg.ultimo?.n} asignaturaId={a.asignatura.id} actividad={a} conjuntos={conjuntos} onCerrar={dlg.cerrar} />}
          {d?.t === "estado" && <DialogoEstadoActividad key={dlg.ultimo?.n} accion={d.accion} actividad={a} onCerrar={dlg.cerrar} />}
          {d?.t === "agregarAdjunto" && <DialogoAgregarAdjunto key={dlg.ultimo?.n} actividad={a} onCerrar={dlg.cerrar} onOcupado={setOcupado} />}
          {d?.t === "quitarAdjunto" && <DialogoQuitarAdjunto key={dlg.ultimo?.n} actividad={a} adjunto={d.adjunto} onCerrar={dlg.cerrar} />}
          {d?.t === "entrega" && <DialogoEntrega key={dlg.ultimo?.n} sujeto={d.sujeto} onCerrar={dlg.cerrar} />}
          {d?.t === "publicarCalificaciones" && entregas && (
            <DialogoPublicarCalificaciones
              key={dlg.ultimo?.n}
              actividadId={a.id}
              calificadas={entregas.calificaciones.calificadas}
              pendientesDeCalificar={entregas.sujetos.filter((s) => s.intentosUsados > 0 && !s.calificacion).length}
              onCerrar={dlg.cerrar}
            />
          )}
          {d?.t === "sinEntrega" && entregas && (
            <DialogoSinEntrega
              key={dlg.ultimo?.n}
              actividadId={a.id}
              sujeto={d.sujeto}
              faltan={entregas.sujetos.filter((s) => s.intentosUsados === 0 && !s.calificacion && !s.grupoArchivado && !s.retirado).length}
              onCerrar={dlg.cerrar}
            />
          )}
          {d?.t === "plazo" && modoPlazos && plazos && (
            <DialogoPlazo
              key={dlg.ultimo?.n}
              objetoId={a.id}
              modalidad={a.modalidad}
              modo={modoPlazos === "tutor" ? "solicitar" : "conceder"}
              sujetos={plazos.sujetos}
              vencimientoVigente={plazos.actividad.vencimientoVigente}
              agotados={new Set((entregas?.sujetos ?? []).filter((s) => s.intentosUsados >= s.intentosPermitidos).flatMap((s) => (s.matriculaId ?? s.grupoId ? [(s.matriculaId ?? s.grupoId) as string] : [])))}
              onCerrar={dlg.cerrar}
            />
          )}
          {d?.t === "cancelarPlazo" && <DialogoCancelarPlazo key={dlg.ultimo?.n} solicitud={d.solicitud} onCerrar={dlg.cerrar} />}
          {d?.t === "resolverPlazo" && <DialogoResolverPlazo key={dlg.ultimo?.n} solicitud={d.solicitud} accion={d.accion} onCerrar={dlg.cerrar} />}
        </DialogContent>
      </Dialog>
    </article>
  )
}

function Dato({ t, v }: { t: string; v: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{t}</dt>
      <dd className="text-sm font-medium break-words tabular-nums">{v}</dd>
    </div>
  )
}

function Bloque({ titulo, texto }: { titulo: string; texto: string | null }) {
  return (
    <div className="flex flex-col gap-1">
      <h3 className="text-xs text-muted-foreground">{titulo}</h3>
      {texto ? <TextoLargo>{texto}</TextoLargo> : <p className="text-sm text-muted-foreground">Sin {titulo.toLowerCase()}.</p>}
    </div>
  )
}

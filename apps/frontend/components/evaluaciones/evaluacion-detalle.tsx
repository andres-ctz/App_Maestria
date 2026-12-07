"use client"

import { ZONA_HORARIA, LOCALE, ETIQUETA_ZONA } from "@/lib/config/region"
import { useEffect, useId, useRef, useState } from "react"
import Link from "next/link"
import { ArrowDown, ArrowUp, Ban, History, Info, Loader2, OctagonX, Pencil, Plus, RefreshCw, Send, Shuffle, Trash2, Undo2 } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { ToneBadge } from "@/components/status/status-badge"
import { EstadoCursoBadge } from "@/components/cursos/cursos-lista"
import { Pie } from "@/components/cursos/curso-detalle"
import { CampoMotivo } from "@/components/cursos/tutores-curso"
import { DisponibilidadBadge, TextoLargo, useDialogos } from "@/components/actividades/comunes"
import { Casilla, ErrorFormulario, EstadoIntentoBadge, TipoBadge, claseEnlace, useAccionEvaluacion } from "@/components/evaluaciones/comunes"
import { SeccionPlazos } from "@/components/actividades/plazos-actividad"
import { DialogoCancelarPlazo, DialogoPlazo, DialogoResolverPlazo } from "@/components/actividades/dialogos-plazos"
import { SeccionCalificaciones } from "@/components/evaluaciones/calificacion-evaluacion"
import { DialogoEvaluacion } from "@/components/evaluaciones/formulario-evaluacion"
import { SeccionEstadisticas } from "@/components/evaluaciones/estadisticas-evaluacion"
import { FormularioGrupo, GrupoDetalle } from "@/components/evaluaciones/grupo-al-azar"
import { actualizarVersionAction, cambiarEstadoEvaluacionAction, cargarBancoAction, definirPreguntasAction, invalidarEvaluacionAction } from "@/lib/evaluaciones/actions"
import type { PlazosDeEvaluacionApi, SolicitudPlazoApi } from "@/lib/actividades/plazos"
import { aTextoPuntos, elementosDeFilas, entero, elementosPorOrden, idsDeFila, nuevoUid, textoSalen, filasIniciales, type FilaEditable } from "@/lib/evaluaciones/grupos"
import {
  MAX_NOMBRE_GRUPO,
  MOTIVO_INVALIDACION_MAX,
  MOTIVO_INVALIDACION_MIN,
  MAX_PREGUNTAS_EVALUACION,
  etiquetaMomento,
  etiquetaNavegacion,
  etiquetaOrigenFin,
  leerPuntos,
  motivoValido,
  sumarPuntos,
  textoDuracion,
  textoNota,
  textoPuntos,
  validarElementosEvaluacion,
  validarMotivoInvalidacion,
  type AccionEvaluacion,
  type CalificacionesDeEvaluacionApi,
  type EstadisticasEvaluacionApi,
  type EvaluacionTutorApi,
  type PreguntaDeGrupoApi,
  type IntentosDeEvaluacionApi,
  type PreguntaApi,
  type TemaApi,
  type PreguntaDeEvaluacionApi,
} from "@/lib/evaluaciones/tipos"
import { etiquetaCampo } from "@/lib/actividades/tipos"

type Dialogo =
  | { t: "editar" }
  | { t: "estado"; accion: AccionEvaluacion }
  | { t: "preguntas" }
  | { t: "actualizar"; pregunta: PreguntaDeEvaluacionApi; etiqueta: string }
  | { t: "invalidar" }
  | { t: "sustituta" }
  | { t: "plazo" }
  | { t: "cancelarPlazo"; solicitud: SolicitudPlazoApi }
  | { t: "resolverPlazo"; solicitud: SolicitudPlazoApi; accion: "aprobar" | "rechazar" }

function Dato({ t, v }: { t: string; v: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{t}</dt>
      <dd className="text-sm break-words tabular-nums">{v}</dd>
    </div>
  )
}

/**
 * Detalle de una evaluación. Con `gestiona` (tutor con alcance y curso gestionable) muestra los botones de escritura que `permisos`
 * permite; sin él (administrador, coordinador o curso en solo lectura) es solo consulta y no hay ningún botón (D-182, D-204).
 * `baseIntento` es la ruta a la que se añade el id de cada intento.
 */
export function EvaluacionDetalle({
  evaluacion: e,
  intentos,
  errorIntentos,
  calificaciones,
  errorCalificaciones,
  estadisticas,
  errorEstadisticas,
  gestiona,
  baseIntento,
  baseEvaluaciones,
  plazos = null,
  errorPlazos = null,
  modoPlazos,
}: {
  evaluacion: EvaluacionTutorApi
  intentos: IntentosDeEvaluacionApi | null
  errorIntentos: string | null
  calificaciones: CalificacionesDeEvaluacionApi | null
  errorCalificaciones: string | null
  estadisticas: EstadisticasEvaluacionApi | null
  errorEstadisticas: string | null
  gestiona: boolean
  baseIntento: string
  /** Ruta a la que se añade el id de una evaluación (enlaces a la invalidada o a su sustituta). */
  baseEvaluaciones: string
  /** Plazos (fase D). Sin `modoPlazos` la sección no se muestra. */
  plazos?: PlazosDeEvaluacionApi | null
  errorPlazos?: string | null
  modoPlazos?: "tutor" | "gestion"
}) {
  const dlg = useDialogos<Dialogo>()
  const p = e.permisos
  const puede = gestiona && p.gestion && !e.soloLectura
  const d = dlg.d
  const puedePreguntas = puede && p.estructura
  const mostrarInvalidar = gestiona && p.invalidar && !e.invalidada
  const puedeSustituir = gestiona && p.sustituir
  const sinElementos = e.preguntas.length === 0 && e.grupos.length === 0
  const abrirActualizar = (q: PreguntaDeGrupoApi, etiqueta: string) => dlg.abrir({ t: "actualizar", pregunta: { ...q, orden: 0, puntos: 0, obligatoria: false }, etiqueta })

  return (
    <article aria-labelledby="titulo-evaluacion" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 id="titulo-evaluacion" ref={dlg.encabezado} tabIndex={-1} className="text-2xl font-semibold tracking-tight text-balance break-words outline-none">
            {e.titulo}
          </h1>
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span className="break-words">
              {e.asignatura.nombre} · {e.curso.nombre}
            </span>
            <EstadoCursoBadge estado={e.curso.estado} etiqueta={e.curso.estadoEtiqueta} />
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            {!e.invalidada && <DisponibilidadBadge disponibilidad={e.disponibilidad} />}
            <ToneBadge tone="neutral">{etiquetaNavegacion[e.navegacion]}</ToneBadge>
            {e.invalidada && <ToneBadge tone="danger">Invalidada</ToneBadge>}
          </div>
        </div>
        {(puede || mostrarInvalidar || puedeSustituir) && (
          <div className="flex flex-wrap gap-2">
            {puedeSustituir && (
              <Button onClick={dlg.abrir({ t: "sustituta" })}>
                <Plus data-icon="inline-start" />
                Crear evaluación sustituta
              </Button>
            )}
            {mostrarInvalidar && (
              <Button variant="outline" onClick={dlg.abrir({ t: "invalidar" })}>
                <OctagonX data-icon="inline-start" />
                Invalidar evaluación
              </Button>
            )}
            {puede && <Button variant="outline" onClick={dlg.abrir({ t: "editar" })}>
              <Pencil data-icon="inline-start" />
              Editar
            </Button>}
            {puede && p.publicar && (
              <Button onClick={dlg.abrir({ t: "estado", accion: "publicar" })}>
                <Send data-icon="inline-start" />
                Publicar
              </Button>
            )}
            {puede && p.retirarPublicacion && (
              <Button variant="outline" onClick={dlg.abrir({ t: "estado", accion: "retirar" })}>
                <Undo2 data-icon="inline-start" />
                Retirar publicación
              </Button>
            )}
            {puede && p.borrar && (
              <Button variant="ghost" onClick={dlg.abrir({ t: "estado", accion: "borrar" })}>
                <Trash2 data-icon="inline-start" />
                Borrar borrador
              </Button>
            )}
          </div>
        )}
      </div>

      {(e.soloLectura || !gestiona) && !e.invalidada && (
        <Alert role="note">
          <Ban />
          <AlertTitle>Solo consulta</AlertTitle>
          <AlertDescription>
            {gestiona ? `Con el curso en estado «${e.curso.estadoEtiqueta}» solo puedes consultar la evaluación y sus intentos.` : "Puedes consultar la evaluación y sus intentos; no puedes cambiarlos."}
          </AlertDescription>
        </Alert>
      )}
      {e.invalidada && (
        <Alert variant="destructive" role="note" id="evaluacion-invalidada">
          <OctagonX />
          <AlertTitle>Evaluación invalidada</AlertTitle>
          <AlertDescription>
            <span className="break-words">
              Invalidada el {e.invalidada.en.texto} · {e.invalidada.motivo}
            </span>
            <span className="block text-xs">Por {e.invalidada.por}. Es de solo lectura y no se puede deshacer.</span>
          </AlertDescription>
        </Alert>
      )}
      {(e.sustituyeA || e.sustituidaPor) && (
        <Alert role="note">
          <Info />
          <AlertDescription className="flex flex-col gap-1">
            {e.sustituyeA && (
              <span className="break-words">
                Sustituye a la evaluación invalidada{" "}
                <Link href={`${baseEvaluaciones}/${encodeURIComponent(e.sustituyeA.id)}`} className={claseEnlace}>
                  {e.sustituyeA.titulo}
                </Link>
                .
              </span>
            )}
            {e.sustituidaPor && (
              <span className="break-words">
                Sustituida por{" "}
                <Link href={`${baseEvaluaciones}/${encodeURIComponent(e.sustituidaPor.id)}`} className={claseEnlace}>
                  {e.sustituidaPor.titulo}
                </Link>
                .
              </span>
            )}
          </AlertDescription>
        </Alert>
      )}
      {e.avisos.map((aviso) => (
        <Alert key={aviso} role="note">
          <Info />
          <AlertDescription>{aviso}</AlertDescription>
        </Alert>
      ))}

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Configuración</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <dl className="grid gap-3 sm:grid-cols-2">
            <Dato t="Se publica el" v={e.fechaPublicacion.texto} />
            <Dato t="Abre el" v={e.fechaApertura.texto} />
            <Dato t={e.cierreVigente.iso !== e.fechaCierre.iso ? "Cierre original" : "Cierra el"} v={e.fechaCierre.texto} />
            {e.cierreVigente.iso !== e.fechaCierre.iso && <Dato t="Cierre general vigente" v={e.cierreVigente.texto} />}
            <Dato t="Duración" v={textoDuracion(e.duracionMinutos)} />
            <Dato t="Intentos permitidos" v={String(e.intentosMaximos)} />
            <Dato t="Navegación" v={etiquetaNavegacion[e.navegacion]} />
            <Dato t="Orden de las preguntas" v={e.ordenAleatorioPreguntas ? "Aleatorio en cada intento" : "El de la evaluación"} />
            <Dato t="Orden de las opciones" v={e.ordenAleatorioOpciones ? "Aleatorio en cada intento" : "El del banco"} />
            <Dato t="El estudiante ve lo que marcó" v={etiquetaMomento[e.verRespuestas]} />
            <Dato t="El estudiante ve qué acertó" v={etiquetaMomento[e.verAciertos]} />
            <Dato t="El estudiante ve las correctas" v={etiquetaMomento[e.verCorrectas]} />
            <Dato t="Creada por" v={e.creadoPor} />
            <Dato t="Última actualización" v={`${e.actualizadaEn.texto} (versión ${e.version})`} />
          </dl>
          <p className="text-xs text-muted-foreground">Las horas se muestran en {ETIQUETA_ZONA} ({ZONA_HORARIA}).</p>
          {e.instrucciones && (
            <div className="flex flex-col gap-1">
              <h3 className="text-sm font-medium">Instrucciones</h3>
              <TextoLargo>{e.instrucciones}</TextoLargo>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>
              Preguntas ({e.totalPreguntas}) · {textoPuntos(e.puntosTotales)} pts
            </h2>
          </CardTitle>
          <CardDescription>
            {e.totalIntentos > 0 ? "La evaluación ya tiene intentos: sus preguntas, puntos y versiones quedan fijados." : "Cada pregunta queda fijada a la versión del banco con que se añadió."}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {puedePreguntas && (
            <Button className="self-start" variant="outline" onClick={dlg.abrir({ t: "preguntas" })}>
              <Pencil data-icon="inline-start" />
              {sinElementos ? "Añadir preguntas" : "Editar las preguntas"}
            </Button>
          )}
          {sinElementos ? (
            <p className="text-sm text-muted-foreground">La evaluación todavía no tiene preguntas.</p>
          ) : (
            <ol className="flex flex-col gap-2">
              {elementosPorOrden(e.preguntas, e.grupos).map((x) => {
                if (x.tipo === "grupo") return <GrupoDetalle key={`g-${x.grupo.id}`} grupo={x.grupo} puedeActualizar={puede && p.actualizarVersiones} onActualizar={abrirActualizar} />
                const q = x.pregunta
                return (
                <li key={q.id} className="flex min-w-0 flex-col gap-1.5 rounded-md border p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium tabular-nums">{q.orden}.</span>
                    <TipoBadge tipo={q.tipo} />
                    <ToneBadge tone="neutral">{textoPuntos(q.puntos)} pts</ToneBadge>
                    {q.obligatoria && <ToneBadge tone="info">Obligatoria</ToneBadge>}
                    <ToneBadge tone="neutral">Versión {q.version}</ToneBadge>
                    {q.desactualizada && <ToneBadge tone="warning">Hay una versión más nueva (v{q.versionActualDelBanco})</ToneBadge>}
                    {q.archivada && <ToneBadge tone="warning">Archivada en el banco</ToneBadge>}
                  </div>
                  <TextoLargo>{q.enunciado}</TextoLargo>
                  <ul aria-label={`Opciones de la pregunta ${q.orden}`} className="flex flex-col gap-0.5 text-xs">
                    {q.opciones.map((o) => (
                      <li key={o.id} className="break-words">
                        {o.correcta ? "✓ " : "· "}
                        {o.texto}
                        {o.correcta ? " (correcta)" : ""}
                      </li>
                    ))}
                  </ul>
                  {puede && p.actualizarVersiones && q.desactualizada && (
                    <Button variant="outline" size="sm" className="self-start" onClick={dlg.abrir({ t: "actualizar", pregunta: q, etiqueta: `La pregunta ${q.orden}` })}>
                      <RefreshCw data-icon="inline-start" />
                      Actualizar a la última versión
                    </Button>
                  )}
                </li>
                )
              })}
            </ol>
          )}
        </CardContent>
      </Card>

      <SeccionEstadisticas datos={estadisticas} error={errorEstadisticas} />

      <SeccionIntentos intentos={intentos} error={errorIntentos} baseIntento={baseIntento} />

      {modoPlazos && (
        <SeccionPlazos
          objeto="evaluacion"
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

      <SeccionCalificaciones evaluacionId={e.id} datos={calificaciones} error={errorCalificaciones} baseIntento={baseIntento} gestiona={gestiona} />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <History className="size-4 shrink-0" aria-hidden />
            <h2>Historial de cambios</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="flex flex-col divide-y text-sm">
            {e.historial.map((h) => (
              <li key={h.version} className="flex flex-col gap-0.5 py-2 first:pt-0 last:pb-0">
                <span className="tabular-nums">
                  Versión {h.version} · {h.cambiadoEn.texto} · {h.cambiadoPor}
                </span>
                {h.campos.length > 0 && <span className="text-xs break-words text-muted-foreground">Cambió: {h.campos.map(etiquetaCampoEvaluacion).join(", ")}</span>}
                {h.motivo && <span className="text-xs break-words">Motivo: {h.motivo}</span>}
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>

      <Dialog open={dlg.abierto} onOpenChange={(o) => !o && dlg.cerrar()}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl" finalFocus={dlg.enfocarFinal} initialFocus={d?.t === "invalidar" ? () => document.getElementById(ID_TITULO_INVALIDAR) ?? true : undefined}>
          {d?.t === "editar" && <DialogoEvaluacion key={dlg.ultimo?.n} asignaturaId={e.asignatura.id} evaluacion={e} onCerrar={dlg.cerrar} />}
          {d?.t === "estado" && <DialogoEstadoEvaluacion key={dlg.ultimo?.n} accion={d.accion} evaluacion={e} onCerrar={dlg.cerrar} />}
          {d?.t === "preguntas" && <DialogoPreguntasEvaluacion key={dlg.ultimo?.n} evaluacion={e} onCerrar={dlg.cerrar} />}
          {d?.t === "actualizar" && <DialogoActualizarVersion key={dlg.ultimo?.n} evaluacion={e} pregunta={d.pregunta} etiqueta={d.etiqueta} onCerrar={dlg.cerrar} />}
          {d?.t === "invalidar" && <DialogoInvalidar key={dlg.ultimo?.n} evaluacion={e} onCerrar={dlg.cerrar} />}
          {d?.t === "sustituta" && <DialogoEvaluacion key={dlg.ultimo?.n} asignaturaId={e.asignatura.id} sustituye={e} onCerrar={dlg.cerrar} />}
          {d?.t === "plazo" && modoPlazos && plazos && (
            <DialogoPlazo
              key={dlg.ultimo?.n}
              objetoId={e.id}
              objeto="evaluacion"
              modalidad="individual"
              modo={modoPlazos === "tutor" ? "solicitar" : "conceder"}
              sujetos={plazos.sujetos}
              vencimientoVigente={plazos.evaluacion.cierreVigente}
              agotados={new Set<string>()}
              notaTiempo={plazos.notaTiempo}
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

const ETIQUETA_CAMPO_EVALUACION: Record<string, string> = {
  fechaApertura: "apertura",
  fechaCierre: "cierre",
  duracionMinutos: "duración",
  intentosMaximos: "intentos",
  navegacion: "navegación",
  ordenAleatorioPreguntas: "orden de las preguntas",
  ordenAleatorioOpciones: "orden de las opciones",
  verRespuestas: "revisión de respuestas",
  verAciertos: "revisión de aciertos",
  verCorrectas: "revisión de correctas",
  preguntas: "preguntas",
}
const etiquetaCampoEvaluacion = (c: string) => ETIQUETA_CAMPO_EVALUACION[c] ?? etiquetaCampo(c)

// ------------------------------------------------------------------ intentos
function SeccionIntentos({ intentos, error, baseIntento }: { intentos: IntentosDeEvaluacionApi | null; error: string | null; baseIntento: string }) {
  return (
    <Card id="intentos" className="scroll-mt-20">
      <CardHeader>
        <CardTitle>
          <h2>Intentos ({intentos?.intentos.length ?? 0})</h2>
        </CardTitle>
        <CardDescription>La nota automática es provisional hasta revisar las preguntas abiertas. Abre un intento para revisarlo pregunta por pregunta.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {error && <ErrorFormulario id="intentos-error" mensaje={error} />}
        {intentos && intentos.intentos.length === 0 && (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Info />
              </EmptyMedia>
              <EmptyTitle>Todavía no hay intentos</EmptyTitle>
              <EmptyDescription>Cuando un estudiante inicie la evaluación aparecerá aquí.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
        {intentos && intentos.intentos.length > 0 && (
          <ul className="flex flex-col divide-y rounded-md border">
            {intentos.intentos.map((i) => (
              <li key={i.id} className="flex min-w-0 flex-col gap-1 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`${baseIntento}/${encodeURIComponent(i.id)}`} className={`${claseEnlace} text-sm font-medium break-words`}>
                    {i.estudiante} · intento {i.numero}
                  </Link>
                  <EstadoIntentoBadge intento={i} />
                  {i.notaAutomatica !== null && <ToneBadge tone="neutral">Nota automática {textoNota(i.notaAutomatica)}</ToneBadge>}
                  {i.estado === "finalizado" && <ToneBadge tone={i.notaFinal === null ? "warning" : "neutral"}>{i.notaFinal === null ? "Pendiente de revisión" : `Nota final ${textoNota(i.notaFinal)}`}</ToneBadge>}
                  {i.cuenta && <ToneBadge tone="info">Cuenta</ToneBadge>}
                </div>
                <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
                  <span>Inició el {i.iniciadoEn.texto}</span>
                  {i.finalizadoEn ? <span>Terminó el {i.finalizadoEn.texto}</span> : <span>Límite: {i.limiteEn.texto}</span>}
                  {i.origenFin && <span>{etiquetaOrigenFin[i.origenFin]}</span>}
                  <span>
                    Respondió {i.respondidas} de {i.totalPreguntas}
                  </span>
                  {i.puntosObtenidos !== null && (
                    <span>
                      {textoPuntos(i.puntosObtenidos)} de {textoPuntos(i.puntosPosibles)} pts
                    </span>
                  )}
                </p>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

// ------------------------------------------------------------------ publicar, retirar y borrar
function DialogoEstadoEvaluacion({ accion, evaluacion, onCerrar }: { accion: AccionEvaluacion; evaluacion: EvaluacionTutorApi; onCerrar: (huboCambio?: boolean) => void }) {
  const [motivo, setMotivo] = useState("")
  const volver = `/tutor/evaluaciones/${encodeURIComponent(evaluacion.asignatura.id)}`
  const { error, pendiente, ejecutar } = useAccionEvaluacion(onCerrar, accion === "borrar" ? (router) => router.push(volver) : undefined)
  const invalido = accion === "retirar" && !motivoValido(motivo)
  const textos = {
    publicar: {
      titulo: "Publicar la evaluación",
      texto: `«${evaluacion.titulo}» se verá a los estudiantes desde el ${evaluacion.fechaPublicacion.texto} (${ETIQUETA_ZONA}), abrirá el ${evaluacion.fechaApertura.texto} y cerrará el ${evaluacion.fechaCierre.texto}. Desde que se publica, cada cambio exige motivo y queda en el historial. Cuando sea visible, las fechas ya no se editan; con intentos hechos tampoco se cambian las preguntas, los puntos, la duración, la navegación ni se bajan los intentos permitidos.`,
      boton: "Publicar",
      exito: "Evaluación publicada",
    },
    retirar: {
      titulo: "Retirar la publicación",
      texto: `«${evaluacion.titulo}» vuelve a ser un borrador y los estudiantes no la verán. Solo se puede mientras todavía no sea visible y no tenga intentos. Queda registrado con tu motivo.`,
      boton: "Retirar publicación",
      exito: "Publicación retirada",
    },
    borrar: {
      titulo: "Borrar el borrador",
      texto: `Se borrará «${evaluacion.titulo}» con su configuración y su lista de preguntas (las preguntas siguen en el banco). Solo se puede con un borrador que nunca se publicó: lo publicado alguna vez se conserva.`,
      boton: "Borrar borrador",
      exito: "Borrador borrado",
    },
  }[accion]
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(ev) => {
        ev.preventDefault()
        if (!invalido) ejecutar(() => cambiarEstadoEvaluacionAction(evaluacion.id, accion, accion === "retirar" ? motivo : undefined), textos.exito)
      }}
    >
      <DialogHeader>
        <DialogTitle>{textos.titulo}</DialogTitle>
        <DialogDescription>{textos.texto}</DialogDescription>
      </DialogHeader>
      {accion === "retirar" && <CampoMotivo id="eval-retirar" valor={motivo} setValor={setMotivo} obligatorio />}
      <ErrorFormulario id="estado-error" mensaje={error} />
      <Pie pendiente={pendiente} deshabilitado={invalido} etiqueta={textos.boton} destructivo={accion === "borrar"} onVolver={() => onCerrar(false)} />
    </form>
  )
}

// ------------------------------------------------------------------ invalidar (D-250…D-252)
/** El foco entra por el título (`initialFocus` del diálogo): quien invalida lee primero las consecuencias. */
const ID_TITULO_INVALIDAR = "titulo-invalidar-evaluacion"
function DialogoInvalidar({ evaluacion, onCerrar }: { evaluacion: EvaluacionTutorApi; onCerrar: (huboCambio?: boolean) => void }) {
  const id = useId().replace(/:/g, "")
  const [motivo, setMotivo] = useState("")
  const [intentado, setIntentado] = useState(false)
  const { error, pendiente, ejecutar } = useAccionEvaluacion(onCerrar)
  const problema = validarMotivoInvalidacion(motivo)
  const mostrar = intentado ? problema : null
  return (
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(ev) => {
        ev.preventDefault()
        setIntentado(true)
        if (!problema) ejecutar(() => invalidarEvaluacionAction(evaluacion.id, motivo), "Evaluación invalidada")
      }}
    >
      <DialogHeader>
        <DialogTitle id={ID_TITULO_INVALIDAR} tabIndex={-1} className="outline-none">
          Invalidar la evaluación
        </DialogTitle>
        <DialogDescription id={`${id}-consecuencias`}>
          «{evaluacion.titulo}» quedará invalidada. No se puede deshacer.
        </DialogDescription>
      </DialogHeader>
      <ul className="list-disc pl-5 text-sm marker:text-muted-foreground" aria-label="Consecuencias de invalidar">
        <li>Los intentos en curso se cierran con lo que alcanzaron a guardar.</li>
        <li>Las solicitudes de plazo pendientes se cancelan.</li>
        <li>La evaluación pasa a solo lectura: no se rinde, no se califica ni se publica.</li>
        <li>Sale de «Por revisar»; sus estadísticas siguen consultables con un aviso.</li>
        <li>Después puedes crear una evaluación sustituta enlazada a esta. Solo se puede invalidar mientras las calificaciones no estén publicadas.</li>
      </ul>
      <Field>
        <FieldLabel htmlFor={`${id}-motivo`}>Motivo</FieldLabel>
        <Textarea
          id={`${id}-motivo`}
          value={motivo}
          maxLength={MOTIVO_INVALIDACION_MAX}
          required
          aria-invalid={mostrar ? true : undefined}
          aria-describedby={`${id}-consecuencias ${id}-motivo-ayuda${mostrar ? ` ${id}-motivo-error` : ""}`}
          onChange={(ev) => setMotivo(ev.target.value)}
        />
        <FieldDescription id={`${id}-motivo-ayuda`}>
          Obligatorio, de {MOTIVO_INVALIDACION_MIN} a {MOTIVO_INVALIDACION_MAX.toLocaleString(LOCALE)} caracteres. Lo ven el tutor, la administración y los estudiantes, y queda en la auditoría.
        </FieldDescription>
      </Field>
      <ErrorFormulario id={`${id}-motivo-error`} mensaje={mostrar} />
      <ErrorFormulario id={`${id}-error`} mensaje={error} />
      <Pie pendiente={pendiente} etiqueta="Invalidar evaluación" destructivo onVolver={() => onCerrar(false)} />
    </form>
  )
}

// ------------------------------------------------------------------ actualizar a la última versión (D-187)
function DialogoActualizarVersion({ evaluacion, pregunta, etiqueta, onCerrar }: { evaluacion: EvaluacionTutorApi; pregunta: PreguntaDeEvaluacionApi; etiqueta: string; onCerrar: (huboCambio?: boolean) => void }) {
  const [motivo, setMotivo] = useState("")
  const { error, pendiente, ejecutar } = useAccionEvaluacion(onCerrar)
  const exigir = evaluacion.permisos.motivoObligatorio
  const invalido = exigir ? !motivoValido(motivo) : motivo.trim() !== "" && !motivoValido(motivo)
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(ev) => {
        ev.preventDefault()
        if (!invalido) ejecutar(() => actualizarVersionAction(evaluacion.id, pregunta.id, motivo, exigir), "Pregunta actualizada a la última versión")
      }}
    >
      <DialogHeader>
        <DialogTitle>Actualizar a la última versión</DialogTitle>
        <DialogDescription>
          {etiqueta} pasa de la versión {pregunta.version} a la {pregunta.versionActualDelBanco} del banco. Solo se puede mientras la evaluación no tenga intentos; después queda fijada.
        </DialogDescription>
      </DialogHeader>
      <TextoLargo className="line-clamp-3 rounded-md border p-2">{pregunta.enunciado}</TextoLargo>
      {(exigir || motivo) && <CampoMotivo id="eval-actualizar" valor={motivo} setValor={setMotivo} obligatorio={exigir} />}
      <ErrorFormulario id="actualizar-error" mensaje={error} />
      <Pie pendiente={pendiente} deshabilitado={invalido} etiqueta="Actualizar versión" onVolver={() => onCerrar(false)} />
    </form>
  )
}

// ------------------------------------------------------------------ preguntas de la evaluación
/** Lista ordenada de preguntas fijas y grupos al azar: orden, puntos y obligatoria (D-191, D-233…D-244). Lo que ya estaba conserva su versión fijada. */
function DialogoPreguntasEvaluacion({ evaluacion, onCerrar }: { evaluacion: EvaluacionTutorApi; onCerrar: (huboCambio?: boolean) => void }) {
  const idBase = useId()
  const [filas, setFilas] = useState<FilaEditable[]>(() => filasIniciales(evaluacion))
  const [banco, setBanco] = useState<{ fase: "cargando" } | { fase: "error"; mensaje: string } | { fase: "listo"; preguntas: PreguntaApi[]; temas: TemaApi[] }>({ fase: "cargando" })
  const [motivo, setMotivo] = useState("")
  const [problema, setProblema] = useState<string | null>(null)
  const { error, setError, pendiente, ejecutar } = useAccionEvaluacion(onCerrar)
  const exigirMotivo = evaluacion.permisos.motivoObligatorio
  const avisoRef = useRef<HTMLDivElement>(null)
  const mensajeError = problema ?? error

  useEffect(() => {
    let vigente = true
    cargarBancoAction(evaluacion.asignatura.id)
      .then((r) => vigente && setBanco(r.ok ? { fase: "listo", preguntas: r.banco.preguntas.filter((p) => !p.archivada), temas: r.banco.temas } : { fase: "error", mensaje: r.mensaje }))
      .catch(() => vigente && setBanco({ fase: "error", mensaje: "No se pudo conectar con el servidor. Inténtalo de nuevo." }))
    return () => {
      vigente = false
    }
  }, [evaluacion.asignatura.id])

  // El foco va al aviso cuando aparece un error (de la validación o del servidor).
  useEffect(() => {
    if (mensajeError) avisoRef.current?.focus()
  }, [mensajeError])

  const bancoPreguntas = banco.fase === "listo" ? banco.preguntas : []
  const ocupadas = new Set(filas.flatMap((f) => idsDeFila(f, bancoPreguntas)))
  const disponibles = bancoPreguntas.filter((p) => !ocupadas.has(p.id))
  const puntosLeidos = filas.map((f) => leerPuntos(f.puntos))
  const cantidades = filas.map((f) => (f.k === "grupo" ? entero(f.cantidad) : 1))
  const hayCantidadInvalida = cantidades.some((c) => c === null)
  const total = sumarPuntos(filas.map((f, i) => (puntosLeidos[i] ?? 0) * (cantidades[i] ?? 0)))
  const vistas = cantidades.reduce<number>((a, c) => a + (c ?? 0), 0)
  const cambiar = (uid: number, parche: Partial<FilaEditable>) => setFilas((fs) => fs.map((x) => (x.uid === uid ? ({ ...x, ...parche } as FilaEditable) : x)))

  const mover = (i: number, delta: -1 | 1) =>
    setFilas((fs) => {
      const j = i + delta
      if (j < 0 || j >= fs.length) return fs
      const copia = [...fs]
      ;[copia[i], copia[j]] = [copia[j]!, copia[i]!]
      return copia
    })

  function guardar(ev: React.FormEvent) {
    ev.preventDefault()
    setError(null)
    // El foco vuelve al aviso aunque el mensaje sea el mismo que la vez anterior.
    const fallar = (m: string | null) => {
      setProblema(m)
      if (m) requestAnimationFrame(() => avisoRef.current?.focus())
    }
    const r = elementosDeFilas(filas)
    if (!r.ok) return fallar(r.mensaje)
    const todos = filas.flatMap((f) => idsDeFila(f, bancoPreguntas))
    if (new Set(todos).size !== todos.length) return fallar("Una pregunta no puede aparecer dos veces en la evaluación (revisa los grupos por tema).")
    const msg = validarElementosEvaluacion(r.elementos, exigirMotivo, motivo)
    fallar(msg)
    if (msg) return
    ejecutar(() => definirPreguntasAction(evaluacion.id, r.elementos, motivo.trim() || null, exigirMotivo), "Preguntas guardadas")
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={guardar} noValidate>
      <DialogHeader>
        <DialogTitle>Preguntas de la evaluación</DialogTitle>
        <DialogDescription>
          El orden de la lista es el orden de la evaluación (si activaste el orden aleatorio, cada intento lo mezcla). Una pregunta que ya estaba conserva su versión; una nueva queda fijada a la última del banco.
        </DialogDescription>
      </DialogHeader>

      <section aria-label="Preguntas de la evaluación" className="flex flex-col gap-2">
        <h3 className="text-sm font-medium tabular-nums">
          En la evaluación ({hayCantidadInvalida ? "—" : vistas} de {MAX_PREGUNTAS_EVALUACION} que ve cada estudiante) · {hayCantidadInvalida ? "—" : textoPuntos(total)} pts
        </h3>
        {filas.length === 0 ? (
          <p className="text-sm text-muted-foreground">Todavía no hay preguntas: añádelas desde el banco.</p>
        ) : (
          <ol className="flex flex-col gap-2">
            {filas.map((f, i) => (
              <li key={f.uid} className="flex min-w-0 flex-col gap-2 rounded-md border p-2">
                <div className="flex flex-wrap items-start gap-2">
                  <span className="text-sm font-medium tabular-nums">{i + 1}.</span>
                  {f.k === "pregunta" ? (
                    <p className="line-clamp-2 min-w-0 flex-1 basis-40 text-sm break-words">{f.enunciado}</p>
                  ) : (
                    <div className="flex min-w-0 flex-1 basis-40 flex-col gap-0.5">
                      <p className="flex flex-wrap items-center gap-2 text-sm break-words">
                        <ToneBadge tone="info">
                          <Shuffle className="size-3" aria-hidden />
                          Al azar
                        </ToneBadge>
                        {f.nombre.trim() || `Grupo ${i + 1}`}
                      </p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {textoSalen(cantidades[i] ?? null, f.total, leerPuntos(f.puntos) ?? 0)}
                        {f.temaNombre ? ` · Tema: ${f.temaNombre}` : ""}
                      </p>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-end gap-3">
                  {f.k === "grupo" && (
                    <Field className="w-full sm:w-48">
                      <FieldLabel htmlFor={`${idBase}-nombre-${f.uid}`}>Nombre del grupo</FieldLabel>
                      <Input id={`${idBase}-nombre-${f.uid}`} value={f.nombre} maxLength={MAX_NOMBRE_GRUPO} placeholder={`Grupo ${i + 1}`} onChange={(ev) => cambiar(f.uid, { nombre: ev.target.value })} />
                    </Field>
                  )}
                  {f.k === "grupo" && (
                    <Field className="w-24">
                      <FieldLabel htmlFor={`${idBase}-cant-${f.uid}`}>Cantidad</FieldLabel>
                      <Input
                        id={`${idBase}-cant-${f.uid}`}
                        inputMode="numeric"
                        value={f.cantidad}
                        aria-label={`Cantidad que sale del grupo ${i + 1}`}
                        aria-invalid={cantidades[i] === null || (cantidades[i] ?? 0) < 1 || (cantidades[i] ?? 0) > f.total ? true : undefined}
                        aria-describedby={mensajeError ? `${idBase}-error` : undefined}
                        onChange={(ev) => cambiar(f.uid, { cantidad: ev.target.value })}
                      />
                    </Field>
                  )}
                  <Field className="w-24">
                    <FieldLabel htmlFor={`${idBase}-puntos-${f.uid}`}>{f.k === "grupo" ? "Puntos c/u" : "Puntos"}</FieldLabel>
                    <Input
                      id={`${idBase}-puntos-${f.uid}`}
                      inputMode="decimal"
                      value={f.puntos}
                      aria-label={f.k === "grupo" ? `Puntos c/u (por pregunta del grupo ${i + 1})` : `Puntos (de la pregunta ${i + 1})`}
                      aria-invalid={puntosLeidos[i] === null ? true : undefined}
                      aria-describedby={mensajeError ? `${idBase}-error` : undefined}
                      onChange={(ev) => cambiar(f.uid, { puntos: ev.target.value })}
                    />
                  </Field>
                  <Casilla id={`${idBase}-obl-${f.uid}`} etiqueta="Obligatoria" nombre={`Obligatoria: ${f.k === "grupo" ? "grupo" : "pregunta"} ${i + 1}`} marcada={f.obligatoria} onChange={(v) => cambiar(f.uid, { obligatoria: v })} />
                  <div className="ml-auto flex gap-1">
                    <Button type="button" variant="ghost" size="icon-sm" className="size-11 sm:size-8" aria-label={`Subir el elemento ${i + 1}`} disabled={i === 0} onClick={() => mover(i, -1)}>
                      <ArrowUp />
                    </Button>
                    <Button type="button" variant="ghost" size="icon-sm" className="size-11 sm:size-8" aria-label={`Bajar el elemento ${i + 1}`} disabled={i === filas.length - 1} onClick={() => mover(i, 1)}>
                      <ArrowDown />
                    </Button>
                    <Button type="button" variant="ghost" size="icon-sm" className="size-11 sm:size-8" aria-label={`Quitar el elemento ${i + 1} de la evaluación`} onClick={() => setFilas((fs) => fs.filter((x) => x.uid !== f.uid))}>
                      <Trash2 />
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section aria-label="Banco de preguntas" className="flex flex-col gap-2">
        <h3 className="text-sm font-medium">Añadir desde el banco</h3>
        <div role="status" aria-live="polite">
          {banco.fase === "cargando" && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              Cargando el banco…
            </p>
          )}
        </div>
        {banco.fase === "error" && <ErrorFormulario id={`${idBase}-banco-error`} mensaje={banco.mensaje} />}
        {banco.fase === "listo" &&
          (disponibles.length === 0 ? (
            <p className="text-sm text-muted-foreground">{banco.preguntas.length === 0 ? "El banco de la asignatura no tiene preguntas." : "Las preguntas del banco ya están en la evaluación o en sus grupos."}</p>
          ) : (
            <ul className="flex max-h-64 flex-col divide-y overflow-y-auto rounded-md border">
              {disponibles.map((q) => (
                <li key={q.id} className="flex min-w-0 items-start gap-2 p-2">
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="line-clamp-2 text-sm break-words">{q.enunciado}</span>
                    <span className="text-xs text-muted-foreground">
                      <TipoBadge tipo={q.tipo} />
                      {q.tema ? ` ${q.tema.nombre}` : ""}
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={vistas >= MAX_PREGUNTAS_EVALUACION}
                    aria-label={`Añadir a la evaluación: ${q.enunciado.slice(0, 80)}`}
                    onClick={() => setFilas((fs) => [...fs, { k: "pregunta", uid: nuevoUid(), preguntaId: q.id, enunciado: q.enunciado, tipo: q.tipo, puntos: aTextoPuntos(1), obligatoria: false }])}
                  >
                    <Plus data-icon="inline-start" />
                    Añadir
                  </Button>
                </li>
              ))}
            </ul>
          ))}
      </section>

      {banco.fase === "listo" && (
        <FormularioGrupo
          idBase={idBase}
          preguntas={banco.preguntas}
          temas={banco.temas}
          ocupadas={ocupadas}
          deshabilitado={vistas >= MAX_PREGUNTAS_EVALUACION}
          onAnadir={(fila) => setFilas((fs) => [...fs, fila])}
        />
      )}

      {exigirMotivo && <CampoMotivo id={`${idBase}-preguntas`} valor={motivo} setValor={setMotivo} obligatorio />}
      <div ref={avisoRef} tabIndex={-1} className="outline-none">
        <ErrorFormulario id={`${idBase}-error`} mensaje={mensajeError} />
      </div>
      <Pie pendiente={pendiente} etiqueta="Guardar preguntas" onVolver={() => onCerrar(false)} />
    </form>
  )
}

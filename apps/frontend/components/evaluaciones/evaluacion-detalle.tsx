"use client"

import { useEffect, useId, useState } from "react"
import Link from "next/link"
import { ArrowDown, ArrowUp, Ban, History, Info, Loader2, Pencil, Plus, RefreshCw, Send, Trash2, Undo2 } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { ToneBadge } from "@/components/status/status-badge"
import { EstadoCursoBadge } from "@/components/cursos/cursos-lista"
import { Pie } from "@/components/cursos/curso-detalle"
import { CampoMotivo } from "@/components/cursos/tutores-curso"
import { DisponibilidadBadge, TextoLargo, useDialogos } from "@/components/actividades/comunes"
import { Casilla, ErrorFormulario, EstadoIntentoBadge, TipoBadge, claseEnlace, useAccionEvaluacion } from "@/components/evaluaciones/comunes"
import { SeccionCalificaciones } from "@/components/evaluaciones/calificacion-evaluacion"
import { DialogoEvaluacion } from "@/components/evaluaciones/formulario-evaluacion"
import { actualizarVersionAction, cambiarEstadoEvaluacionAction, cargarBancoAction, definirPreguntasAction } from "@/lib/evaluaciones/actions"
import {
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
  validarPreguntasEvaluacion,
  type AccionEvaluacion,
  type CalificacionesDeEvaluacionApi,
  type EvaluacionTutorApi,
  type IntentosDeEvaluacionApi,
  type PreguntaApi,
  type PreguntaDeEvaluacionApi,
} from "@/lib/evaluaciones/tipos"
import { etiquetaCampo } from "@/lib/actividades/tipos"

type Dialogo = { t: "editar" } | { t: "estado"; accion: AccionEvaluacion } | { t: "preguntas" } | { t: "actualizar"; pregunta: PreguntaDeEvaluacionApi }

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
  gestiona,
  baseIntento,
}: {
  evaluacion: EvaluacionTutorApi
  intentos: IntentosDeEvaluacionApi | null
  errorIntentos: string | null
  calificaciones: CalificacionesDeEvaluacionApi | null
  errorCalificaciones: string | null
  gestiona: boolean
  baseIntento: string
}) {
  const dlg = useDialogos<Dialogo>()
  const p = e.permisos
  const puede = gestiona && p.gestion && !e.soloLectura
  const d = dlg.d
  const puedePreguntas = puede && p.estructura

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
            <DisponibilidadBadge disponibilidad={e.disponibilidad} />
            <ToneBadge tone="neutral">{etiquetaNavegacion[e.navegacion]}</ToneBadge>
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

      {(e.soloLectura || !gestiona) && (
        <Alert role="note">
          <Ban />
          <AlertTitle>Solo consulta</AlertTitle>
          <AlertDescription>
            {gestiona ? `Con el curso en estado «${e.curso.estadoEtiqueta}» solo puedes consultar la evaluación y sus intentos.` : "Puedes consultar la evaluación y sus intentos; no puedes cambiarlos."}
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
          <p className="text-xs text-muted-foreground">Las horas son de Ecuador (America/Guayaquil).</p>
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
              {e.preguntas.length === 0 ? "Añadir preguntas" : "Editar las preguntas"}
            </Button>
          )}
          {e.preguntas.length === 0 ? (
            <p className="text-sm text-muted-foreground">La evaluación todavía no tiene preguntas.</p>
          ) : (
            <ol className="flex flex-col gap-2">
              {e.preguntas.map((q) => (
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
                    <Button variant="outline" size="sm" className="self-start" onClick={dlg.abrir({ t: "actualizar", pregunta: q })}>
                      <RefreshCw data-icon="inline-start" />
                      Actualizar a la última versión
                    </Button>
                  )}
                </li>
              ))}
            </ol>
          )}
        </CardContent>
      </Card>

      <SeccionIntentos intentos={intentos} error={errorIntentos} baseIntento={baseIntento} />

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
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl" finalFocus={dlg.enfocarFinal}>
          {d?.t === "editar" && <DialogoEvaluacion key={dlg.ultimo?.n} asignaturaId={e.asignatura.id} evaluacion={e} onCerrar={dlg.cerrar} />}
          {d?.t === "estado" && <DialogoEstadoEvaluacion key={dlg.ultimo?.n} accion={d.accion} evaluacion={e} onCerrar={dlg.cerrar} />}
          {d?.t === "preguntas" && <DialogoPreguntasEvaluacion key={dlg.ultimo?.n} evaluacion={e} onCerrar={dlg.cerrar} />}
          {d?.t === "actualizar" && <DialogoActualizarVersion key={dlg.ultimo?.n} evaluacion={e} pregunta={d.pregunta} onCerrar={dlg.cerrar} />}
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
    <Card>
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
      texto: `«${evaluacion.titulo}» se verá a los estudiantes desde el ${evaluacion.fechaPublicacion.texto} (hora de Ecuador), abrirá el ${evaluacion.fechaApertura.texto} y cerrará el ${evaluacion.fechaCierre.texto}. Desde que se publica, cada cambio exige motivo y queda en el historial. Cuando sea visible, las fechas ya no se editan; con intentos hechos tampoco se cambian las preguntas, los puntos, la duración, la navegación ni se bajan los intentos permitidos.`,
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

// ------------------------------------------------------------------ actualizar a la última versión (D-187)
function DialogoActualizarVersion({ evaluacion, pregunta, onCerrar }: { evaluacion: EvaluacionTutorApi; pregunta: PreguntaDeEvaluacionApi; onCerrar: (huboCambio?: boolean) => void }) {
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
          La pregunta {pregunta.orden} pasa de la versión {pregunta.version} a la {pregunta.versionActualDelBanco} del banco. Solo se puede mientras la evaluación no tenga intentos; después queda fijada.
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
interface FilaEditable {
  uid: number
  preguntaId: string
  enunciado: string
  tipo: PreguntaApi["tipo"]
  puntos: string
  obligatoria: boolean
}

let contador = 0

/** Lista ordenada de preguntas: orden, puntos y obligatoria (D-191). Lo que ya estaba conserva su versión fijada. */
function DialogoPreguntasEvaluacion({ evaluacion, onCerrar }: { evaluacion: EvaluacionTutorApi; onCerrar: (huboCambio?: boolean) => void }) {
  const idBase = useId()
  const [filas, setFilas] = useState<FilaEditable[]>(() =>
    evaluacion.preguntas.map((q) => ({ uid: ++contador, preguntaId: q.preguntaId, enunciado: q.enunciado, tipo: q.tipo, puntos: String(q.puntos).replace(".", ","), obligatoria: q.obligatoria })),
  )
  const [banco, setBanco] = useState<{ fase: "cargando" } | { fase: "error"; mensaje: string } | { fase: "listo"; preguntas: PreguntaApi[] }>({ fase: "cargando" })
  const [motivo, setMotivo] = useState("")
  const [problema, setProblema] = useState<string | null>(null)
  const { error, setError, pendiente, ejecutar } = useAccionEvaluacion(onCerrar)
  const exigirMotivo = evaluacion.permisos.motivoObligatorio

  useEffect(() => {
    let vigente = true
    cargarBancoAction(evaluacion.asignatura.id)
      .then((r) => vigente && setBanco(r.ok ? { fase: "listo", preguntas: r.banco.preguntas.filter((p) => !p.archivada) } : { fase: "error", mensaje: r.mensaje }))
      .catch(() => vigente && setBanco({ fase: "error", mensaje: "No se pudo conectar con el servidor. Inténtalo de nuevo." }))
    return () => {
      vigente = false
    }
  }, [evaluacion.asignatura.id])

  const enLista = new Set(filas.map((f) => f.preguntaId))
  const disponibles = banco.fase === "listo" ? banco.preguntas.filter((p) => !enLista.has(p.id)) : []
  const puntosLeidos = filas.map((f) => leerPuntos(f.puntos))
  const total = sumarPuntos(puntosLeidos.filter((n): n is number => n !== null))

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
    if (puntosLeidos.some((n) => n === null)) return setProblema("Los puntos de cada pregunta van de 0,01 a 9.999,99, con hasta 2 decimales.")
    const lista = filas.map((f, i) => ({ preguntaId: f.preguntaId, puntos: puntosLeidos[i]!, obligatoria: f.obligatoria }))
    const msg = validarPreguntasEvaluacion(lista, exigirMotivo, motivo)
    setProblema(msg)
    if (msg) return
    ejecutar(() => definirPreguntasAction(evaluacion.id, lista, motivo.trim() || null, exigirMotivo), "Preguntas guardadas")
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
          En la evaluación ({filas.length} de {MAX_PREGUNTAS_EVALUACION}) · {textoPuntos(total)} pts
        </h3>
        {filas.length === 0 ? (
          <p className="text-sm text-muted-foreground">Todavía no hay preguntas: añádelas desde el banco.</p>
        ) : (
          <ol className="flex flex-col gap-2">
            {filas.map((f, i) => (
              <li key={f.uid} className="flex min-w-0 flex-col gap-2 rounded-md border p-2">
                <div className="flex flex-wrap items-start gap-2">
                  <span className="text-sm font-medium tabular-nums">{i + 1}.</span>
                  <p className="line-clamp-2 min-w-0 flex-1 basis-40 text-sm break-words">{f.enunciado}</p>
                </div>
                <div className="flex flex-wrap items-end gap-3">
                  <Field className="w-24">
                    <FieldLabel htmlFor={`${idBase}-puntos-${f.uid}`}>Puntos</FieldLabel>
                    <Input
                      id={`${idBase}-puntos-${f.uid}`}
                      inputMode="decimal"
                      value={f.puntos}
                      aria-label={`Puntos de la pregunta ${i + 1}`}
                      aria-invalid={puntosLeidos[i] === null ? true : undefined}
                      onChange={(ev) => setFilas((fs) => fs.map((x) => (x.uid === f.uid ? { ...x, puntos: ev.target.value } : x)))}
                    />
                  </Field>
                  <Casilla id={`${idBase}-obl-${f.uid}`} etiqueta="Obligatoria" nombre={`Obligatoria: pregunta ${i + 1}`} marcada={f.obligatoria} onChange={(v) => setFilas((fs) => fs.map((x) => (x.uid === f.uid ? { ...x, obligatoria: v } : x)))} />
                  <div className="ml-auto flex gap-1">
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Subir la pregunta ${i + 1}`} disabled={i === 0} onClick={() => mover(i, -1)}>
                      <ArrowUp />
                    </Button>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Bajar la pregunta ${i + 1}`} disabled={i === filas.length - 1} onClick={() => mover(i, 1)}>
                      <ArrowDown />
                    </Button>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Quitar la pregunta ${i + 1} de la evaluación`} onClick={() => setFilas((fs) => fs.filter((x) => x.uid !== f.uid))}>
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
            <p className="text-sm text-muted-foreground">{banco.preguntas.length === 0 ? "El banco de la asignatura no tiene preguntas." : "Ya añadiste todas las preguntas del banco."}</p>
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
                    disabled={filas.length >= MAX_PREGUNTAS_EVALUACION}
                    aria-label={`Añadir a la evaluación: ${q.enunciado.slice(0, 80)}`}
                    onClick={() => setFilas((fs) => [...fs, { uid: ++contador, preguntaId: q.id, enunciado: q.enunciado, tipo: q.tipo, puntos: "1", obligatoria: false }])}
                  >
                    <Plus data-icon="inline-start" />
                    Añadir
                  </Button>
                </li>
              ))}
            </ul>
          ))}
      </section>

      {exigirMotivo && <CampoMotivo id={`${idBase}-preguntas`} valor={motivo} setValor={setMotivo} obligatorio />}
      <ErrorFormulario id={`${idBase}-error`} mensaje={problema ?? error} />
      <Pie pendiente={pendiente} etiqueta="Guardar preguntas" onVolver={() => onCerrar(false)} />
    </form>
  )
}

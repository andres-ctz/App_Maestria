"use client"

import { LOCALE } from "@/lib/config/region"
import { useEffect, useRef, useState, useTransition } from "react"
import { History, Loader2, Pencil } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { etiquetaGrupoIntento } from "@/lib/evaluaciones/grupos"
import { ToneBadge } from "@/components/status/status-badge"
import { ErrorForm } from "@/components/cursos/curso-detalle"
import { CampoMotivo } from "@/components/cursos/tutores-curso"
import { ListaArchivos, TextoLargo } from "@/components/actividades/comunes"
import { TipoBadge } from "@/components/evaluaciones/comunes"
import { puntuarPreguntaAction } from "@/lib/evaluaciones/actions"
import { puntosInicialesPregunta, puntuacionSinCambios, textoPuntosPregunta } from "@/lib/evaluaciones/calificacion"
import {
  MAX_COMENTARIO_PREGUNTA,
  esAbierta,
  etiquetaTipoPuntuacion,
  exigeMotivoPuntuacion,
  leerPuntosManuales,
  motivoValido,
  textoPuntos,
  urlDescargaRespuesta,
  type IntentoDetalleTutorApi,
  type PreguntaRevisionApi,
} from "@/lib/evaluaciones/tipos"

const ERROR_RED = "No se pudo conectar con el servidor. Inténtalo de nuevo."
const claseResumen = "flex min-h-11 cursor-pointer items-center gap-2 rounded-sm text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:min-h-0"

/**
 * Una pregunta de un intento finalizado, para revisar (§11, fase B). Con `puede` (permiso `revisar` del backend) el tutor da puntos
 * y comentario; sin él (administración, coordinación, curso en consulta o intento en curso) es solo lectura.
 */
export function PreguntaRevision({ intento, q, puede, onActualizado }: { intento: IntentoDetalleTutorApi; q: PreguntaRevisionApi; puede: boolean; onActualizado: (i: IntentoDetalleTutorApi) => void }) {
  const abierta = esAbierta(q.tipo)
  const [editando, setEditando] = useState(false)
  // Una abierta respondida que aún no se ha revisado se presenta lista para puntuar; el resto, tras un botón.
  const mostrarForm = puede && (editando || (abierta && q.respondida && !q.puntuacion))
  const vigentes = q.adjuntos.filter((a) => a.vigente)
  const retirados = q.adjuntos.filter((a) => !a.vigente)
  const idBase = `revision-${q.id}`
  // Tras guardar, el formulario desaparece: el foco pasa al botón para modificar la puntuación de esta tarjeta.
  const botonModificar = useRef<HTMLButtonElement>(null)
  const devolverFoco = useRef(false)
  useEffect(() => {
    if (!mostrarForm && devolverFoco.current) {
      devolverFoco.current = false
      botonModificar.current?.focus()
    }
  }, [mostrarForm])

  return (
    <Card size="sm">
      <CardContent className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium tabular-nums">{q.ordenMostrado}.</span>
          <TipoBadge tipo={q.tipo} />
          {q.grupo && <ToneBadge tone="info">{etiquetaGrupoIntento(q.grupo)}</ToneBadge>}
          {q.obligatoria && <ToneBadge tone="info">Obligatoria</ToneBadge>}
          {!q.respondida ? (
            <ToneBadge tone="neutral">Sin responder</ToneBadge>
          ) : q.correcta === null ? null : (
            <ToneBadge tone={q.correcta ? "success" : "danger"}>{q.correcta ? "Correcta" : "Incorrecta"}</ToneBadge>
          )}
          {q.pendiente && <ToneBadge tone="warning">Por revisar</ToneBadge>}
          {q.puntuacion && <ToneBadge tone="info">{etiquetaTipoPuntuacion[q.puntuacion.tipo]} manual</ToneBadge>}
          <ToneBadge tone="neutral">{textoPuntosPregunta(q)}</ToneBadge>
        </div>
        <TextoLargo>{q.enunciado}</TextoLargo>

        {abierta ? (
          <RespuestaAbierta intentoId={intento.id} q={q} vigentes={vigentes} retirados={retirados} />
        ) : (
          <ul aria-label={`Opciones de la pregunta ${q.ordenMostrado}`} className="flex flex-col gap-0.5 text-sm">
            {q.opciones.map((o) => {
              const marcada = q.elegidas.includes(o.id)
              return (
                <li key={o.id} className="flex flex-wrap items-baseline gap-x-2 break-words">
                  <span aria-hidden>{marcada ? "●" : "○"}</span>
                  <span>{o.texto}</span>
                  {marcada && <span className="text-xs font-medium">(marcada)</span>}
                  {o.correcta && <span className="text-xs font-medium text-success">(correcta)</span>}
                </li>
              )
            })}
          </ul>
        )}

        {q.respuestaModelo && (
          <div className="flex flex-col gap-0.5 rounded-md bg-muted/40 p-2">
            <span className="text-xs text-muted-foreground">Respuesta modelo</span>
            <TextoLargo>{q.respuestaModelo}</TextoLargo>
          </div>
        )}

        {q.puntuacion && !mostrarForm && (
          <div className="flex flex-col gap-0.5 text-xs">
            <span className="break-words text-muted-foreground">
              {etiquetaTipoPuntuacion[q.puntuacion.tipo]} de {q.puntuacion.revisadaPor} · {q.puntuacion.actualizadaEn.texto}
            </span>
            {q.puntuacion.comentario && (
              <>
                <span className="text-muted-foreground">Comentario para el estudiante</span>
                <TextoLargo>{q.puntuacion.comentario}</TextoLargo>
              </>
            )}
          </div>
        )}

        {mostrarForm ? (
          <FormularioPuntuacion
            idBase={idBase}
            intento={intento}
            q={q}
            onCancelar={editando || q.puntuacion ? () => setEditando(false) : undefined}
            onListo={(i) => {
              devolverFoco.current = true
              onActualizado(i)
              setEditando(false)
            }}
          />
        ) : (
          puede && (
            <div>
              <Button ref={botonModificar} size="sm" variant="outline" className="min-h-11 sm:min-h-0" onClick={() => setEditando(true)}>
                <Pencil data-icon="inline-start" />
                {q.puntuacion && abierta && q.respondida ? "Modificar la puntuación" : "Ajustar los puntos"}
                <span className="sr-only"> de la pregunta {q.ordenMostrado}</span>
              </Button>
            </div>
          )
        )}

        {q.historial.length > 0 && <HistorialPuntuacion q={q} />}
      </CardContent>
    </Card>
  )
}

function RespuestaAbierta({ intentoId, q, vigentes, retirados }: { intentoId: string; q: PreguntaRevisionApi; vigentes: PreguntaRevisionApi["adjuntos"]; retirados: PreguntaRevisionApi["adjuntos"] }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-0.5">
        <span className="text-xs text-muted-foreground">Respuesta del estudiante</span>
        {q.texto ? <TextoLargo className="rounded-md border p-2">{q.texto}</TextoLargo> : <p className="text-sm text-muted-foreground">{q.respondida ? "Sin texto; solo archivos." : "No respondió."}</p>}
      </div>
      {(q.adjuntosPermitidos || vigentes.length > 0 || retirados.length > 0) && (
        <div className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">Archivos adjuntos</span>
          {vigentes.length === 0 ? <p className="text-xs text-muted-foreground">Sin archivos.</p> : <ListaArchivos archivos={vigentes} urlDe={(a) => urlDescargaRespuesta(intentoId, a.archivoId)} etiqueta={`Archivos de la pregunta ${q.ordenMostrado}`} />}
          {retirados.length > 0 && (
            <details className="rounded-md border p-2">
              <summary className={claseResumen}>Adjuntos retirados por el estudiante ({retirados.length})</summary>
              <div className="mt-2 flex flex-col gap-1">
                <p className="text-xs text-muted-foreground">Se conservan como retirados: el estudiante los quitó antes de terminar.</p>
                <ListaArchivos archivos={retirados} urlDe={(a) => urlDescargaRespuesta(intentoId, a.archivoId)} etiqueta={`Archivos retirados de la pregunta ${q.ordenMostrado}`} />
              </div>
            </details>
          )}
        </div>
      )}
    </div>
  )
}

function FormularioPuntuacion({ idBase, intento, q, onListo, onCancelar }: { idBase: string; intento: IntentoDetalleTutorApi; q: PreguntaRevisionApi; onListo: (i: IntentoDetalleTutorApi) => void; onCancelar?: () => void }) {
  const abierta = esAbierta(q.tipo)
  const [puntos, setPuntos] = useState(() => puntosInicialesPregunta(q))
  const [comentario, setComentario] = useState(q.puntuacion?.comentario ?? "")
  const [motivo, setMotivo] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pendiente, empezar] = useTransition()
  const valor = leerPuntosManuales(puntos, q.puntos)
  const exigirMotivo = exigeMotivoPuntuacion(q.tipo, q.respondida, intento.calificacionesPublicadas)
  const motivoMal = exigirMotivo ? !motivoValido(motivo) : motivo.trim() !== "" && !motivoValido(motivo)
  const sinCambios = valor !== null && puntuacionSinCambios(q, valor, comentario)
  const invalido = valor === null || motivoMal || comentario.length > MAX_COMENTARIO_PREGUNTA

  function guardar(e: React.FormEvent) {
    e.preventDefault()
    if (invalido || valor === null) return
    setError(null)
    empezar(async () => {
      let r
      try {
        r = await puntuarPreguntaAction(intento.id, q.id, { puntos: valor, comentario: comentario.trim() || null, motivo: motivo.trim() || null }, q.puntos, exigirMotivo)
      } catch {
        r = { ok: false as const, mensaje: ERROR_RED }
      }
      if (!r.ok) {
        setError(r.mensaje)
        return
      }
      toast.success(`Puntuación de la pregunta ${q.ordenMostrado} guardada`)
      onListo(r.intento)
    })
  }

  return (
    <form noValidate className="flex flex-col gap-3 rounded-md border p-3" onSubmit={guardar} aria-label={`Puntuación de la pregunta ${q.ordenMostrado}`}>
      {!abierta && (
        <p className="text-xs text-muted-foreground">
          Se registrará como ajuste a la puntuación automática (se propone la actual). Exige motivo y queda en el historial; la fotografía del intento no cambia.
        </p>
      )}
      {abierta && !q.respondida && <p className="text-xs text-muted-foreground">La pregunta quedó sin responder y vale 0 de forma automática. Darle puntos exige motivo.</p>}
      <Field>
        <FieldLabel htmlFor={`${idBase}-puntos`}>Puntos (0 a {textoPuntos(q.puntos)})</FieldLabel>
        <Input
          id={`${idBase}-puntos`}
          inputMode="decimal"
          autoComplete="off"
          value={puntos}
          disabled={pendiente}
          aria-invalid={puntos !== "" && valor === null ? true : undefined}
          aria-describedby={`${idBase}-puntos-ayuda`}
          className="max-w-32 tabular-nums"
          onChange={(e) => setPuntos(e.target.value)}
        />
        <FieldDescription id={`${idBase}-puntos-ayuda`}>
          {puntos !== "" && valor === null ? `Escribe un número de 0 a ${textoPuntos(q.puntos)}, con hasta 2 decimales (por ejemplo, 1,5).` : "Hasta 2 decimales; acepta coma o punto."}
        </FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor={`${idBase}-comentario`}>Comentario para el estudiante (opcional)</FieldLabel>
        <Textarea id={`${idBase}-comentario`} value={comentario} maxLength={MAX_COMENTARIO_PREGUNTA} rows={3} disabled={pendiente} aria-describedby={`${idBase}-comentario-ayuda`} onChange={(e) => setComentario(e.target.value)} />
        <FieldDescription id={`${idBase}-comentario-ayuda`}>
          {comentario.length.toLocaleString(LOCALE)} de {MAX_COMENTARIO_PREGUNTA.toLocaleString(LOCALE)} caracteres. Lo verá al publicarse las calificaciones.
        </FieldDescription>
      </Field>
      {(exigirMotivo || motivo) && <CampoMotivo id={idBase} valor={motivo} setValor={setMotivo} obligatorio={exigirMotivo} />}
      <ErrorForm mensaje={error} />
      <div className="flex flex-wrap justify-end gap-2">
        {onCancelar && (
          <Button type="button" variant="ghost" className="min-h-11 sm:min-h-0" disabled={pendiente} onClick={onCancelar}>
            Cancelar
          </Button>
        )}
        <Button type="submit" className="min-h-11 sm:min-h-0" disabled={pendiente || invalido || sinCambios}>
          {pendiente && <Loader2 data-icon="inline-start" className="animate-spin" />}
          Guardar puntuación
        </Button>
      </div>
    </form>
  )
}

function HistorialPuntuacion({ q }: { q: PreguntaRevisionApi }) {
  return (
    <details className="rounded-md border p-2">
      <summary className={claseResumen}>
        <History className="size-4 shrink-0" aria-hidden />
        Historial de la puntuación ({q.historial.length})
      </summary>
      <ul className="mt-2 flex flex-col divide-y rounded-md border">
        {q.historial.map((h) => (
          <li key={h.version} className="flex flex-col gap-0.5 p-2 text-xs">
            <span className="text-sm font-medium break-words tabular-nums">
              {etiquetaTipoPuntuacion[h.tipo]} · {h.cambiadoEn.texto}
            </span>
            <span className="break-words text-muted-foreground">
              Por {h.cambiadoPor} · {h.puntosAntes === null ? "" : `${textoPuntos(h.puntosAntes)} → `}
              {textoPuntos(h.puntosDespues)} de {textoPuntos(q.puntos)} pts
            </span>
            {h.comentario && (
              <span className="break-words">
                <span className="text-muted-foreground">Comentario: </span>
                {h.comentario}
              </span>
            )}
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
  )
}

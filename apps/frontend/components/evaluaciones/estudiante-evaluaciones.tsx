"use client"

import { ZONA_HORARIA, ETIQUETA_ZONA } from "@/lib/config/region"
import { useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { CalendarDays, Clock, Info, ListChecks, Loader2, OctagonX, Play } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { ToneBadge } from "@/components/status/status-badge"
import { EstadoCursoBadge } from "@/components/cursos/cursos-lista"
import { DisponibilidadBadge, ListaArchivos, TextoLargo } from "@/components/actividades/comunes"
import { ErrorFormulario, claseEnlace } from "@/components/evaluaciones/comunes"
import { aprueba } from "@/lib/actividades/tipos"
import { iniciarIntentoAction } from "@/lib/evaluaciones/actions"
import {
  etiquetaNavegacion,
  etiquetaOrigenFinEstudiante,
  textoDuracion,
  textoIntentos,
  textoMotivoSinInicio,
  textoNota,
  urlDescargaRetroalimentacionEvaluacion,
  type CalificacionEstudianteEvaluacionApi,
  type EvaluacionEstudianteApi,
  type MisEvaluacionesApi,
  type ResumenEstudianteApi,
} from "@/lib/evaluaciones/tipos"

const href = (id: string) => `/estudiante/evaluaciones/${encodeURIComponent(id)}`
const hrefIntento = (evaluacionId: string, intentoId: string) => `${href(evaluacionId)}/intentos/${encodeURIComponent(intentoId)}`

/** D-246, D-250: insignias de plazo extendido, tiempo adicional e invalidada; solo lo que envía el backend (D-232), sin el motivo de la extensión (D-178). */
function InsigniasPlazo({ e }: { e: Pick<ResumenEstudianteApi, "plazoExtendido" | "cierreOriginal" | "tiempoAdicional" | "invalidada"> }) {
  return (
    <>
      {e.invalidada && <ToneBadge tone="danger">Invalidada</ToneBadge>}
      {e.plazoExtendido && <ToneBadge tone="info">Plazo extendido</ToneBadge>}
      {e.tiempoAdicional > 0 && <ToneBadge tone="info">Tiempo adicional: {e.tiempoAdicional} min</ToneBadge>}
    </>
  )
}

/** Evaluaciones publicadas de los cursos del estudiante, por curso (D-189). Las no visibles todavía no aparecen. */
export function MisEvaluacionesLista({ cursos }: { cursos: MisEvaluacionesApi["cursos"] }) {
  const hay = cursos.some((c) => c.evaluaciones.length > 0)
  if (!hay) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ListChecks />
          </EmptyMedia>
          <EmptyTitle>Todavía no hay evaluaciones</EmptyTitle>
          <EmptyDescription>Cuando tus tutores publiquen evaluaciones en las asignaturas de tu curso, las verás aquí.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <div className="flex flex-col gap-6">
      {cursos.map((c) => (
        <section key={c.id} aria-labelledby={`curso-${c.id}`} className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={`curso-${c.id}`} className="text-lg font-semibold tracking-tight break-words">
              {c.nombre}
            </h2>
            <EstadoCursoBadge estado={c.estado} etiqueta={c.estadoEtiqueta} />
          </div>
          {c.soloLectura && (
            <Alert role="note">
              <Info />
              <AlertDescription>Con el curso en estado «{c.estadoEtiqueta}» solo puedes consultar las evaluaciones, no rendirlas.</AlertDescription>
            </Alert>
          )}
          {c.evaluaciones.length === 0 ? (
            <p className="text-sm text-muted-foreground">Este curso todavía no tiene evaluaciones visibles.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {c.evaluaciones.map((e) => (
                <li key={e.id}>
                  <FilaEvaluacion e={e} />
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  )
}

function FilaEvaluacion({ e }: { e: ResumenEstudianteApi }) {
  const motivo = textoMotivoSinInicio(e.motivoSinInicio)
  return (
    <Card size="sm">
      <CardContent className="flex min-w-0 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="min-w-0 text-sm font-medium break-words">
            <Link href={href(e.id)} className={claseEnlace}>
              {e.titulo}
            </Link>
          </h3>
          {!e.invalidada && <DisponibilidadBadge disponibilidad={e.disponibilidad} />}
          {e.intentoEnCursoId && <ToneBadge tone="info">Intento en curso</ToneBadge>}
          <InsigniasPlazo e={e} />
          {e.nota !== null && (
            <ToneBadge tone={aprueba(e.nota) ? "success" : "warning"}>
              <span className="tabular-nums">Nota {textoNota(e.nota)}</span>
            </ToneBadge>
          )}
        </div>
        <p className="text-xs break-words text-muted-foreground">{e.asignatura.nombre}</p>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
          <span className="flex items-center gap-1">
            <CalendarDays className="size-3.5" aria-hidden />
            Abre el {e.fechaApertura.texto} · cierra el {e.fechaCierre.texto}
          </span>
          <span className="flex items-center gap-1">
            <Clock className="size-3.5" aria-hidden />
            {textoDuracion(e.duracionMinutos)}
          </span>
          <span>{textoIntentos(e.intentosUsados, e.intentosMaximos)}</span>
          <span>
            {e.totalPreguntas} {e.totalPreguntas === 1 ? "pregunta" : "preguntas"}
          </span>
        </p>
        {e.intentoEnCursoId ? (
          <Button size="sm" className="self-start" render={<Link href={hrefIntento(e.id, e.intentoEnCursoId)} />}>
            <Play data-icon="inline-start" />
            Continuar
          </Button>
        ) : (
          !e.puedeIniciar && motivo && <p className="text-xs text-muted-foreground">{motivo}</p>
        )}
      </CardContent>
    </Card>
  )
}

/** Detalle de una evaluación del estudiante: ventana, reglas, intentos e inicio (con confirmación: el tiempo corre desde que inicia). */
export function MiEvaluacionDetalle({ evaluacion: e, ahoraIso }: { evaluacion: EvaluacionEstudianteApi; ahoraIso: string }) {
  const router = useRouter()
  const [confirmando, setConfirmando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pendiente, empezar] = useTransition()
  const ahora = Date.parse(ahoraIso)
  const motivo = textoMotivoSinInicio(e.motivoSinInicio)

  function iniciar() {
    setError(null)
    empezar(async () => {
      try {
        const r = await iniciarIntentoAction(e.id)
        if (!r.ok) {
          setError(r.mensaje)
          toast.error("No se pudo iniciar", { description: r.mensaje })
          return
        }
        router.push(hrefIntento(e.id, r.intentoId))
      } catch {
        setError("No se pudo conectar con el servidor. Inténtalo de nuevo.")
      }
    })
  }

  return (
    <article aria-labelledby="titulo-evaluacion" className="flex flex-col gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 id="titulo-evaluacion" className="text-2xl font-semibold tracking-tight text-balance break-words">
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
          {e.intentoEnCursoId && <ToneBadge tone="info">Intento en curso</ToneBadge>}
          <InsigniasPlazo e={e} />
        </div>
      </div>

      {e.invalidada && (
        <Alert variant="destructive" role="note">
          <OctagonX />
          <AlertTitle>Evaluación invalidada</AlertTitle>
          <AlertDescription className="break-words">Evaluación invalidada el {e.invalidada.en.texto} · {e.invalidada.motivo}</AlertDescription>
        </Alert>
      )}

      {e.calificacion && <TuCalificacion c={e.calificacion} />}

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Antes de empezar</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <dl className="grid gap-3 sm:grid-cols-2">
            <Dato t="Abre el" v={e.fechaApertura.texto} />
            <Dato t="Cierra el" v={e.fechaCierre.texto} />
            {e.plazoExtendido && e.cierreOriginal && <Dato t="Cierre original" v={e.cierreOriginal.texto} />}
            <Dato t="Duración" v={e.tiempoAdicional > 0 ? `${textoDuracion(e.duracionMinutos)} (incluye ${e.tiempoAdicional} min adicionales)` : textoDuracion(e.duracionMinutos)} />
            <Dato t="Preguntas" v={String(e.totalPreguntas)} />
            <Dato t="Intentos" v={textoIntentos(e.intentosUsados, e.intentosMaximos)} />
            <Dato t="Navegación" v={e.navegacion === "libre" ? `${etiquetaNavegacion.libre}: puedes ir y volver entre preguntas` : `${etiquetaNavegacion.secuencial}: no puedes volver a una pregunta anterior`} />
          </dl>
          <p className="text-xs text-muted-foreground">Las horas se muestran en {ETIQUETA_ZONA} ({ZONA_HORARIA}). El tiempo corre desde que inicias y no se detiene si sales; nunca pasa de la hora de cierre.</p>
          {e.instrucciones && (
            <div className="flex flex-col gap-1">
              <h3 className="text-sm font-medium">Instrucciones</h3>
              <TextoLargo>{e.instrucciones}</TextoLargo>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="flex flex-col gap-2">
        {e.intentoEnCursoId ? (
          <Button className="self-start" render={<Link href={hrefIntento(e.id, e.intentoEnCursoId)} />}>
            <Play data-icon="inline-start" />
            Continuar el intento
          </Button>
        ) : e.puedeIniciar ? (
          <Button className="self-start" onClick={() => setConfirmando(true)}>
            <Play data-icon="inline-start" />
            Iniciar la evaluación
          </Button>
        ) : (
          motivo && (
            <Alert role="note">
              <Info />
              <AlertDescription>{motivo}</AlertDescription>
            </Alert>
          )
        )}
        <ErrorFormulario id="iniciar-error" mensaje={confirmando ? null : error} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Tus intentos ({e.intentos.length})</h2>
          </CardTitle>
          <CardDescription>Lo que veas de cada intento depende de lo que haya configurado tu tutor.</CardDescription>
        </CardHeader>
        <CardContent>
          {e.intentos.length === 0 ? (
            <p className="text-sm text-muted-foreground">Todavía no iniciaste ningún intento.</p>
          ) : (
            <ul className="flex flex-col divide-y rounded-md border">
              {e.intentos.map((i) => {
                const vencido = i.estado === "en_curso" && Date.parse(i.limiteEn.iso) <= ahora
                return (
                  <li key={i.id} className="flex min-w-0 flex-col gap-1 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={hrefIntento(e.id, i.id)} className={`${claseEnlace} text-sm font-medium`}>
                        Intento {i.numero}
                      </Link>
                      {e.calificacion?.intentoNumero === i.numero && <ToneBadge tone="info">Cuenta para tu nota</ToneBadge>}
                      {i.estado === "finalizado" ? <ToneBadge tone="success">Finalizado</ToneBadge> : vencido ? <ToneBadge tone="warning">Tiempo agotado</ToneBadge> : <ToneBadge tone="info">En curso</ToneBadge>}
                    </div>
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
                      <span>Inició el {i.iniciadoEn.texto}</span>
                      {i.finalizadoEn && <span>Terminó el {i.finalizadoEn.texto}</span>}
                      {i.origenFin && <span>{etiquetaOrigenFinEstudiante[i.origenFin]}</span>}
                    </p>
                  </li>
                )
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <Dialog open={confirmando} onOpenChange={(o) => !pendiente && setConfirmando(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>¿Iniciar la evaluación?</DialogTitle>
            <DialogDescription>
              Tendrás {textoDuracion(e.duracionMinutos)} desde este momento (o hasta el cierre, si llega antes). El tiempo no se detiene si sales o cierras la página; puedes volver a «Continuar». Esto usa un intento de {e.intentosMaximos}.
            </DialogDescription>
          </DialogHeader>
          <ErrorFormulario id="confirmar-error" mensaje={error} />
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={pendiente} onClick={() => setConfirmando(false)}>
              Todavía no
            </Button>
            <Button type="button" disabled={pendiente} onClick={iniciar}>
              {pendiente && <Loader2 data-icon="inline-start" className="animate-spin" />}
              Iniciar ahora
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </article>
  )
}

/** La calificación publicada de la evaluación (D-197, D-213): solo se muestra lo que llega del servidor (D-232). */
function TuCalificacion({ c }: { c: CalificacionEstudianteEvaluacionApi }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Tu calificación</h2>
        </CardTitle>
        <CardDescription>Publicada el {c.publicadaEn.texto}. Escala de 0 a 100; la nota mínima de aprobación es 70.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="text-3xl font-semibold tabular-nums">{textoNota(c.nota)}</span>
          <span className="text-sm text-muted-foreground">de 100</span>
          {c.noRendida ? <ToneBadge tone="neutral">No rendida</ToneBadge> : <ToneBadge tone={aprueba(c.nota) ? "success" : "warning"}>{aprueba(c.nota) ? "Alcanza la nota mínima" : "Por debajo de la nota mínima"}</ToneBadge>}
        </div>
        <p className="text-sm">
          {c.noRendida ? "Tu tutor registró esta evaluación como no rendida." : c.intentoNumero !== null ? `Cuenta tu intento ${c.intentoNumero}.` : null}
        </p>
        {c.retroalimentacion && (
          <div className="flex flex-col gap-1">
            <h3 className="text-sm font-medium">Retroalimentación</h3>
            <TextoLargo>{c.retroalimentacion}</TextoLargo>
          </div>
        )}
        {c.archivos.length > 0 && (
          <div className="flex flex-col gap-1">
            <h3 className="text-sm font-medium">Archivos de tu tutor</h3>
            <ListaArchivos archivos={c.archivos} urlDe={(x) => urlDescargaRetroalimentacionEvaluacion(c.calificacionId, x.archivoId)} etiqueta="Archivos de la retroalimentación" />
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function Dato({ t, v }: { t: string; v: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{t}</dt>
      <dd className="text-sm break-words tabular-nums">{v}</dd>
    </div>
  )
}

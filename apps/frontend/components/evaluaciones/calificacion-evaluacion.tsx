"use client"

import { LOCALE, ETIQUETA_ZONA } from "@/lib/config/region"
import { useEffect, useRef, useState, useTransition } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Ban, History, Info, Loader2, Paperclip, Pencil, Send, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { ToneBadge } from "@/components/status/status-badge"
import { ErrorForm, Pie } from "@/components/cursos/curso-detalle"
import { CampoMotivo } from "@/components/cursos/tutores-curso"
import { ListaArchivos, TextoLargo, useDialogos } from "@/components/actividades/comunes"
import { claseEnlace } from "@/components/evaluaciones/comunes"
import {
  calificarEstudianteAction,
  cargarCalificacionEstudianteAction,
  publicarCalificacionesEvaluacionAction,
  quitarArchivoCalificacionAction,
  registrarNoRendidaAction,
} from "@/lib/evaluaciones/actions"
import {
  contarSinRendir,
  etiquetaIntentoCalificacion,
  exigeMotivoCalificacion,
  intentoElegible,
  intentoInicialCalificacion,
  puedeCalificarEstudiante,
  puedeRegistrarNoRendida,
  tienePlazoExtendido,
  razonIntentoNoElegible,
  textoBloqueoPublicacion,
  textoNotaFinal,
  tonoEstadoCalificacion,
} from "@/lib/evaluaciones/calificacion"
import { subirArchivoRetroalimentacionEvaluacion } from "@/lib/evaluaciones/subida-cliente"
import {
  MAX_ARCHIVOS_RETROALIMENTACION,
  MAX_RETROALIMENTACION_EVALUACION,
  aCalificacionEvaluacionDetalle,
  etiquetaEstadoCalificacion,
  motivoValido,
  textoNota,
  urlDescargaRetroalimentacionEvaluacion,
  type CalificacionEvaluacionApi,
  type CalificacionEvaluacionDetalleApi,
  type CalificacionesDeEvaluacionApi,
  type EstadoCalificacionEstudiante,
  type EstudianteCalificacionApi,
} from "@/lib/evaluaciones/tipos"
import { ACCEPT_ENTREGA, TEXTO_FORMATOS, aprueba, nombrePersona, problemaDeArchivo, tamanoLegible } from "@/lib/actividades/tipos"
import { TAMANO_MAXIMO_MB } from "@/lib/postulaciones/tipos"

const ERROR_RED = "No se pudo conectar con el servidor. Inténtalo de nuevo."
const claseResumen = "flex min-h-11 cursor-pointer items-center gap-2 rounded-sm text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:min-h-0"
const claseBoton = "min-h-11 sm:min-h-0"

type Dialogo = { t: "calificar"; e: EstudianteCalificacionApi } | { t: "no-rendida"; e: EstudianteCalificacionApi | null } | { t: "publicar" }

/**
 * «Estudiantes y calificaciones» de una evaluación (§11, fase B). Con `gestiona` y el permiso `calificar` del backend, el tutor
 * confirma el intento que cuenta, registra «No rendida» y publica; sin ellos (administración, coordinación o curso en consulta)
 * es solo lectura, sin ningún botón (D-231).
 */
export function SeccionCalificaciones({
  evaluacionId,
  datos,
  error,
  baseIntento,
  gestiona,
}: {
  evaluacionId: string
  datos: CalificacionesDeEvaluacionApi | null
  error: string | null
  baseIntento: string
  gestiona: boolean
}) {
  const dlg = useDialogos<Dialogo>()
  const router = useRouter()
  // El diálogo de calificar puede cerrarse con Escape o clic fuera: el cambio se recuerda aquí para refrescar en cualquier cierre.
  const huboCambioRef = useRef(false)
  const d = dlg.d
  const p = datos?.permisos
  const puede = gestiona && !!p?.calificar
  const publicadas = !!datos?.publicadasEn
  const sinRendir = datos ? contarSinRendir(datos.estudiantes) : 0
  const bloqueo = p ? textoBloqueoPublicacion(p.bloqueoPublicacion) : null

  return (
    <Card id="estudiantes-y-calificaciones" className="scroll-mt-20">
      <CardHeader>
        <CardTitle>
          <h2 ref={dlg.encabezado} tabIndex={-1} className="outline-none">
            Estudiantes y calificaciones{datos ? ` (${datos.estudiantes.length})` : ""}
          </h2>
        </CardTitle>
        <CardDescription>
          La nota de cada estudiante es la final del intento que cuenta, que confirma el tutor con las preguntas abiertas ya revisadas. Todas las calificaciones se publican a la vez.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {error && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {datos && (
          <>
            {p?.avisoSoloLectura && (
              <Alert role="note">
                <Ban />
                <AlertTitle>Solo consulta</AlertTitle>
                <AlertDescription>{p.avisoSoloLectura}</AlertDescription>
              </Alert>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <ToneBadge tone={publicadas ? "success" : "neutral"}>{publicadas ? `Publicadas el ${datos.publicadasEn!.texto}` : "Sin publicar"}</ToneBadge>
              <span className="text-xs text-muted-foreground">Cierre vigente: {datos.evaluacion.cierreVigente.texto} ({ETIQUETA_ZONA})</span>
            </div>
            <ResumenEstados resumen={datos.resumen} />

            {puede && (
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap gap-2">
                  {p!.registrarNoRendida && sinRendir > 0 && (
                    <Button variant="outline" className={claseBoton} onClick={dlg.abrir({ t: "no-rendida", e: null })}>
                      <Ban data-icon="inline-start" />
                      «No rendida» a todos los que faltan ({sinRendir})
                    </Button>
                  )}
                  {!publicadas && (
                    <Button className={claseBoton} disabled={!p!.publicar} aria-describedby={bloqueo ? "bloqueo-publicacion" : undefined} onClick={dlg.abrir({ t: "publicar" })}>
                      <Send data-icon="inline-start" />
                      Publicar calificaciones
                    </Button>
                  )}
                </div>
                {bloqueo && !publicadas && (
                  <p id="bloqueo-publicacion" className="flex items-start gap-1.5 text-xs text-muted-foreground">
                    <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                    {bloqueo}
                  </p>
                )}
              </div>
            )}

            {datos.estudiantes.length === 0 ? (
              <p className="text-sm text-muted-foreground">No hay estudiantes matriculados en el curso.</p>
            ) : (
              <ul aria-label="Estudiantes y calificaciones" className="flex flex-col divide-y rounded-md border">
                {datos.estudiantes.map((e) => (
                  <li key={e.matriculaId} className="flex min-w-0 flex-col gap-2 p-3">
                    <FilaEstudiante e={e} baseIntento={baseIntento} cierreGeneral={datos.evaluacion.cierreVigente} />
                    {puede && (
                      <div className="flex flex-wrap gap-2">
                        {puedeCalificarEstudiante(e) && (
                          <Button size="sm" variant="outline" className={claseBoton} onClick={dlg.abrir({ t: "calificar", e })}>
                            <Pencil data-icon="inline-start" />
                            {e.calificacion ? "Modificar la calificación" : "Calificar"}
                            <span className="sr-only"> de {nombrePersona(e.estudiante)}</span>
                          </Button>
                        )}
                        {p!.registrarNoRendida && e.estado === "sin_rendir" && e.plazoAbierto && (
                          <>
                            <Button size="sm" variant="ghost" className={`${claseBoton} aria-disabled:pointer-events-none aria-disabled:opacity-50`} aria-disabled="true" aria-describedby={`plazo-abierto-${e.matriculaId}`}>
                              <Ban data-icon="inline-start" />
                              No rendida
                              <span className="sr-only"> a {nombrePersona(e.estudiante)}</span>
                            </Button>
                            <span id={`plazo-abierto-${e.matriculaId}`} className="self-center text-xs text-muted-foreground">
                              Su plazo sigue abierto: todavía no se le puede registrar «No rendida».
                            </span>
                          </>
                        )}
                        {puedeRegistrarNoRendida(e, p!) && (
                          <Button size="sm" variant="ghost" className={claseBoton} onClick={dlg.abrir({ t: "no-rendida", e })}>
                            <Ban data-icon="inline-start" />
                            No rendida
                            <span className="sr-only"> a {nombrePersona(e.estudiante)}</span>
                          </Button>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </CardContent>

      <Dialog open={dlg.abierto} onOpenChange={(o) => {
        if (o) return
        dlg.cerrar()
        if (huboCambioRef.current) {
          huboCambioRef.current = false
          router.refresh()
        }
      }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl" finalFocus={dlg.enfocarFinal}>
          {datos && d?.t === "calificar" && <DialogoCalificar key={dlg.ultimo?.n} evaluacionId={evaluacionId} e={d.e} publicadas={publicadas} onCerrar={dlg.cerrar} onCambio={() => (huboCambioRef.current = true)} />}
          {datos && d?.t === "no-rendida" && <DialogoNoRendida key={dlg.ultimo?.n} evaluacionId={evaluacionId} e={d.e} cantidad={sinRendir} publicadas={publicadas} onCerrar={dlg.cerrar} />}
          {datos && d?.t === "publicar" && <DialogoPublicar key={dlg.ultimo?.n} evaluacionId={evaluacionId} datos={datos} onCerrar={dlg.cerrar} />}
        </DialogContent>
      </Dialog>
    </Card>
  )
}

function ResumenEstados({ resumen }: { resumen: CalificacionesDeEvaluacionApi["resumen"] }) {
  const estados = (Object.keys(etiquetaEstadoCalificacion) as EstadoCalificacionEstudiante[]).filter((k) => resumen[k] > 0)
  if (resumen.total === 0) return null
  return (
    <dl aria-label="Resumen por estado" className="flex flex-wrap gap-x-5 gap-y-1">
      {estados.map((k) => (
        <div key={k} className="flex items-baseline gap-1.5">
          <dt className="text-xs text-muted-foreground">{etiquetaEstadoCalificacion[k]}</dt>
          <dd className="text-sm font-medium tabular-nums">{resumen[k]}</dd>
        </div>
      ))}
    </dl>
  )
}

function FilaEstudiante({ e, baseIntento, cierreGeneral }: { e: EstudianteCalificacionApi; baseIntento: string; cierreGeneral: { iso: string } }) {
  const c = e.calificacion
  const vigentes = c?.archivos.filter((a) => a.vigente) ?? []
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 text-sm font-medium break-words">{nombrePersona(e.estudiante)}</span>
        <ToneBadge tone={tonoEstadoCalificacion[e.estado]}>{etiquetaEstadoCalificacion[e.estado]}</ToneBadge>
        {e.hayIntentoPosterior && <ToneBadge tone="warning">Intento posterior al que cuenta</ToneBadge>}
        {tienePlazoExtendido(e, cierreGeneral) && <ToneBadge tone="info" className="h-auto whitespace-normal">Plazo abierto hasta {e.cierreEfectivo!.texto}</ToneBadge>}
      </div>
      {c && (
        <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm tabular-nums">
          <span className="text-lg font-semibold">{textoNota(c.nota)}</span>
          <span className="text-xs text-muted-foreground">de 100</span>
          {c.noRendida ? <ToneBadge tone="danger">No rendida</ToneBadge> : <ToneBadge tone={aprueba(c.nota) ? "success" : "warning"}>{aprueba(c.nota) ? "Alcanza la mínima" : "Por debajo de 70"}</ToneBadge>}
          {c.intentoNumero !== null && <span className="text-xs text-muted-foreground">Cuenta el intento {c.intentoNumero}</span>}
        </p>
      )}
      {e.intentos.length > 0 && (
        <ul aria-label={`Intentos de ${nombrePersona(e.estudiante)}`} className="flex flex-col gap-0.5 text-xs">
          {e.intentos.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
              <Link href={`${baseIntento}/${encodeURIComponent(i.id)}`} className={`${claseEnlace} inline-flex min-h-11 items-center font-medium sm:min-h-0`}>
                Intento {i.numero}
                <span className="sr-only"> de {nombrePersona(e.estudiante)}: revisar</span>
              </Link>
              <span className="text-muted-foreground">
                {i.estado === "en_curso" ? "En curso" : i.pendientes ? `${i.pendientes} abierta${i.pendientes === 1 ? "" : "s"} por revisar` : textoNotaFinal(i.notaFinal)}
              </span>
              {i.cuenta && <ToneBadge tone="info">Cuenta</ToneBadge>}
            </li>
          ))}
        </ul>
      )}
      {c?.retroalimentacion && (
        <div className="flex flex-col gap-0.5">
          <span className="text-xs text-muted-foreground">Retroalimentación</span>
          <TextoLargo>{c.retroalimentacion}</TextoLargo>
        </div>
      )}
      {vigentes.length > 0 && <ListaArchivos archivos={vigentes} urlDe={(a) => urlDescargaRetroalimentacionEvaluacion(c!.id, a.archivoId)} etiqueta={`Archivos de retroalimentación de ${nombrePersona(e.estudiante)}`} />}
    </div>
  )
}

// ------------------------------------------------------------------ calificar a un estudiante
function DialogoCalificar({ evaluacionId, e, publicadas, onCerrar, onCambio }: { evaluacionId: string; e: EstudianteCalificacionApi; publicadas: boolean; onCerrar: (huboCambio?: boolean) => void; onCambio: () => void }) {
  const router = useRouter()
  const [detalle, setDetalle] = useState<CalificacionEvaluacionDetalleApi | null>(null)
  const [cargando, setCargando] = useState(!!e.calificacion)
  const [errorCarga, setErrorCarga] = useState<string | null>(null)
  const [huboCambio, setHuboCambio] = useState(false)
  const c: CalificacionEvaluacionApi | null = detalle ?? e.calificacion

  async function cargar() {
    try {
      const r = await cargarCalificacionEstudianteAction(evaluacionId, e.matriculaId)
      if (r.ok) {
        setDetalle(r.calificacion)
        setErrorCarga(null)
      } else setErrorCarga(r.mensaje)
    } catch {
      setErrorCarga(ERROR_RED)
    }
  }

  useEffect(() => {
    // Solo se pide el detalle si ya hay calificación: sin ella el backend responde 404.
    if (!e.calificacion) return
    let vigente = true
    cargarCalificacionEstudianteAction(evaluacionId, e.matriculaId)
      .then((r) => {
        if (!vigente) return
        if (r.ok) setDetalle(r.calificacion)
        else setErrorCarga(r.mensaje)
      })
      .catch(() => vigente && setErrorCarga(ERROR_RED))
      .finally(() => vigente && setCargando(false))
    return () => {
      vigente = false
    }
  }, [evaluacionId, e.matriculaId, e.calificacion])

  const algunoElegible = e.intentos.some(intentoElegible)
  const cerrar = () => {
    onCerrar(huboCambio)
    if (huboCambio) router.refresh()
  }

  return (
    <div className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle>Calificar a {nombrePersona(e.estudiante)}</DialogTitle>
        <DialogDescription>
          La nota (sobre 100, mínima 70) es la final del intento que elijas.{" "}
          {publicadas ? "Las calificaciones ya están publicadas: el estudiante verá el cambio al guardar." : "El estudiante la verá cuando se publiquen las calificaciones."}
        </DialogDescription>
      </DialogHeader>

      <div role="status" aria-live="polite" className="text-xs text-muted-foreground">
        {cargando && "Cargando la calificación…"}
      </div>
      {errorCarga && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{errorCarga}</AlertDescription>
        </Alert>
      )}

      {algunoElegible ? (
        <FormularioCalificar
          evaluacionId={evaluacionId}
          e={e}
          c={c}
          publicadas={publicadas}
          onGuardada={(nueva) => {
            setDetalle(nueva)
            setHuboCambio(true)
            onCambio()
          }}
        />
      ) : (
        <Alert role="note">
          <Info />
          <AlertDescription>Ningún intento se puede confirmar todavía: revisa antes las preguntas abiertas de sus intentos finalizados.</AlertDescription>
        </Alert>
      )}

      {c && (
        <ArchivosRetroalimentacion
          c={c}
          publicadas={publicadas}
          onCalificacion={(nueva) => {
            setDetalle(nueva)
            setHuboCambio(true)
            onCambio()
          }}
          onQuitado={async () => {
            setHuboCambio(true)
            onCambio()
            await cargar()
          }}
        />
      )}
      {detalle && detalle.historial.length > 0 && <HistorialCalificacion c={detalle} />}

      <DialogFooter>
        <Button type="button" className={claseBoton} onClick={cerrar}>
          Cerrar
        </Button>
      </DialogFooter>
    </div>
  )
}

function FormularioCalificar({ evaluacionId, e, c, publicadas, onGuardada }: { evaluacionId: string; e: EstudianteCalificacionApi; c: CalificacionEvaluacionApi | null; publicadas: boolean; onGuardada: (c: CalificacionEvaluacionDetalleApi) => void }) {
  const [intentoId, setIntentoId] = useState(() => intentoInicialCalificacion(e))
  const [retro, setRetro] = useState(e.calificacion?.retroalimentacion ?? "")
  const [motivo, setMotivo] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [guardado, setGuardado] = useState<string | null>(null)
  const [pendiente, empezar] = useTransition()
  const cambiaIntento = !!c && !!c.intentoId && c.intentoId !== intentoId
  const exigirMotivo = exigeMotivoCalificacion({ tieneCalificacion: !!c, cambiaIntento, publicadas })
  const motivoMal = exigirMotivo ? !motivoValido(motivo) : motivo.trim() !== "" && !motivoValido(motivo)
  const invalido = !intentoId || motivoMal || retro.length > MAX_RETROALIMENTACION_EVALUACION
  const id = `calificar-${e.matriculaId}`

  function guardar(ev: React.FormEvent) {
    ev.preventDefault()
    if (invalido) return
    setError(null)
    setGuardado(null)
    empezar(async () => {
      let r
      try {
        r = await calificarEstudianteAction(evaluacionId, e.matriculaId, { intentoId, retroalimentacion: retro.trim() || null, motivo: motivo.trim() || null }, exigirMotivo)
      } catch {
        r = { ok: false as const, mensaje: ERROR_RED }
      }
      if (!r.ok) {
        setError(r.mensaje)
        return
      }
      toast.success(c ? "Calificación actualizada" : "Estudiante calificado")
      setGuardado(`Calificación guardada: ${textoNota(r.calificacion.nota)} de 100.`)
      setMotivo("")
      onGuardada(r.calificacion)
    })
  }

  return (
    <form noValidate className="flex flex-col gap-3" onSubmit={guardar} aria-label="Calificación del estudiante">
      <fieldset className="flex min-w-0 flex-col gap-1.5" disabled={pendiente}>
        <legend className="mb-1 text-sm font-medium">Intento que cuenta</legend>
        {e.intentos.map((i) => {
          const elegible = intentoElegible(i)
          const razon = razonIntentoNoElegible(i)
          return (
            <label key={i.id} className={`flex min-h-11 items-start gap-2 rounded-md border p-2 text-sm sm:min-h-0 ${elegible ? "cursor-pointer" : "opacity-70"}`}>
              <input type="radio" name={`${id}-intento`} value={i.id} checked={intentoId === i.id} disabled={!elegible} onChange={() => setIntentoId(i.id)} className="mt-0.5 size-4 shrink-0 accent-primary" />
              <span className="min-w-0 break-words tabular-nums">
                {etiquetaIntentoCalificacion(i)}
                {i.id === e.intentoPreseleccionadoId && elegible && <span className="text-xs text-muted-foreground"> · propuesto: el último</span>}
              </span>
              {!elegible && razon && <span className="sr-only">No se puede elegir: {razon}</span>}
            </label>
          )
        })}
        <p className="text-xs text-muted-foreground">Se propone el último intento finalizado. Los intentos con preguntas abiertas sin revisar no se pueden confirmar (revísalos primero).</p>
      </fieldset>

      <Field>
        <FieldLabel htmlFor={`${id}-retro`}>Retroalimentación general (opcional)</FieldLabel>
        <Textarea id={`${id}-retro`} value={retro} maxLength={MAX_RETROALIMENTACION_EVALUACION} rows={4} disabled={pendiente} aria-describedby={`${id}-retro-ayuda`} onChange={(ev) => setRetro(ev.target.value)} />
        <FieldDescription id={`${id}-retro-ayuda`}>
          {retro.length.toLocaleString(LOCALE)} de {MAX_RETROALIMENTACION_EVALUACION.toLocaleString(LOCALE)} caracteres.
        </FieldDescription>
      </Field>

      {(exigirMotivo || motivo) && <CampoMotivo id={id} valor={motivo} setValor={setMotivo} obligatorio={exigirMotivo} />}
      {cambiaIntento && <p className="text-xs text-muted-foreground">Cambiar el intento que cuenta exige motivo y queda en el historial.</p>}
      {publicadas && <p className="text-xs text-muted-foreground">Con las calificaciones publicadas, cada cambio exige motivo.</p>}

      <div role="status" aria-live="polite" className="text-sm text-success">
        {guardado}
      </div>
      <ErrorForm mensaje={error} />
      <div className="flex justify-end">
        <Button type="submit" className={claseBoton} disabled={pendiente || invalido}>
          {pendiente && <Loader2 data-icon="inline-start" className="animate-spin" />}
          {c ? "Guardar cambios" : "Guardar calificación"}
        </Button>
      </div>
    </form>
  )
}

function ArchivosRetroalimentacion({ c, publicadas, onCalificacion, onQuitado }: { c: CalificacionEvaluacionApi; publicadas: boolean; onCalificacion: (c: CalificacionEvaluacionDetalleApi) => void; onQuitado: () => Promise<void> }) {
  const vigentes = c.archivos.filter((a) => a.vigente)
  const retirados = c.archivos.filter((a) => !a.vigente)
  const [quitando, setQuitando] = useState<string | null>(null)
  const [motivo, setMotivo] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pendiente, empezar] = useTransition()
  const motivoMal = publicadas ? !motivoValido(motivo) : motivo.trim() !== "" && !motivoValido(motivo)

  function quitar(ev: React.FormEvent) {
    ev.preventDefault()
    if (!quitando || motivoMal) return
    setError(null)
    empezar(async () => {
      let r
      try {
        r = await quitarArchivoCalificacionAction(c.id, quitando, motivo.trim() || null, publicadas)
      } catch {
        r = { ok: false as const, mensaje: ERROR_RED }
      }
      if (!r.ok) {
        setError(r.mensaje)
        return
      }
      toast.success("Archivo retirado")
      setQuitando(null)
      setMotivo("")
      await onQuitado()
    })
  }

  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium">Archivos de retroalimentación</span>
      {vigentes.length === 0 ? (
        <p className="text-xs text-muted-foreground">Sin archivos.</p>
      ) : (
        <ListaArchivos archivos={vigentes} urlDe={(a) => urlDescargaRetroalimentacionEvaluacion(c.id, a.archivoId)} etiqueta="Archivos de retroalimentación" />
      )}
      {vigentes.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {vigentes.map((a) => (
            <Button key={a.archivoId} size="sm" variant="ghost" className={claseBoton} aria-label={`Quitar ${a.nombre}`} onClick={() => setQuitando(a.archivoId)}>
              <Trash2 data-icon="inline-start" />
              Quitar
            </Button>
          ))}
        </div>
      )}
      {quitando && (
        <form noValidate className="flex flex-col gap-2 rounded-md border p-2" onSubmit={quitar}>
          <p className="text-xs text-muted-foreground">El archivo dejará de verse para el estudiante. No se borra: queda en el historial.</p>
          {(publicadas || motivo) && <CampoMotivo id={`quitar-retro-${c.id}`} valor={motivo} setValor={setMotivo} obligatorio={publicadas} />}
          <ErrorForm mensaje={error} />
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" className={claseBoton} disabled={pendiente} onClick={() => setQuitando(null)}>
              Cancelar
            </Button>
            <Button type="submit" size="sm" variant="destructive" className={claseBoton} disabled={pendiente || motivoMal}>
              {pendiente && <Loader2 data-icon="inline-start" className="animate-spin" />}
              Quitar archivo
            </Button>
          </div>
        </form>
      )}
      {vigentes.length < MAX_ARCHIVOS_RETROALIMENTACION ? <SubirRetroalimentacion c={c} publicadas={publicadas} onCalificacion={onCalificacion} /> : <p className="text-xs text-muted-foreground">Llegaste al máximo de {MAX_ARCHIVOS_RETROALIMENTACION} archivos.</p>}
      {retirados.length > 0 && (
        <details className="rounded-md border p-2">
          <summary className={claseResumen}>Archivos retirados ({retirados.length})</summary>
          <div className="mt-2">
            <ListaArchivos archivos={retirados} urlDe={(a) => urlDescargaRetroalimentacionEvaluacion(c.id, a.archivoId)} etiqueta="Archivos de retroalimentación retirados" />
          </div>
        </details>
      )}
    </div>
  )
}

function SubirRetroalimentacion({ c, publicadas, onCalificacion }: { c: CalificacionEvaluacionApi; publicadas: boolean; onCalificacion: (c: CalificacionEvaluacionDetalleApi) => void }) {
  const entrada = useRef<HTMLInputElement>(null)
  const [archivo, setArchivo] = useState<File | null>(null)
  const [motivo, setMotivo] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pendiente, empezar] = useTransition()
  const id = `retro-archivo-${c.id}`
  const motivoMal = publicadas ? !motivoValido(motivo) : motivo.trim() !== "" && !motivoValido(motivo)

  function enviar(ev: React.FormEvent) {
    ev.preventDefault()
    if (!archivo) return setError("Elige un archivo.")
    const problema = problemaDeArchivo(archivo)
    if (problema) return setError(problema)
    if (motivoMal) return setError("Escribe el motivo (de 3 a 500 caracteres).")
    setError(null)
    empezar(async () => {
      const r = await subirArchivoRetroalimentacionEvaluacion(c.id, { archivo, motivo })
      if (!r.ok) {
        setError(r.mensaje)
        return
      }
      toast.success("Archivo agregado")
      // La subida devuelve la calificación actualizada con su historial.
      onCalificacion(aCalificacionEvaluacionDetalle(r.datos).calificacion)
      setArchivo(null)
      setMotivo("")
      if (entrada.current) entrada.current.value = ""
    })
  }

  return (
    <form noValidate className="flex flex-col gap-2" onSubmit={enviar}>
      <Field>
        <FieldLabel htmlFor={id}>Agregar un archivo</FieldLabel>
        <Input
          id={id}
          ref={entrada}
          type="file"
          accept={ACCEPT_ENTREGA}
          disabled={pendiente}
          aria-describedby={`${id}-ayuda`}
          onChange={(ev) => {
            const f = ev.target.files?.[0]
            setError(f ? problemaDeArchivo(f) : null)
            setArchivo(f ?? null)
          }}
        />
        <FieldDescription id={`${id}-ayuda`}>
          {archivo ? `Elegido: ${archivo.name} (${tamanoLegible(archivo.size)}).` : `Por ejemplo, el examen corregido. ${TEXTO_FORMATOS}; hasta ${TAMANO_MAXIMO_MB} MB; hasta ${MAX_ARCHIVOS_RETROALIMENTACION} archivos.`}
        </FieldDescription>
      </Field>
      {archivo && (publicadas || motivo) && <CampoMotivo id={id} valor={motivo} setValor={setMotivo} obligatorio={publicadas} />}
      <div role="status" aria-live="polite" className="text-xs text-muted-foreground">
        {pendiente && "Subiendo y analizando el archivo…"}
      </div>
      <ErrorForm mensaje={error} />
      {archivo && (
        <div className="flex justify-end">
          <Button type="submit" size="sm" className={claseBoton} disabled={pendiente || motivoMal}>
            {pendiente ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <Paperclip data-icon="inline-start" />}
            Subir archivo
          </Button>
        </div>
      )}
    </form>
  )
}

function HistorialCalificacion({ c }: { c: CalificacionEvaluacionDetalleApi }) {
  return (
    <details className="rounded-md border p-2">
      <summary className={claseResumen}>
        <History className="size-4 shrink-0" aria-hidden />
        Historial de la calificación ({c.historial.length})
      </summary>
      <ul className="mt-2 flex flex-col divide-y rounded-md border">
        {c.historial.map((h) => (
          <li key={h.version} className="flex flex-col gap-0.5 p-2 text-xs">
            <span className="text-sm font-medium break-words">
              {h.etiqueta} · {h.cambiadoEn.texto}
            </span>
            <span className="break-words text-muted-foreground">
              Por {h.cambiadoPor}
              {h.detalle ? ` · ${h.detalle}` : ""}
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
  )
}

// ------------------------------------------------------------------ «No rendida»
function DialogoNoRendida({ evaluacionId, e, cantidad, publicadas, onCerrar }: { evaluacionId: string; e: EstudianteCalificacionApi | null; cantidad: number; publicadas: boolean; onCerrar: (huboCambio?: boolean) => void }) {
  const router = useRouter()
  const [motivo, setMotivo] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pendiente, empezar] = useTransition()
  const invalido = publicadas ? !motivoValido(motivo) : motivo.trim() !== "" && !motivoValido(motivo)

  function registrar(ev: React.FormEvent) {
    ev.preventDefault()
    if (invalido) return
    setError(null)
    empezar(async () => {
      let r
      try {
        r = await registrarNoRendidaAction(evaluacionId, e ? { matriculaId: e.matriculaId } : { todos: true }, motivo.trim() || null, publicadas)
      } catch {
        r = { ok: false as const, mensaje: ERROR_RED }
      }
      if (!r.ok) {
        setError(r.mensaje)
        return
      }
      const n = r.registradas ?? 0
      toast.success(n === 1 ? "Registrada 1 calificación «No rendida»" : `Registradas ${n} calificaciones «No rendida»`, r.omitidas ? { description: `${r.omitidas} se omitieron porque ya rindieron o ya tenían calificación.` } : undefined)
      onCerrar(true)
      router.refresh()
    })
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={registrar} noValidate>
      <DialogHeader>
        <DialogTitle>{e ? `«No rendida» a ${nombrePersona(e.estudiante)}` : "«No rendida» a todos los que faltan"}</DialogTitle>
        <DialogDescription>
          {e
            ? "Queda con 0 de 100 como «No rendida». Solo es posible porque no tiene intentos y la evaluación ya cerró."
            : `Los ${cantidad} estudiantes sin intentos quedan con 0 de 100 como «No rendida». Quien ya tenga intentos o calificación se omite. El sistema nunca la registra solo.`}{" "}
          Queda en el historial.
        </DialogDescription>
      </DialogHeader>
      {(publicadas || motivo) && <CampoMotivo id="no-rendida" valor={motivo} setValor={setMotivo} obligatorio={publicadas} />}
      <ErrorForm mensaje={error} />
      <Pie pendiente={pendiente} deshabilitado={invalido} etiqueta="Registrar «No rendida»" onVolver={() => onCerrar(false)} />
    </form>
  )
}

// ------------------------------------------------------------------ publicar (D-197, D-212, D-230)
function DialogoPublicar({ evaluacionId, datos, onCerrar }: { evaluacionId: string; datos: CalificacionesDeEvaluacionApi; onCerrar: (huboCambio?: boolean) => void }) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [pendiente, empezar] = useTransition()
  const { calificaciones, sinCalificar, intentosEnCurso } = datos.publicacion
  const bloqueo = textoBloqueoPublicacion(datos.permisos.bloqueoPublicacion)

  function publicar(ev: React.FormEvent) {
    ev.preventDefault()
    if (bloqueo) return
    setError(null)
    empezar(async () => {
      let r
      try {
        r = await publicarCalificacionesEvaluacionAction(evaluacionId)
      } catch {
        r = { ok: false as const, mensaje: ERROR_RED }
      }
      if (!r.ok) {
        setError(r.mensaje)
        return
      }
      toast.success("Calificaciones publicadas")
      onCerrar(true)
      router.refresh()
    })
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={publicar} noValidate>
      <DialogHeader>
        <DialogTitle>Publicar las calificaciones</DialogTitle>
        <DialogDescription>
          Los estudiantes verán su nota, la retroalimentación y lo que permita la configuración de la evaluación. Se publican todas a la vez.
        </DialogDescription>
      </DialogHeader>
      <dl className="grid grid-cols-3 gap-3 rounded-md border p-3">
        <Conteo t="Se publicarán" v={calificaciones} />
        <Conteo t="Sin calificar" v={sinCalificar} />
        <Conteo t="Intentos en curso" v={intentosEnCurso} />
      </dl>
      {bloqueo ? (
        <Alert role="note">
          <Info />
          <AlertTitle>Todavía no se puede publicar</AlertTitle>
          <AlertDescription>{bloqueo}</AlertDescription>
        </Alert>
      ) : (
        <Alert role="note">
          <Info />
          <AlertTitle>No se puede deshacer</AlertTitle>
          <AlertDescription>Una vez publicadas no se retiran, y cada cambio posterior exigirá motivo y quedará en el historial.</AlertDescription>
        </Alert>
      )}
      <ErrorForm mensaje={error} />
      <Pie pendiente={pendiente} deshabilitado={!!bloqueo} etiqueta="Publicar calificaciones" onVolver={() => onCerrar(false)} />
    </form>
  )
}

function Conteo({ t, v }: { t: string; v: number }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{t}</dt>
      <dd className="text-lg font-semibold tabular-nums">{v}</dd>
    </div>
  )
}

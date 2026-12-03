"use client"

import { useCallback, useEffect, useId, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Check, ChevronLeft, ChevronRight, Clock, Loader2, Send } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ToneBadge } from "@/components/status/status-badge"
import { TextoLargo } from "@/components/actividades/comunes"
import { ErrorFormulario } from "@/components/evaluaciones/comunes"
import { avanzarIntentoAction, cargarIntentoAction, enviarIntentoAction, guardarRespuestaAction } from "@/lib/evaluaciones/actions"
import {
  SEGUNDOS_GUARDADO,
  desfaseConViaje,
  desfaseServidor,
  esperaReintentoMs,
  etiquetaOrigenFinEstudiante,
  faseTrasGuardar,
  formatoTemporizador,
  horaLegible,
  preguntasPorGuardar,
  resumenEnvio,
  segundosRestantes,
  textoAnuncioTiempo,
  textoPuntos,
  textoResumenEnvio,
  textoTiempoRestante,
  umbralCruzado,
  type IntentoEstudianteApi,
  type PreguntaIntentoApi,
  type Respuestas,
  type ResumenEnvio,
  type VistaIntentoApi,
} from "@/lib/evaluaciones/tipos"

type Guardado = { fase: "limpio" } | { fase: "pendiente" } | { fase: "guardando" } | { fase: "guardado"; hora: string } | { fase: "error"; mensaje: string }

const respuestasDe = (i: IntentoEstudianteApi): Respuestas => Object.fromEntries(i.preguntas.map((p) => [p.id, p.respuesta?.opcionIds ?? []]))

/**
 * Pantalla del intento: rendición mientras está en curso y revisión cuando ya terminó. El servidor manda en el tiempo (D-192):
 * el temporizador solo muestra el límite con el reloj del servidor y, al llegar a cero, pide el intento ya cerrado.
 */
export function IntentoEstudiante({ vista: inicial }: { vista: VistaIntentoApi }) {
  const [vista, setVista] = useState(inicial)
  // «Actualizar» (router.refresh) trae una vista nueva del servidor: se adopta.
  useEffect(() => setVista(inicial), [inicial])
  const i = vista.intento
  if (i.estado === "finalizado") return <IntentoFinalizado intento={i} />
  return <Rendicion key={i.id} vista={vista} onVista={setVista} />
}

function Rendicion({ vista, onVista }: { vista: VistaIntentoApi; onVista: (v: VistaIntentoApi) => void }) {
  const idBase = useId()
  const i = vista.intento
  const secuencial = i.navegacion === "secuencial"

  // ------------------------------------------------------------ respuestas y guardado
  const [respuestas, setRespuestas] = useState<Respuestas>(() => respuestasDe(i))
  const respuestasRef = useRef(respuestas)
  const guardadasRef = useRef<Respuestas>(respuestasDe(i))
  const cola = useRef<Promise<void>>(Promise.resolve())
  const [guardado, setGuardado] = useState<Guardado>({ fase: "limpio" })
  const [errorAccion, setErrorAccion] = useState<string | null>(null)
  const [indice, setIndice] = useState(0)
  const [ocupado, setOcupado] = useState(false)
  const cerrando = useRef(false)
  const fallosCierre = useRef(0)
  const proximoCierre = useRef(0)

  // Reloj del servidor: `servidor ≈ navegador + desfase`. Parte del `ahora` del SSR (impreciso) y se corrige con cada viaje.
  const desfase = useRef(desfaseServidor(vista.ahora, Date.now()))
  const sincronizar = useCallback((ahoraIso: string, inicioMs: number) => {
    desfase.current = desfaseConViaje(ahoraIso, inicioMs, Date.now())
  }, [])

  // En la navegación secuencial el servidor trae solo la pregunta actual; las respuestas ya guardadas de la vista se incorporan.
  useEffect(() => {
    const nuevas = respuestasDe(i)
    guardadasRef.current = { ...guardadasRef.current, ...nuevas }
    respuestasRef.current = { ...nuevas, ...respuestasRef.current }
    setRespuestas(respuestasRef.current)
  }, [i])

  const pregunta: PreguntaIntentoApi | undefined = i.preguntas[secuencial ? 0 : Math.min(indice, i.preguntas.length - 1)]

  /** El intento ya se cerró en el servidor (tiempo agotado u otro motivo): se pide la vista final. */
  const recargarCerrado = useCallback(async () => {
    if (cerrando.current || Date.now() < proximoCierre.current) return
    cerrando.current = true
    const inicio = Date.now()
    const r = await cargarIntentoAction(i.id).catch(() => null)
    if (r?.ok) {
      sincronizar(r.vista.ahora, inicio)
      onVista(r.vista)
      if (r.vista.intento.estado === "finalizado") return
    } else if (r && !r.ok && r.mensaje) {
      setErrorAccion(r.mensaje)
    }
    // Sigue en curso o falló la red: se vuelve a intentar con espera progresiva (2, 4 y 8 s).
    fallosCierre.current += 1
    proximoCierre.current = Date.now() + esperaReintentoMs(fallosCierre.current)
    cerrando.current = false
  }, [i.id, onVista, sincronizar])

  /** Error que no se arregla reintentando: se descarta el cambio local de esa pregunta y se acepta lo que tiene el servidor. */
  const aceptarServidor = useCallback(
    async (preguntaId: string, mensaje: string) => {
      respuestasRef.current = { ...respuestasRef.current, [preguntaId]: guardadasRef.current[preguntaId] ?? [] }
      const inicio = Date.now()
      const r = await cargarIntentoAction(i.id).catch(() => null)
      if (r?.ok) {
        sincronizar(r.vista.ahora, inicio)
        const delServidor = respuestasDe(r.vista.intento)
        guardadasRef.current = { ...guardadasRef.current, ...delServidor }
        respuestasRef.current = { ...respuestasRef.current, ...delServidor }
        onVista(r.vista)
      }
      setRespuestas(respuestasRef.current)
      setGuardado({ fase: "error", mensaje: `${mensaje} Se recargó el intento con lo que tiene el servidor.` })
    },
    [i.id, onVista, sincronizar],
  )

  const guardarPendientes = useCallback((): Promise<boolean> => {
    const tarea = cola.current.then(async () => {
      const pendientes = preguntasPorGuardar(respuestasRef.current, guardadasRef.current)
      if (pendientes.length === 0) return true
      setGuardado({ fase: "guardando" })
      let guardadoEn = new Date().toISOString()
      for (const id of pendientes) {
        const enviado = respuestasRef.current[id] ?? []
        const inicio = Date.now()
        const r = await guardarRespuestaAction(i.id, id, enviado).catch(() => null)
        if (!r) {
          setGuardado({ fase: "error", mensaje: "No se pudo conectar con el servidor. Se reintentará en unos segundos." })
          return false
        }
        if (!r.ok) {
          if (r.cerrado) {
            void recargarCerrado()
            setGuardado({ fase: "error", mensaje: r.mensaje })
          } else if (r.reintentable) {
            setGuardado({ fase: "error", mensaje: r.mensaje })
          } else {
            await aceptarServidor(id, r.mensaje)
          }
          return false
        }
        sincronizar(r.ahora, inicio)
        guardadoEn = r.guardadoEn
        guardadasRef.current = { ...guardadasRef.current, [id]: enviado }
      }
      // Lo que se escribió mientras se guardaba sigue pendiente.
      const fase = faseTrasGuardar(respuestasRef.current, guardadasRef.current)
      setGuardado(fase === "pendiente" ? { fase } : { fase, hora: horaLegible(guardadoEn) })
      return true
    })
    cola.current = tarea.then(() => undefined)
    return tarea
  }, [i.id, recargarCerrado, aceptarServidor, sincronizar])

  // Guardado periódico de lo que haya cambiado.
  useEffect(() => {
    const t = setInterval(() => void guardarPendientes(), SEGUNDOS_GUARDADO * 1000)
    // Al ocultar la pestaña se guarda enseguida: el navegador puede frenarla.
    const alOcultar = () => document.visibilityState === "hidden" && void guardarPendientes()
    document.addEventListener("visibilitychange", alOcultar)
    return () => {
      clearInterval(t)
      document.removeEventListener("visibilitychange", alOcultar)
    }
  }, [guardarPendientes])

  function elegir(p: PreguntaIntentoApi, opcionId: string, marcada: boolean) {
    const actual = respuestasRef.current[p.id] ?? []
    const nueva = p.tipo === "seleccion_multiple" ? (marcada ? [...actual.filter((x) => x !== opcionId), opcionId] : actual.filter((x) => x !== opcionId)) : [opcionId]
    respuestasRef.current = { ...respuestasRef.current, [p.id]: nueva }
    setRespuestas(respuestasRef.current)
    setGuardado({ fase: "pendiente" })
  }

  // ------------------------------------------------------------ reloj sincronizado con el servidor
  // Al montar se mide el reloj con un viaje real: el `ahora` del SSR llega antes de la hidratación y quedaría desfasado.
  useEffect(() => {
    let vivo = true
    const inicio = Date.now()
    void cargarIntentoAction(i.id)
      .catch(() => null)
      .then((r) => {
        if (!vivo || !r?.ok) return
        sincronizar(r.vista.ahora, inicio)
        if (r.vista.intento.estado === "finalizado") onVista(r.vista)
      })
    return () => {
      vivo = false
    }
  }, [i.id, onVista, sincronizar])
  const [restante, setRestante] = useState(() => segundosRestantes(i.limiteEn.iso, desfase.current, Date.now()))
  const [anuncio, setAnuncio] = useState("")
  const anterior = useRef(restante)

  useEffect(() => {
    const tic = () => {
      const s = segundosRestantes(i.limiteEn.iso, desfase.current, Date.now())
      const anteriorS = anterior.current
      const umbral = umbralCruzado(anteriorS, s)
      anterior.current = s
      setRestante(s)
      if (umbral !== null) setAnuncio(textoAnuncioTiempo(umbral))
      // Faltando ~10 s se fuerza el guardado de lo pendiente.
      if (s > 0 && umbralCruzado(anteriorS, s, [10]) !== null) void guardarPendientes()
      if (s <= 0) void recargarCerrado()
    }
    tic()
    const t = setInterval(tic, 1000)
    const alVolver = () => document.visibilityState === "visible" && tic()
    document.addEventListener("visibilitychange", alVolver)
    return () => {
      clearInterval(t)
      document.removeEventListener("visibilitychange", alVolver)
    }
  }, [i.limiteEn.iso, recargarCerrado, guardarPendientes])

  // ------------------------------------------------------------ navegación
  const encabezado = useRef<HTMLHeadingElement>(null)
  const irAFoco = useRef(false)
  const primera = useRef(true)
  useEffect(() => {
    if (primera.current) {
      primera.current = false
      return
    }
    encabezado.current?.focus()
  }, [indice, i.preguntaActual])

  function irA(n: number) {
    if (n < 0 || n >= i.preguntas.length || n === indice) return
    void guardarPendientes()
    setIndice(n)
  }

  async function siguienteSecuencial() {
    setErrorAccion(null)
    setOcupado(true)
    const ok = await guardarPendientes()
    if (ok) {
      const inicio = Date.now()
      const r = await avanzarIntentoAction(i.id).catch(() => null)
      if (!r) setErrorAccion("No se pudo conectar con el servidor. Inténtalo de nuevo.")
      else if (r.ok) {
        sincronizar(r.vista.ahora, inicio)
        onVista(r.vista)
      }
      else {
        setErrorAccion(r.mensaje)
        if (r.cerrado) void recargarCerrado()
      }
    } else {
      setErrorAccion("No se pudo guardar tu respuesta. Inténtalo de nuevo.")
    }
    setOcupado(false)
  }

  // ------------------------------------------------------------ envío
  const [enviando, setEnviando] = useState(false)
  const [revisando, setRevisando] = useState(false)
  const [resumen, setResumen] = useState<ResumenEnvio | null>(null)
  const [errorEnvio, setErrorEnvio] = useState<string | null>(null)
  const [confirmando, setConfirmando] = useState(false)

  async function abrirEnvio() {
    setErrorEnvio(null)
    setResumen(null)
    setEnviando(true)
    setRevisando(true)
    // Primero se guarda todo; luego se pide la vista del servidor para contar sobre lo guardado.
    const ok = await guardarPendientes()
    if (!ok) setErrorEnvio("No se pudo guardar todo. Revisa tu conexión: si envías ahora, solo cuenta lo que ya se guardó.")
    const inicio = Date.now()
    const r = await cargarIntentoAction(i.id).catch(() => null)
    if (r?.ok) {
      sincronizar(r.vista.ahora, inicio)
      if (r.vista.intento.estado === "finalizado") {
        setEnviando(false)
        setRevisando(false)
        onVista(r.vista)
        return
      }
      setResumen(resumenEnvio(r.vista.intento))
    } else {
      setResumen(resumenEnvio(i))
      if (r && !r.ok) setErrorEnvio(r.mensaje)
    }
    setRevisando(false)
  }

  async function confirmarEnvio() {
    setErrorEnvio(null)
    setConfirmando(true)
    const r = await enviarIntentoAction(i.id).catch(() => null)
    if (!r) setErrorEnvio("No se pudo conectar con el servidor. Inténtalo de nuevo.")
    else if (r.ok) {
      setEnviando(false)
      onVista({ ahora: r.envio.ahora, intento: r.envio.intento })
      return
    } else {
      setErrorEnvio(r.mensaje)
      if (r.cerrado) {
        setEnviando(false)
        void recargarCerrado()
      }
    }
    setConfirmando(false)
  }

  const esUltima = secuencial ? i.preguntaActual === i.totalPreguntas : indice === i.preguntas.length - 1
  const respondidaLocal = (p: PreguntaIntentoApi) => (respuestas[p.id]?.length ?? 0) > 0
  const respondidasLibres = i.preguntas.filter(respondidaLocal).length
  const urgente = restante <= 60

  return (
    <article aria-labelledby={`${idBase}-titulo`} className="flex flex-col gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 id={`${idBase}-titulo`} className="text-2xl font-semibold tracking-tight text-balance break-words">
          {i.titulo}
        </h1>
        <p className="text-sm text-muted-foreground">
          Intento {i.numero} · {secuencial ? "navegación secuencial" : "navegación libre"} · límite {i.limiteEn.texto}
        </p>
      </div>
      {/* Hijo directo del artículo: así el `sticky` sigue visible mientras se desplaza toda la pregunta. */}
      <div className="sticky top-2 z-10 flex items-center gap-2 self-end rounded-lg border bg-card px-3 py-2 shadow-sm">
        <Clock className={`size-4 shrink-0 ${urgente ? "text-destructive" : ""}`} aria-hidden />
        <span className="text-xs text-muted-foreground">Tiempo restante</span>
        <span role="timer" aria-live="off" aria-label={`Tiempo restante: ${textoTiempoRestante(restante)}`} className={`text-lg font-semibold tabular-nums ${urgente ? "text-destructive" : ""}`}>
          {formatoTemporizador(restante)}
        </span>
      </div>
      {/* Solo se anuncian los cruces de 5 y de 1 minuto; el reloj visible no se lee cada segundo. */}
      <p role="status" aria-live="polite" className="sr-only">
        {anuncio}
      </p>

      {!secuencial && (
        <nav aria-label="Preguntas" className="flex flex-col gap-1.5">
          <ol className="flex flex-wrap gap-1.5">
            {i.preguntas.map((p, n) => (
              <li key={p.id}>
                <Button
                  type="button"
                  size="sm"
                  variant={n === indice ? "default" : respondidaLocal(p) ? "secondary" : "outline"}
                  aria-current={n === indice ? "step" : undefined}
                  aria-label={`Pregunta ${p.orden}, ${respondidaLocal(p) ? "respondida" : "sin responder"}${p.obligatoria ? ", obligatoria" : ""}`}
                  onClick={() => irA(n)}
                >
                  {p.orden}
                  {respondidaLocal(p) && <Check data-icon="inline-end" aria-hidden />}
                </Button>
              </li>
            ))}
          </ol>
          <p className="text-xs text-muted-foreground tabular-nums">
            Respondidas: {respondidasLibres} de {i.totalPreguntas}
          </p>
        </nav>
      )}

      {pregunta && (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2 ref={encabezado} tabIndex={-1} className="outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                Pregunta {pregunta.orden} de {i.totalPreguntas}
              </h2>
            </CardTitle>
            <CardDescription className="flex flex-wrap items-center gap-2">
              <span className="tabular-nums">{textoPuntos(pregunta.puntos)} {pregunta.puntos === 1 ? "punto" : "puntos"}</span>
              {pregunta.obligatoria && <ToneBadge tone="info">Obligatoria</ToneBadge>}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <fieldset className="flex min-w-0 flex-col gap-3" disabled={restante <= 0} aria-describedby={`${idBase}-ayuda`}>
              <legend className="mb-2 text-base font-medium break-words whitespace-pre-wrap">{pregunta.enunciado}</legend>
              <p id={`${idBase}-ayuda`} className="text-xs text-muted-foreground">
                {pregunta.tipo === "seleccion_multiple" ? "Marca todas las opciones correctas. Solo cuenta si marcas exactamente las correctas." : "Elige una sola opción."}
              </p>
              <ul className="flex flex-col gap-2">
                {pregunta.opciones.map((o) => {
                  const marcada = (respuestas[pregunta.id] ?? []).includes(o.id)
                  const inputId = `${idBase}-${pregunta.id}-${o.id}`
                  return (
                    <li key={o.id}>
                      <label htmlFor={inputId} className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-3 text-sm break-words has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50 ${marcada ? "border-primary bg-primary/5" : ""}`}>
                        <input
                          id={inputId}
                          type={pregunta.tipo === "seleccion_multiple" ? "checkbox" : "radio"}
                          name={`${idBase}-${pregunta.id}`}
                          checked={marcada}
                          onChange={(e) => elegir(pregunta, o.id, e.target.checked)}
                          className="mt-0.5 size-4 shrink-0 accent-primary"
                        />
                        <span className="min-w-0 whitespace-pre-wrap">{o.texto}</span>
                      </label>
                    </li>
                  )
                })}
              </ul>
            </fieldset>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {!secuencial && (
            <Button type="button" variant="outline" disabled={indice === 0} onClick={() => irA(indice - 1)}>
              <ChevronLeft data-icon="inline-start" />
              Anterior
            </Button>
          )}
          {secuencial ? (
            !esUltima && (
              <Button type="button" disabled={ocupado || restante <= 0 || (Boolean(pregunta?.obligatoria) && !(pregunta && respondidaLocal(pregunta)))} onClick={() => void siguienteSecuencial()}>
                {ocupado && <Loader2 data-icon="inline-start" className="animate-spin" />}
                Siguiente
                <ChevronRight data-icon="inline-end" />
              </Button>
            )
          ) : (
            <Button type="button" variant="outline" disabled={esUltima} onClick={() => irA(indice + 1)}>
              Siguiente
              <ChevronRight data-icon="inline-end" />
            </Button>
          )}
          {secuencial && !esUltima && pregunta?.obligatoria && !respondidaLocal(pregunta) && <p className="self-center text-xs text-muted-foreground">Responde esta pregunta obligatoria para avanzar. No podrás volver atrás.</p>}
          {secuencial && !esUltima && !pregunta?.obligatoria && <p className="self-center text-xs text-muted-foreground">Al avanzar no podrás volver a esta pregunta.</p>}
        </div>
        <Button type="button" disabled={restante <= 0} variant={esUltima || !secuencial ? "default" : "outline"} onClick={() => void abrirEnvio()}>
          <Send data-icon="inline-start" />
          {secuencial ? "Terminar y enviar" : "Revisar y enviar"}
        </Button>
      </div>

      <div className="flex min-h-5 flex-wrap items-center gap-x-3 text-xs text-muted-foreground tabular-nums" role="status" aria-live="polite">
        {guardado.fase === "guardado" && <span>Guardado a las {guardado.hora}</span>}
        {guardado.fase === "guardando" && <span>Guardando…</span>}
        {guardado.fase === "pendiente" && <span>Cambios sin guardar (se guardan al cambiar de pregunta y cada {SEGUNDOS_GUARDADO} segundos)</span>}
        {guardado.fase === "error" && <span className="text-destructive">{guardado.mensaje}</span>}
      </div>
      <ErrorFormulario id={`${idBase}-error`} mensaje={errorAccion} />

      <Dialog open={enviando} onOpenChange={(o) => !confirmando && !o && setEnviando(false)}>
        <DialogContent finalFocus={() => (irAFoco.current ? ((irAFoco.current = false), encabezado.current) : undefined)}>
          <DialogHeader>
            <DialogTitle>Enviar la evaluación</DialogTitle>
            <DialogDescription>Al enviar, el intento termina y ya no podrás cambiar tus respuestas.</DialogDescription>
          </DialogHeader>
          <div role="status" aria-live="polite" className="flex flex-col gap-2 text-sm">
            {revisando && (
              <p className="flex items-center gap-2 text-muted-foreground">
                <Loader2 className="size-4 animate-spin" aria-hidden />
                Guardando y contando tus respuestas…
              </p>
            )}
            {resumen && (
              <>
                <p className="font-medium tabular-nums">{textoResumenEnvio(resumen)}</p>
                {resumen.sinResponder > 0 && <p className="text-muted-foreground">Lo que dejes sin responder vale 0.</p>}
                {resumen.sinVer > 0 && (
                  <p className="text-muted-foreground">
                    {resumen.sinVer === 1 ? "Queda 1 pregunta sin ver" : `Quedan ${resumen.sinVer} preguntas sin ver`}: vale 0 si envías ahora, y no podrás volver a ellas.
                  </p>
                )}
                {!resumen.puedeEnviar && (
                  <p className="text-destructive">
                    Faltan preguntas obligatorias por responder: {resumen.obligatoriasSinResponder.join(", ")}.
                  </p>
                )}
              </>
            )}
          </div>
          {!resumen?.puedeEnviar && resumen && !secuencial && (
            <div className="flex flex-wrap gap-2">
              {resumen.obligatoriasSinResponder.map((orden) => (
                <Button
                  key={orden}
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    irAFoco.current = true
                    setEnviando(false)
                    irA(i.preguntas.findIndex((p) => p.orden === orden))
                  }}
                >
                  Ir a la pregunta {orden}
                </Button>
              ))}
            </div>
          )}
          <ErrorFormulario id={`${idBase}-envio-error`} mensaje={errorEnvio} />
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={confirmando} onClick={() => setEnviando(false)}>
              Seguir respondiendo
            </Button>
            <Button type="button" disabled={revisando || confirmando || !resumen?.puedeEnviar} onClick={() => void confirmarEnvio()}>
              {confirmando && <Loader2 data-icon="inline-start" className="animate-spin" />}
              Enviar definitivamente
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </article>
  )
}

// ------------------------------------------------------------------ intento terminado: aviso y revisión (D-196, D-205)
function IntentoFinalizado({ intento: i }: { intento: IntentoEstudianteApi }) {
  const router = useRouter()
  const encabezado = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    encabezado.current?.focus()
  }, [])
  const cerradoPorSistema = i.origenFin !== null && i.origenFin !== "estudiante"
  const hayRevision = i.revision.respuestas || i.revision.aciertos || i.revision.correctas
  const volver = `/estudiante/evaluaciones/${encodeURIComponent(i.evaluacionId)}`
  return (
    <article aria-labelledby="titulo-fin" className="flex flex-col gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 id="titulo-fin" ref={encabezado} tabIndex={-1} className="text-2xl font-semibold tracking-tight text-balance break-words outline-none">
          {i.titulo}
        </h1>
        <p className="text-sm text-muted-foreground">Intento {i.numero}</p>
      </div>
      <Alert role={cerradoPorSistema ? "alert" : "status"}>
        <Check />
        <AlertTitle>{i.origenFin === "estudiante" ? "Enviaste tu intento" : "Tu intento se cerró"}</AlertTitle>
        <AlertDescription>
          {i.origenFin ? `${etiquetaOrigenFinEstudiante[i.origenFin]}${i.finalizadoEn ? ` (${i.finalizadoEn.texto})` : ""}. ` : ""}
          {cerradoPorSistema ? "Se conservaron las respuestas que alcanzaron a guardarse; lo que no respondiste vale 0. " : ""}
          Respondiste {i.respondidas} de {i.totalPreguntas} preguntas. La nota la publica tu tutor.
        </AlertDescription>
      </Alert>
      <div className="flex flex-wrap gap-2">
        <Button render={<Link href={volver} />}>Volver a la evaluación</Button>
        <Button variant="outline" onClick={() => router.refresh()}>
          Actualizar
        </Button>
      </div>
      {hayRevision ? (
        <Revision intento={i} />
      ) : (
        <p className="text-sm text-muted-foreground">Por ahora no hay nada que revisar de este intento: tu tutor decide cuándo se muestran tus respuestas, tus aciertos y las respuestas correctas.</p>
      )}
    </article>
  )
}

function Revision({ intento: i }: { intento: IntentoEstudianteApi }) {
  return (
    <section aria-labelledby="revision" className="flex flex-col gap-3">
      <h2 id="revision" className="text-lg font-semibold tracking-tight">
        Revisión
      </h2>
      <ol className="flex flex-col gap-3">
        {i.preguntas.map((p) => {
          const marcadas = p.respuesta?.opcionIds ?? []
          return (
            <li key={p.id}>
              <Card size="sm">
                <CardContent className="flex min-w-0 flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium tabular-nums">{p.orden}.</span>
                    {p.obligatoria && <ToneBadge tone="info">Obligatoria</ToneBadge>}
                    {i.revision.aciertos && <ToneBadge tone={p.acerto ? "success" : "danger"}>{p.acerto ? "Acertaste" : "No acertaste"}</ToneBadge>}
                    {i.revision.respuestas && p.respondida === false && <ToneBadge tone="neutral">Sin responder</ToneBadge>}
                  </div>
                  <TextoLargo>{p.enunciado}</TextoLargo>
                  <ul aria-label={`Opciones de la pregunta ${p.orden}`} className="flex flex-col gap-0.5 text-sm">
                    {p.opciones.map((o) => (
                      <li key={o.id} className="flex flex-wrap items-baseline gap-x-2 break-words">
                        {i.revision.respuestas && <span aria-hidden>{marcadas.includes(o.id) ? "●" : "○"}</span>}
                        <span>{o.texto}</span>
                        {i.revision.respuestas && marcadas.includes(o.id) && <span className="text-xs font-medium">(tu respuesta)</span>}
                        {o.correcta && <span className="text-xs font-medium text-success">(correcta)</span>}
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

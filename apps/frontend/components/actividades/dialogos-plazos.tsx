"use client"

import { LOCALE, ETIQUETA_ZONA } from "@/lib/config/region"
import { useEffect, useId, useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Check } from "lucide-react"
import { toast } from "sonner"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { ToneBadge } from "@/components/status/status-badge"
import { Pie } from "@/components/cursos/curso-detalle"
import {
  aprobarSolicitudPlazoAction,
  cancelarSolicitudPlazoAction,
  concederPlazoAction,
  concederPlazoEvaluacionAction,
  rechazarSolicitudPlazoAction,
  solicitarPlazoAction,
  solicitarPlazoEvaluacionAction,
  type ResultadoPlazoAccion,
} from "@/lib/actividades/plazos-actions"
import {
  MINUTOS_ADICIONALES_MAX,
  MINUTOS_ADICIONALES_MIN,
  MOTIVO_PLAZO_MAX,
  MOTIVO_PLAZO_MIN,
  motivoPlazoValido,
  resumenDestinatarios,
  textoPlazoSolicitud,
  tituloDeSolicitud,
  validarSolicitudPlazo,
  validarSolicitudPlazoEvaluacion,
  etiquetaTipoPlazo,
  type DatosSolicitudPlazo,
  type SolicitudPlazoApi,
  type SujetoPlazoApi,
  type TipoPlazoApi,
} from "@/lib/actividades/plazos"
import { ahoraLocalEcuador, fechaLocalLegible, type FechaHoraApi, type ModalidadApi } from "@/lib/actividades/tipos"

type Cerrar = (huboCambio?: boolean) => void
const ERROR_RED = "No se pudo conectar con el servidor. Inténtalo de nuevo."

/**
 * Ejecuta una acción de plazos dentro del diálogo. Si el backend devuelve avisos (quien ya tiene «Sin entrega», fecha posterior al
 * fin del curso) el diálogo no se cierra: muestra el resultado con los avisos y espera a que la persona los lea.
 */
function useEnvioPlazo(onCerrar: Cerrar) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [avisos, setAvisos] = useState<string[] | null>(null)
  const [pendiente, empezar] = useTransition()
  function ejecutar(accion: () => Promise<ResultadoPlazoAccion>, exito: string) {
    setError(null)
    empezar(async () => {
      let r: ResultadoPlazoAccion
      try {
        r = await accion()
      } catch {
        r = { ok: false, mensaje: ERROR_RED }
      }
      if (!r.ok) {
        setError(r.mensaje)
        toast.error("No se completó la operación", { description: r.mensaje })
        return
      }
      toast.success(exito)
      router.refresh()
      if (r.avisos.length) setAvisos(r.avisos)
      else onCerrar(true)
    })
  }
  return { error, avisos, pendiente, ejecutar }
}

function ErrorPlazo({ id, mensaje }: { id: string; mensaje: string | null }) {
  if (!mensaje) return null
  return (
    <Alert id={id} variant="destructive" role="alert">
      <AlertDescription>{mensaje}</AlertDescription>
    </Alert>
  )
}

/** Campo que provocó un mensaje de error (local o del backend), para marcar aria-invalid solo donde corresponde. */
function campoDelError(mensaje: string | null): "fecha" | "motivo" | "minutos" | null {
  if (!mensaje) return null
  if (/motivo/i.test(mensaje)) return "motivo"
  if (/minutos/i.test(mensaje)) return "minutos"
  if (/\bfecha\b/i.test(mensaje)) return "fecha"
  return null
}

/**
 * Resultado con avisos: el diálogo queda abierto hasta que se cierra a mano. El contenedor role="status" existe antes de recibir el
 * contenido (para que se anuncie) y el foco pasa al título, que el formulario desmontado deja sin dueño.
 */
function ConAvisos({ titulo, avisos, onCerrar, children }: { titulo: string; avisos: string[] | null; onCerrar: Cerrar; children: React.ReactNode }) {
  return (
    <>
      <div role="status" aria-live="polite">
        {avisos && <ResultadoConAvisos titulo={titulo} avisos={avisos} onCerrar={onCerrar} />}
      </div>
      {!avisos && children}
    </>
  )
}

function ResultadoConAvisos({ titulo, avisos, onCerrar }: { titulo: string; avisos: string[]; onCerrar: Cerrar }) {
  const tituloRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => tituloRef.current?.focus(), [])
  return (
    <div className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle ref={tituloRef} tabIndex={-1} className="outline-none">
          {titulo}
        </DialogTitle>
        <DialogDescription>La operación se registró. Ten en cuenta lo siguiente.</DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-2">
        {avisos.map((a) => (
          <Alert key={a} role="none">
            <Check />
            <AlertDescription>{a}</AlertDescription>
          </Alert>
        ))}
      </div>
      <DialogFooter>
        <Button type="button" onClick={() => onCerrar(true)}>
          Cerrar
        </Button>
      </DialogFooter>
    </div>
  )
}

function CampoMotivoPlazo({ id, etiqueta, valor, setValor, obligatorio, ayuda, error }: { id: string; etiqueta: string; valor: string; setValor: (v: string) => void; obligatorio: boolean; ayuda: string; error: string | null }) {
  return (
    <Field>
      <FieldLabel htmlFor={`${id}-motivo`}>{obligatorio ? etiqueta : `${etiqueta} (opcional)`}</FieldLabel>
      <Textarea
        id={`${id}-motivo`}
        value={valor}
        maxLength={MOTIVO_PLAZO_MAX}
        required={obligatorio}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-motivo-ayuda ${id}-error` : `${id}-motivo-ayuda`}
        onChange={(e) => setValor(e.target.value)}
      />
      <FieldDescription id={`${id}-motivo-ayuda`}>{ayuda}</FieldDescription>
    </Field>
  )
}

// ------------------------------------------------------------------ solicitar o conceder
const claseRadio = "size-4 shrink-0 accent-primary"

/**
 * Solicitar (tutor) o conceder (administración) una extensión o reapertura. El tipo es explícito: una extensión es solo para
 * seleccionados; una reapertura, para todos o para seleccionados. Solo se cambia el plazo: nunca suma intentos.
 */
export function DialogoPlazo({
  objetoId,
  objeto = "actividad",
  modalidad,
  modo,
  sujetos,
  vencimientoVigente,
  agotados,
  notaTiempo,
  onCerrar,
}: {
  /** Id de la actividad o de la evaluación. */
  objetoId: string
  /** En una evaluación se ofrece «Más tiempo», no hay grupos y el plazo es el cierre. */
  objeto?: "actividad" | "evaluacion"
  modalidad: ModalidadApi
  modo: "solicitar" | "conceder"
  sujetos: SujetoPlazoApi[]
  vencimientoVigente: FechaHoraApi
  /** Ids (matrícula o grupo) de quienes ya usaron todos sus intentos. */
  agotados: ReadonlySet<string>
  /** D-261: aclaración del backend sobre «Más tiempo». */
  notaTiempo?: string | null
  onCerrar: Cerrar
}) {
  const id = useId().replace(/:/g, "")
  const [tipo, setTipo] = useState<TipoPlazoApi>("extension")
  const [alcance, setAlcance] = useState<"todos" | "seleccionados">("seleccionados")
  const [elegidos, setElegidos] = useState<string[]>([])
  const [fecha, setFecha] = useState("")
  const [minutos, setMinutos] = useState("")
  const [motivo, setMotivo] = useState("")
  const [errorLocal, setErrorLocal] = useState<string | null>(null)
  const { error, avisos, pendiente, ejecutar } = useEnvioPlazo(onCerrar)
  const evaluacion = objeto === "evaluacion"
  const grupal = !evaluacion && modalidad === "grupal"
  const tiempo = tipo === "tiempo"
  const unidad = grupal ? "grupos" : "estudiantes"
  const claveDe = (s: SujetoPlazoApi) => (grupal ? s.grupoId : s.matriculaId) ?? ""
  const seleccionados = alcance === "seleccionados"
  const elegidosSujetos = sujetos.filter((s) => elegidos.includes(claveDe(s)))
  const sinIntentos = elegidosSujetos.filter((s) => agotados.has(claveDe(s)))
  // La nueva fecha debe superar el plazo vigente de cada elegido (o el general, si es para todos).
  const plazoMinimo = seleccionados ? elegidosSujetos.map((s) => s.plazo.local).reduce<string | null>((m, l) => (m === null || l > m ? l : m), null) : vencimientoVigente.local
  // «Más tiempo» debe superar lo que ya tiene cada elegido (D-174: nada se acorta).
  const minutosVigentes = elegidosSujetos.reduce((m, s) => Math.max(m, s.minutosAdicionales ?? 0), 0)
  const mensaje = errorLocal ?? error
  const verbo = modo === "solicitar" ? "Solicitar" : "Conceder"
  const titulo = evaluacion ? `${verbo} plazo o más tiempo` : `${verbo} extensión o reapertura`
  const tipos: TipoPlazoApi[] = evaluacion ? ["reapertura", "extension", "tiempo"] : ["extension", "reapertura"]

  function elegirTipo(t: TipoPlazoApi) {
    setTipo(t)
    // D-172: una extensión es solo para seleccionados (y «Más tiempo», D-246).
    if (t !== "reapertura") setAlcance("seleccionados")
  }

  function enviar(e: React.FormEvent) {
    e.preventDefault()
    const minutosLeidos = minutos.trim() === "" ? Number.NaN : Number(minutos)
    const destinatarios = seleccionados ? (grupal ? { grupoIds: elegidos } : { matriculaIds: elegidos }) : {}
    const datos: DatosSolicitudPlazo = { tipo, alcance, ...destinatarios, ...(tiempo ? { minutosAdicionales: minutosLeidos } : { nuevaFecha: fecha }), motivo }
    const problema = evaluacion ? validarSolicitudPlazoEvaluacion(datos, plazoMinimo, minutosVigentes) : validarSolicitudPlazo(datos, modalidad, plazoMinimo)
    setErrorLocal(problema)
    if (problema) return
    const accion = evaluacion ? (modo === "solicitar" ? solicitarPlazoEvaluacionAction : concederPlazoEvaluacionAction) : modo === "solicitar" ? solicitarPlazoAction : concederPlazoAction
    ejecutar(() => accion(objetoId, datos), modo === "solicitar" ? "Solicitud enviada" : "Plazo concedido")
  }

  const campo = campoDelError(mensaje)

  return (
    <ConAvisos titulo={modo === "solicitar" ? "Solicitud enviada" : "Plazo concedido"} avisos={avisos} onCerrar={onCerrar}>
    <form className="flex flex-col gap-4" onSubmit={enviar} noValidate>
      <DialogHeader>
        <DialogTitle>{titulo}</DialogTitle>
        <DialogDescription>
          {modo === "solicitar"
            ? "Un coordinador del programa o un administrador la revisa: hasta entonces no cambia ningún plazo."
            : `Se aplica de inmediato. Si tienes solicitudes tuyas pendientes en esta ${evaluacion ? "evaluación" : "actividad"}, quedan canceladas.`}{" "}
          {evaluacion ? "No se suman intentos." : "Solo cambia el plazo; no se suman intentos."}
        </DialogDescription>
      </DialogHeader>

      <FieldSet>
        <FieldLegend variant="label">Tipo</FieldLegend>
        <div className="flex flex-col gap-2">
          {tipos.map((t) => (
            <Field key={t} orientation="horizontal">
              <input id={`${id}-tipo-${t}`} type="radio" name={`${id}-tipo`} className={claseRadio} checked={tipo === t} onChange={() => elegirTipo(t)} aria-describedby={`${id}-tipo-${t}-ayuda`} />
              <FieldLabel htmlFor={`${id}-tipo-${t}`} className="flex-col items-start gap-0.5 font-normal">
                <span className="font-medium">{etiquetaTipoPlazo[t]}</span>
                <span id={`${id}-tipo-${t}-ayuda`} className="text-xs text-muted-foreground">
                  {t === "tiempo"
                    ? "Minutos extra de duración para estudiantes seleccionados; la fecha de cierre no cambia."
                    : t === "extension"
                      ? `Más plazo para ${unidad} que ya lo necesitan. Solo ${unidad} seleccionados.`
                      : `Vuelve a abrir ${evaluacion ? "la evaluación" : "la actividad"}: para todos o para ${unidad} seleccionados.`}
                </span>
              </FieldLabel>
            </Field>
          ))}
        </div>
      </FieldSet>

      {tipo === "reapertura" && (
        <FieldSet>
          <FieldLegend variant="label">Alcance</FieldLegend>
          <div className="flex flex-col gap-2">
            {(["todos", "seleccionados"] as const).map((a) => (
              <Field key={a} orientation="horizontal">
                <input id={`${id}-alcance-${a}`} type="radio" name={`${id}-alcance`} className={claseRadio} checked={alcance === a} onChange={() => setAlcance(a)} />
                <FieldLabel htmlFor={`${id}-alcance-${a}`} className="font-normal">
                  {a === "todos" ? `Todos los ${unidad}` : `Solo ${unidad} seleccionados`}
                </FieldLabel>
              </Field>
            ))}
          </div>
        </FieldSet>
      )}

      {seleccionados && (
        <FieldSet>
          <FieldLegend variant="label" id={`${id}-destinatarios`}>
            {grupal ? "Grupos" : "Estudiantes"} ({elegidos.length} {elegidos.length === 1 ? "elegido" : "elegidos"})
          </FieldLegend>
          {sujetos.length === 0 ? (
            <p className="text-sm text-muted-foreground">No hay {unidad} a quienes dar más plazo.</p>
          ) : (
            <div role="group" aria-labelledby={`${id}-destinatarios`} tabIndex={0} className="max-h-56 overflow-y-auto rounded-lg border p-2 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">
              <ul className="flex flex-col gap-1">
                {sujetos.map((s) => {
                  const clave = claveDe(s)
                  return (
                    <li key={clave}>
                      <Field orientation="horizontal" className="items-start">
                        <Checkbox
                          id={`${id}-d-${clave}`}
                          checked={elegidos.includes(clave)}
                          onCheckedChange={(marcado) => setElegidos((prev) => (marcado ? [...new Set([...prev, clave])] : prev.filter((x) => x !== clave)))}
                        />
                        <FieldLabel htmlFor={`${id}-d-${clave}`} className="min-w-0 flex-col items-start gap-0.5 font-normal">
                          <span className="text-sm break-words">{s.nombre}</span>
                          <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                            {evaluacion ? "Cierre" : "Plazo"}: {s.plazo.texto}
                            {s.extendido && <ToneBadge tone="info">Extendido</ToneBadge>}
                            {(s.minutosAdicionales ?? 0) > 0 && <ToneBadge tone="info">+{s.minutosAdicionales} min</ToneBadge>}
                            {agotados.has(clave) && <ToneBadge tone="warning">Sin intentos</ToneBadge>}
                          </span>
                        </FieldLabel>
                      </Field>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
        </FieldSet>
      )}

      {sinIntentos.length > 0 && (
        <Alert role="note">
          <AlertDescription>
            {sinIntentos.length === 1 ? `${sinIntentos[0].nombre} ya usó` : `${sinIntentos.length} de los elegidos ya usaron`} todos sus intentos: el plazo extra no les da intentos adicionales.
          </AlertDescription>
        </Alert>
      )}

      {tiempo ? (
        <>
          <Field>
            <FieldLabel htmlFor={`${id}-minutos`}>Minutos adicionales</FieldLabel>
            <Input
              id={`${id}-minutos`}
              type="number"
              inputMode="numeric"
              min={MINUTOS_ADICIONALES_MIN}
              max={MINUTOS_ADICIONALES_MAX}
              step={1}
              value={minutos}
              required
              aria-invalid={campo === "minutos" ? true : undefined}
              aria-describedby={campo === "minutos" ? `${id}-minutos-ayuda ${id}-error` : `${id}-minutos-ayuda`}
              onChange={(e) => setMinutos(e.target.value)}
            />
            <FieldDescription id={`${id}-minutos-ayuda`}>
              De {MINUTOS_ADICIONALES_MIN} a {MINUTOS_ADICIONALES_MAX} minutos
              {minutosVigentes > 0 ? `; debe superar los ${minutosVigentes} min que ya tiene alguno de los elegidos` : ""}. Se suman a la duración de la evaluación.
            </FieldDescription>
          </Field>
          <Alert role="note">
            <AlertDescription>
              {notaTiempo || "«Más tiempo» no alarga el cierre: el intento termina al cumplirse la duración o la hora de cierre de la persona, lo que ocurra antes. Si hace falta, pide también una extensión."}
            </AlertDescription>
          </Alert>
        </>
      ) : (
        <Field>
          <FieldLabel htmlFor={`${id}-fecha`}>Nueva fecha y hora</FieldLabel>
          <Input
            id={`${id}-fecha`}
            type="datetime-local"
            value={fecha}
            min={ahoraLocalEcuador()}
            required
            aria-invalid={campo === "fecha" ? true : undefined}
            aria-describedby={campo === "fecha" ? `${id}-fecha-ayuda ${id}-error` : `${id}-fecha-ayuda`}
            onChange={(e) => setFecha(e.target.value)}
          />
          <FieldDescription id={`${id}-fecha-ayuda`}>
            {fechaLocalLegible(fecha) ? `Fecha elegida: ${fechaLocalLegible(fecha)} (${ETIQUETA_ZONA}).` : `Elige la fecha y la hora (${ETIQUETA_ZONA}).`}{" "}
            {plazoMinimo ? `Debe ser posterior al ${evaluacion ? "cierre" : "plazo"} vigente (${fechaLocalLegible(plazoMinimo)}).` : `Debe ser posterior al ${evaluacion ? "cierre" : "plazo"} vigente.`}
          </FieldDescription>
        </Field>
      )}

      <CampoMotivoPlazo
        id={id}
        etiqueta="Motivo"
        valor={motivo}
        setValor={setMotivo}
        obligatorio
        ayuda={`De ${MOTIVO_PLAZO_MIN} a ${MOTIVO_PLAZO_MAX.toLocaleString(LOCALE)} caracteres. Lo ve la administración; el estudiante no.`}
        error={campo === "motivo" ? mensaje : null}
      />

      <ErrorPlazo id={`${id}-error`} mensaje={mensaje} />
      <Pie pendiente={pendiente} etiqueta={verbo === "Solicitar" ? "Enviar solicitud" : "Conceder plazo"} onVolver={() => onCerrar(false)} />
    </form>
    </ConAvisos>
  )
}

// ------------------------------------------------------------------ cancelar una solicitud propia
export function DialogoCancelarPlazo({ solicitud, onCerrar }: { solicitud: SolicitudPlazoApi; onCerrar: Cerrar }) {
  const id = useId().replace(/:/g, "")
  const { error, pendiente, ejecutar } = useEnvioPlazo(onCerrar)
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        ejecutar(() => cancelarSolicitudPlazoAction(solicitud.id), "Solicitud cancelada")
      }}
    >
      <DialogHeader>
        <DialogTitle>Cancelar la solicitud</DialogTitle>
        <DialogDescription>
          Se cancelará tu solicitud de {etiquetaTipoPlazo[solicitud.tipo].toLowerCase()} ({textoPlazoSolicitud(solicitud).toLowerCase()} · {resumenDestinatarios(solicitud)}). Ya no podrá aprobarse; si la necesitas, pide una nueva.
        </DialogDescription>
      </DialogHeader>
      <ErrorPlazo id={`${id}-error`} mensaje={error} />
      <Pie pendiente={pendiente} etiqueta="Cancelar solicitud" destructivo onVolver={() => onCerrar(false)} />
    </form>
  )
}

// ------------------------------------------------------------------ aprobar o rechazar (administración)
export function DialogoResolverPlazo({ solicitud, accion, onCerrar }: { solicitud: SolicitudPlazoApi; accion: "aprobar" | "rechazar"; onCerrar: Cerrar }) {
  const id = useId().replace(/:/g, "")
  const [motivo, setMotivo] = useState("")
  const [errorLocal, setErrorLocal] = useState<string | null>(null)
  const { error, avisos, pendiente, ejecutar } = useEnvioPlazo(onCerrar)
  const rechazar = accion === "rechazar"
  const mensaje = errorLocal ?? error

  return (
    <ConAvisos titulo="Solicitud aprobada" avisos={avisos} onCerrar={onCerrar}>
    <form
      className="flex flex-col gap-4"
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        if (rechazar && !motivoPlazoValido(motivo)) return setErrorLocal(`Escribe el motivo del rechazo (de ${MOTIVO_PLAZO_MIN} a ${MOTIVO_PLAZO_MAX.toLocaleString(LOCALE)} caracteres).`)
        if (!rechazar && motivo.trim() && !motivoPlazoValido(motivo)) return setErrorLocal(`El motivo debe tener de ${MOTIVO_PLAZO_MIN} a ${MOTIVO_PLAZO_MAX.toLocaleString(LOCALE)} caracteres.`)
        setErrorLocal(null)
        ejecutar(() => (rechazar ? rechazarSolicitudPlazoAction(solicitud.id, motivo) : aprobarSolicitudPlazoAction(solicitud.id, motivo || null)), rechazar ? "Solicitud rechazada" : "Solicitud aprobada")
      }}
    >
      <DialogHeader>
        <DialogTitle>{rechazar ? "Rechazar la solicitud" : "Aprobar la solicitud"}</DialogTitle>
        <DialogDescription>
          {rechazar
            ? `Se rechazará la solicitud de ${etiquetaTipoPlazo[solicitud.tipo].toLowerCase()} de ${tituloDeSolicitud(solicitud)}. El tutor verá tu motivo.`
            : `Se aprobará tal como se pidió: ${etiquetaTipoPlazo[solicitud.tipo].toLowerCase()}, ${textoPlazoSolicitud(solicitud).toLowerCase()}${solicitud.tipo === "tiempo" ? "" : ` (${ETIQUETA_ZONA})`}, para ${solicitud.alcance === "todos" ? resumenDestinatarios(solicitud).toLowerCase() : resumenDestinatarios(solicitud)}. ${solicitud.tipo === "tiempo" ? "«Más tiempo» no alarga el cierre: el intento termina al cumplirse la duración o la hora de cierre de la persona, lo que ocurra antes. " : ""}Solo cambia el plazo; no se suman intentos y no se puede acortar después.`}
        </DialogDescription>
      </DialogHeader>
      <CampoMotivoPlazo
        id={id}
        etiqueta={rechazar ? "Motivo del rechazo" : "Motivo"}
        valor={motivo}
        setValor={setMotivo}
        obligatorio={rechazar}
        ayuda={rechazar ? `De ${MOTIVO_PLAZO_MIN} a ${MOTIVO_PLAZO_MAX.toLocaleString(LOCALE)} caracteres. Queda en la auditoría.` : `Hasta ${MOTIVO_PLAZO_MAX.toLocaleString(LOCALE)} caracteres. Queda en la auditoría.`}
        error={campoDelError(mensaje) === "motivo" ? mensaje : null}
      />
      <ErrorPlazo id={`${id}-error`} mensaje={mensaje} />
      <Pie pendiente={pendiente} etiqueta={rechazar ? "Rechazar solicitud" : "Aprobar solicitud"} destructivo={rechazar} onVolver={() => onCerrar(false)} />
    </form>
    </ConAvisos>
  )
}

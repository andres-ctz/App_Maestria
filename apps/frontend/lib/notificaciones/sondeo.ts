/**
 * Programación del sondeo del contador (D-303), sin React ni DOM para poder probarla.
 * Reglas: nunca dos consultas a la vez, espera mínima entre consultas, nada con la pestaña oculta
 * y, si la sesión caducó, no se vuelve a consultar.
 */
export const INTERVALO_SONDEO_MS = 60_000
export const ESPERA_MINIMA_MS = 5_000

export type RespuestaContador = { tipo: "ok"; sinLeer: number } | { tipo: "sesion-caducada" } | { tipo: "error" }

export interface OpcionesSondeo {
  consultar: () => Promise<RespuestaContador>
  alRecibir: (sinLeer: number) => void
  alCaducar: () => void
  visible: () => boolean
  ahora: () => number
  esperaMinima?: number
}

export function crearSondeo({ consultar, alRecibir, alCaducar, visible, ahora, esperaMinima = ESPERA_MINIMA_MS }: OpcionesSondeo) {
  let enCurso = false
  let repetir = false
  let detenido = false
  let ultima = -Infinity

  /** `forzar` (cambio de ruta, aviso de lectura) se salta la espera mínima, pero nunca solapa: se repite al terminar la actual. */
  async function pedir(forzar = false): Promise<void> {
    if (detenido || !visible()) return
    if (enCurso) {
      if (forzar) repetir = true
      return
    }
    if (!forzar && ahora() - ultima < esperaMinima) return
    enCurso = true
    ultima = ahora()
    try {
      const r = await consultar()
      if (r.tipo === "ok") alRecibir(r.sinLeer)
      else if (r.tipo === "sesion-caducada") {
        detenido = true
        alCaducar()
      }
    } catch {
      // Un fallo de red conserva el último valor.
    } finally {
      enCurso = false
    }
    if (repetir && !detenido) {
      repetir = false
      await pedir(true)
    }
  }

  return { pedir, detenido: () => detenido }
}

/** Consulta real: GET al Route Handler (no usa acciones de servidor, que Next encola en serie). 401 o redirección al login = sesión caducada. */
export async function consultarContador(): Promise<RespuestaContador> {
  const r = await fetch("/api/notificaciones/contador", { cache: "no-store", credentials: "same-origin", headers: { accept: "application/json" } })
  if (r.status === 401 || r.redirected) return { tipo: "sesion-caducada" }
  if (!r.ok) return { tipo: "error" }
  const cuerpo = (await r.json().catch(() => null)) as { sinLeer?: unknown } | null
  return typeof cuerpo?.sinLeer === "number" && Number.isFinite(cuerpo.sinLeer) && cuerpo.sinLeer >= 0 ? { tipo: "ok", sinLeer: Math.floor(cuerpo.sinLeer) } : { tipo: "error" }
}

/** Evento de ventana que avisa a la campana de que la bandeja marcó una notificación como leída. */
export const EVENTO_LEIDA = "notificaciones:leida"

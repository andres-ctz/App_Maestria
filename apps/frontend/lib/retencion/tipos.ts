/**
 * Retención de datos (§15.6, §23; D-394, D-400…D-414): tipos, lectura defensiva de las respuestas del backend, validación de
 * los plazos y textos de la pantalla. Sin dependencias de servidor, para usarse también en el navegador.
 */

export type ClavePlazo = "documentosAnios" | "anonimizacionAnios" | "auditoriaAnios" | "sesionesDias" | "notificacionesMeses"

export const CLAVES_PLAZO: ClavePlazo[] = ["documentosAnios", "anonimizacionAnios", "auditoriaAnios", "sesionesDias", "notificacionesMeses"]

/** `null` = conservar sin plazo (D-401). */
export type Plazos = Record<ClavePlazo, number | null>

export type Unidad = "años" | "días" | "meses"
export type Rangos = Record<ClavePlazo, { min: number; max: number; unidad: Unidad }>

/** Valores de D-401: solo se usan si el backend no los envía. El backend vuelve a validar. */
export const RANGOS_PREDETERMINADOS: Rangos = {
  documentosAnios: { min: 1, max: 20, unidad: "años" },
  anonimizacionAnios: { min: 1, max: 20, unidad: "años" },
  auditoriaAnios: { min: 5, max: 50, unidad: "años" },
  sesionesDias: { min: 30, max: 3650, unidad: "días" },
  notificacionesMeses: { min: 1, max: 120, unidad: "meses" },
}

export interface FechaHoraApi {
  iso: string
  /** DD/MM/AAAA HH:mm en la zona horaria institucional. */
  texto: string
}

export type ResultadoEjecucion = "completa" | "parcial" | "interrumpida" | "con_errores"

export const CLAVES_CONTEO = ["postulaciones", "archivosEliminados", "archivosSueltos", "usuariosAnonimizados", "sesiones", "enlacesCuenta", "envios", "notificaciones", "eventos"] as const
export type ClaveConteo = (typeof CLAVES_CONTEO)[number]
export type Conteos = Record<ClaveConteo, number>

export interface EjecucionRetencion {
  iniciadaEn: FechaHoraApi
  terminadaEn: FechaHoraApi
  resultado: ResultadoEjecucion
  conteos: Conteos
  errores: string[]
}

export interface ConfiguracionRetencion {
  version: number
  aplicar: boolean
  plazos: Plazos
  rangos: Rangos
  sugeridos: Plazos
  /** DD/MM/AAAA del último día en que corrió la tarea. */
  ultimoDiaEjecutado: string | null
  ultimaEjecucion: EjecucionRetencion | null
  actualizadoEn: FechaHoraApi
  actualizadoPor: string | null
}

export interface Previsualizacion {
  calculadaEn: FechaHoraApi
  aplicar: boolean
  plazos: Plazos
  documentos: { postulaciones: number; archivos: number } | null
  archivosSueltos: number | null
  anonimizaciones: number | null
  sesiones: number | null
  enlacesCuenta: number | null
  notificaciones: { envios: number; notificaciones: number; eventos: number } | null
  auditoriaPlazoAnios: number | null
}

// ------------------------------------------------------------------ lectura defensiva
const objeto = (x: unknown): Record<string, unknown> | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null)
const entero = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x)
const contador = (x: unknown): x is number => entero(x) && x >= 0
const nuloOEntero = (x: unknown): number | null | undefined => (x === null || x === undefined ? null : entero(x) ? x : undefined)

function aFecha(x: unknown): FechaHoraApi | null {
  const o = objeto(x)
  return o && typeof o.iso === "string" && typeof o.texto === "string" ? { iso: o.iso, texto: o.texto } : null
}

function aPlazos(x: unknown): Plazos | null {
  const o = objeto(x)
  if (!o) return null
  const p = {} as Plazos
  for (const c of CLAVES_PLAZO) {
    const v = nuloOEntero(o[c])
    if (v === undefined) return null
    p[c] = v
  }
  return p
}

function aRangos(x: unknown): Rangos {
  const o = objeto(x)
  if (!o) return RANGOS_PREDETERMINADOS
  const r = {} as Rangos
  for (const c of CLAVES_PLAZO) {
    const q = objeto(o[c])
    const base = RANGOS_PREDETERMINADOS[c]
    r[c] = q && entero(q.min) && entero(q.max) && q.min <= q.max ? { min: q.min, max: q.max, unidad: base.unidad } : base
  }
  return r
}

function aConteos(x: unknown): Conteos | null {
  const o = objeto(x)
  if (!o) return null
  const c = {} as Conteos
  for (const k of CLAVES_CONTEO) c[k] = contador(o[k]) ? o[k] : 0
  return c
}

const RESULTADOS: ResultadoEjecucion[] = ["completa", "parcial", "interrumpida", "con_errores"]

function aEjecucion(x: unknown): EjecucionRetencion | null {
  const o = objeto(x)
  if (!o) return null
  const iniciadaEn = aFecha(o.iniciadaEn)
  const terminadaEn = aFecha(o.terminadaEn)
  const conteos = aConteos(o.conteos)
  if (!iniciadaEn || !terminadaEn || !conteos || !RESULTADOS.includes(o.resultado as ResultadoEjecucion)) return null
  const errores = Array.isArray(o.errores) ? o.errores.filter((e): e is string => typeof e === "string") : []
  return { iniciadaEn, terminadaEn, resultado: o.resultado as ResultadoEjecucion, conteos, errores }
}

export function aConfiguracionRetencion(x: unknown): ConfiguracionRetencion | null {
  const o = objeto(x)
  if (!o || !entero(o.version) || o.version < 1 || typeof o.aplicar !== "boolean") return null
  const plazos = aPlazos(o.plazos)
  const sugeridos = aPlazos(o.sugeridos)
  const actualizadoEn = aFecha(o.actualizadoEn)
  if (!plazos || !sugeridos || !actualizadoEn) return null
  const por = objeto(o.actualizadoPor)
  return {
    version: o.version,
    aplicar: o.aplicar,
    plazos,
    rangos: aRangos(o.rangos),
    sugeridos,
    ultimoDiaEjecutado: typeof o.ultimoDiaEjecutado === "string" ? o.ultimoDiaEjecutado : null,
    ultimaEjecucion: aEjecucion(o.ultimaEjecucion),
    actualizadoEn,
    actualizadoPor: por && typeof por.nombre === "string" ? por.nombre : null,
  }
}

const contadorONulo = (x: unknown): number | null => (contador(x) ? x : null)

export function aPrevisualizacion(x: unknown): Previsualizacion | null {
  const o = objeto(x)
  const calculadaEn = o && aFecha(o.calculadaEn)
  const plazos = o && aPlazos(o.plazos)
  if (!o || !calculadaEn || !plazos || typeof o.aplicar !== "boolean") return null
  const d = objeto(o.documentos)
  const n = objeto(o.notificaciones)
  const aud = objeto(o.auditoria)
  return {
    calculadaEn,
    aplicar: o.aplicar,
    plazos,
    documentos: d && contador(d.postulaciones) && contador(d.archivos) ? { postulaciones: d.postulaciones, archivos: d.archivos } : null,
    archivosSueltos: contadorONulo(o.archivosSueltos),
    anonimizaciones: contadorONulo(o.anonimizaciones),
    sesiones: contadorONulo(o.sesiones),
    enlacesCuenta: contadorONulo(o.enlacesCuenta),
    notificaciones: n && contador(n.envios) && contador(n.notificaciones) && contador(n.eventos) ? { envios: n.envios, notificaciones: n.notificaciones, eventos: n.eventos } : null,
    auditoriaPlazoAnios: aud ? (nuloOEntero(aud.plazoAnios) ?? null) : null,
  }
}

// ------------------------------------------------------------------ formulario (mismas reglas que el backend, D-401)
export interface ValorPlazo {
  /** «Conservar (sin plazo)». */
  conservar: boolean
  /** Texto escrito; solo cuenta si no se conserva. */
  texto: string
}

export type ValoresFormulario = Record<ClavePlazo, ValorPlazo>
export type ErroresPlazos = Partial<Record<ClavePlazo, string>>

export function valoresDesde(plazos: Plazos): ValoresFormulario {
  const v = {} as ValoresFormulario
  for (const c of CLAVES_PLAZO) v[c] = plazos[c] === null ? { conservar: true, texto: "" } : { conservar: false, texto: String(plazos[c]) }
  return v
}

/** Número que representa el texto, o `null` si no es un entero escrito solo con dígitos. */
export function enteroDeTexto(texto: string): number | null {
  const t = texto.trim()
  return /^\d{1,9}$/.test(t) ? Number(t) : null
}

export function plazosDesde(valores: ValoresFormulario): Plazos {
  const p = {} as Plazos
  for (const c of CLAVES_PLAZO) p[c] = valores[c].conservar ? null : enteroDeTexto(valores[c].texto)
  return p
}

export const ETIQUETA_PLAZO: Record<ClavePlazo, string> = {
  documentosAnios: "Documentos de postulaciones no admitidas o desistidas",
  anonimizacionAnios: "Datos personales de esas postulaciones",
  auditoriaAnios: "Auditoría",
  sesionesDias: "Sesiones",
  notificacionesMeses: "Notificaciones",
}

/** Frase corta para los mensajes («El plazo de … debe ser …»), igual que la del backend. */
const NOMBRE_EN_MENSAJE: Record<ClavePlazo, string> = {
  documentosAnios: "documentos de postulaciones",
  anonimizacionAnios: "anonimización",
  auditoriaAnios: "auditoría",
  sesionesDias: "sesiones",
  notificacionesMeses: "notificaciones",
}

export const AYUDA_PLAZO: Record<ClavePlazo, string> = {
  documentosAnios: "Se borran los archivos subidos a postulaciones no admitidas, de convocatorias canceladas o cerradas, y los borradores nunca enviados. El plazo cuenta desde el último cambio de la postulación o el cierre de la convocatoria.",
  anonimizacionAnios: "Se anonimizan las cuentas de postulantes sin matrícula cuyas postulaciones ya vencieron. No puede ser menor que el plazo de los documentos.",
  auditoriaAnios: "El plazo se guarda y se muestra, pero la auditoría no se borra en esta versión: está protegida contra borrado.",
  sesionesDias: "Se borran las sesiones cerradas o sin actividad, y los enlaces de cuenta usados o vencidos hace más de 90 días.",
  notificacionesMeses: "Se borran las notificaciones y sus envíos, y los eventos ya procesados que quedan sin notificaciones.",
}

/** Errores por campo. Coinciden con los del backend, que vuelve a validar (`plazos-invalidos`). */
export function validarPlazosFormulario(valores: ValoresFormulario, rangos: Rangos): ErroresPlazos {
  const e: ErroresPlazos = {}
  const plazos = plazosDesde(valores)
  for (const c of CLAVES_PLAZO) {
    if (valores[c].conservar) continue
    const { min, max, unidad } = rangos[c]
    const v = plazos[c]
    if (v === null || v < min || v > max) e[c] = `El plazo de ${NOMBRE_EN_MENSAJE[c]} debe ser un número entero de ${min} a ${max} ${unidad}.`
  }
  if (!valores.anonimizacionAnios.conservar && !e.anonimizacionAnios) {
    const anon = plazos.anonimizacionAnios
    if (valores.documentosAnios.conservar) {
      e.anonimizacionAnios = "Para anonimizar hay que fijar también el plazo de los documentos: la anonimización no puede ocurrir antes que su borrado."
    } else if (anon !== null && plazos.documentosAnios !== null && anon < plazos.documentosAnios) {
      e.anonimizacionAnios = "La anonimización no puede ocurrir antes que el borrado de los documentos."
    }
  }
  return e
}

export function plazosIguales(a: Plazos, b: Plazos): boolean {
  return CLAVES_PLAZO.every((c) => a[c] === b[c])
}

/**
 * ¿Hay que pedir confirmación explícita antes de guardar? Sí si, tras guardar, la retención quedará aplicándose y algo cambió
 * (se activa, o se cambian plazos con la tarea ya activa): puede borrar de forma definitiva.
 */
export function requiereConfirmacion(actual: Pick<ConfiguracionRetencion, "aplicar" | "plazos">, nuevo: { aplicar: boolean; plazos: Plazos }): boolean {
  if (!nuevo.aplicar) return false
  return !actual.aplicar || !plazosIguales(actual.plazos, nuevo.plazos)
}

export function textoPlazo(valor: number | null, unidad: Unidad): string {
  if (valor === null) return "Se conserva sin plazo"
  const u = valor === 1 ? { años: "año", días: "día", meses: "mes" }[unidad] : unidad
  return `${valor} ${u}`
}

// ------------------------------------------------------------------ textos
export const ETIQUETA_RESULTADO: Record<ResultadoEjecucion, string> = {
  completa: "Completa",
  parcial: "Parcial: lo que falta sigue en la próxima ejecución",
  interrumpida: "Interrumpida: se desactivó la retención a mitad de camino",
  con_errores: "Con errores",
}

export const TONO_RESULTADO: Record<ResultadoEjecucion, "success" | "warning" | "danger"> = {
  completa: "success",
  parcial: "warning",
  interrumpida: "warning",
  con_errores: "danger",
}

export const ETIQUETA_CONTEO: Record<ClaveConteo, string> = {
  postulaciones: "Postulaciones con documentos borrados",
  archivosEliminados: "Archivos eliminados",
  archivosSueltos: "Archivos sueltos de borradores descartados",
  usuariosAnonimizados: "Cuentas anonimizadas",
  sesiones: "Sesiones borradas",
  enlacesCuenta: "Enlaces de cuenta borrados",
  envios: "Envíos de notificaciones borrados",
  notificaciones: "Notificaciones borradas",
  eventos: "Eventos procesados borrados",
}

/** Lo que la retención nunca borra (D-394, D-401, D-409, D-411). */
export const NUNCA_SE_BORRA: readonly string[] = [
  "El expediente del estudiante: matrícula y notas son permanentes y no se pueden configurar.",
  "Las entregas y los intentos de actividades y evaluaciones.",
  "El comprobante de matrícula y los documentos de admisión de quien llegó a matricularse.",
  "La auditoría: su plazo se guarda, pero en esta versión no se borra nada de ella.",
]

/** Lo que la anonimización no alcanza (D-412). */
export const LIMITES_RETENCION: readonly string[] = [
  "La auditoría conserva el nombre y el correo de quien realizó cada acción, hasta que se purgue (su purga no está activa en esta versión).",
  "Los textos libres del historial de postulaciones, de las decisiones de admisión y de otros registros inalterables no se modifican.",
  "Las entregas ya enviadas se conservan tal como se entregaron.",
  "Los PDF y hojas de cálculo ya descargados, los correos ya enviados y las copias de seguridad no se pueden alcanzar.",
]

export const MENSAJE_VERSION_OBSOLETA = "Otro administrador cambió la configuración mientras la editabas. Recarga para ver la versión actual."

export function esVersionObsoleta(error: string): boolean {
  return error === "version-obsoleta"
}

export const TEXTO_AVISO_APLICAR =
  "Al activar la retención, una tarea diaria (desde las 03:00, hora de Ecuador) borrará de forma definitiva los datos que superen los plazos guardados. No se puede deshacer. Cada ejecución queda en la auditoría."

// ------------------------------------------------------------------ datos anonimizados o archivos eliminados (D-404, D-405)
export const TEXTO_DATOS_ANONIMIZADOS = "Datos anonimizados por retención"
export const TEXTO_PERSONA_ANONIMIZADA = "Persona anonimizada"

/** `datosEnviados` de una postulación anonimizada es `{"anonimizado": true}`. */
export function datosEnviadosAnonimizados(datos: unknown): boolean {
  const o = objeto(datos)
  return o !== null && o.anonimizado === true
}

/** «Documento eliminado por retención el DD/MM/AAAA» (D-404), en la zona horaria institucional. */
export function textoArchivoEliminado(eliminadoEn: string, zona: string): string {
  const d = new Date(eliminadoEn)
  if (Number.isNaN(d.getTime())) return "Documento eliminado por retención"
  const partes = new Intl.DateTimeFormat("en-CA", { timeZone: zona, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d)
  const p = (t: string) => partes.find((x) => x.type === t)?.value ?? ""
  return `Documento eliminado por retención el ${p("day")}/${p("month")}/${p("year")}`
}

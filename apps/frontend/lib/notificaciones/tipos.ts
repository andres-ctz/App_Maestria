/**
 * Tipos, adaptadores defensivos y textos de las notificaciones internas (§14, D-290…D-305).
 * Sin dependencias de servidor. Lo que llega del backend no se da por bueno: se normaliza y el enlace
 * se valida como ruta interna antes de usarlo.
 */
import { idValido, type FechaHoraApi } from "@/lib/actividades/tipos"

export { idValido }

export const CATEGORIAS = [
  "postulaciones_nuevas",
  "documentos_pendientes",
  "solicitudes_correccion",
  "cambios_estado_postulacion",
  "admisiones",
  "matriculas",
  "vencimientos",
  "actividades_nuevas",
  "entregas_pendientes",
  "calificaciones",
  "publicacion_resultados",
  "seguimiento_academico",
  "compromisos",
  "eventos_relevantes_curso",
] as const
export type CategoriaNotificacionApi = (typeof CATEGORIAS)[number]

export const etiquetaCategoria: Record<CategoriaNotificacionApi, string> = {
  postulaciones_nuevas: "Postulaciones nuevas",
  documentos_pendientes: "Documentos pendientes",
  solicitudes_correccion: "Solicitudes de corrección",
  cambios_estado_postulacion: "Cambios de estado de la postulación",
  admisiones: "Admisiones",
  matriculas: "Matrículas",
  vencimientos: "Vencimientos",
  actividades_nuevas: "Actividades nuevas",
  entregas_pendientes: "Entregas pendientes",
  calificaciones: "Calificaciones",
  publicacion_resultados: "Publicación de resultados",
  seguimiento_academico: "Seguimiento académico",
  compromisos: "Compromisos",
  eventos_relevantes_curso: "Eventos del curso",
}

/** Una categoría desconocida (el backend puede ser más nuevo) se muestra como «Notificación». */
export const textoCategoria = (c: string): string => (Object.hasOwn(etiquetaCategoria, c) ? etiquetaCategoria[c as CategoriaNotificacionApi] : "Notificación")

export interface NotificacionApi {
  id: string
  tipo: string
  categoria: string
  titulo: string
  cuerpo: string
  /** Ya validado como ruta interna; null si no lleva enlace o no es de fiar. */
  enlace: string | null
  creadaEn: FechaHoraApi | null
  leida: boolean
}

export interface PaginaNotificacionesApi {
  notificaciones: NotificacionApi[]
  total: number
  pagina: number
  tamano: number
}

export const TAMANO_PAGINA = 20
export const TAMANO_PANEL = 5
export const MAX_INSIGNIA = 99

// ------------------------------------------------------------------ enlaces
/**
 * Solo rutas internas: empieza por «/», no por «//», sin «:» ni «\», sin espacios ni caracteres de
 * control y sin segmentos «..» o «.». Todo lo demás se descarta (redirección abierta).
 */
export function enlaceInterno(valor: unknown): string | null {
  if (typeof valor !== "string" || valor.length === 0 || valor.length > 500) return null
  if (!valor.startsWith("/") || valor.startsWith("//")) return null
  if (/[:\\\s\u0000-\u001f\u007f]/.test(valor)) return null
  const ruta = valor.split(/[?#]/)[0]
  if (ruta.split("/").some((s) => s === ".." || s === ".")) return null
  // Una codificación de «..», «\» o «:» tampoco pasa.
  if (/%(2e|5c|3a|2f%2f)/i.test(valor)) return null
  return valor
}

// ------------------------------------------------------------------ adaptadores
const esObjeto = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x)
const texto = (x: unknown): string => (typeof x === "string" ? x : "")
const entero = (x: unknown, defecto: number): number => (typeof x === "number" && Number.isFinite(x) && x >= 0 ? Math.floor(x) : defecto)

function aFecha(x: unknown): FechaHoraApi | null {
  return esObjeto(x) && typeof x.texto === "string" ? { iso: texto(x.iso), texto: x.texto, local: texto(x.local) } : null
}

export function aNotificacion(x: unknown): NotificacionApi | null {
  if (!esObjeto(x) || !idValido(x.id)) return null
  return {
    id: x.id,
    tipo: texto(x.tipo),
    categoria: texto(x.categoria),
    titulo: texto(x.titulo) || "Notificación",
    cuerpo: texto(x.cuerpo),
    enlace: enlaceInterno(x.enlace),
    creadaEn: aFecha(x.creadaEn),
    leida: x.leida === true,
  }
}

export function aPaginaNotificaciones(x: unknown): PaginaNotificacionesApi | null {
  if (!esObjeto(x)) return null
  const lista = Array.isArray(x.notificaciones) ? x.notificaciones.map(aNotificacion).filter((n): n is NotificacionApi => n !== null) : []
  return { notificaciones: lista, total: entero(x.total, lista.length), pagina: Math.max(1, entero(x.pagina, 1)), tamano: Math.max(1, entero(x.tamano, TAMANO_PAGINA)) }
}

export function aContador(x: unknown): number | null {
  return esObjeto(x) && typeof x.sinLeer === "number" && Number.isFinite(x.sinLeer) && x.sinLeer >= 0 ? Math.floor(x.sinLeer) : null
}

// ------------------------------------------------------------------ textos
/** Insignia de la campana: vacía sin pendientes y «99+» por encima de 99. */
export const textoInsignia = (n: number): string => (n <= 0 ? "" : n > MAX_INSIGNIA ? `${MAX_INSIGNIA}+` : String(n))

/** Nombre accesible de la campana. */
export function nombreCampana(n: number | null): string {
  if (n === null) return "Notificaciones"
  if (n <= 0) return "Notificaciones, sin notificaciones nuevas"
  return `Notificaciones, ${n > MAX_INSIGNIA ? `más de ${MAX_INSIGNIA}` : n} sin leer`
}

// ------------------------------------------------------------------ bandeja
export const paginaDeConsulta = (v: unknown): number => {
  const n = typeof v === "string" && /^\d{1,6}$/.test(v) ? Number(v) : 1
  return n >= 1 ? n : 1
}
export const soloNoLeidasDeConsulta = (v: unknown): boolean => (Array.isArray(v) ? v[0] : v) === "1"
export const totalPaginas = (total: number, tamano: number) => Math.max(1, Math.ceil(total / Math.max(1, tamano)))
export const textoPagina = (pagina: number, total: number, tamano: number) => `Página ${pagina} de ${totalPaginas(total, tamano)}`

/** Dirección de la bandeja con su filtro y página en la URL. */
export function hrefBandeja(soloNoLeidas: boolean, pagina: number): string {
  const p = new URLSearchParams()
  if (soloNoLeidas) p.set("sin-leer", "1")
  if (pagina > 1) p.set("pagina", String(pagina))
  const q = p.toString()
  return q ? `/notificaciones?${q}` : "/notificaciones"
}

// ------------------------------------------------------------------ pestañas (D-304)
export const VISTAS = ["bandeja", "preferencias", "configuracion", "historial"] as const
export type VistaNotificaciones = (typeof VISTAS)[number]
export const VISTAS_ADMIN: readonly VistaNotificaciones[] = ["configuracion", "historial"]
export const etiquetaVista: Record<VistaNotificaciones, string> = { bandeja: "Bandeja", preferencias: "Preferencias", configuracion: "Configuración", historial: "Historial" }

/** Pestaña pedida en la URL: lista cerrada. Algo desconocido, o una pestaña de administración sin serlo, cae en la bandeja. */
export function vistaDeConsulta(v: unknown, esAdmin: boolean): VistaNotificaciones {
  const valor = Array.isArray(v) ? v[0] : v
  const vista = VISTAS.find((x) => x === valor)
  if (!vista) return "bandeja"
  return VISTAS_ADMIN.includes(vista) && !esAdmin ? "bandeja" : vista
}

export const CANALES = ["interna", "correo"] as const
export type CanalApi = (typeof CANALES)[number]
export const etiquetaCanal: Record<CanalApi, string> = { interna: "Interna", correo: "Correo" }

export const ESTADOS_ENVIO = ["pendiente", "enviado", "fallido", "omitido"] as const
export type EstadoEnvioApi = (typeof ESTADOS_ENVIO)[number]
export const etiquetaEstadoEnvio: Record<EstadoEnvioApi, string> = { pendiente: "Pendiente", enviado: "Enviado", fallido: "Fallido", omitido: "Omitido" }

/** Tipos del catálogo del backend (filtro del historial). */
export const TIPOS = {
  postulacion_recibida: "Nueva postulación",
  documentos_pendientes: "Documentos pendientes",
  correccion_solicitada: "Corrección solicitada",
  correccion_reenviada: "Corrección reenviada",
  estado_postulacion_cambiado: "Cambio de estado de la postulación",
  admision_resuelta: "Resultado de admisión",
  oferta_vacante_enviada: "Oferta de vacante",
  matricula_registrada: "Matrícula registrada",
  compromiso_vencido: "Compromiso vencido",
  recordatorio_plazo: "Recordatorio de plazo",
  actividad_publicada: "Nueva actividad",
  entregas_por_revisar: "Entregas por revisar",
  calificacion_publicada: "Calificación publicada",
  resultados_publicados: "Resultados publicados",
  seguimiento_registrado: "Seguimiento académico",
  compromiso_asignado: "Nuevo compromiso",
  evaluacion_invalidada: "Evaluación invalidada",
  curso_suspendido: "Curso suspendido",
  oferta_vacante_vencida: "Oferta de vacante vencida",
  evaluacion_publicada: "Evaluación publicada",
  calificacion_actualizada: "Calificación actualizada",
  compromiso_estado_cambiado: "Cambio de estado del compromiso",
  tutor_asignado: "Tutor asignado",
  grupo_cambiado: "Cambio de grupo",
  curso_reanudado: "Curso reanudado",
  curso_cancelado: "Curso cancelado",
  riesgo_alto_estudiante: "Riesgo académico en una asignatura",
  riesgo_alto_seguimiento: "Estudiante en riesgo alto",
  convocatoria_cerrada: "Cierre de la convocatoria",
} as const
export type TipoApi = keyof typeof TIPOS
export const textoTipo = (t: string): string => (Object.hasOwn(TIPOS, t) ? TIPOS[t as TipoApi] : "Notificación")

const esCategoria = (x: unknown): x is CategoriaNotificacionApi => typeof x === "string" && (CATEGORIAS as readonly string[]).includes(x)
const esCanal = (x: unknown): x is CanalApi => typeof x === "string" && (CANALES as readonly string[]).includes(x)
const esEstadoEnvio = (x: unknown): x is EstadoEnvioApi => typeof x === "string" && (ESTADOS_ENVIO as readonly string[]).includes(x)

// ------------------------------------------------------------------ preferencias (§14.4)
export const CATEGORIA_RECORDATORIOS = "recordatorios"
export const MOTIVO_INSTITUCION = "Desactivada por la institución"
export const MOTIVO_RECORDATORIOS = "Pendiente de definición institucional"
/** D-431: «Documentos pendientes» no tiene interruptor propio; se avisa junto con las solicitudes de corrección (D-308). */
export const CATEGORIA_SIN_INTERRUPTOR = "documentos_pendientes"
export const MOTIVO_SIN_INTERRUPTOR = "Se avisa junto con las solicitudes de corrección"

export interface PreferenciaApi {
  categoria: string
  etiqueta: string
  canal: CanalApi
  activo: boolean
  activoInstitucion: boolean
  editable: boolean
  pendienteDefinicion: boolean
}

/** Una fila es editable solo si el backend lo dice, la institución la mantiene activa y no está pendiente de definición. */
export const preferenciaEditable = (p: PreferenciaApi): boolean => p.editable && p.activoInstitucion && !p.pendienteDefinicion && p.categoria !== CATEGORIA_SIN_INTERRUPTOR && esCategoria(p.categoria)

export function aPreferencia(x: unknown): PreferenciaApi | null {
  if (!esObjeto(x) || typeof x.categoria !== "string" || !x.categoria || !esCanal(x.canal)) return null
  return {
    categoria: x.categoria,
    etiqueta: texto(x.etiqueta) || textoCategoria(x.categoria),
    canal: x.canal,
    activo: x.activo === true,
    activoInstitucion: x.activoInstitucion === true,
    editable: x.editable === true,
    pendienteDefinicion: x.pendienteDefinicion === true || x.categoria === CATEGORIA_RECORDATORIOS,
  }
}

export function aPreferencias(x: unknown): PreferenciaApi[] | null {
  if (!esObjeto(x) || !Array.isArray(x.preferencias)) return null
  return x.preferencias.map(aPreferencia).filter((p): p is PreferenciaApi => p !== null)
}

export interface FilaPreferencias {
  categoria: string
  etiqueta: string
  pendienteDefinicion: boolean
  canales: Partial<Record<CanalApi, PreferenciaApi>>
}

/** Agrupa por categoría conservando el orden en que llegan. */
export function agruparPreferencias(lista: PreferenciaApi[]): FilaPreferencias[] {
  const filas = new Map<string, FilaPreferencias>()
  for (const p of lista) {
    const f = filas.get(p.categoria) ?? { categoria: p.categoria, etiqueta: p.etiqueta, pendienteDefinicion: false, canales: {} }
    f.canales[p.canal] = p
    f.pendienteDefinicion ||= p.pendienteDefinicion
    filas.set(p.categoria, f)
  }
  return [...filas.values()]
}

export const clavePreferencia = (categoria: string, canal: string) => `${categoria}|${canal}`
export const nombreInterruptor = (etiqueta: string, canal: CanalApi) => `${etiqueta} — ${etiquetaCanal[canal].toLowerCase()}`

/** Cuerpo del PUT: solo las filas editables, con el valor elegido. */
export function cuerpoPreferencias(lista: PreferenciaApi[], valores: Record<string, boolean>) {
  return {
    preferencias: lista
      .filter(preferenciaEditable)
      .map((p) => ({ categoria: p.categoria, canal: p.canal, activo: valores[clavePreferencia(p.categoria, p.canal)] ?? p.activo })),
  }
}

/** Valida lo que llega a la acción (no es de fiar): lista cerrada de categorías y canales. */
export function validarPreferencias(x: unknown): { categoria: CategoriaNotificacionApi; canal: CanalApi; activo: boolean }[] | null {
  if (!Array.isArray(x) || x.length === 0 || x.length > 60) return null
  const salida: { categoria: CategoriaNotificacionApi; canal: CanalApi; activo: boolean }[] = []
  for (const i of x) {
    if (!esObjeto(i) || !esCategoria(i.categoria) || !esCanal(i.canal) || typeof i.activo !== "boolean") return null
    salida.push({ categoria: i.categoria, canal: i.canal, activo: i.activo })
  }
  return salida
}

// ------------------------------------------------------------------ configuración institucional (§14.3)
export interface ConfiguracionCategoriaApi {
  categoria: CategoriaNotificacionApi
  etiqueta: string
  activo: boolean
  actualizadoEn: FechaHoraApi | null
  actualizadoPor: string | null
}

export function aConfiguracion(x: unknown): ConfiguracionCategoriaApi[] | null {
  if (!esObjeto(x) || !Array.isArray(x.categorias)) return null
  const lista: ConfiguracionCategoriaApi[] = []
  for (const c of x.categorias) {
    if (!esObjeto(c) || !esCategoria(c.categoria)) continue
    const autor = esObjeto(c.actualizadoPor) ? `${texto(c.actualizadoPor.nombres)} ${texto(c.actualizadoPor.apellidos)}`.trim() : ""
    lista.push({ categoria: c.categoria, etiqueta: texto(c.etiqueta) || textoCategoria(c.categoria), activo: c.activo === true, actualizadoEn: aFecha(c.actualizadoEn), actualizadoPor: autor || null })
  }
  return lista
}

/** «Actualizado el 05/12/2026 15:30 por Ana Pérez», o «Sin cambios registrados». */
export function textoActualizacion(c: Pick<ConfiguracionCategoriaApi, "actualizadoEn" | "actualizadoPor">): string {
  if (!c.actualizadoEn) return "Sin cambios registrados"
  return `Actualizado el ${c.actualizadoEn.texto}${c.actualizadoPor ? ` por ${c.actualizadoPor}` : ""}`
}

export const cuerpoConfiguracion = (lista: { categoria: string; activo: boolean }[]) => ({ categorias: lista.map((c) => ({ categoria: c.categoria, activo: c.activo })) })

export function validarConfiguracion(x: unknown): { categoria: CategoriaNotificacionApi; activo: boolean }[] | null {
  if (!Array.isArray(x) || x.length === 0 || x.length > 30) return null
  const salida: { categoria: CategoriaNotificacionApi; activo: boolean }[] = []
  for (const i of x) {
    if (!esObjeto(i) || !esCategoria(i.categoria) || typeof i.activo !== "boolean") return null
    salida.push({ categoria: i.categoria, activo: i.activo })
  }
  return salida
}

// ------------------------------------------------------------------ historial (§14.5)
export interface EnvioHistorialApi {
  canal: CanalApi
  estado: EstadoEnvioApi
  intentos: number
  ultimoIntentoEn: FechaHoraApi | null
  siguienteIntentoEn: FechaHoraApi | null
  error: string | null
}

export interface RegistroHistorialApi {
  id: string
  destinatario: { nombres: string; apellidos: string; correo: string }
  tipo: string
  categoria: string
  creadaEn: FechaHoraApi | null
  canales: EnvioHistorialApi[]
}

export interface PaginaHistorialApi {
  historial: RegistroHistorialApi[]
  total: number
  pagina: number
  tamano: number
}

export const TAMANO_HISTORIAL = 20
export const MAX_ERROR = 120

/** Recorta el texto del error para la tabla; el texto completo queda en el título. */
export const errorCorto = (e: string | null): string | null => (e === null ? null : e.length > MAX_ERROR ? `${e.slice(0, MAX_ERROR - 1)}…` : e)

function aEnvio(x: unknown): EnvioHistorialApi | null {
  if (!esObjeto(x) || !esCanal(x.canal)) return null
  return {
    canal: x.canal,
    estado: esEstadoEnvio(x.estado) ? x.estado : "pendiente",
    intentos: entero(x.intentos, 0),
    ultimoIntentoEn: aFecha(x.ultimoIntentoEn),
    siguienteIntentoEn: aFecha(x.siguienteIntentoEn),
    error: typeof x.error === "string" && x.error ? x.error : null,
  }
}

function aRegistro(x: unknown): RegistroHistorialApi | null {
  if (!esObjeto(x) || !idValido(x.id)) return null
  const d = esObjeto(x.destinatario) ? x.destinatario : {}
  return {
    id: x.id,
    destinatario: { nombres: texto(d.nombres), apellidos: texto(d.apellidos), correo: texto(d.correo) },
    tipo: texto(x.tipo),
    categoria: texto(x.categoria),
    creadaEn: aFecha(x.creadaEn),
    canales: Array.isArray(x.canales) ? x.canales.map(aEnvio).filter((e): e is EnvioHistorialApi => e !== null) : [],
  }
}

export function aPaginaHistorial(x: unknown): PaginaHistorialApi | null {
  if (!esObjeto(x)) return null
  const lista = Array.isArray(x.historial) ? x.historial.map(aRegistro).filter((r): r is RegistroHistorialApi => r !== null) : []
  return { historial: lista, total: entero(x.total, lista.length), pagina: Math.max(1, entero(x.pagina, 1)), tamano: Math.max(1, entero(x.tamano, TAMANO_HISTORIAL)) }
}

export interface FiltroHistorial {
  usuario?: string
  categoria?: CategoriaNotificacionApi
  tipo?: TipoApi
  canal?: CanalApi
  estado?: EstadoEnvioApi
  /** AAAA-MM-DD */
  desde?: string
  hasta?: string
  pagina: number
}

/** AAAA-MM-DD que existe en el calendario. */
export function fechaIsoValida(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const d = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}

/** Filtros del historial desde la URL: enumeraciones cerradas y fechas reales; lo demás se descarta. */
export function filtroHistorialDeConsulta(q: Record<string, unknown>): FiltroHistorial {
  const uno = (v: unknown) => (Array.isArray(v) ? v[0] : v)
  const usuarioBruto = uno(q.usuario)
  const usuario = typeof usuarioBruto === "string" ? usuarioBruto.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 100) : ""
  const categoria = uno(q.categoria)
  const tipo = uno(q.tipo)
  const canal = uno(q.canal)
  const estado = uno(q.estado)
  const desde = uno(q.desde)
  const hasta = uno(q.hasta)
  const pagina = uno(q.pagina)
  const f: FiltroHistorial = { pagina: paginaDeConsulta(typeof pagina === "number" ? String(pagina) : pagina) }
  if (usuario) f.usuario = usuario
  if (esCategoria(categoria)) f.categoria = categoria
  if (typeof tipo === "string" && Object.hasOwn(TIPOS, tipo)) f.tipo = tipo as TipoApi
  if (esCanal(canal)) f.canal = canal
  if (esEstadoEnvio(estado)) f.estado = estado
  if (fechaIsoValida(desde)) f.desde = desde
  if (fechaIsoValida(hasta)) f.hasta = hasta
  return f
}

/** Si «desde» es posterior a «hasta», el rango está al revés. */
export const rangoInvertido = (f: Pick<FiltroHistorial, "desde" | "hasta">): boolean => !!f.desde && !!f.hasta && f.desde > f.hasta

function parametrosHistorial(f: FiltroHistorial, pagina: number): URLSearchParams {
  const p = new URLSearchParams({ vista: "historial" })
  for (const k of ["usuario", "categoria", "tipo", "canal", "estado", "desde", "hasta"] as const) if (f[k]) p.set(k, f[k])
  if (pagina > 1) p.set("pagina", String(pagina))
  return p
}

export const hrefHistorial = (f: FiltroHistorial, pagina: number) => `/notificaciones?${parametrosHistorial(f, pagina)}`
/** Consulta al backend: mismos filtros, con tamaño de página. */
export function consultaHistorialApi(f: FiltroHistorial): string {
  const p = parametrosHistorial(f, f.pagina)
  p.delete("vista")
  p.set("pagina", String(f.pagina))
  p.set("tamano", String(TAMANO_HISTORIAL))
  return p.toString()
}

export const hrefVista = (v: VistaNotificaciones) => (v === "bandeja" ? "/notificaciones" : `/notificaciones?vista=${v}`)

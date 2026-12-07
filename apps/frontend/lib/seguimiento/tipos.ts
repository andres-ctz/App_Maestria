/**
 * Tipos, adaptadores defensivos, validaciones y mensajes del seguimiento académico (§13.1, D-278…D-288).
 * Sin dependencias de servidor. El riesgo (D-389…D-399, D-415…D-417) lo calcula el backend; aquí solo se leen y se escriben sus textos.
 */
import { fechaDiaLegible, fechaHoraLegible, hoyEcuador } from "@/lib/admisiones/tipos"
import { ahoraLocalEcuador, esFechaHoraLocal, idValido, nombrePersona, type FechaHoraApi } from "@/lib/actividades/tipos"
import { LOCALE } from "@/lib/config/region"
import type { EstadoCursoApi } from "@/lib/cursos/tipos"

export { ahoraLocalEcuador, fechaDiaLegible, hoyEcuador, idValido, nombrePersona }
export type { FechaHoraApi }

export const MAX_TEXTO = 2000
export const MIN_MOTIVO = 3

export const TIPOS_REGISTRO = ["contacto_tutoria", "seguimiento", "observacion"] as const
export const MEDIOS = ["presencial", "videollamada", "llamada", "correo", "mensaje"] as const
export const RESULTADOS = ["contactado", "no_contesta"] as const
export const ESTADOS_NUEVOS = ["cumplido", "no_cumplido", "cancelado"] as const

export type TipoRegistroApi = (typeof TIPOS_REGISTRO)[number]
export type MedioApi = (typeof MEDIOS)[number]
export type ResultadoContactoApi = (typeof RESULTADOS)[number]
export type EstadoCompromisoApi = "pendiente" | (typeof ESTADOS_NUEVOS)[number]
export type EstadoNuevoApi = (typeof ESTADOS_NUEVOS)[number]

export const etiquetaTipo: Record<TipoRegistroApi, string> = { contacto_tutoria: "Contacto de tutoría", seguimiento: "Seguimiento", observacion: "Observación" }
export const etiquetaMedio: Record<MedioApi, string> = { presencial: "Presencial", videollamada: "Videollamada", llamada: "Llamada", correo: "Correo", mensaje: "Mensaje" }
export const etiquetaResultado: Record<ResultadoContactoApi, string> = { contactado: "Contactado", no_contesta: "No contesta" }
export const etiquetaEstadoCompromiso: Record<EstadoCompromisoApi, string> = { pendiente: "Pendiente", cumplido: "Cumplido", no_cumplido: "No cumplido", cancelado: "Cancelado" }
export const tonoEstadoCompromiso = { pendiente: "info", cumplido: "success", no_cumplido: "danger", cancelado: "neutral" } as const satisfies Record<EstadoCompromisoApi, "info" | "success" | "danger" | "neutral">
export const etiquetaEstadoMatricula: Record<string, string> = { vigente: "Vigente", finalizada: "Finalizada", retirada: "Retirada" }

// ------------------------------------------------------------------ formas de la API
export interface PersonaRefApi {
  id: string
  nombres: string
  apellidos: string
}
export interface EstudianteSegApi extends PersonaRefApi {
  correo: string
}
export interface CursoSegApi {
  id: string
  nombre: string
  estado: EstadoCursoApi
  estadoEtiqueta: string
}
export interface ConteosApi {
  registros: number
  compromisosPendientes: number
  compromisosVencidos: number
}
/** Nivel de riesgo (D-389); «sin-calcular» es la ausencia de nivel (plan incompleto, sin evaluación o matrícula retirada). */
export const NIVELES_RIESGO = ["alto", "medio", "bajo"] as const
export type NivelRiesgoApi = (typeof NIVELES_RIESGO)[number]
export type NivelFiltroRiesgo = NivelRiesgoApi | "sin-calcular"
export const NIVELES_FILTRO_RIESGO: readonly NivelFiltroRiesgo[] = ["alto", "medio", "bajo", "sin-calcular"]
/** Puntos de la asignatura sobre 100; el coordinador no los recibe (D-415). */
export interface PuntosRiesgoApi {
  total: string
  evaluados: string
  obtenidos: string
  noEvaluados: string
  maximoAlcanzable: string | null
  notaMinima: number
}
export interface AsignaturaRiesgoApi {
  asignaturaId: string
  nombre: string
  nivel: NivelFiltroRiesgo
  pocosDatos: boolean
  explicacion: string
  puntos: PuntosRiesgoApi | null
}
/** Progreso general (D-416): solo estudiante y administración. */
export interface ProgresoRiesgoApi {
  puntosEvaluados: string
  puntosTotales: string
  porcentaje: number | null
}
/** Riesgo que informa el backend (§13.3). Nunca se calcula en el frontend. */
export interface RiesgoApi {
  estado: "evaluado" | "sin-calcular"
  nivel: NivelRiesgoApi | null
  pocosDatos: boolean
  explicacion: string
  vigenteDesde: FechaHoraApi | null
  version: string | null
  progreso: ProgresoRiesgoApi | null
  asignaturas: AsignaturaRiesgoApi[]
}
export interface FilaSeguimientoApi {
  /** Ausente en la respuesta del estudiante. */
  riesgo: RiesgoApi | null
  /** Conteos factuales (§13.2); `null` si la respuesta no los trae. */
  indicadores: ResumenIndicadoresApi | null
  matriculaId: string
  estado: string
  estudiante: EstudianteSegApi
  curso: CursoSegApi
  programa: { id: string; nombre: string } | null
  convocatoria: { id: string; nombre: string } | null
  conteos: ConteosApi
}
export interface AsignaturaRefApi {
  id: string
  nombre: string
}
export interface AnulacionApi {
  anuladoPor: PersonaRefApi | null
  anuladoEn: FechaHoraApi | null
  motivo: string
}
export interface RegistroApi {
  id: string
  tipo: TipoRegistroApi
  medio: MedioApi | null
  resultado: ResultadoContactoApi | null
  fechaContacto: FechaHoraApi
  descripcion: string
  asignatura: AsignaturaRefApi | null
  /** Ausente en la vista del estudiante (D-283). */
  autor: PersonaRefApi | null
  creadoEn: FechaHoraApi | null
  anulacion: AnulacionApi | null
  reemplazaAId: string | null
  reemplazadoPorId: string | null
}
export interface HistorialCompromisoApi {
  estadoAnterior: EstadoCompromisoApi
  estadoNuevo: EstadoCompromisoApi
  motivo: string | null
  actor: PersonaRefApi | null
  creadoEn: FechaHoraApi
}
export interface CompromisoApi {
  id: string
  registroId: string | null
  descripcion: string
  fechaLimite: { fecha: string; texto: string }
  estado: EstadoCompromisoApi
  vencido: boolean
  autor: PersonaRefApi | null
  creadoEn: FechaHoraApi | null
  historial: HistorialCompromisoApi[]
}
export interface DetalleSeguimientoApi {
  riesgo: RiesgoApi | null
  matricula: {
    id: string
    estado: string
    matriculadaEn: FechaHoraApi | null
    retiradaEn: FechaHoraApi | null
    estudiante: EstudianteSegApi
    curso: CursoSegApi
    programa: { id: string; nombre: string } | null
    convocatoria: { id: string; nombre: string } | null
    puedeEscribir: boolean
  }
  registros: RegistroApi[]
  compromisos: CompromisoApi[]
  indicadores: IndicadoresApi | null
  /** Solo para el tutor y el administrador (P4): el coordinador no la recibe. `null` = no llegó. */
  notasProvisionales: NotaProvisionalApi[] | null
}
export interface CursoMiSeguimientoApi {
  riesgo: RiesgoApi | null
  indicadores: IndicadoresApi | null
  matriculaId: string
  curso: CursoSegApi
  soloLectura: boolean
  registros: RegistroApi[]
  compromisos: CompromisoApi[]
}

// ------------------------------------------------------------------ indicadores (§13.2, D-285: conteos sin umbrales ni niveles)
export interface AsignaturaIndicadorApi {
  id: string
  nombre: string
}
export interface ProgresoApi {
  actividades: { total: number; entregadas: number; vencidas: number; pendientes: number }
  evaluaciones: { total: number; rendidas: number; sinRendir: number; pendientes: number }
  calificaciones: { ponderados: number; calificados: number }
}
export interface ResumenIndicadoresApi {
  actividadesVencidas: number
  evaluacionesSinRendir: number
  calificacionesBajoMinimo: number
  calificacionesBajoMinimoProvisionales: number
  asignaturasNoAprobadas: number
  fechasLimitePendientes: number
  compromisosVencidos: number
  progreso: ProgresoApi
}
export interface IndicadoresApi {
  calculadoEn: FechaHoraApi | null
  actividadesVencidas: { cantidad: number; items: { id: string; titulo: string; asignatura: AsignaturaIndicadorApi; plazo: FechaHoraApi | null }[] }
  evaluacionesSinRendir: { cantidad: number; items: { id: string; titulo: string; asignatura: AsignaturaIndicadorApi; cierre: FechaHoraApi | null; motivo: "sin-intentos" | "no-rendida" }[] }
  calificacionesBajoMinimo: { cantidad: number; provisionales: number; items: { tipo: "actividad" | "evaluacion"; id: string; titulo: string; asignatura: AsignaturaIndicadorApi; nota: string; notaMinima: string; provisional: boolean }[] }
  progreso: ProgresoApi
  asignaturasNoAprobadas: { cantidad: number; items: { asignatura: AsignaturaIndicadorApi; notaFinal: string; notaMinima: string; cierreNumero: number; publicadoEn: FechaHoraApi | null }[] }
  fechasLimitePendientes: { cantidad: number; items: { tipo: "actividad" | "evaluacion"; id: string; titulo: string; asignatura: AsignaturaIndicadorApi; fechaLimite: FechaHoraApi | null }[] }
  compromisosVencidos: { cantidad: number; items: { id: string; descripcion: string; fechaLimite: { fecha: string; texto: string } }[] }
}
export interface NotaProvisionalApi {
  asignatura: AsignaturaIndicadorApi
  planCompleto: boolean
  notaProvisional: string | null
  motivoSinNota: "plan-incompleto" | "pendientes" | null
  notaMinima: number | null
  aprobado: boolean | null
}
export interface ResumenGestionApi {
  calculadoEn: FechaHoraApi | null
  matriculasVigentes: number
  postulacionesEnProceso: number
  entregasPorRevisar: number
  compromisosVencidos: number
  /** Matrículas vigentes por nivel (D-421); `null` si la respuesta no los trae. */
  riesgo: ResumenRiesgoApi | null
}
export interface ResumenRiesgoApi {
  alto: number
  medio: number
  bajo: number
  sinCalcular: number
}

// ------------------------------------------------------------------ adaptadores defensivos
type Obj = Record<string, unknown>
const obj = (x: unknown): Obj | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Obj) : null)
const texto = (x: unknown, defecto = ""): string => (typeof x === "string" ? x : defecto)
const textoONulo = (x: unknown): string | null => (typeof x === "string" && x !== "" ? x : null)
const lista = (x: unknown): unknown[] => (Array.isArray(x) ? x : [])
const entero = (x: unknown): number => (typeof x === "number" && Number.isFinite(x) && x > 0 ? Math.floor(x) : 0)
const enLista = <T extends string>(x: unknown, valores: readonly T[]): T | null => (typeof x === "string" && (valores as readonly string[]).includes(x) ? (x as T) : null)

function aFecha(x: unknown): FechaHoraApi | null {
  const o = obj(x)
  const iso = o && typeof o.iso === "string" ? o.iso : null
  if (!o || !iso || Number.isNaN(Date.parse(iso))) return null
  return { iso, texto: texto(o.texto) || fechaHoraLegible(iso), local: texto(o.local) }
}
const SIN_FECHA: FechaHoraApi = { iso: "", texto: "Sin fecha", local: "" }

function aPersona(x: unknown): PersonaRefApi | null {
  const o = obj(x)
  if (!o || typeof o.id !== "string") return null
  return { id: o.id, nombres: texto(o.nombres), apellidos: texto(o.apellidos) }
}
function aEstudiante(x: unknown): EstudianteSegApi {
  const o = obj(x)
  return { id: texto(o?.id), nombres: texto(o?.nombres), apellidos: texto(o?.apellidos), correo: texto(o?.correo) }
}
function aCurso(x: unknown): CursoSegApi {
  const o = obj(x)
  const estado = (texto(o?.estado, "en_curso") || "en_curso") as EstadoCursoApi
  return { id: texto(o?.id), nombre: texto(o?.nombre, "Curso"), estado, estadoEtiqueta: texto(o?.estadoEtiqueta) }
}
function aRef(x: unknown): { id: string; nombre: string } | null {
  const o = obj(x)
  return o && typeof o.id === "string" ? { id: o.id, nombre: texto(o.nombre) } : null
}
const estadoCompromiso = (x: unknown): EstadoCompromisoApi => enLista(x, ["pendiente", ...ESTADOS_NUEVOS] as const) ?? "pendiente"

function aRegistro(x: unknown): RegistroApi | null {
  const o = obj(x)
  const tipo = enLista(o?.tipo, TIPOS_REGISTRO)
  if (!o || typeof o.id !== "string" || !tipo) return null
  const a = obj(o.anulacion)
  return {
    id: o.id,
    tipo,
    medio: enLista(o.medio, MEDIOS),
    resultado: enLista(o.resultado, RESULTADOS),
    fechaContacto: aFecha(o.fechaContacto) ?? SIN_FECHA,
    descripcion: texto(o.descripcion),
    asignatura: aRef(o.asignatura),
    autor: aPersona(o.autor),
    creadoEn: aFecha(o.creadoEn),
    anulacion: a ? { anuladoPor: aPersona(a.anuladoPor), anuladoEn: aFecha(a.anuladoEn), motivo: texto(a.motivo) } : null,
    reemplazaAId: textoONulo(o.reemplazaAId),
    reemplazadoPorId: textoONulo(o.reemplazadoPorId),
  }
}
function aHistorial(x: unknown): HistorialCompromisoApi | null {
  const o = obj(x)
  if (!o) return null
  return { estadoAnterior: estadoCompromiso(o.estadoAnterior), estadoNuevo: estadoCompromiso(o.estadoNuevo), motivo: textoONulo(o.motivo), actor: aPersona(o.actor), creadoEn: aFecha(o.creadoEn) ?? SIN_FECHA }
}
function aCompromiso(x: unknown): CompromisoApi | null {
  const o = obj(x)
  const f = obj(o?.fechaLimite)
  if (!o || typeof o.id !== "string") return null
  const fecha = texto(f?.fecha)
  return {
    id: o.id,
    registroId: textoONulo(o.registroId),
    descripcion: texto(o.descripcion),
    fechaLimite: { fecha, texto: texto(f?.texto) || (fecha ? fechaDiaLegible(fecha) : "Sin fecha") },
    estado: estadoCompromiso(o.estado),
    vencido: o.vencido === true,
    autor: aPersona(o.autor),
    creadoEn: aFecha(o.creadoEn),
    historial: lista(o.historial).flatMap((h) => aHistorial(h) ?? []),
  }
}
const registros = (x: unknown) => lista(x).flatMap((r) => aRegistro(r) ?? [])
const compromisos = (x: unknown) => lista(x).flatMap((c) => aCompromiso(c) ?? [])

const decimal = (x: unknown): string | null => (typeof x === "string" && /^\d+(\.\d+)?$/.test(x) ? x : null)
function aPuntos(x: unknown): PuntosRiesgoApi | null {
  const o = obj(x)
  const total = decimal(o?.total)
  const evaluados = decimal(o?.evaluados)
  const obtenidos = decimal(o?.obtenidos)
  const noEvaluados = decimal(o?.noEvaluados)
  if (!o || total === null || evaluados === null || obtenidos === null || noEvaluados === null) return null
  return { total, evaluados, obtenidos, noEvaluados, maximoAlcanzable: decimal(o.maximoAlcanzable), notaMinima: typeof o.notaMinima === "number" && Number.isFinite(o.notaMinima) ? o.notaMinima : 70 }
}
function aAsignaturaRiesgo(x: unknown): AsignaturaRiesgoApi | null {
  const o = obj(x)
  if (!o || typeof o.asignaturaId !== "string") return null
  return { asignaturaId: o.asignaturaId, nombre: texto(o.nombre, "Asignatura"), nivel: enLista(o.nivel, NIVELES_FILTRO_RIESGO) ?? "sin-calcular", pocosDatos: o.pocosDatos === true, explicacion: texto(o.explicacion), puntos: aPuntos(o.puntos) }
}
/** Un nivel desconocido se lee como «sin calcular»: nunca se inventa un nivel. */
export function aRiesgo(x: unknown): RiesgoApi | null {
  const o = obj(x)
  if (!o || typeof o.estado !== "string") return null
  const nivel = enLista(o.nivel, NIVELES_RIESGO)
  const p = obj(o.progreso)
  const evaluados = decimal(p?.puntosEvaluados)
  const totales = decimal(p?.puntosTotales)
  return {
    estado: nivel ? "evaluado" : "sin-calcular",
    nivel,
    pocosDatos: nivel !== null && o.pocosDatos === true,
    explicacion: texto(o.explicacion),
    vigenteDesde: aFecha(o.vigenteDesde),
    version: textoONulo(o.version),
    progreso: p && evaluados !== null && totales !== null ? { puntosEvaluados: evaluados, puntosTotales: totales, porcentaje: typeof p.porcentaje === "number" && Number.isFinite(p.porcentaje) ? p.porcentaje : null } : null,
    asignaturas: lista(o.asignaturas).flatMap((a) => aAsignaturaRiesgo(a) ?? []),
  }
}
export const ETIQUETA_NIVEL_RIESGO: Record<NivelFiltroRiesgo, string> = { alto: "Alto", medio: "Medio", bajo: "Bajo", "sin-calcular": "Sin calcular" }
/** Texto del nivel («Bajo», «Bajo (pocos datos)», «Sin calcular»): el nivel nunca depende solo del color. */
export function textoRiesgo(r: Pick<RiesgoApi, "nivel" | "pocosDatos"> | null | undefined): string {
  const base = ETIQUETA_NIVEL_RIESGO[r?.nivel ?? "sin-calcular"]
  return r?.nivel && r.pocosDatos ? `${base} (pocos datos)` : base
}
/** Tono existente de la insignia: alto en rojo, medio en ámbar, bajo en verde, sin calcular en neutro. */
export const tonoRiesgo = (nivel: NivelFiltroRiesgo | null | undefined): "danger" | "warning" | "success" | "neutral" => (nivel === "alto" ? "danger" : nivel === "medio" ? "warning" : nivel === "bajo" ? "success" : "neutral")
/** Texto de la tarjeta del estudiante por nivel (D-392): empático y sin prometer opciones; el nivel alto lo remite a su tutor o tutora. */
export function mensajeRiesgoEstudiante(r: Pick<RiesgoApi, "nivel" | "pocosDatos"> | null | undefined): string {
  if (r?.nivel === "bajo") return r.pocosDatos ? "Vas bien hasta ahora, aunque todavía hay pocas calificaciones publicadas para saberlo con certeza." : "Vas bien: tu rendimiento en lo evaluado llega al mínimo para aprobar. Sigue así."
  if (r?.nivel === "medio") return "Todavía puedes alcanzar la nota mínima para aprobar, pero tu rendimiento en lo evaluado está por debajo. Revisa lo que falta y pide apoyo si lo necesitas."
  if (r?.nivel === "alto") return "En alguna asignatura la nota máxima que aún puedes obtener queda bajo el mínimo para aprobar. Conversa con tu tutor o tutora para revisar tu situación."
  return "Todavía no hay información suficiente para calcular tu nivel."
}
/** Progreso en porcentaje con coma decimal: «45 %» o «33,5 %»; `null` si no hay base. */
export const textoProgreso = (p: ProgresoRiesgoApi | null | undefined): string | null => (p && p.porcentaje !== null ? `${String(p.porcentaje).replace(".", ",")} %` : null)
const fmtPuntos = new Intl.NumberFormat(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
/** Puntos del backend («50.0000») con dos decimales. */
export const textoPuntos = (v: string | null | undefined): string => (v === null || v === undefined ? "—" : fmtPuntos.format(Number(v)))

const aAsignatura = (x: unknown): AsignaturaIndicadorApi => {
  const o = obj(x)
  return { id: texto(o?.id), nombre: texto(o?.nombre, "Asignatura") }
}
const aProgreso = (x: unknown): ProgresoApi => {
  const p = obj(x)
  const a = obj(p?.actividades)
  const e = obj(p?.evaluaciones)
  const c = obj(p?.calificaciones)
  return {
    actividades: { total: entero(a?.total), entregadas: entero(a?.entregadas), vencidas: entero(a?.vencidas), pendientes: entero(a?.pendientes) },
    evaluaciones: { total: entero(e?.total), rendidas: entero(e?.rendidas), sinRendir: entero(e?.sinRendir), pendientes: entero(e?.pendientes) },
    calificaciones: { ponderados: entero(c?.ponderados), calificados: entero(c?.calificados) },
  }
}
const bloque = (x: unknown) => {
  const o = obj(x)
  return { cantidad: entero(o?.cantidad), items: lista(o?.items) }
}
const tipoItem = (x: unknown): "actividad" | "evaluacion" => (x === "evaluacion" ? "evaluacion" : "actividad")

/** Conteos de una fila de lista (§13.2). Sin el objeto, `null`: la pantalla dice que no están disponibles en vez de mostrar ceros falsos. */
export function aResumenIndicadores(x: unknown): ResumenIndicadoresApi | null {
  const o = obj(x)
  if (!o) return null
  return {
    actividadesVencidas: entero(o.actividadesVencidas),
    evaluacionesSinRendir: entero(o.evaluacionesSinRendir),
    calificacionesBajoMinimo: entero(o.calificacionesBajoMinimo),
    calificacionesBajoMinimoProvisionales: entero(o.calificacionesBajoMinimoProvisionales),
    asignaturasNoAprobadas: entero(o.asignaturasNoAprobadas),
    fechasLimitePendientes: entero(o.fechasLimitePendientes),
    compromisosVencidos: entero(o.compromisosVencidos),
    progreso: aProgreso(o.progreso),
  }
}

/** Indicadores con sus listas (detalle y «Mi seguimiento»). Los elementos sin id se descartan; la cantidad sale de lo que queda. */
export function aIndicadores(x: unknown): IndicadoresApi | null {
  const o = obj(x)
  if (!o) return null
  const conId = (items: unknown[]) => items.flatMap((i) => (obj(i) && typeof obj(i)!.id === "string" ? [obj(i)!] : []))
  const act = conId(bloque(o.actividadesVencidas).items)
  const ev = conId(bloque(o.evaluacionesSinRendir).items)
  const bm = conId(bloque(o.calificacionesBajoMinimo).items)
  const fl = conId(bloque(o.fechasLimitePendientes).items)
  const cv = conId(bloque(o.compromisosVencidos).items)
  const na = bloque(o.asignaturasNoAprobadas).items.flatMap((i) => (obj(i) ? [obj(i)!] : []))
  return {
    calculadoEn: aFecha(o.calculadoEn),
    actividadesVencidas: { cantidad: act.length, items: act.map((i) => ({ id: texto(i.id), titulo: texto(i.titulo, "Actividad"), asignatura: aAsignatura(i.asignatura), plazo: aFecha(i.plazo) })) },
    evaluacionesSinRendir: { cantidad: ev.length, items: ev.map((i) => ({ id: texto(i.id), titulo: texto(i.titulo, "Evaluación"), asignatura: aAsignatura(i.asignatura), cierre: aFecha(i.cierre), motivo: i.motivo === "no-rendida" ? "no-rendida" : "sin-intentos" })) },
    calificacionesBajoMinimo: {
      cantidad: bm.length,
      provisionales: bm.filter((i) => i.provisional === true).length,
      items: bm.map((i) => ({ tipo: tipoItem(i.tipo), id: texto(i.id), titulo: texto(i.titulo, "Calificación"), asignatura: aAsignatura(i.asignatura), nota: texto(i.nota, "—"), notaMinima: texto(i.notaMinima, "—"), provisional: i.provisional === true })),
    },
    progreso: aProgreso(o.progreso),
    asignaturasNoAprobadas: {
      cantidad: na.length,
      items: na.map((i) => ({ asignatura: aAsignatura(i.asignatura), notaFinal: texto(i.notaFinal, "—"), notaMinima: texto(i.notaMinima, "—"), cierreNumero: entero(i.cierreNumero), publicadoEn: aFecha(i.publicadoEn) })),
    },
    fechasLimitePendientes: { cantidad: fl.length, items: fl.map((i) => ({ tipo: tipoItem(i.tipo), id: texto(i.id), titulo: texto(i.titulo, "Elemento"), asignatura: aAsignatura(i.asignatura), fechaLimite: aFecha(i.fechaLimite) })) },
    compromisosVencidos: {
      cantidad: cv.length,
      items: cv.map((i) => {
        const f = obj(i.fechaLimite)
        const fecha = texto(f?.fecha)
        return { id: texto(i.id), descripcion: texto(i.descripcion), fechaLimite: { fecha, texto: texto(f?.texto) || (fecha ? fechaDiaLegible(fecha) : "Sin fecha") } }
      }),
    },
  }
}

/** Notas provisionales por asignatura. `null` si no llegaron (el coordinador no las recibe, P4): la sección no se muestra. */
export function aNotasProvisionales(x: unknown): NotaProvisionalApi[] | null {
  if (!Array.isArray(x)) return null
  return x.flatMap((i) => {
    const o = obj(i)
    if (!o || !obj(o.asignatura)) return []
    const motivo = o.motivoSinNota === "plan-incompleto" || o.motivoSinNota === "pendientes" ? o.motivoSinNota : null
    return [
      {
        asignatura: aAsignatura(o.asignatura),
        planCompleto: o.planCompleto === true,
        notaProvisional: textoONulo(o.notaProvisional),
        motivoSinNota: motivo,
        notaMinima: typeof o.notaMinima === "number" && Number.isFinite(o.notaMinima) ? o.notaMinima : null,
        aprobado: typeof o.aprobado === "boolean" ? o.aprobado : null,
      },
    ]
  })
}

/** Conteos del panel de gestión; una respuesta sin la forma esperada es `null`. */
export function aResumenGestion(datos: unknown): ResumenGestionApi | null {
  const o = obj(datos)
  if (!o) return null
  return {
    calculadoEn: aFecha(o.calculadoEn),
    matriculasVigentes: entero(o.matriculasVigentes),
    postulacionesEnProceso: entero(o.postulacionesEnProceso),
    entregasPorRevisar: entero(o.entregasPorRevisar),
    compromisosVencidos: entero(o.compromisosVencidos),
    riesgo: aResumenRiesgo(o.riesgo),
  }
}
function aResumenRiesgo(x: unknown): ResumenRiesgoApi | null {
  const o = obj(x)
  return o ? { alto: entero(o.alto), medio: entero(o.medio), bajo: entero(o.bajo), sinCalcular: entero(o.sinCalcular) } : null
}

export function aListaSeguimiento(datos: unknown): FilaSeguimientoApi[] {
  return lista(obj(datos)?.estudiantes).flatMap((x) => {
    const o = obj(x)
    if (!o || typeof o.matriculaId !== "string") return []
    const c = obj(o.conteos)
    return [
      {
        matriculaId: o.matriculaId,
        indicadores: aResumenIndicadores(o.indicadores),
        riesgo: aRiesgo(o.riesgo),
        estado: texto(o.estado, "vigente"),
        estudiante: aEstudiante(o.estudiante),
        curso: aCurso(o.curso),
        programa: aRef(o.programa),
        convocatoria: aRef(o.convocatoria),
        conteos: { registros: entero(c?.registros), compromisosPendientes: entero(c?.compromisosPendientes), compromisosVencidos: entero(c?.compromisosVencidos) },
      },
    ]
  })
}

/** Una página de la lista de gestión (D-306). Si el backend aún no pagina, todo cabe en una página. */
export interface PaginaSeguimientoApi {
  filas: FilaSeguimientoApi[]
  total: number
  pagina: number
  tamano: number
}
export const TAMANO_PAGINA_GESTION = 50
export function aPaginaSeguimiento(datos: unknown): PaginaSeguimientoApi {
  const filas = aListaSeguimiento(datos)
  const o = obj(datos)
  const total = typeof o?.total === "number" && Number.isFinite(o.total) && o.total >= 0 ? Math.max(Math.floor(o.total), filas.length) : filas.length
  return { filas, total, pagina: entero(o?.pagina) || 1, tamano: entero(o?.tamano) || Math.max(TAMANO_PAGINA_GESTION, filas.length) }
}
export const totalPaginas = (total: number, tamano: number) => Math.max(1, Math.ceil(total / Math.max(1, tamano)))
/** «Página 2 de 5». */
export const textoPagina = (pagina: number, total: number, tamano: number) => `Página ${pagina} de ${totalPaginas(total, tamano)}`
/** «Estudiantes 51–100 de 230», o «Sin estudiantes» cuando no hay. */
export function textoRango(pagina: number, total: number, tamano: number, enPagina: number): string {
  if (total === 0 || enPagina === 0) return total === 0 ? "Sin estudiantes" : `${total} estudiantes`
  const desde = (pagina - 1) * tamano + 1
  return `Estudiantes ${desde}–${desde + enPagina - 1} de ${total}`
}
/** Número de página pedido en la URL: entero positivo; lo demás es la primera. */
export const paginaDeConsulta = (v: unknown): number => {
  const n = typeof v === "string" && /^\d{1,6}$/.test(v) ? Number(v) : 1
  return n >= 1 ? n : 1
}

export function aDetalleSeguimiento(datos: unknown): DetalleSeguimientoApi | null {
  const o = obj(datos)
  const m = obj(o?.matricula)
  if (!o || !m || typeof m.id !== "string") return null
  return {
    matricula: {
      id: m.id,
      estado: texto(m.estado, "vigente"),
      matriculadaEn: aFecha(m.matriculadaEn),
      retiradaEn: aFecha(m.retiradaEn),
      estudiante: aEstudiante(m.estudiante),
      curso: aCurso(m.curso),
      programa: aRef(m.programa),
      convocatoria: aRef(m.convocatoria),
      puedeEscribir: m.puedeEscribir === true,
    },
    riesgo: aRiesgo(o.riesgo),
    registros: registros(o.registros),
    compromisos: compromisos(o.compromisos),
    indicadores: aIndicadores(o.indicadores),
    notasProvisionales: aNotasProvisionales(o.notasProvisionales),
  }
}

export function aMiSeguimiento(datos: unknown): CursoMiSeguimientoApi[] {
  return lista(obj(datos)?.cursos).flatMap((x) => {
    const o = obj(x)
    if (!o || typeof o.matriculaId !== "string") return []
    return [{ matriculaId: o.matriculaId, riesgo: aRiesgo(o.riesgo), indicadores: aIndicadores(o.indicadores), curso: aCurso(o.curso), soloLectura: o.soloLectura !== false, registros: registros(o.registros), compromisos: compromisos(o.compromisos) }]
  })
}

// ------------------------------------------------------------------ filtros y presentación
export interface FiltrosTutor {
  riesgo?: NivelFiltroRiesgo | ""
  cursoId?: string
  asignaturaId?: string
  incluirRetiradas?: boolean
}
export interface FiltrosGestion {
  riesgo?: NivelFiltroRiesgo | ""
  programaId?: string
  convocatoriaId?: string
  cursoId?: string
  incluirRetiradas?: boolean
  /** Paginación de la lista de gestión (D-306): por defecto 50, máximo 200. */
  pagina?: number
  tamano?: number
}

/** Cadena de consulta con solo ids válidos y enteros positivos de paginación; lo demás se descarta. */
export function consultaFiltros(f: FiltrosTutor | FiltrosGestion): string {
  const p = new URLSearchParams()
  for (const [clave, valor] of Object.entries(f)) {
    if (clave === "incluirRetiradas") {
      if (valor === true) p.set(clave, "true")
    } else if (clave === "riesgo") {
      if (enLista(valor, NIVELES_FILTRO_RIESGO)) p.set(clave, valor as string)
    } else if (clave === "pagina" || clave === "tamano") {
      if (typeof valor === "number" && Number.isInteger(valor) && valor >= 1) p.set(clave, String(clave === "tamano" ? Math.min(valor, 200) : valor))
    } else if (idValido(valor)) p.set(clave, valor)
  }
  return p.size ? `?${p}` : ""
}

/** Dirección de una página de la lista de gestión, con los filtros intactos; la primera página no lleva `pagina`. */
export const hrefPaginaGestion = (ruta: string, filtros: Omit<FiltrosGestion, "pagina" | "tamano">, pagina: number) => `${ruta}${consultaFiltros({ ...filtros, pagina: pagina > 1 ? pagina : undefined })}`

/** Detalle del tutor: 404 es «no existe» (notFound); cualquier otro error se muestra, sin ocultarlo como 404. */
export function destinoDetalle(r: { ok: true } | { ok: false; estado: number }): "ok" | "no-encontrado" | "error" {
  return r.ok ? "ok" : r.estado === 404 ? "no-encontrado" : "error"
}

/** Asignaturas que ya trae el detalle (indicadores, notas provisionales y registros), sin repetir; sirven al filtro del formulario. */
export function asignaturasDelDetalle(d: DetalleSeguimientoApi): { id: string; nombre: string }[] {
  const vistas = new Map<string, string>()
  const ver = (a: { id: string; nombre: string } | null | undefined) => {
    if (a && a.id && !vistas.has(a.id)) vistas.set(a.id, a.nombre)
  }
  const i = d.indicadores
  if (i) {
    for (const x of i.actividadesVencidas.items) ver(x.asignatura)
    for (const x of i.evaluacionesSinRendir.items) ver(x.asignatura)
    for (const x of i.calificacionesBajoMinimo.items) ver(x.asignatura)
    for (const x of i.asignaturasNoAprobadas.items) ver(x.asignatura)
    for (const x of i.fechasLimitePendientes.items) ver(x.asignatura)
  }
  for (const n of d.notasProvisionales ?? []) ver(n.asignatura)
  for (const r of d.registros) ver(r.asignatura)
  return [...vistas].map(([id, nombre]) => ({ id, nombre }))
}

/** Registros que pueden ser origen de un compromiso: los anulados no. */
export const registrosDeOrigen = (registros: RegistroApi[]) => registros.filter((r) => !r.anulacion)

/** El contacto corregido parte de los datos del original (M8); la fecha, solo si el original la trae en formato válido. */
export function formularioDesdeRegistro(r: RegistroApi): FormularioRegistro {
  return { ...formularioRegistroVacio(), tipo: r.tipo, medio: r.medio ?? "", resultado: r.resultado ?? "", fechaContacto: esFechaHoraLocal(r.fechaContacto.local) ? r.fechaContacto.local : ahoraLocalEcuador(), descripcion: r.descripcion, asignaturaId: r.asignatura?.id ?? "" }
}

export const nombreEstudiante = (e: { nombres: string; apellidos: string }) => nombrePersona({ nombres: e.nombres, apellidos: e.apellidos }) || "Estudiante"
const noAnulado = (r: RegistroApi) => !r.anulacion

/** Compromisos que siguen pendientes y pasaron su fecha límite (D-281): lo calcula el backend. */
export const hayVencidos = (c: ConteosApi) => c.compromisosVencidos > 0

/** Solo quien escribió el registro lo anula, mientras la matrícula admite escritura (D-280, D-284). */
export function puedeAnularRegistro(r: RegistroApi, usuarioId: string | null, puedeEscribir: boolean): boolean {
  return puedeEscribir && noAnulado(r) && Boolean(usuarioId) && r.autor?.id === usuarioId
}
export const puedeCambiarEstado = (c: CompromisoApi, puedeEscribir: boolean) => puedeEscribir && c.estado === "pendiente"
export const exigeMotivoEstado = (estado: EstadoNuevoApi) => estado === "no_cumplido" || estado === "cancelado"

/** Alertas factuales de una fila (D-285: sin umbrales). Los compromisos vencidos vienen de los indicadores o, a falta de ellos, de los conteos. */
export function totalAlertas(i: ResumenIndicadoresApi | null, c?: ConteosApi): number {
  if (!i) return c?.compromisosVencidos ?? 0
  return i.actividadesVencidas + i.evaluacionesSinRendir + i.calificacionesBajoMinimo + i.asignaturasNoAprobadas + i.compromisosVencidos
}
export const tieneAlertas = (i: ResumenIndicadoresApi | null, c?: ConteosApi) => totalAlertas(i, c) > 0

/** Etiquetas de los conteos de las listas, en orden. Solo los que valen más de cero. */
export function etiquetasIndicadores(i: ResumenIndicadoresApi): string[] {
  const n = (v: number, uno: string, varios: string) => (v === 1 ? `1 ${uno}` : `${v} ${varios}`)
  const sal: string[] = []
  if (i.actividadesVencidas) sal.push(n(i.actividadesVencidas, "actividad vencida", "actividades vencidas"))
  if (i.evaluacionesSinRendir) sal.push(n(i.evaluacionesSinRendir, "evaluación sin rendir", "evaluaciones sin rendir"))
  if (i.calificacionesBajoMinimo) {
    const base = n(i.calificacionesBajoMinimo, "calificación bajo el mínimo", "calificaciones bajo el mínimo")
    const p = i.calificacionesBajoMinimoProvisionales
    sal.push(p > 0 ? `${base} (${p === 1 ? "1 provisional" : `${p} provisionales`})` : base)
  }
  if (i.asignaturasNoAprobadas) sal.push(n(i.asignaturasNoAprobadas, "asignatura no aprobada", "asignaturas no aprobadas"))
  if (i.compromisosVencidos) sal.push(n(i.compromisosVencidos, "compromiso vencido", "compromisos vencidos"))
  return sal
}

/** Rutas conocidas de cada rol hacia una actividad o evaluación; la gestión entra por el curso. */
export interface EnlacesIndicador {
  actividad: (id: string, asignaturaId: string) => string
  evaluacion: (id: string, asignaturaId: string) => string
}
const cod = encodeURIComponent
export const enlacesTutor: EnlacesIndicador = { actividad: (id, a) => `/tutor/actividades/${cod(a)}/${cod(id)}`, evaluacion: (id, a) => `/tutor/evaluaciones/${cod(a)}/${cod(id)}` }
export const enlacesGestion = (cursoId: string): EnlacesIndicador => ({ actividad: (id) => `/cursos/${cod(cursoId)}/actividades/${cod(id)}`, evaluacion: (id) => `/cursos/${cod(cursoId)}/evaluaciones/${cod(id)}` })
export const enlacesEstudiante: EnlacesIndicador = { actividad: (id) => `/estudiante/actividades/${cod(id)}`, evaluacion: (id) => `/estudiante/evaluaciones/${cod(id)}` }

export const etiquetaMotivoSinNota = { "plan-incompleto": "El plan de calificación está incompleto.", pendientes: "Faltan calificaciones por registrar." } as const

// ------------------------------------------------------------------ formularios
export interface FormularioRegistro {
  tipo: TipoRegistroApi
  medio: string
  resultado: string
  /** AAAA-MM-DDTHH:mm, hora de Ecuador. */
  fechaContacto: string
  descripcion: string
  asignaturaId: string
}
export interface FormularioCompromiso {
  descripcion: string
  /** AAAA-MM-DD. */
  fechaLimite: string
  registroId: string
}
export type ErrorFormulario = { campo: string; mensaje: string }

export const formularioRegistroVacio = (ahora: Date = new Date()): FormularioRegistro => ({ tipo: "contacto_tutoria", medio: "", resultado: "", fechaContacto: ahoraLocalEcuador(ahora), descripcion: "", asignaturaId: "" })

/** Campos del registro según su tipo (D-279): solo el contacto de tutoría lleva medio y resultado. */
export const llevaMedioYResultado = (tipo: TipoRegistroApi) => tipo === "contacto_tutoria"

export function validarRegistro(f: FormularioRegistro, ahoraLocal: string = ahoraLocalEcuador()): ErrorFormulario | null {
  if (!f || typeof f !== "object") return { campo: "tipo", mensaje: "Los datos no son válidos." }
  if (!enLista(f.tipo, TIPOS_REGISTRO)) return { campo: "tipo", mensaje: "Elige el tipo de registro." }
  if (llevaMedioYResultado(f.tipo)) {
    if (!enLista(f.medio, MEDIOS)) return { campo: "medio", mensaje: "Elige el medio del contacto." }
    if (!enLista(f.resultado, RESULTADOS)) return { campo: "resultado", mensaje: "Elige el resultado del contacto." }
  }
  if (!esFechaHoraLocal(f.fechaContacto)) return { campo: "fechaContacto", mensaje: "Indica la fecha y la hora del contacto." }
  if (f.fechaContacto > ahoraLocal) return { campo: "fechaContacto", mensaje: "La fecha del contacto no puede ser futura." }
  const d = typeof f.descripcion === "string" ? f.descripcion.trim() : ""
  if (!d) return { campo: "descripcion", mensaje: "Escribe la descripción." }
  if (d.length > MAX_TEXTO) return { campo: "descripcion", mensaje: `La descripción no puede superar ${MAX_TEXTO} caracteres.` }
  if (f.asignaturaId && !idValido(f.asignaturaId)) return { campo: "asignaturaId", mensaje: "La asignatura no es válida." }
  return null
}

/** Cuerpo enviado: sin medio ni resultado fuera del contacto de tutoría; sin asignatura si queda vacía. */
export function cuerpoRegistro(f: FormularioRegistro) {
  return {
    tipo: f.tipo,
    ...(llevaMedioYResultado(f.tipo) && { medio: f.medio, resultado: f.resultado }),
    fechaContacto: f.fechaContacto,
    descripcion: f.descripcion.trim(),
    ...(f.asignaturaId && { asignaturaId: f.asignaturaId }),
  }
}

const FECHA_DIA = /^(\d{4})-(\d{2})-(\d{2})$/
function esDiaReal(v: unknown): v is string {
  if (typeof v !== "string") return false
  const m = FECHA_DIA.exec(v)
  if (!m) return false
  const [a, mes, d] = m.slice(1).map(Number)
  const f = new Date(Date.UTC(a, mes - 1, d))
  return f.getUTCFullYear() === a && f.getUTCMonth() === mes - 1 && f.getUTCDate() === d
}

export function validarCompromiso(f: FormularioCompromiso, hoy: string = hoyEcuador()): ErrorFormulario | null {
  if (!f || typeof f !== "object") return { campo: "descripcion", mensaje: "Los datos no son válidos." }
  const d = typeof f.descripcion === "string" ? f.descripcion.trim() : ""
  if (!d) return { campo: "descripcion", mensaje: "Escribe la descripción." }
  if (d.length > MAX_TEXTO) return { campo: "descripcion", mensaje: `La descripción no puede superar ${MAX_TEXTO} caracteres.` }
  if (!esDiaReal(f.fechaLimite)) return { campo: "fechaLimite", mensaje: "Indica la fecha límite." }
  if (f.fechaLimite < hoy) return { campo: "fechaLimite", mensaje: "La fecha límite no puede ser anterior a hoy." }
  if (f.registroId && !idValido(f.registroId)) return { campo: "registroId", mensaje: "El registro no es válido." }
  return null
}
export const cuerpoCompromiso = (f: FormularioCompromiso) => ({ descripcion: f.descripcion.trim(), fechaLimite: f.fechaLimite, ...(f.registroId && { registroId: f.registroId }) })

/** «No cumplido» y «Cancelado» exigen motivo (D-281). */
export function validarEstado(estado: unknown, motivo: unknown): ErrorFormulario | null {
  const e = enLista(estado, ESTADOS_NUEVOS)
  if (!e) return { campo: "estado", mensaje: "Elige el nuevo estado." }
  const m = typeof motivo === "string" ? motivo.trim() : ""
  if (m.length > MAX_TEXTO) return { campo: "motivo", mensaje: `El motivo no puede superar ${MAX_TEXTO} caracteres.` }
  if (exigeMotivoEstado(e) && m.length < MIN_MOTIVO) return { campo: "motivo", mensaje: `Escribe el motivo (al menos ${MIN_MOTIVO} caracteres).` }
  return null
}
export const cuerpoEstado = (estado: EstadoNuevoApi, motivo: string) => ({ estado, ...(motivo.trim() && { motivo: motivo.trim() }) })

/** La anulación exige motivo; el registro de reemplazo es opcional y se valida como cualquier registro. */
export function validarAnulacion(motivo: unknown, reemplazo: FormularioRegistro | null, ahoraLocal?: string): ErrorFormulario | null {
  const m = typeof motivo === "string" ? motivo.trim() : ""
  if (m.length < MIN_MOTIVO) return { campo: "motivo", mensaje: `Escribe el motivo (al menos ${MIN_MOTIVO} caracteres).` }
  if (m.length > MAX_TEXTO) return { campo: "motivo", mensaje: `El motivo no puede superar ${MAX_TEXTO} caracteres.` }
  return reemplazo ? validarRegistro(reemplazo, ahoraLocal) : null
}
export const cuerpoAnulacion = (motivo: string, reemplazo: FormularioRegistro | null) => ({ motivo: motivo.trim(), ...(reemplazo && { reemplazo: cuerpoRegistro(reemplazo) }) })

// ------------------------------------------------------------------ mensajes
const MENSAJES_ERROR: Record<string, string> = {
  "datos-invalidos": "Revisa los datos: el contacto de tutoría lleva medio y resultado; los demás tipos, no.",
  "fecha-futura": "La fecha del contacto no puede ser futura.",
  "fecha-invalida": "La fecha y la hora del contacto no son válidas.",
  "descripcion-obligatoria": "Escribe la descripción.",
  "descripcion-larga": `La descripción no puede superar ${MAX_TEXTO} caracteres.`,
  "fecha-pasada": "La fecha límite no puede ser anterior a hoy.",
  "registro-anulado": "El registro está anulado: no puede originar un compromiso.",
  "motivo-obligatorio": `Escribe el motivo (al menos ${MIN_MOTIVO} caracteres).`,
  "transicion-invalida": "Ese compromiso ya no está pendiente: su estado no cambia. Actualiza la página.",
  "solo-el-autor": "Solo quien escribió el registro puede anularlo.",
  "ya-anulado": "El registro ya está anulado. Actualiza la página.",
  "seguimiento-solo-lectura": "Por la situación de la matrícula o del curso, el seguimiento es de solo lectura.",
}
/** Mensaje para el usuario: el propio del código si lo conocemos y, si no, el que envía el backend. */
export function mensajeErrorSeguimiento(codigo: string, mensajeBackend: string): string {
  return MENSAJES_ERROR[codigo] ?? mensajeBackend
}

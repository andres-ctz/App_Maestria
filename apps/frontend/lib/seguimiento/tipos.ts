/**
 * Tipos, adaptadores defensivos, validaciones y mensajes del seguimiento académico (§13.1, D-278…D-288).
 * Sin dependencias de servidor. No calcula ni muestra riesgo: los criterios siguen pendientes (§23).
 */
import { fechaDiaLegible, fechaHoraLegible, hoyEcuador } from "@/lib/admisiones/tipos"
import { ahoraLocalEcuador, esFechaHoraLocal, idValido, nombrePersona, type FechaHoraApi } from "@/lib/actividades/tipos"
import type { EstadoCursoApi } from "@/lib/cursos/tipos"

export { ahoraLocalEcuador, fechaDiaLegible, hoyEcuador, idValido, nombrePersona }
export type { FechaHoraApi }

/** Texto que sustituye al nivel de riesgo hasta que la institución defina los criterios (§23). */
export const TEXTO_RIESGO_PENDIENTE = "Pendiente de definición institucional"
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
export interface FilaSeguimientoApi {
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
}
export interface CursoMiSeguimientoApi {
  matriculaId: string
  curso: CursoSegApi
  soloLectura: boolean
  registros: RegistroApi[]
  compromisos: CompromisoApi[]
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

export function aListaSeguimiento(datos: unknown): FilaSeguimientoApi[] {
  return lista(obj(datos)?.estudiantes).flatMap((x) => {
    const o = obj(x)
    if (!o || typeof o.matriculaId !== "string") return []
    const c = obj(o.conteos)
    return [
      {
        matriculaId: o.matriculaId,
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
    registros: registros(o.registros),
    compromisos: compromisos(o.compromisos),
  }
}

export function aMiSeguimiento(datos: unknown): CursoMiSeguimientoApi[] {
  return lista(obj(datos)?.cursos).flatMap((x) => {
    const o = obj(x)
    if (!o || typeof o.matriculaId !== "string") return []
    return [{ matriculaId: o.matriculaId, curso: aCurso(o.curso), soloLectura: o.soloLectura !== false, registros: registros(o.registros), compromisos: compromisos(o.compromisos) }]
  })
}

// ------------------------------------------------------------------ filtros y presentación
export interface FiltrosTutor {
  cursoId?: string
  asignaturaId?: string
  incluirRetiradas?: boolean
}
export interface FiltrosGestion {
  programaId?: string
  convocatoriaId?: string
  cursoId?: string
  incluirRetiradas?: boolean
}

/** Cadena de consulta con solo ids válidos; lo demás se descarta. */
export function consultaFiltros(f: FiltrosTutor | FiltrosGestion): string {
  const p = new URLSearchParams()
  for (const [clave, valor] of Object.entries(f)) {
    if (clave === "incluirRetiradas") {
      if (valor === true) p.set(clave, "true")
    } else if (idValido(valor)) p.set(clave, valor)
  }
  return p.size ? `?${p}` : ""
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

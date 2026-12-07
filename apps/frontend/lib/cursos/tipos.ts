/** Tipos, etiquetas y utilidades de cursos, módulos y asignaturas (§9) para componentes de cliente. Sin dependencias de servidor. */
import { LOCALE, ZONA_HORARIA } from "@/lib/config/region"
export { fechaDiaLegible } from "@/lib/admisiones/tipos"

export type EstadoCursoApi = "en_preparacion" | "en_curso" | "finalizado" | "suspendido" | "cancelado"

/** Cuánto se puede editar la estructura (D-080): libre, parcial (En curso) o solo lectura. */
export type EdicionEstructuraApi = "libre" | "parcial" | "lectura"

export const etiquetaEstadoCurso: Record<EstadoCursoApi, string> = {
  en_preparacion: "En preparación",
  en_curso: "En curso",
  finalizado: "Finalizado",
  suspendido: "Suspendido",
  cancelado: "Cancelado",
}

export const tonoEstadoCurso = {
  en_preparacion: "warning",
  en_curso: "info",
  finalizado: "neutral",
  suspendido: "warning",
  cancelado: "danger",
} as const satisfies Record<EstadoCursoApi, "success" | "warning" | "danger" | "neutral" | "info">

export interface AsignaturaApi {
  id: string
  moduloId: string | null
  nombre: string
  descripcion: string | null
  orden: number
}

export interface ModuloApi {
  id: string
  nombre: string
  descripcion: string | null
  orden: number
  asignaturas: AsignaturaApi[]
}

interface CursoBaseApi {
  id: string
  nombre: string
  descripcion: string | null
  convocatoria: { id: string; nombre: string; estado: string }
  programa: { id: string; codigo: string; nombre: string }
  periodo: { id: string; codigo: string; nombre: string }
  /** AAAA-MM-DD. */
  fechaInicio: string | null
  fechaFin: string | null
  estado: EstadoCursoApi
  estadoEtiqueta: string
}

export interface CursoResumenApi extends CursoBaseApi {
  totalModulos: number
  totalAsignaturas: number
}

export interface CursoVistaApi extends CursoBaseApi {
  origenId: string | null
  edicion: EdicionEstructuraApi
  modulos: ModuloApi[]
  asignaturasDirectas: AsignaturaApi[]
}

/** Tutor tal como lo ve el estudiante (D-096): solo nombre y correo. */
export interface TutorPublicoApi {
  nombres: string
  apellidos: string
  correo: string
}

export interface AsignaturaMiCursoApi extends AsignaturaApi {
  /** Solo los tutores específicos de la asignatura; los del curso completo van en `tutoresCurso`. */
  tutores: TutorPublicoApi[]
}

export interface ModuloMiCursoApi extends Omit<ModuloApi, "asignaturas"> {
  asignaturas: AsignaturaMiCursoApi[]
}

/** Lo que ve el estudiante con matrícula vigente (D-082). */
export interface MiCursoApi extends CursoBaseApi {
  matriculaId: string
  /** D-126: con la matrícula Finalizada (curso Finalizado) o el curso Suspendido, solo consulta. */
  soloLectura: boolean
  modulos: ModuloMiCursoApi[]
  asignaturasDirectas: AsignaturaMiCursoApi[]
  tutoresCurso: TutorPublicoApi[]
}

// ------------------------------------------------------------------ asignaciones de tutores (fase B del §9)
export type EstadoAsignacionTutorApi = "activa" | "suspendida" | "finalizada"

export const etiquetaEstadoAsignacion: Record<EstadoAsignacionTutorApi, string> = {
  activa: "Activa",
  suspendida: "Suspendida",
  finalizada: "Finalizada",
}

export const tonoEstadoAsignacion = { activa: "success", suspendida: "warning", finalizada: "neutral" } as const satisfies Record<
  EstadoAsignacionTutorApi,
  "success" | "warning" | "danger" | "neutral" | "info"
>

export interface AsignacionTutorApi {
  id: string
  tutor: { id: string; nombres: string; apellidos: string; correo: string; estado: string }
  /** `null` = curso completo. */
  asignatura: { id: string; nombre: string } | null
  estado: EstadoAsignacionTutorApi
  /** ISO UTC. */
  fechaInicio: string
  fechaFin: string | null
  motivo: string | null
  asignadoPor: { id: string; nombres: string; apellidos: string }
}

export type AccionAsignacionTutor = "suspender" | "reactivar" | "finalizar"

export interface DatosAsignarTutor {
  tutorId: string
  asignaturaId?: string | null
  motivo?: string
}

/** Candidato del selector de tutores (cuentas activas con rol tutor). */
export interface CandidatoTutorApi {
  id: string
  nombre: string
  correo: string
}

// ------------------------------------------------------------------ vista del tutor
export interface CursoTutorResumenApi extends CursoBaseApi {
  alcanceCompleto: boolean
  soloLectura: boolean
  totalAsignaturasAlcanzadas: number
  totalEstudiantes: number
}

export interface AsignaturaTutorApi extends AsignaturaApi {
  alcanzada: boolean
}

export interface ModuloTutorApi extends Omit<ModuloApi, "asignaturas"> {
  asignaturas: AsignaturaTutorApi[]
}

export interface CursoTutorApi extends CursoBaseApi {
  alcanceCompleto: boolean
  soloLectura: boolean
}

/** Forma real de `GET /tutor/cursos/:id`: todo va dentro de `curso`. */
export interface RespuestaCursoTutorApi {
  curso: CursoTutorApi & Omit<CursoTutorDetalleApi, "curso">
}

/** Separa la respuesta del backend en la forma que usa el componente. */
export function aDetalleTutor({ curso: { modulos, asignaturasDirectas, estudiantes, ...curso } }: RespuestaCursoTutorApi): CursoTutorDetalleApi {
  return { curso, modulos: modulos ?? [], asignaturasDirectas: asignaturasDirectas ?? [], estudiantes: estudiantes ?? [] }
}

export interface CursoTutorDetalleApi {
  curso: CursoTutorApi
  modulos: ModuloTutorApi[]
  asignaturasDirectas: AsignaturaTutorApi[]
  estudiantes: { matriculaId: string; nombres: string; apellidos: string; correo: string }[]
}

export interface DatosEstructura {
  nombre: string
  descripcion?: string | null
  orden?: number
}

export interface DatosAsignatura extends DatosEstructura {
  /** `null` la deja como directa del curso; si falta, al editar no cambia. */
  moduloId?: string | null
}

/** Valor del selector para «sin módulo» (los valores de un Select no pueden ser null). */
export const SIN_MODULO = "__directa__"

/** Mensajes en español para los códigos de error de cursos (409, 400 y 404). */
const MENSAJES_ERROR: Record<string, string> = {
  "estructura-solo-lectura": "Con el curso en este estado la estructura es de solo lectura. Actualiza la página.",
  "estructura-bloqueada": "Con el curso en marcha no se pueden quitar ni mover módulos y asignaturas. Puedes crear y editar nombre, descripción y orden.",
  "modulo-con-asignaturas": "El módulo todavía tiene asignaturas: muévelas o quítalas antes de quitar el módulo.",
  "nombre-duplicado": "Ya existe un elemento con ese nombre en este curso. Usa otro nombre.",
  "modulo-invalido": "El módulo elegido ya no existe en este curso. Actualiza la página.",
  "no-encontrado": "El elemento ya no existe. Actualiza la página.",
  "asignatura-con-tutores": "La asignatura tiene o tuvo tutores asignados y no se puede quitar. Finaliza sus asignaciones; el historial se conserva.",
  "asignatura-con-grupos": "La asignatura tiene conjuntos de grupos y no se puede quitar. Borra primero los conjuntos (solo si nunca tuvieron integrantes).",
  "asignatura-invalida": "La asignatura elegida no pertenece a este curso. Actualiza la página.",
  "motivo-obligatorio": "Escribe el motivo del cambio (de 3 a 500 caracteres).",
  "curso-no-admite-asignaciones": "Con el curso en este estado no se pueden asignar tutores.",
  "sin-rol-tutor": "La cuenta elegida ya no tiene el rol de tutor.",
  "cuenta-inactiva": "La cuenta del tutor está desactivada.",
  "ya-asignado": "Ese tutor ya tiene una asignación vigente con ese alcance.",
  "cambio-no-permitido": "Ese cambio no es posible con el estado actual de la asignación. Actualiza la página.",
  "estado-cambiado": "Otra persona cambió esta asignación mientras la editabas. Actualiza la página.",
  "mismo-tutor": "Elige un tutor distinto del actual.",
}

/** Mensaje para el usuario: el propio del código si lo conocemos y, si no, el que envía el backend. */
export function mensajeErrorCurso(codigo: string, mensajeBackend: string): string {
  return MENSAJES_ERROR[codigo] ?? mensajeBackend
}

/** Qué operaciones permite cada nivel de edición (D-080). */
export function permisosEstructura(edicion: EdicionEstructuraApi) {
  return { crear: edicion !== "lectura", editar: edicion !== "lectura", quitarOMover: edicion === "libre" }
}

export function rangoFechasCurso(inicio: string | null, fin: string | null): string {
  const f = (d: string) => d.split("-").reverse().join("/")
  return inicio && fin ? `${f(inicio)} – ${f(fin)}` : "Sin definir"
}

/** Fecha de un instante ISO en DD/MM/AAAA, zona la zona horaria configurada. */
const formatoInstante = new Intl.DateTimeFormat(LOCALE, { timeZone: ZONA_HORARIA, day: "2-digit", month: "2-digit", year: "numeric" })
export function fechaInstante(iso: string): string {
  return formatoInstante.format(new Date(iso))
}

export const nombreCompleto = (p: { nombres: string; apellidos: string }) => `${p.nombres} ${p.apellidos}`.trim()

/** Texto del alcance de una asignación. */
export const alcanceAsignacion = (a: Pick<AsignacionTutorApi, "asignatura">) => (a.asignatura ? `Asignatura: ${a.asignatura.nombre}` : "Curso completo")

/** Asignación vigente = activa o suspendida (D-085). */
export const esVigente = (a: Pick<AsignacionTutorApi, "estado">) => a.estado !== "finalizada"

/** D-093: si el tutor ya cubre el curso completo, una asignación de asignatura es redundante (se permite, pero se avisa). */
export function yaCubiertoPorCursoCompleto(tutores: AsignacionTutorApi[], tutorId: string): boolean {
  return tutores.some((a) => a.tutor.id === tutorId && a.asignatura === null && a.estado === "activa")
}

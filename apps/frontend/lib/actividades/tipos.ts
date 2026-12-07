/** Tipos, adaptadores, mensajes y fechas de las actividades, entregas y calificaciones (§10, D-131…D-167). Sin dependencias de servidor. */
import { ZONA_HORARIA, LOCALE } from "@/lib/config/region"
import { fechaDiaLegible, fechaHoraLegible } from "@/lib/admisiones/tipos"
import type { EstadoCursoApi } from "@/lib/cursos/tipos"
import { TAMANO_MAXIMO_MB } from "@/lib/postulaciones/tipos"

export { fechaHoraLegible }

export type EstadoActividadApi = "borrador" | "publicada"
export type DisponibilidadApi = "borrador" | "programada" | "abierta" | "cerrada"
export type ModalidadApi = "individual" | "grupal"
/** Cambios de estado de una actividad que hace el tutor (rutas cerradas en `api.ts`). */
export type AccionActividad = "publicar" | "retirar" | "borrar"
export type EstadoEntregaApi = "pendiente" | "entregada" | "vencida"
export type MotivoSinEntregaApi = "programada" | "cerrada" | "curso-no-iniciado" | "curso-solo-lectura" | "intentos-agotados" | "sin-grupo"

/** Fecha y hora de Ecuador: instante ISO, texto «DD/MM/AAAA HH:mm» y valor local «AAAA-MM-DDTHH:mm». */
export interface FechaHoraApi {
  iso: string
  texto: string
  local: string
}

export interface PersonaApi {
  nombres: string
  apellidos: string
  correo: string
}

export interface CursoActividadesApi {
  id: string
  nombre: string
  estado: EstadoCursoApi
  estadoEtiqueta: string
}

export interface ConjuntoRefApi {
  id: string
  nombre: string
  archivado: boolean
}

export interface ArchivoApi {
  archivoId: string
  nombre: string
  formato: string
  tipoMime: string
  tamano: number
}

export interface AdjuntoApi extends ArchivoApi {
  vigente: boolean
  /** ISO UTC. */
  agregadoEn: string
  retiradoEn: string | null
}

export interface IntentoApi {
  id: string
  numero: number
  enviadoEn: FechaHoraApi
  enviadoPor: PersonaApi
  comentario: string | null
  plazoAplicado: FechaHoraApi
  archivos: ArchivoApi[]
  /** Fotografía de los integrantes al enviar; vacía en las actividades individuales. */
  integrantes: PersonaApi[]
}

export interface ResumenActividadApi {
  id: string
  titulo: string
  estado: EstadoActividadApi
  disponibilidad: DisponibilidadApi
  fechaPublicacion: FechaHoraApi
  fechaVencimiento: FechaHoraApi
  intentosMaximos: number
  modalidad: ModalidadApi
  conjunto: ConjuntoRefApi | null
  version: number
  totalAdjuntos: number
  entregaron: number
  esperados: number
}

export interface PermisosActividadApi {
  gestion: boolean
  libre: boolean
  motivoObligatorio: boolean
  fechas: boolean
  modalidadYConjunto: boolean
  bajarIntentos: boolean
  publicar: boolean
  retirarPublicacion: boolean
  borrar: boolean
}

export interface CambioHistorialApi {
  version: number
  cambiadoEn: FechaHoraApi
  cambiadoPor: string
  motivo: string | null
  campos: string[]
}

export interface RegistroDisponibilidadApi {
  tipo: string
  ciclo: number
  efectivoEn: FechaHoraApi
  /** ISO UTC. */
  registradoEn: string
  origen: "sistema" | "usuario"
  actor: string | null
  motivo: string | null
}

export interface ActividadTutorApi extends ResumenActividadApi {
  /** Plazo general vigente (fase C); `fechaVencimiento` es el original. */
  vencimientoVigente: FechaHoraApi
  asignatura: { id: string; nombre: string }
  curso: CursoActividadesApi
  soloLectura: boolean
  descripcion: string | null
  instrucciones: string | null
  creadoPor: string
  /** ISO UTC. */
  creadoEn: string
  actualizadaEn: FechaHoraApi
  adjuntos: AdjuntoApi[]
  permisos: PermisosActividadApi
  avisos: string[]
  totalIntentos: number
  historial: CambioHistorialApi[]
  registroDisponibilidad: RegistroDisponibilidadApi[]
}

// ------------------------------------------------------------------ tutor
export interface IndiceActividadesApi {
  cursos: (CursoActividadesApi & { soloLectura: boolean; asignaturas: { id: string; nombre: string; totalActividades: number; totalPublicadas: number }[] })[]
}

export interface ActividadesDeAsignaturaApi {
  asignatura: { id: string; nombre: string }
  curso: CursoActividadesApi
  soloLectura: boolean
  actividades: ResumenActividadApi[]
  conjuntosDisponibles: { id: string; nombre: string }[]
}

export interface SujetoEntregaApi {
  tipo: "estudiante" | "grupo"
  matriculaId: string | null
  grupoId: string | null
  entregaId: string | null
  nombre: string
  correo: string | null
  integrantes: PersonaApi[]
  estado: EstadoEntregaApi
  intentosUsados: number
  intentosPermitidos: number
  ultimoEnvio: { intentoId: string; numero: number; enviadoEn: FechaHoraApi; enviadoPor: PersonaApi } | null
  /** La matrícula ya no está vigente. */
  retirado: boolean
  /** El grupo está archivado. */
  grupoArchivado: boolean
  calificacion: CalificacionResumenApi | null
  /** Plazo que rige para este sujeto (fase C): el general vigente o el de una concesión. Nulo si el backend no lo envía. */
  plazo: FechaHoraApi | null
  plazoExtendido: boolean
}

export interface EntregasDeActividadApi {
  actividad: { id: string; titulo: string; asignaturaId: string; modalidad: ModalidadApi; disponibilidad: DisponibilidadApi; fechaVencimiento: FechaHoraApi; intentosMaximos: number; conjunto: ConjuntoRefApi | null }
  curso: CursoActividadesApi
  totales: { esperados: number; entregaron: number; faltan: number }
  sujetos: SujetoEntregaApi[]
  sinGrupo: (PersonaApi & { matriculaId: string })[]
  gruposPorDebajoDelMinimo: { grupoId: string; nombre: string; totalIntegrantes: number; capacidadMinima: number }[]
  calificaciones: CalificacionesDeActividadApi
}

export interface DetalleEntregaApi {
  entrega: {
    id: string
    actividad: { id: string; titulo: string; asignaturaId: string; modalidad: ModalidadApi }
    sujeto: SujetoEntregaApi
    intentos: IntentoApi[]
    calificacion: CalificacionDetalleApi | null
    calificaciones: CalificacionesDeActividadApi
  }
}

// ------------------------------------------------------------------ estudiante
export interface ResumenEstudianteApi {
  id: string
  titulo: string
  asignaturaId: string
  modalidad: ModalidadApi
  disponibilidad: "abierta" | "cerrada"
  estado: EstadoEntregaApi
  fechaPublicacion: FechaHoraApi
  /** Plazo que rige para este estudiante (o su grupo), D-178. */
  fechaVencimiento: FechaHoraApi
  /** Vencimiento original de la actividad. */
  vencimientoOriginal: FechaHoraApi
  /** El plazo que rige es mayor que el original; el estudiante no ve el motivo. */
  plazoExtendido: boolean
  intentosMaximos: number
  intentosUsados: number
  intentosRestantes: number
  ultimoEnvio: FechaHoraApi | null
  puedeEntregar: boolean
  motivoSinEntrega: MotivoSinEntregaApi | null
  sinGrupo: boolean
  /** Solo si la actividad se editó estando visible (D-153). */
  actualizadaEn: FechaHoraApi | null
  /** Solo con las calificaciones publicadas (D-161). */
  nota: number | null
}

export interface MisActividadesApi {
  cursos: (CursoActividadesApi & { matriculaId: string; soloLectura: boolean; asignaturas: { id: string; nombre: string; actividades: ResumenEstudianteApi[] }[] })[]
}

export interface MiGrupoActividadApi {
  id: string
  nombre: string
  totalIntegrantes: number
  capacidadMinima: number | null
  porDebajoDelMinimo: boolean
  integrantes: PersonaApi[]
}

export interface ActividadEstudianteApi extends ResumenEstudianteApi {
  asignatura: { id: string; nombre: string }
  curso: CursoActividadesApi & { matriculaId: string; soloLectura: boolean }
  descripcion: string | null
  instrucciones: string | null
  adjuntos: ArchivoApi[]
  conjunto: { id: string; nombre: string } | null
  miGrupo: MiGrupoActividadApi | null
  avisos: string[]
  /** Del más antiguo al más reciente. */
  intentos: IntentoApi[]
  /** Solo con las calificaciones publicadas (D-161). */
  calificacion: CalificacionEstudianteApi | null
}

export interface IntentoEnviadoApi {
  intento: IntentoApi
  actividad: ActividadEstudianteApi
}

// ------------------------------------------------------------------ calificación (fase B, D-160…D-167)
export type TipoCambioCalificacionApi =
  | "calificada"
  | "nota_modificada"
  | "intento_cambiado"
  | "retroalimentacion"
  | "penalizacion"
  | "ajuste_individual"
  | "sin_entrega"
  | "archivo_agregado"
  | "archivo_retirado"

export interface CalificacionResumenApi {
  id: string
  /** Nota resultante (§10.6). */
  nota: number
  notaOriginal: number
  penalizacion: number
  sinEntrega: boolean
  intentoNumero: number | null
  ajustes: number
  /** Llegó un intento después del que cuenta. */
  hayIntentoPosterior: boolean
}

export interface IntegranteCalificacionApi extends PersonaApi {
  matriculaId: string
  notaAjustada: number | null
  justificacion: string | null
  nota: number
  retirado: boolean
}

export interface CambioCalificacionApi {
  version: number
  tipo: TipoCambioCalificacionApi
  etiqueta: string
  cambiadoPor: PersonaApi
  cambiadoEn: FechaHoraApi
  motivo: string | null
  detalle: string | null
}

export interface CalificacionDetalleApi extends CalificacionResumenApi {
  intentoId: string | null
  motivoPenalizacion: string | null
  retroalimentacion: string | null
  calificadoPor: PersonaApi
  actualizadaEn: FechaHoraApi
  integrantes: IntegranteCalificacionApi[]
  archivos: AdjuntoApi[]
  historial: CambioCalificacionApi[]
}

export interface CalificacionesDeActividadApi {
  publicadasEn: FechaHoraApi | null
  calificadas: number
  puedeCalificar: boolean
  puedePublicar: boolean
  puedeRegistrarSinEntrega: boolean
  avisoSoloLectura: string | null
}

export interface CalificacionEstudianteApi {
  calificacionId: string
  nota: number
  notaOriginal: number
  penalizacion: number
  motivoPenalizacion: string | null
  ajustada: boolean
  justificacionAjuste: string | null
  sinEntrega: boolean
  intentoNumero: number | null
  grupoNombre: string | null
  retroalimentacion: string | null
  archivos: AdjuntoApi[]
  publicadaEn: FechaHoraApi
}

export interface EntregaPorRevisarApi {
  entregaId: string
  actividad: { id: string; titulo: string; modalidad: ModalidadApi; fechaVencimiento: FechaHoraApi }
  asignatura: { id: string; nombre: string }
  curso: CursoActividadesApi
  sujeto: string
  intentos: number
  ultimoEnvio: FechaHoraApi
  motivo: "sin-calificar" | "intento-posterior"
}

export interface EntregasPorRevisarApi {
  entregas: EntregaPorRevisarApi[]
}

export interface DatosCalificacion {
  intentoId: string
  nota: number
  retroalimentacion: string | null
  motivo?: string | null
}

// ------------------------------------------------------------------ administrador y coordinador
export interface ActividadesDeCursoApi {
  curso: CursoActividadesApi
  asignaturas: { id: string; nombre: string; actividades: ResumenActividadApi[] }[]
}

// ------------------------------------------------------------------ adaptadores (tolerantes a listas ausentes)
const lista = <T>(valor: T[] | null | undefined): T[] => (Array.isArray(valor) ? valor : [])

export const aIntento = (i: IntentoApi): IntentoApi => ({ ...i, archivos: lista(i.archivos), integrantes: lista(i.integrantes), comentario: i.comentario ?? null })
const aSujeto = (s: SujetoEntregaApi): SujetoEntregaApi => ({ ...s, integrantes: lista(s.integrantes), retirado: Boolean(s.retirado), grupoArchivado: Boolean(s.grupoArchivado), ultimoEnvio: s.ultimoEnvio ?? null, calificacion: s.calificacion ?? null, plazo: s.plazo ?? null, plazoExtendido: Boolean(s.plazoExtendido) })

const SIN_PERMISOS_CALIFICACION: CalificacionesDeActividadApi = { publicadasEn: null, calificadas: 0, puedeCalificar: false, puedePublicar: false, puedeRegistrarSinEntrega: false, avisoSoloLectura: null }
const aCalificaciones = (c: CalificacionesDeActividadApi | null | undefined): CalificacionesDeActividadApi => ({ ...SIN_PERMISOS_CALIFICACION, ...(c ?? {}) })

export const aCalificacionDetalle = (c: CalificacionDetalleApi | null | undefined): CalificacionDetalleApi | null =>
  c ? { ...c, integrantes: lista(c.integrantes), archivos: lista(c.archivos), historial: lista(c.historial) } : null

const aCalificacionEstudiante = (c: CalificacionEstudianteApi | null | undefined): CalificacionEstudianteApi | null => (c ? { ...c, archivos: lista(c.archivos) } : null)

export const aEntregasPorRevisar = (r: EntregasPorRevisarApi): EntregasPorRevisarApi => ({ entregas: lista(r.entregas) })

export function aActividadTutor(a: ActividadTutorApi): ActividadTutorApi {
  return { ...a, vencimientoVigente: a.vencimientoVigente ?? a.fechaVencimiento, adjuntos: lista(a.adjuntos), avisos: lista(a.avisos), historial: lista(a.historial).map((h) => ({ ...h, campos: lista(h.campos) })), registroDisponibilidad: lista(a.registroDisponibilidad) }
}

export const aIndiceActividades = (r: IndiceActividadesApi): IndiceActividadesApi => ({ cursos: lista(r.cursos).map((c) => ({ ...c, asignaturas: lista(c.asignaturas) })) })

export const aActividadesDeAsignatura = (r: ActividadesDeAsignaturaApi): ActividadesDeAsignaturaApi => ({ ...r, actividades: lista(r.actividades), conjuntosDisponibles: lista(r.conjuntosDisponibles) })

export const aEntregasDeActividad = (r: EntregasDeActividadApi): EntregasDeActividadApi => ({
  ...r,
  sujetos: lista(r.sujetos).map(aSujeto),
  sinGrupo: lista(r.sinGrupo),
  gruposPorDebajoDelMinimo: lista(r.gruposPorDebajoDelMinimo),
  calificaciones: aCalificaciones(r.calificaciones),
})

export const aDetalleEntrega = (r: DetalleEntregaApi): DetalleEntregaApi => ({
  entrega: { ...r.entrega, sujeto: aSujeto(r.entrega.sujeto), intentos: lista(r.entrega.intentos).map(aIntento), calificacion: aCalificacionDetalle(r.entrega.calificacion), calificaciones: aCalificaciones(r.entrega.calificaciones) },
})

const aResumenEstudiante = (x: ResumenEstudianteApi): ResumenEstudianteApi => ({ ...x, nota: x.nota ?? null, vencimientoOriginal: x.vencimientoOriginal ?? x.fechaVencimiento, plazoExtendido: Boolean(x.plazoExtendido) })

export const aMisActividades = (r: MisActividadesApi): MisActividadesApi => ({
  cursos: lista(r.cursos).map((c) => ({ ...c, asignaturas: lista(c.asignaturas).map((a) => ({ ...a, actividades: lista(a.actividades).map(aResumenEstudiante) })) })),
})

export const aActividadEstudiante = (a: ActividadEstudianteApi): ActividadEstudianteApi => ({
  ...a,
  adjuntos: lista(a.adjuntos),
  avisos: lista(a.avisos),
  intentos: lista(a.intentos).map(aIntento),
  miGrupo: a.miGrupo ? { ...a.miGrupo, integrantes: lista(a.miGrupo.integrantes) } : null,
  actualizadaEn: a.actualizadaEn ?? null,
  nota: a.nota ?? null,
  vencimientoOriginal: a.vencimientoOriginal ?? a.fechaVencimiento,
  plazoExtendido: Boolean(a.plazoExtendido),
  calificacion: aCalificacionEstudiante(a.calificacion),
})

export const aIntentoEnviado = (r: IntentoEnviadoApi): IntentoEnviadoApi => ({ intento: aIntento(r.intento), actividad: aActividadEstudiante(r.actividad) })

export const aActividadesDeCurso = (r: ActividadesDeCursoApi): ActividadesDeCursoApi => ({ ...r, asignaturas: lista(r.asignaturas).map((a) => ({ ...a, actividades: lista(a.actividades) })) })

// ------------------------------------------------------------------ utilidades
export const nombrePersona = (p: { nombres: string; apellidos: string }) => `${p.nombres} ${p.apellidos}`.trim()

/** Un id válido tiene el mismo formato que las rutas (`lib/modules.ts`); el resto ni se envía al backend. */
export const ID = /^[A-Za-z0-9_-]{1,40}$/
export const idValido = (x: unknown): x is string => typeof x === "string" && ID.test(x)

export const etiquetaDisponibilidad: Record<DisponibilidadApi, string> = { borrador: "Borrador", programada: "Programada", abierta: "Abierta", cerrada: "Cerrada" }
export const etiquetaModalidad: Record<ModalidadApi, string> = { individual: "Individual", grupal: "Grupal" }
export const etiquetaEstadoEntrega: Record<EstadoEntregaApi, string> = { pendiente: "Pendiente", entregada: "Entregada", vencida: "Vencida" }

/** Quién falta: sin ningún intento enviado. */
export const faltaEntregar = (s: Pick<SujetoEntregaApi, "intentosUsados">) => s.intentosUsados === 0

export function textoIntentos(usados: number, permitidos: number): string {
  return `${usados} de ${permitidos} ${permitidos === 1 ? "intento" : "intentos"}`
}

export function textoRestantes(restantes: number): string {
  return restantes === 1 ? "Te queda 1 intento" : `Te quedan ${restantes} intentos`
}

const ETIQUETA_REGISTRO: Record<string, string> = {
  publicada: "Publicada",
  abierta: "Abierta",
  cerrada: "Cerrada",
  publicacion_retirada: "Publicación retirada",
  reabierta: "Reabierta",
  extendida: "Plazo extendido",
}
export const etiquetaRegistro = (tipo: string) => ETIQUETA_REGISTRO[tipo] ?? tipo

const ETIQUETA_CAMPO: Record<string, string> = {
  estado: "Estado",
  titulo: "Título",
  adjuntos: "Adjuntos",
  modalidad: "Modalidad",
  conjuntoId: "Conjunto de grupos",
  descripcion: "Descripción",
  instrucciones: "Instrucciones",
  intentosMaximos: "Intentos permitidos",
  fechaPublicacion: "Fecha de publicación",
  fechaVencimiento: "Fecha de vencimiento",
}
export const etiquetaCampo = (campo: string) => ETIQUETA_CAMPO[campo] ?? campo

/** Texto del motivo por el que el estudiante hoy no puede entregar (segunda persona, sin marcas de género). */
const MOTIVOS_SIN_ENTREGA: Record<MotivoSinEntregaApi, string> = {
  programada: "La actividad todavía no está abierta.",
  cerrada: "La actividad ya cerró: no se aceptan más entregas.",
  "curso-no-iniciado": "El curso aún no ha comenzado: todavía no puedes entregar.",
  "curso-solo-lectura": "Con el curso en este estado solo puedes consultar la actividad.",
  "intentos-agotados": "Ya usaste todos los intentos de esta actividad.",
  "sin-grupo": "No tienes grupo en esta actividad. Tu tutor debe asignarte uno antes de que puedas entregar.",
}
export const textoMotivoSinEntrega = (m: MotivoSinEntregaApi | null): string | null => (m ? (MOTIVOS_SIN_ENTREGA[m] ?? null) : null)

// ------------------------------------------------------------------ fechas (hora de Ecuador)
const ZONA = ZONA_HORARIA
const partesEc = new Intl.DateTimeFormat("en-CA", { timeZone: ZONA, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
const diaEc = new Intl.DateTimeFormat("en-CA", { timeZone: ZONA, year: "numeric", month: "2-digit", day: "2-digit" })

/** Ahora como «AAAA-MM-DDTHH:mm» en hora de Ecuador (valor de un campo datetime-local). */
export function ahoraLocalEcuador(ahora: Date = new Date()): string {
  const p = Object.fromEntries(partesEc.formatToParts(ahora).map((x) => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`
}

const REGEX_LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/

/** `AAAA-MM-DDTHH:mm` con fecha y hora reales. */
export function esFechaHoraLocal(valor: unknown): valor is string {
  if (typeof valor !== "string") return false
  const m = REGEX_LOCAL.exec(valor)
  if (!m) return false
  const [a, mes, d, h, min] = m.slice(1).map(Number)
  const f = new Date(Date.UTC(a, mes - 1, d, h, min))
  return f.getUTCFullYear() === a && f.getUTCMonth() === mes - 1 && f.getUTCDate() === d && f.getUTCHours() === h && f.getUTCMinutes() === min
}

/** «AAAA-MM-DDTHH:mm» → «DD/MM/AAAA HH:mm»; cadena vacía si no es válida. */
export function fechaLocalLegible(local: string): string {
  const m = REGEX_LOCAL.exec(local)
  return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}` : ""
}

/** Días de calendario (en Ecuador) desde `ahora` hasta el instante `iso`: 0 = hoy, negativo = ya pasó. */
export function diasHasta(iso: string, ahora: Date = new Date()): number {
  const a = diaEc.format(ahora).split("-").map(Number)
  const b = diaEc.format(new Date(iso)).split("-").map(Number)
  return Math.round((Date.UTC(b[0], b[1] - 1, b[2]) - Date.UTC(a[0], a[1] - 1, a[2])) / 86_400_000)
}

/** «Vence hoy», «Vence mañana», «Vence en 3 días», «Venció ayer»… según el día de Ecuador. */
export function textoVencimiento(iso: string, ahora: Date = new Date()): string {
  const d = diasHasta(iso, ahora)
  if (d === 0) return new Date(iso).getTime() > ahora.getTime() ? "Vence hoy" : "Venció hoy"
  if (d === 1) return "Vence mañana"
  if (d > 1) return `Vence en ${d} días`
  if (d === -1) return "Venció ayer"
  return `Venció hace ${-d} días`
}

/** DD/MM/AAAA de un instante, en hora de Ecuador. */
export const diaLegible = (iso: string) => fechaDiaLegible(diaEc.format(new Date(iso)))

// ------------------------------------------------------------------ límites (D-146) y formularios
export const MAX_TITULO = 200
export const MAX_DESCRIPCION = 2000
export const MAX_INSTRUCCIONES = 10_000
export const MAX_COMENTARIO = 2000
export const MAX_INTENTOS = 10
export const MAX_ADJUNTOS = 10
export const MAX_ARCHIVOS_INTENTO = 5
export const MOTIVO_MIN = 3
export const MOTIVO_MAX = 500

export const motivoValido = (motivo: unknown): motivo is string => typeof motivo === "string" && motivo.trim().length >= MOTIVO_MIN && motivo.trim().length <= MOTIVO_MAX

export interface DatosActividad {
  titulo: string
  descripcion: string | null
  instrucciones: string | null
  /** AAAA-MM-DDTHH:mm, hora de Ecuador, sin desfase. */
  fechaPublicacion: string
  fechaVencimiento: string
  intentosMaximos: number
  modalidad: ModalidadApi
  conjuntoId: string | null
  motivo?: string | null
}

/** Primer problema del formulario de una actividad, o `null`. Es la misma comprobación que repite la acción de servidor. */
export function validarDatosActividad(d: unknown, exigirMotivo: boolean): string | null {
  if (!d || typeof d !== "object") return "Los datos de la actividad no son válidos."
  const x = d as Record<string, unknown>
  if (typeof x.titulo !== "string" || x.titulo.trim().length === 0) return "Escribe el título."
  if (x.titulo.trim().length > MAX_TITULO) return `El título admite hasta ${MAX_TITULO} caracteres.`
  if (x.descripcion != null && (typeof x.descripcion !== "string" || x.descripcion.length > MAX_DESCRIPCION)) return `La descripción admite hasta ${MAX_DESCRIPCION} caracteres.`
  if (x.instrucciones != null && (typeof x.instrucciones !== "string" || x.instrucciones.length > MAX_INSTRUCCIONES)) return `Las instrucciones admiten hasta ${MAX_INSTRUCCIONES.toLocaleString(LOCALE)} caracteres.`
  if (!esFechaHoraLocal(x.fechaPublicacion) || !esFechaHoraLocal(x.fechaVencimiento)) return "Elige la fecha y la hora de publicación y de vencimiento."
  if (x.fechaVencimiento <= x.fechaPublicacion) return "El vencimiento debe ser posterior a la publicación."
  if (typeof x.intentosMaximos !== "number" || !Number.isInteger(x.intentosMaximos) || x.intentosMaximos < 1 || x.intentosMaximos > MAX_INTENTOS) return `Los intentos van de 1 a ${MAX_INTENTOS}.`
  if (x.modalidad !== "individual" && x.modalidad !== "grupal") return "Elige la modalidad."
  if (x.modalidad === "grupal" && !idValido(x.conjuntoId)) return "Elige el conjunto de grupos de la actividad grupal."
  if (x.modalidad === "individual" && x.conjuntoId != null) return "Una actividad individual no usa un conjunto de grupos."
  if (exigirMotivo && !motivoValido(x.motivo)) return "Escribe el motivo del cambio (de 3 a 500 caracteres)."
  if (!exigirMotivo && x.motivo != null && x.motivo !== "" && !motivoValido(x.motivo)) return "El motivo debe tener de 3 a 500 caracteres."
  return null
}

// ------------------------------------------------------------------ archivos (D-137)
export const EXTENSIONES_ENTREGA = [".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".jpg", ".jpeg", ".png"] as const
/** Valor del atributo `accept`: sin ZIP (D-137). */
export const ACCEPT_ENTREGA = EXTENSIONES_ENTREGA.join(",")
export const TEXTO_FORMATOS = "PDF, Word, Excel, PowerPoint, JPG o PNG"
export const MAX_BYTES_ARCHIVO = TAMANO_MAXIMO_MB * 1024 * 1024

export function extensionPermitida(nombre: string): boolean {
  const punto = nombre.lastIndexOf(".")
  return punto > 0 && (EXTENSIONES_ENTREGA as readonly string[]).includes(nombre.slice(punto).toLowerCase())
}

export function tamanoLegible(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toLocaleString(LOCALE, { maximumFractionDigits: 1 })} KB`
  return `${(bytes / 1024 / 1024).toLocaleString(LOCALE, { maximumFractionDigits: 1 })} MB`
}

/** Problema de un archivo suelto (adjuntos del tutor y archivos del intento). */
export function problemaDeArchivo(a: { name: string; size: number }): string | null {
  if (!extensionPermitida(a.name)) return `«${a.name}» no es un formato admitido. Usa ${TEXTO_FORMATOS}.`
  if (a.size === 0) return `«${a.name}» está vacío.`
  if (a.size > MAX_BYTES_ARCHIVO) return `«${a.name}» supera ${TAMANO_MAXIMO_MB} MB.`
  return null
}

export function validarArchivosEntrega(archivos: { name: string; size: number }[]): string | null {
  if (archivos.length === 0) return "Elige al menos un archivo."
  if (archivos.length > MAX_ARCHIVOS_INTENTO) return `Puedes enviar hasta ${MAX_ARCHIVOS_INTENTO} archivos por intento.`
  for (const a of archivos) {
    const p = problemaDeArchivo(a)
    if (p) return p
  }
  return null
}

// ------------------------------------------------------------------ enlaces de descarga
export const urlDescargaAdjunto = (actividadId: string, archivoId: string) => `/descargas/actividades/${encodeURIComponent(actividadId)}/adjuntos/${encodeURIComponent(archivoId)}`
export const urlDescargaIntento = (intentoId: string, archivoId: string) => `/descargas/intentos/${encodeURIComponent(intentoId)}/${encodeURIComponent(archivoId)}`
export const urlDescargaRetroalimentacion = (calificacionId: string, archivoId: string) => `/descargas/calificaciones/${encodeURIComponent(calificacionId)}/${encodeURIComponent(archivoId)}`

// ------------------------------------------------------------------ notas (D-163)
export const NOTA_MINIMA = 70
export const MAX_RETROALIMENTACION = 5000
export const MAX_ARCHIVOS_RETROALIMENTACION = 5

/** 0 a 100 con hasta 2 decimales. */
export function notaValida(n: unknown): n is number {
  if (typeof n !== "number" || !Number.isFinite(n) || n < 0 || n > 100) return false
  return Math.abs(Math.round(n * 100) - n * 100) < 1e-6
}

/** Lee lo que se escribe en el campo de la nota: admite coma o punto decimal. `null` si no es una nota válida. */
export function leerNota(texto: string): number | null {
  const limpio = texto.trim().replace(",", ".")
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(limpio)) return null
  const n = Number(limpio)
  return notaValida(n) ? n : null
}

/** «85,5» en formato de Ecuador, sin ceros de relleno. */
export const notaLegible = (n: number) => n.toLocaleString(LOCALE, { maximumFractionDigits: 2 })

/** Escala de 0 a 100 y nota mínima de 70 (D-014, D-015). */
export const aprueba = (n: number) => n >= NOTA_MINIMA

// ------------------------------------------------------------------ mensajes de error
const MENSAJES_ERROR: Record<string, string> = {
  // 409 del cierre de calificaciones (§12.5)
  "asignatura-cerrada": "Las calificaciones de esta asignatura están cerradas: no se pueden cambiar calificaciones, ponderaciones ni plazos. La administración puede reabrirlas.",
  // 400
  "fecha-invalida": "La fecha y la hora no son válidas. Elígelas con el selector.",
  "fechas-incoherentes": "El vencimiento debe ser posterior a la publicación.",
  "titulo-vacio": "Escribe el título.",
  "conjunto-requerido": "Elige el conjunto de grupos de la actividad grupal.",
  "conjunto-no-admitido": "Una actividad individual no usa un conjunto de grupos.",
  "conjunto-invalido": "El conjunto elegido ya no existe o no es de esta asignatura. Actualiza la página.",
  "motivo-obligatorio": "Escribe el motivo del cambio (de 3 a 500 caracteres).",
  "vencimiento-pasado": "El vencimiento ya pasó: elige una fecha de vencimiento futura.",
  "archivos-requeridos": "Elige al menos un archivo.",
  "demasiados-archivos": `Puedes enviar hasta ${MAX_ARCHIVOS_INTENTO} archivos por intento.`,
  "archivo-vacio": "Uno de los archivos está vacío.",
  "formato-no-permitido": `El formato del archivo no está admitido. Usa ${TEXTO_FORMATOS}.`,
  "tipo-incoherente": "El contenido del archivo no corresponde a su extensión.",
  "firma-incoherente": "El contenido del archivo no corresponde a su formato.",
  "archivo-malicioso": "El análisis de seguridad rechazó uno de los archivos.",
  // 413
  "archivo-grande": `Uno de los archivos supera ${TAMANO_MAXIMO_MB} MB.`,
  // 404
  "no-encontrado": "El elemento ya no existe o no está a tu alcance. Actualiza la página.",
  // 409
  "actividades-solo-lectura": "Con el curso en este estado las actividades son de solo lectura. Actualiza la página.",
  "conjunto-archivado": "El conjunto de grupos está archivado: elige otro o restáuralo desde Grupos.",
  "fechas-no-editables": "Las fechas ya no se pueden cambiar porque la actividad es visible. Actualiza la página.",
  "modalidad-no-editable": "La modalidad y el conjunto de grupos ya no se pueden cambiar porque la actividad tiene entregas.",
  "intentos-no-reducibles": "Los intentos permitidos ya no se pueden bajar porque la actividad tiene entregas.",
  "ya-publicada": "La actividad ya estaba publicada. Actualiza la página.",
  "no-publicada": "La actividad no estaba publicada. Actualiza la página.",
  "ya-visible": "La publicación ya no se puede retirar porque la actividad ya es visible (o lo será en menos de un minuto).",
  "solo-borrador": "Solo se puede borrar un borrador.",
  "actividad-con-historial": "La actividad estuvo publicada y no se puede borrar: se conserva el historial.",
  "demasiados-adjuntos": `La actividad admite hasta ${MAX_ADJUNTOS} adjuntos. Quita alguno antes de agregar otro.`,
  "actividad-cerrada": "La actividad ya cerró: no se aceptan más entregas.",
  "entregas-solo-lectura": "Con el curso en este estado las entregas son de solo lectura.",
  "curso-no-iniciado": "El curso aún no ha comenzado: todavía no se puede entregar.",
  "sin-grupo": "No tienes grupo en esta actividad. Tu tutor debe asignarte uno antes de que puedas entregar.",
  "intentos-cambiaron": "Los intentos de esta actividad cambiaron mientras tanto (por ejemplo, otro integrante acaba de entregar). Revisa «Tus intentos» antes de volver a enviar.",
  "intentos-agotados": "Ya se usaron todos los intentos de esta actividad.",
  "matricula-no-vigente": "La matrícula ya no está vigente. Actualiza la página.",
  "asignatura-con-actividades": "La asignatura tiene actividades y no se puede quitar del curso.",
  // Calificación (fase B)
  "nota-invalida": "La nota va de 0 a 100, con hasta 2 decimales.",
  "penalizacion-invalida": "La penalización va de 0 a 100 puntos, con hasta 2 decimales.",
  "intento-invalido": "El intento elegido no es de esta entrega. Actualiza la página.",
  "sin-intentos": "Esta entrega no tiene intentos: registra «Sin entrega» en su lugar.",
  "sin-calificacion": "Primero califica la entrega.",
  "ajuste-solo-grupal": "Los ajustes individuales son para actividades grupales.",
  "calificaciones-solo-lectura": "Con el curso en este estado las calificaciones son de solo consulta. Actualiza la página.",
  "calificaciones-ya-publicadas": "Las calificaciones de esta actividad ya están publicadas. Actualiza la página.",
  "sin-calificaciones": "Todavía no hay calificaciones que publicar.",
  "actividad-no-publicada": "La actividad no está publicada.",
  "actividad-abierta": "«Sin entrega» se registra cuando la actividad ya venció.",
  "ya-entrego": "Ya entregó: califica su entrega en lugar de registrar «Sin entrega».",
  "ya-calificada": "Esa entrega ya tiene calificación. Actualiza la página.",
  "grupo-vacio": "El grupo no tiene integrantes.",
  "sujeto-invalido": "Indica a quién registrar. Actualiza la página.",
  "plazos-abiertos": "Hay solicitudes de plazo pendientes o plazos individuales todavía abiertos: resuélvelos o espera a que venzan antes de publicar las calificaciones.",
  // Del propio sitio
  "origen-no-permitido": "La petición no viene de esta aplicación. Recarga la página e inténtalo de nuevo.",
  "no-autorizado": "Tu sesión no tiene permiso para esta operación.",
  "metodo-no-permitido": "La petición no es válida. Recarga la página e inténtalo de nuevo.",
  "longitud-invalida": "La petición no es válida. Recarga la página e inténtalo de nuevo.",
  "tiempo-agotado": "La subida tardó demasiado y se cortó. Es posible que el envío sí se haya recibido: revisa «Tus intentos» antes de volver a intentarlo.",
  "no-disponible": "El servicio no responde en este momento. Inténtalo de nuevo.",
}

/** Códigos de error que la interfaz traduce (los usan las pruebas). */
export const CODIGOS_CONOCIDOS = Object.keys(MENSAJES_ERROR)

export function mensajeErrorActividad(codigo: string, mensajeBackend: string): string {
  return MENSAJES_ERROR[codigo] ?? mensajeBackend
}

/** Las entregas las lee el estudiante: se habla en segunda persona. */
export const mensajeErrorEntrega = mensajeErrorActividad

// ------------------------------------------------------------------ respuesta de las subidas (route handlers)
export type ResultadoSubida<T> = { ok: true; datos: T } | { ok: false; estado: number; /** Código de error del backend, si lo hay. */ error: string; mensaje: string }

/** Convierte la respuesta JSON de una subida en un resultado con el mensaje ya traducido. */
export function interpretarRespuestaSubida<T>(estado: number, cuerpo: unknown): ResultadoSubida<T> {
  if (estado >= 200 && estado < 300 && cuerpo && typeof cuerpo === "object") return { ok: true, datos: cuerpo as T }
  const c = (cuerpo && typeof cuerpo === "object" ? cuerpo : {}) as Record<string, unknown>
  const mensajeValidacion = Array.isArray(c.message) ? String(c.message[0]) : typeof c.message === "string" ? c.message : null
  // Multer rechaza más de cinco archivos con un mensaje propio en inglés.
  const deMulter = estado === 400 && typeof c.mensaje !== "string" && /too many files|unexpected field/i.test(mensajeValidacion ?? "")
  // Multer también rechaza por tamaño con un texto propio («File too large»).
  const grande = estado === 413 && typeof c.mensaje !== "string"
  const codigo = deMulter ? "demasiados-archivos" : grande ? "archivo-grande" : typeof c.error === "string" ? c.error : ""
  const mensaje = typeof c.mensaje === "string" ? c.mensaje : mensajeValidacion
  return { ok: false, estado, error: codigo, mensaje: mensajeErrorEntrega(codigo, mensaje ?? "No se pudo completar la operación. Inténtalo de nuevo.") }
}

// ------------------------------------------------------------------ próximas entregas (estudiante)
export interface ProximaEntrega {
  actividad: ResumenEstudianteApi
  asignatura: string
  curso: string
}

/** Actividades abiertas de todos los cursos del estudiante, por vencimiento (la que vence antes, primero). */
export function proximasEntregas(cursos: MisActividadesApi["cursos"], limite = 5): ProximaEntrega[] {
  return cursos
    .flatMap((c) => c.asignaturas.flatMap((a) => a.actividades.filter((x) => x.disponibilidad === "abierta").map((x) => ({ actividad: x, asignatura: a.nombre, curso: c.nombre }))))
    .sort((a, b) => a.actividad.fechaVencimiento.iso.localeCompare(b.actividad.fechaVencimiento.iso))
    .slice(0, limite)
}

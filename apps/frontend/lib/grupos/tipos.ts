/** Tipos, adaptadores y mensajes de los grupos de estudiantes (§9.4, D-102…D-126). Sin dependencias de servidor. */
import { fechaDiaLegible } from "@/lib/admisiones/tipos"
import { fechaInstante, type EstadoCursoApi } from "@/lib/cursos/tipos"

export { fechaDiaLegible, fechaInstante }

export type ModoConjuntoApi = "manual" | "inscripcion"
export type OrigenPertenenciaApi = "inscripcion" | "tutor" | "reparto"
export type CausaFinApi = "movido" | "retiro_matricula" | "quitado"

export interface CursoGruposApi {
  id: string
  nombre: string
  estado: EstadoCursoApi
  estadoEtiqueta: string
}

export interface IntegranteApi {
  pertenenciaId: string
  matriculaId: string
  nombres: string
  apellidos: string
  correo: string
  /** ISO UTC. */
  desde: string
  origen: OrigenPertenenciaApi
  motivo: string | null
}

export interface GrupoApi {
  id: string
  nombre: string
  orden: number
  capacidadMaxima: number
  capacidadMinima: number | null
  totalIntegrantes: number
  plazasLibres: number
  porDebajoDelMinimo: boolean
  integrantes: IntegranteApi[]
  /** D-127: archivado = no admite integrantes; conserva su historial. */
  archivado: boolean
  /** ISO UTC; `null` si no está archivado. */
  archivadoEn: string | null
}

export interface SinGrupoApi {
  matriculaId: string
  nombres: string
  apellidos: string
  correo: string
}

export interface HistorialApi {
  id: string
  grupoId: string
  grupo: string
  matriculaId: string
  nombres: string
  apellidos: string
  correo: string
  /** ISO UTC. */
  desde: string
  hasta: string
  origen: OrigenPertenenciaApi
  causaFin: CausaFinApi
  motivoInicio: string | null
  motivoFin: string | null
  registradoPor: string
  finalizadoPor: string | null
}

export interface ConjuntoApi {
  id: string
  asignaturaId: string
  nombre: string
  descripcion: string | null
  modo: ModoConjuntoApi
  inscripcionAbierta: boolean
  /** AAAA-MM-DD. */
  fechaLimiteInscripcion: string | null
  inscripcionVencida: boolean
  /** D-127: un conjunto archivado deja de admitir integrantes en todos sus grupos. */
  archivado: boolean
  archivadoEn: string | null
  grupos: GrupoApi[]
  sinGrupo: SinGrupoApi[]
  historial: HistorialApi[]
}

// ------------------------------------------------------------------ tutor
export interface IndiceTutorApi {
  cursos: (CursoGruposApi & { soloLectura: boolean; asignaturas: { id: string; nombre: string; totalConjuntos: number }[] })[]
}

export interface GruposDeAsignaturaApi {
  asignatura: { id: string; nombre: string }
  curso: CursoGruposApi
  soloLectura: boolean
  conjuntos: ConjuntoApi[]
}

export interface RepartoApi {
  asignados: { matriculaId: string; nombres: string; apellidos: string; correo: string; grupoId: string; grupo: string }[]
  noUbicados: { matriculaId: string; nombres: string; apellidos: string; correo: string }[]
  conjunto: ConjuntoApi
}

// ------------------------------------------------------------------ estudiante
export interface PersonaPublicaApi {
  nombres: string
  apellidos: string
  correo: string
}

export interface ConjuntoEstudianteApi {
  id: string
  nombre: string
  descripcion: string | null
  modo: ModoConjuntoApi
  inscripcionAbierta: boolean
  fechaLimiteInscripcion: string | null
  inscripcionVencida: boolean
  puedeUnirse: boolean
  miGrupo: {
    id: string
    nombre: string
    capacidadMaxima: number
    capacidadMinima: number | null
    totalIntegrantes: number
    companeros: PersonaPublicaApi[]
  } | null
  gruposDisponibles: { id: string; nombre: string; plazasLibres: number }[]
}

export interface MisGruposApi {
  cursos: (CursoGruposApi & { soloLectura: boolean; asignaturas: { id: string; nombre: string; conjuntos: ConjuntoEstudianteApi[] }[] })[]
}

// ------------------------------------------------------------------ administrador y coordinador
export interface GruposDeCursoApi {
  curso: CursoGruposApi
  asignaturas: { id: string; nombre: string; conjuntos: ConjuntoApi[] }[]
}

// ------------------------------------------------------------------ adaptadores (tolerantes a listas ausentes)
const lista = <T>(valor: T[] | null | undefined): T[] => (Array.isArray(valor) ? valor : [])

export function aConjunto(c: ConjuntoApi): ConjuntoApi {
  return { ...c, archivado: Boolean(c.archivado), grupos: lista(c.grupos).map((g) => ({ ...g, archivado: Boolean(g.archivado), integrantes: lista(g.integrantes) })), sinGrupo: lista(c.sinGrupo), historial: lista(c.historial) }
}

export function aGruposDeAsignatura(r: GruposDeAsignaturaApi): GruposDeAsignaturaApi {
  return { ...r, conjuntos: lista(r.conjuntos).map(aConjunto) }
}

export function aGruposDeCurso(r: GruposDeCursoApi): GruposDeCursoApi {
  return { ...r, asignaturas: lista(r.asignaturas).map((a) => ({ ...a, conjuntos: lista(a.conjuntos).map(aConjunto) })) }
}

export function aReparto(r: RepartoApi): RepartoApi {
  return { asignados: lista(r.asignados), noUbicados: lista(r.noUbicados), conjunto: aConjunto(r.conjunto) }
}

export function aMisGrupos(r: MisGruposApi): MisGruposApi {
  return {
    cursos: lista(r.cursos).map((c) => ({
      ...c,
      asignaturas: lista(c.asignaturas).map((a) => ({
        ...a,
        conjuntos: lista(a.conjuntos).map((j) => ({
          ...j,
          gruposDisponibles: lista(j.gruposDisponibles),
          miGrupo: j.miGrupo ? { ...j.miGrupo, companeros: lista(j.miGrupo.companeros) } : null,
        })),
      })),
    })),
  }
}

// ------------------------------------------------------------------ utilidades
export const nombrePersona = (p: { nombres: string; apellidos: string }) => `${p.nombres} ${p.apellidos}`.trim()

export const etiquetaModo: Record<ModoConjuntoApi, string> = { manual: "Manual", inscripcion: "Por inscripción" }
export const etiquetaOrigen: Record<OrigenPertenenciaApi, string> = { inscripcion: "Se unió por inscripción", tutor: "Asignado por el tutor", reparto: "Repartido al azar" }
export const etiquetaCausaFin: Record<CausaFinApi, string> = { movido: "Movido a otro grupo", retiro_matricula: "Retiro de la matrícula", quitado: "Quitado del grupo" }

export const MOTIVO_MIN = 3
export const MOTIVO_MAX = 500
export const MAX_GRUPOS = 50
export const MAX_CAPACIDAD = 1000

/** «Hasta el DD/MM/AAAA» o texto de estado de la inscripción de un conjunto. */
export function estadoInscripcion(c: Pick<ConjuntoApi, "modo" | "inscripcionAbierta" | "fechaLimiteInscripcion" | "inscripcionVencida">): string {
  if (c.modo === "manual") return "Sin inscripción: el tutor asigna a los estudiantes"
  const limite = c.fechaLimiteInscripcion ? ` · fecha límite ${fechaDiaLegible(c.fechaLimiteInscripcion)}` : ""
  if (!c.inscripcionAbierta) return "Inscripción cerrada" + limite
  return (c.inscripcionVencida ? "Inscripción abierta, pero vencida" : "Inscripción abierta") + limite
}

/** «3 de 10», con la capacidad mínima si existe. */
export function textoCapacidad(g: Pick<GrupoApi, "totalIntegrantes" | "capacidadMaxima" | "capacidadMinima">): string {
  return `${g.totalIntegrantes} de ${g.capacidadMaxima}` + (g.capacidadMinima !== null ? ` · mínimo ${g.capacidadMinima}` : "")
}

export function textoPlazas(n: number): string {
  return n === 1 ? "1 plaza libre" : `${n} plazas libres`
}

/** Resumen del reparto para anunciar en una región aria-live. */
export function resumenReparto(r: Pick<RepartoApi, "asignados" | "noUbicados">): string {
  const a = r.asignados.length
  const n = r.noUbicados.length
  const partes = [a === 0 ? "No se asignó a nadie." : a === 1 ? "Se asignó a 1 estudiante." : `Se asignó a ${a} estudiantes.`]
  if (n > 0) partes.push(n === 1 ? "1 estudiante quedó sin grupo por falta de plazas." : `${n} estudiantes quedaron sin grupo por falta de plazas.`)
  return partes.join(" ")
}

const MENSAJES_ERROR: Record<string, string> = {
  "grupos-solo-lectura": "Con el curso en este estado los grupos son de solo lectura. Actualiza la página.",
  "grupo-lleno": "El grupo ya no tiene plazas libres. Actualiza la página.",
  "ya-en-grupo": "El estudiante ya está en un grupo de este conjunto.",
  "matricula-no-vigente": "La matrícula del estudiante ya no está vigente. Actualiza la página.",
  "mismo-grupo": "El estudiante ya está en ese grupo. Elige otro.",
  "pertenencia-cambiada": "Otra persona cambió a este estudiante de grupo mientras lo editabas. Actualiza la página.",
  "inscripcion-cerrada": "La inscripción de este conjunto está cerrada.",
  "inscripcion-vencida": "La fecha límite de la inscripción ya pasó.",
  "inscripcion-ya-abierta": "La inscripción ya estaba abierta. Actualiza la página.",
  "inscripcion-ya-cerrada": "La inscripción ya estaba cerrada. Actualiza la página.",
  "conjunto-manual": "Este conjunto es manual: no tiene inscripción ni fecha límite.",
  "nombre-duplicado": "Ya existe un elemento con ese nombre (sin distinguir mayúsculas). Usa otro nombre.",
  "capacidad-menor-que-integrantes": "La capacidad máxima no puede ser menor que los integrantes que el grupo tiene ahora. Mueve a alguien primero.",
  "grupo-con-historial": "El grupo tiene o tuvo integrantes y no se puede borrar: el historial se conserva.",
  "conjunto-con-historial": "El conjunto tiene o tuvo integrantes y no se puede borrar: el historial se conserva.",
  "ultimo-grupo": "Un conjunto conserva siempre al menos un grupo. Para quitarlo, borra el conjunto entero.",
  "asignatura-con-grupos": "La asignatura tiene conjuntos de grupos y no se puede quitar. Borra primero los conjuntos (solo si nunca tuvieron integrantes).",
  "motivo-obligatorio": "Escribe el motivo (de 3 a 500 caracteres).",
  "capacidad-invalida": "La capacidad no es válida: la máxima es de 1 a 1000 y la mínima va de 1 a la máxima.",
  "grupos-requeridos": "Indica cuántos grupos tendrá el conjunto, con su capacidad.",
  "grupo-invalido": "El grupo elegido ya no existe o es de otro conjunto. Actualiza la página.",
  "fecha-limite-pasada": "La fecha límite no puede ser anterior a hoy.",
  "fecha-limite-solo-inscripcion": "Solo los conjuntos por inscripción tienen fecha límite.",
  "fecha-invalida": "La fecha no es válida. Usa el formato DD/MM/AAAA.",
  "nombre-vacio": "Escribe el nombre.",
  "no-encontrado": "El elemento ya no existe o no está a tu alcance. Actualiza la página.",
  "grupo-con-integrantes": "El grupo tiene integrantes vigentes. Muévelos o quítalos antes de archivarlo.",
  "conjunto-con-integrantes": "El conjunto tiene integrantes vigentes. Muévelos o quítalos antes de archivarlo.",
  "ultimo-grupo-activo": "Un conjunto conserva siempre al menos un grupo sin archivar. Para dejar de usarlo, archiva el conjunto entero.",
  "grupo-ya-archivado": "El grupo ya estaba archivado. Actualiza la página.",
  "grupo-no-archivado": "El grupo no estaba archivado. Actualiza la página.",
  "conjunto-ya-archivado": "El conjunto ya estaba archivado. Actualiza la página.",
  "conjunto-no-archivado": "El conjunto no estaba archivado. Actualiza la página.",
  "grupo-archivado": "El grupo está archivado y no admite integrantes. Restáuralo primero.",
  "conjunto-archivado": "El conjunto está archivado y no admite integrantes. Restáuralo primero.",
}

export function mensajeErrorGrupo(codigo: string, mensajeBackend: string): string {
  return MENSAJES_ERROR[codigo] ?? mensajeBackend
}

/** Un motivo vale con 3 a 500 caracteres (sin contar espacios de los bordes). */
export const motivoValido = (motivo: unknown): motivo is string => typeof motivo === "string" && motivo.trim().length >= MOTIVO_MIN && motivo.trim().length <= MOTIVO_MAX

/** Fecha con la que arranca el formulario de edición: la guardada, aunque haya vencido (si no, editar el nombre reabriría sin límite). */
export const fechaInicialEdicion = (c: Pick<ConjuntoApi, "fechaLimiteInscripcion">) => c.fechaLimiteInscripcion ?? ""
/** Al abrir la inscripción una fecha vencida no sirve: el campo arranca vacío. */
export const fechaInicialAbrir = (c: Pick<ConjuntoApi, "fechaLimiteInscripcion" | "inscripcionVencida">) => (c.inscripcionVencida ? "" : (c.fechaLimiteInscripcion ?? ""))
/** `min` del selector de fecha: ninguno si el valor es el original (puede ser una fecha pasada ya guardada). */
export const minimoFecha = (valor: string, original: string | undefined, hoy: string): string | undefined => (original && valor === original ? undefined : hoy)

const MENSAJES_UNIRSE: Record<string, string> = {
  "grupos-solo-lectura": "Con el curso en este estado no puedes unirte a grupos ahora.",
  "grupo-lleno": "Ese grupo se llenó mientras decidías. Elige otro con plazas.",
  "ya-en-grupo": "Ya estás en un grupo de este conjunto; solo tu tutor puede cambiarte.",
  "matricula-no-vigente": "Tu matrícula ya no está vigente, así que no puedes unirte a grupos.",
  "inscripcion-cerrada": "La inscripción de este conjunto ya está cerrada.",
  "inscripcion-vencida": "La fecha límite de la inscripción ya pasó.",
  "conjunto-manual": "En este conjunto no te unes tú: tu tutor te asignará un grupo.",
  "grupo-invalido": "Ese grupo ya no está disponible. Actualiza la página.",
  "no-encontrado": "Ese grupo ya no está disponible. Actualiza la página.",
}

/** Mensajes del estudiante, en segunda persona; el resto de códigos usa el texto del backend. */
export function mensajeErrorUnirse(codigo: string, mensajeBackend: string): string {
  return MENSAJES_UNIRSE[codigo] ?? mensajeBackend
}

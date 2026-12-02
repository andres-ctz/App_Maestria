import { enviarApi, llamarApi, type ResultadoApi } from "@/lib/api/servidor"
import {
  aActividadEstudiante,
  aActividadesDeAsignatura,
  aActividadesDeCurso,
  aActividadTutor,
  aDetalleEntrega,
  aEntregasDeActividad,
  aEntregasPorRevisar,
  aIndiceActividades,
  aMisActividades,
  type ActividadEstudianteApi,
  type ActividadesDeAsignaturaApi,
  type ActividadesDeCursoApi,
  type AccionActividad,
  type ActividadTutorApi,
  type DatosActividad,
  type DatosCalificacion,
  type DetalleEntregaApi,
  type EntregasPorRevisarApi,
  type EntregasDeActividadApi,
  type IndiceActividadesApi,
  type MisActividadesApi,
} from "@/lib/actividades/tipos"

export * from "@/lib/actividades/tipos"

/** Llamadas de actividades y entregas (§10). Solo servidor: llevan la sesión del usuario. */

const id = encodeURIComponent
type Actividad = { actividad: ActividadTutorApi }

async function conAdaptador<T, U>(r: Promise<ResultadoApi<T>>, adaptar: (d: T) => U): Promise<ResultadoApi<U>> {
  const x = await r
  return x.ok ? { ok: true, datos: adaptar(x.datos) } : x
}
const adaptarActividad = ({ actividad }: Actividad): Actividad => ({ actividad: aActividadTutor(actividad) })

// ------------------------------------------------------------------ tutor
export const indiceActividadesDeTutor = () => conAdaptador(llamarApi<IndiceActividadesApi>("/tutor/actividades"), aIndiceActividades)
export const actividadesDeAsignatura = (asignaturaId: string) => conAdaptador(llamarApi<ActividadesDeAsignaturaApi>(`/tutor/asignaturas/${id(asignaturaId)}/actividades`), aActividadesDeAsignatura)
export const verActividadDeTutor = (actividadId: string) => conAdaptador(llamarApi<Actividad>(`/tutor/actividades/${id(actividadId)}`), adaptarActividad)

export const crearActividad = (asignaturaId: string, datos: DatosActividad) => conAdaptador(enviarApi<Actividad>(`/tutor/asignaturas/${id(asignaturaId)}/actividades`, "POST", datos), adaptarActividad)
/** Edita REEMPLAZANDO (D-125): se envían siempre todos los campos. */
export const editarActividad = (actividadId: string, datos: DatosActividad) => conAdaptador(enviarApi<Actividad>(`/tutor/actividades/${id(actividadId)}`, "PUT", datos), adaptarActividad)

/** Rutas cerradas de los cambios de estado: ninguna parte de la URL viene del usuario. */
const RUTA_ESTADO = { publicar: "publicar", retirar: "retirar-publicacion", borrar: "borrar" } as const
export const cambiarEstadoActividad = (actividadId: string, accion: AccionActividad, motivo?: string) =>
  enviarApi<unknown>(`/tutor/actividades/${id(actividadId)}/${RUTA_ESTADO[accion]}`, "POST", accion === "retirar" ? { motivo } : {})

export const quitarAdjunto = (actividadId: string, archivoId: string, motivo?: string) =>
  enviarApi<Actividad>(`/tutor/actividades/${id(actividadId)}/adjuntos/${id(archivoId)}/quitar`, "POST", motivo ? { motivo } : {})

// ------------------------------------------------------------------ entregas (tutor, administrador y coordinador)
/** El tutor usa su prefijo; el administrador y el coordinador, el de consulta. */
export const entregasDeActividad = (actividadId: string, tutor: boolean) =>
  conAdaptador(llamarApi<EntregasDeActividadApi>(`${tutor ? "/tutor" : ""}/actividades/${id(actividadId)}/entregas`), aEntregasDeActividad)
export const verEntrega = (entregaId: string, tutor: boolean) => conAdaptador(llamarApi<DetalleEntregaApi>(`${tutor ? "/tutor" : ""}/entregas/${id(entregaId)}`), aDetalleEntrega)

// ------------------------------------------------------------------ calificación (tutor, fase B)
export const entregasPorRevisar = () => conAdaptador(llamarApi<EntregasPorRevisarApi>("/tutor/entregas-por-revisar"), aEntregasPorRevisar)
export const calificarEntrega = (entregaId: string, datos: DatosCalificacion) => enviarApi<unknown>(`/tutor/entregas/${id(entregaId)}/calificacion`, "PUT", datos)
export const penalizarEntrega = (entregaId: string, puntos: number, motivo: string) => enviarApi<unknown>(`/tutor/entregas/${id(entregaId)}/penalizacion`, "POST", { puntos, motivo })
export const ajustarIntegrante = (entregaId: string, matriculaId: string, nota: number | null, justificacion: string) =>
  enviarApi<unknown>(`/tutor/entregas/${id(entregaId)}/ajustes/${id(matriculaId)}`, "POST", { nota, justificacion })
export const quitarArchivoRetroalimentacion = (entregaId: string, archivoId: string, motivo?: string) =>
  enviarApi<unknown>(`/tutor/entregas/${id(entregaId)}/retroalimentacion/archivos/${id(archivoId)}/quitar`, "POST", motivo ? { motivo } : {})
/** «Sin entrega» (D-162): a todos los que faltan o a un sujeto (estudiante en la individual, grupo en la grupal). */
export const registrarSinEntrega = (actividadId: string, sujeto: { todos: true } | { matriculaId: string } | { grupoId: string }) =>
  enviarApi<unknown>(`/tutor/actividades/${id(actividadId)}/sin-entrega`, "POST", sujeto)
export const publicarCalificaciones = (actividadId: string) => enviarApi<unknown>(`/tutor/actividades/${id(actividadId)}/publicar-calificaciones`, "POST", {})

// ------------------------------------------------------------------ administrador y coordinador (solo consulta)
export const actividadesDeCurso = (cursoId: string) => conAdaptador(llamarApi<ActividadesDeCursoApi>(`/cursos/${id(cursoId)}/actividades`), aActividadesDeCurso)
export const verActividadDeGestion = (actividadId: string) => conAdaptador(llamarApi<Actividad>(`/actividades/${id(actividadId)}`), adaptarActividad)

// ------------------------------------------------------------------ estudiante
export const listarMisActividades = () => conAdaptador(llamarApi<MisActividadesApi>("/mi-curso/actividades"), aMisActividades)
export const verMiActividad = (actividadId: string) => conAdaptador(llamarApi<{ actividad: ActividadEstudianteApi }>(`/mi-curso/actividades/${id(actividadId)}`), ({ actividad }) => ({ actividad: aActividadEstudiante(actividad) }))

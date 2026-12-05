import { enviarApi, llamarApi, type ResultadoApi } from "@/lib/api/servidor"
import {
  aAdjuntosRespuesta,
  aBanco,
  aCalificacionEvaluacionDetalle,
  aCalificacionesDeEvaluacion,
  aEstadisticasEvaluacion,
  aEvaluacionEstudiante,
  aEvaluacionTutor,
  aEvaluacionesDeAsignatura,
  aEvaluacionesDeCurso,
  aIndiceEvaluaciones,
  aIntentoDetalleTutor,
  aIntentosDeEvaluacion,
  aMisEvaluaciones,
  aPorRevisar,
  aPregunta,
  aResultadoNoRendida,
  aVistaIntento,
  type AccionEvaluacion,
  type AdjuntosRespuestaApi,
  type BancoApi,
  type CalificacionEvaluacionDetalleApi,
  type CalificacionesDeEvaluacionApi,
  type DatosCalificacionEvaluacion,
  type DatosEvaluacion,
  type DatosPuntuacion,
  type EvaluacionEstudianteApi,
  type EvaluacionTutorApi,
  type EvaluacionesDeAsignaturaApi,
  type EvaluacionesDeCursoApi,
  type ElementoEvaluacion,
  type EstadisticasEvaluacionApi,
  type IndiceEvaluacionesApi,
  type IntentoDetalleTutorApi,
  type IntentosDeEvaluacionApi,
  type MisEvaluacionesApi,
  type PorRevisarApi,
  type PreguntaApi,
  type ResultadoEnvioApi,
  type ResultadoNoRendidaApi,
  type TemaApi,
  type VistaIntentoApi,
  cuerpoPregunta,
  type DatosPregunta,
} from "@/lib/evaluaciones/tipos"

export * from "@/lib/evaluaciones/tipos"

/** Llamadas de evaluaciones (§11, fases A y B). Solo servidor: llevan la sesión del usuario. */

const id = encodeURIComponent
type Evaluacion = { evaluacion: EvaluacionTutorApi }

async function conAdaptador<T, U>(r: Promise<ResultadoApi<T>>, adaptar: (d: T) => U): Promise<ResultadoApi<U>> {
  const x = await r
  return x.ok ? { ok: true, datos: adaptar(x.datos) } : x
}
const adaptarEvaluacion = ({ evaluacion }: Evaluacion): Evaluacion => ({ evaluacion: aEvaluacionTutor(evaluacion) })

// ------------------------------------------------------------------ tutor: evaluaciones
export const indiceEvaluacionesDeTutor = () => conAdaptador(llamarApi<IndiceEvaluacionesApi>("/tutor/evaluaciones"), aIndiceEvaluaciones)
export const evaluacionesDeAsignatura = (asignaturaId: string) => conAdaptador(llamarApi<EvaluacionesDeAsignaturaApi>(`/tutor/asignaturas/${id(asignaturaId)}/evaluaciones`), aEvaluacionesDeAsignatura)
export const verEvaluacionDeTutor = (evaluacionId: string) => conAdaptador(llamarApi<Evaluacion>(`/tutor/evaluaciones/${id(evaluacionId)}`), adaptarEvaluacion)
export const crearEvaluacion = (asignaturaId: string, datos: DatosEvaluacion) => conAdaptador(enviarApi<Evaluacion>(`/tutor/asignaturas/${id(asignaturaId)}/evaluaciones`, "POST", datos), adaptarEvaluacion)
/** Edita REEMPLAZANDO: se envían siempre todos los campos. */
export const editarEvaluacion = (evaluacionId: string, datos: DatosEvaluacion) => conAdaptador(enviarApi<Evaluacion>(`/tutor/evaluaciones/${id(evaluacionId)}`, "PUT", datos), adaptarEvaluacion)
export const definirPreguntasDeEvaluacion = (evaluacionId: string, elementos: ElementoEvaluacion[], motivo?: string) =>
  enviarApi<Evaluacion>(`/tutor/evaluaciones/${id(evaluacionId)}/preguntas`, "PUT", { elementos, ...(motivo ? { motivo } : {}) })
export const actualizarVersionDePregunta = (evaluacionId: string, preguntaEvaluacionId: string, motivo?: string) =>
  enviarApi<Evaluacion>(`/tutor/evaluaciones/${id(evaluacionId)}/preguntas/${id(preguntaEvaluacionId)}/actualizar-version`, "POST", motivo ? { motivo } : {})

/** D-250…D-252: invalidar es irreversible; el motivo es obligatorio (3 a 2000 caracteres). */
export const invalidarEvaluacion = (evaluacionId: string, motivo: string) => enviarApi<Evaluacion>(`/tutor/evaluaciones/${id(evaluacionId)}/invalidar`, "POST", { motivo })

/** Rutas cerradas de los cambios de estado: ninguna parte de la URL viene del usuario. */
const RUTA_ESTADO = { publicar: "publicar", retirar: "retirar-publicacion", borrar: "borrar" } as const
export const cambiarEstadoEvaluacion = (evaluacionId: string, accion: AccionEvaluacion, motivo?: string) =>
  enviarApi<unknown>(`/tutor/evaluaciones/${id(evaluacionId)}/${RUTA_ESTADO[accion]}`, "POST", accion === "retirar" ? { motivo } : {})

// ------------------------------------------------------------------ intentos (tutor, administrador y coordinador)
/** El tutor usa su prefijo; el administrador y el coordinador, el de consulta. */
export const intentosDeEvaluacion = (evaluacionId: string, tutor: boolean) =>
  conAdaptador(llamarApi<IntentosDeEvaluacionApi>(`${tutor ? "/tutor" : ""}/evaluaciones/${id(evaluacionId)}/intentos`), aIntentosDeEvaluacion)
export const verIntentoDeEvaluacion = (intentoId: string, tutor: boolean) =>
  conAdaptador(llamarApi<{ intento: IntentoDetalleTutorApi }>(`${tutor ? "/tutor" : ""}/intentos-evaluacion/${id(intentoId)}`), aIntentoDetalleTutor)

/** D-233…D-244: estadísticas de solo lectura. El tutor usa su prefijo; el administrador y el coordinador, el de consulta. */
export const estadisticasDeEvaluacion = (evaluacionId: string, tutor: boolean) =>
  conAdaptador(llamarApi<EstadisticasEvaluacionApi>(`${tutor ? "/tutor" : ""}/evaluaciones/${id(evaluacionId)}/estadisticas`), aEstadisticasEvaluacion)

// ------------------------------------------------------------------ revisión y calificación (fase B)
/** D-199: puntos manuales y comentario de una pregunta de un intento finalizado; devuelve el intento ya recalculado. */
export const puntuarPregunta = (intentoId: string, preguntaIntentoId: string, datos: DatosPuntuacion) =>
  conAdaptador(enviarApi<{ intento: IntentoDetalleTutorApi }>(`/tutor/intentos-evaluacion/${id(intentoId)}/preguntas/${id(preguntaIntentoId)}/puntuacion`, "PUT", datos), aIntentoDetalleTutor)
/** El tutor usa su prefijo; el administrador y el coordinador, el de consulta. */
export const calificacionesDeEvaluacion = (evaluacionId: string, tutor: boolean) =>
  conAdaptador(llamarApi<CalificacionesDeEvaluacionApi>(`${tutor ? "/tutor" : ""}/evaluaciones/${id(evaluacionId)}/calificaciones`), aCalificacionesDeEvaluacion)
export const verCalificacionDeEstudiante = (evaluacionId: string, matriculaId: string, tutor: boolean) =>
  conAdaptador(llamarApi<{ calificacion: CalificacionEvaluacionDetalleApi }>(`${tutor ? "/tutor" : ""}/evaluaciones/${id(evaluacionId)}/estudiantes/${id(matriculaId)}/calificacion`), aCalificacionEvaluacionDetalle)
/** D-198: confirma el intento que cuenta y la retroalimentación general (REEMPLAZA). */
export const calificarEstudiante = (evaluacionId: string, matriculaId: string, datos: DatosCalificacionEvaluacion) =>
  conAdaptador(enviarApi<{ calificacion: CalificacionEvaluacionDetalleApi }>(`/tutor/evaluaciones/${id(evaluacionId)}/estudiantes/${id(matriculaId)}/calificacion`, "PUT", datos), aCalificacionEvaluacionDetalle)
/** D-216: «No rendida» a un estudiante o a todos los que no rindieron. */
export const registrarNoRendida = (evaluacionId: string, sujeto: { todos: true } | { matriculaId: string }, motivo?: string) =>
  conAdaptador(enviarApi<ResultadoNoRendidaApi>(`/tutor/evaluaciones/${id(evaluacionId)}/no-rendida`, "POST", { ...sujeto, ...(motivo ? { motivo } : {}) }), aResultadoNoRendida)
/** D-197, D-212: una vez, todas a la vez; devuelve la lista actualizada. */
export const publicarCalificacionesDeEvaluacion = (evaluacionId: string) =>
  conAdaptador(enviarApi<CalificacionesDeEvaluacionApi>(`/tutor/evaluaciones/${id(evaluacionId)}/publicar-calificaciones`, "POST", {}), aCalificacionesDeEvaluacion)
export const quitarArchivoDeCalificacion = (calificacionId: string, archivoId: string, motivo?: string) =>
  conAdaptador(enviarApi<{ calificacion: CalificacionEvaluacionDetalleApi }>(`/tutor/calificaciones-evaluacion/${id(calificacionId)}/retroalimentacion/archivos/${id(archivoId)}/quitar`, "POST", motivo ? { motivo } : {}), aCalificacionEvaluacionDetalle)
/** D-216, D-220: bandeja «Por revisar» (entregas de actividades y evaluaciones). */
export const porRevisar = () => conAdaptador(llamarApi<PorRevisarApi>("/tutor/por-revisar"), aPorRevisar)

// ------------------------------------------------------------------ tutor: banco
export const bancoDeAsignatura = (asignaturaId: string, archivadas = false) =>
  conAdaptador(llamarApi<BancoApi>(`/tutor/asignaturas/${id(asignaturaId)}/preguntas${archivadas ? "?archivadas=true" : ""}`), aBanco)
export const verPregunta = (preguntaId: string) => conAdaptador(llamarApi<{ pregunta: PreguntaApi }>(`/tutor/preguntas/${id(preguntaId)}`), ({ pregunta }) => ({ pregunta: aPregunta(pregunta) }))
export const crearTema = (asignaturaId: string, nombre: string) => enviarApi<{ tema: TemaApi }>(`/tutor/asignaturas/${id(asignaturaId)}/temas`, "POST", { nombre })
export const editarTema = (temaId: string, nombre: string) => enviarApi<{ tema: TemaApi }>(`/tutor/temas/${id(temaId)}`, "PUT", { nombre })
export const crearPregunta = (asignaturaId: string, datos: DatosPregunta) => enviarApi<{ pregunta: PreguntaApi }>(`/tutor/asignaturas/${id(asignaturaId)}/preguntas`, "POST", cuerpoPregunta(datos))
/** Editar crea una versión nueva con todos los datos (el tipo no cambia). */
export const editarPregunta = (preguntaId: string, datos: DatosPregunta) => enviarApi<{ pregunta: PreguntaApi }>(`/tutor/preguntas/${id(preguntaId)}`, "PUT", cuerpoPregunta(datos))
export const archivarPregunta = (preguntaId: string) => enviarApi<unknown>(`/tutor/preguntas/${id(preguntaId)}/archivar`, "POST", {})
export const copiarPreguntas = (asignaturaDestinoId: string, preguntaIds: string[]) =>
  enviarApi<{ copiadas: PreguntaApi[] }>(`/tutor/asignaturas/${id(asignaturaDestinoId)}/preguntas/copiar`, "POST", { preguntaIds })

// ------------------------------------------------------------------ administrador y coordinador (solo consulta)
export const evaluacionesDeCurso = (cursoId: string) => conAdaptador(llamarApi<EvaluacionesDeCursoApi>(`/cursos/${id(cursoId)}/evaluaciones`), aEvaluacionesDeCurso)
export const verEvaluacionDeGestion = (evaluacionId: string) => conAdaptador(llamarApi<Evaluacion>(`/evaluaciones/${id(evaluacionId)}`), adaptarEvaluacion)

// ------------------------------------------------------------------ estudiante
export const listarMisEvaluaciones = () => conAdaptador(llamarApi<MisEvaluacionesApi>("/mi-curso/evaluaciones"), aMisEvaluaciones)
export const verMiEvaluacion = (evaluacionId: string) =>
  conAdaptador(llamarApi<{ evaluacion: EvaluacionEstudianteApi }>(`/mi-curso/evaluaciones/${id(evaluacionId)}`), ({ evaluacion }) => ({ evaluacion: aEvaluacionEstudiante(evaluacion) }))
/** Inicia el intento o retoma el que está en curso. */
export const iniciarIntento = (evaluacionId: string) => conAdaptador(enviarApi<VistaIntentoApi>(`/mi-curso/evaluaciones/${id(evaluacionId)}/intentos`, "POST", {}), aVistaIntento)
export const verMiIntento = (intentoId: string) => conAdaptador(llamarApi<VistaIntentoApi>(`/mi-curso/evaluaciones/intentos/${id(intentoId)}`), aVistaIntento)
export const guardarRespuesta = (intentoId: string, preguntaIntentoId: string, opcionIds: string[]) =>
  enviarApi<{ ahora: string; preguntaId: string; respondida: boolean; guardadoEn: { iso: string; texto: string; local: string } }>(
    `/mi-curso/evaluaciones/intentos/${id(intentoId)}/respuestas/${id(preguntaIntentoId)}`,
    "PUT",
    { opcionIds },
  )
/** D-210: texto de una pregunta abierta (vacío la deja sin texto). */
export const guardarTextoRespuesta = (intentoId: string, preguntaIntentoId: string, texto: string) =>
  enviarApi<{ ahora: string; preguntaId: string; respondida: boolean; guardadoEn: { iso: string; texto: string; local: string } }>(
    `/mi-curso/evaluaciones/intentos/${id(intentoId)}/respuestas/${id(preguntaIntentoId)}`,
    "PUT",
    { texto },
  )
/** D-217: quita un adjunto mientras el intento está en curso (queda marcado como retirado). */
export const quitarAdjuntoDeRespuesta = (intentoId: string, preguntaIntentoId: string, archivoId: string) =>
  conAdaptador(enviarApi<AdjuntosRespuestaApi>(`/mi-curso/evaluaciones/intentos/${id(intentoId)}/respuestas/${id(preguntaIntentoId)}/archivos/${id(archivoId)}/quitar`, "POST", {}), aAdjuntosRespuesta)
export const avanzarIntento = (intentoId: string) => conAdaptador(enviarApi<VistaIntentoApi>(`/mi-curso/evaluaciones/intentos/${id(intentoId)}/avanzar`, "POST", {}), aVistaIntento)
export const enviarIntento = (intentoId: string) => conAdaptador(enviarApi<ResultadoEnvioApi>(`/mi-curso/evaluaciones/intentos/${id(intentoId)}/enviar`, "POST", {}), aVistaIntento)

/**
 * Catálogo de la auditoría (§16.2, D-331): cada acción tiene etiqueta y categoría. Los nombres de acción
 * existentes NO se renombran nunca: los registros ya guardados dejarían de coincidir con los filtros.
 * `EntradaAuditoria.accion` solo admite claves de este catálogo, así que una acción nueva no compila
 * hasta que se cataloga. Las plantillas dinámicas (`convocatoria.${transicion}`, etc.) están expandidas.
 */

export const CATEGORIAS_AUDITORIA = {
  roles: 'Cambios de roles',
  asignaciones: 'Asignaciones y reasignaciones',
  cuentas: 'Cuentas de usuario',
  estructura: 'Facultades y programas',
  periodos: 'Períodos académicos',
  convocatorias: 'Convocatorias',
  admision: 'Decisiones de admisión',
  cupos: 'Asignación de cupos',
  matriculas: 'Matrículas',
  responsables: 'Cambios de responsables',
  plazos: 'Reaperturas y extensiones',
  calificaciones: 'Modificaciones de calificaciones',
  invalidaciones: 'Invalidaciones de evaluaciones',
  cierres: 'Cierres y publicaciones',
  configuracion: 'Cambios de configuración',
  archivos: 'Operaciones sobre archivos',
  postulaciones: 'Postulaciones y revisión',
  cursos: 'Cursos, módulos y asignaturas',
  actividades: 'Actividades y entregas',
  evaluaciones: 'Evaluaciones',
  grupos: 'Grupos',
  seguimiento: 'Seguimiento',
  banco: 'Banco de preguntas',
  reportes: 'Reportes y exportaciones',
  otras: 'Otras operaciones',
} as const;

export type CategoriaAuditoria = keyof typeof CATEGORIAS_AUDITORIA;

export interface InfoAccion {
  etiqueta: string;
  categoria: CategoriaAuditoria;
}

const a = (categoria: CategoriaAuditoria, etiqueta: string): InfoAccion => ({ categoria, etiqueta });

export const ACCIONES_AUDITORIA = {
  // Cuentas y roles
  'usuario.creado': a('cuentas', 'Cuenta creada'),
  'usuario.registrado': a('cuentas', 'Cuenta registrada por la persona'),
  'usuario.correo_verificado': a('cuentas', 'Correo verificado'),
  'usuario.activacion_reenviada': a('cuentas', 'Activación reenviada'),
  'usuario.contrasena_establecida': a('cuentas', 'Contraseña establecida'),
  'usuario.contrasena_restablecida': a('cuentas', 'Contraseña restablecida'),
  'usuario.desactivado': a('cuentas', 'Cuenta desactivada'),
  'usuario.reactivado': a('cuentas', 'Cuenta reactivada'),
  'usuario.roles_actualizados': a('roles', 'Roles actualizados'),
  'usuario.anonimizado': a('cuentas', 'Cuenta anonimizada'),
  'usuario.perfil_actualizado': a('cuentas', 'Perfil actualizado por la persona'),
  'usuario.contacto_emergencia_creado': a('cuentas', 'Contacto de emergencia agregado'),
  'usuario.contacto_emergencia_actualizado': a('cuentas', 'Contacto de emergencia actualizado'),
  'usuario.contacto_emergencia_quitado': a('cuentas', 'Contacto de emergencia quitado'),
  // Facultades, programas, períodos y tipos de documento
  'facultad.creada': a('estructura', 'Facultad creada'),
  'facultad.editada': a('estructura', 'Facultad editada'),
  'facultad.activada': a('estructura', 'Facultad activada'),
  'facultad.desactivada': a('estructura', 'Facultad desactivada'),
  'programa.creado': a('estructura', 'Programa creado'),
  'programa.editado': a('estructura', 'Programa editado'),
  'programa.codigo_cambiado': a('estructura', 'Código del programa cambiado'),
  'programa.activado': a('estructura', 'Programa activado'),
  'programa.desactivado': a('estructura', 'Programa desactivado'),
  'programa.periodo_asociado': a('estructura', 'Período asociado al programa'),
  'programa.periodo_desasociado': a('estructura', 'Período desasociado del programa'),
  'tipo_documento.creado': a('estructura', 'Tipo de documento creado'),
  'tipo_documento.editado': a('estructura', 'Tipo de documento editado'),
  'tipo_documento.activado': a('estructura', 'Tipo de documento activado'),
  'tipo_documento.desactivado': a('estructura', 'Tipo de documento desactivado'),
  'periodo.creado': a('periodos', 'Período creado'),
  'periodo.editado': a('periodos', 'Período editado'),
  'periodo.activado': a('periodos', 'Período activado'),
  'periodo.desactivado': a('periodos', 'Período desactivado'),
  // Responsables (coordinación) y tutores
  'asignacion.creada': a('responsables', 'Responsable asignado al programa'),
  'asignacion.suspendida': a('responsables', 'Responsable suspendido'),
  'asignacion.reactivada': a('responsables', 'Responsable reactivado'),
  'asignacion.finalizada': a('responsables', 'Responsable finalizado'),
  'programa.coordinador_reasignado': a('responsables', 'Coordinador del programa reasignado'),
  'asignacion_tutor.creada': a('asignaciones', 'Tutor asignado'),
  'asignacion_tutor.reasignada': a('asignaciones', 'Tutor reasignado'),
  'asignacion_tutor.suspendida': a('asignaciones', 'Asignación de tutor suspendida'),
  'asignacion_tutor.reactivada': a('asignaciones', 'Asignación de tutor reactivada'),
  'asignacion_tutor.finalizada': a('asignaciones', 'Asignación de tutor finalizada'),
  // Convocatorias
  'convocatoria.creada': a('convocatorias', 'Convocatoria creada'),
  'convocatoria.editada': a('convocatorias', 'Convocatoria editada'),
  'convocatoria.duplicada': a('convocatorias', 'Convocatoria duplicada'),
  'convocatoria.programar': a('convocatorias', 'Convocatoria programada'),
  'convocatoria.iniciar': a('convocatorias', 'Curso iniciado'),
  'convocatoria.cerrar': a('convocatorias', 'Convocatoria cerrada'),
  'convocatoria.suspender': a('convocatorias', 'Convocatoria suspendida'),
  'convocatoria.reanudar': a('convocatorias', 'Convocatoria reanudada'),
  'convocatoria.cancelar': a('convocatorias', 'Convocatoria cancelada'),
  'convocatoria.abierta_automaticamente': a('convocatorias', 'Convocatoria abierta automáticamente'),
  'convocatoria.preparacion_automatica': a('convocatorias', 'Convocatoria en preparación (automático)'),
  'convocatoria.requisito_agregado': a('convocatorias', 'Requisito agregado'),
  'convocatoria.requisito_editado': a('convocatorias', 'Requisito editado'),
  'convocatoria.requisito_quitado': a('convocatorias', 'Requisito quitado'),
  'convocatoria.documento_agregado': a('convocatorias', 'Documento de la convocatoria agregado'),
  'convocatoria.documento_editado': a('convocatorias', 'Documento de la convocatoria editado'),
  'convocatoria.documento_reemplazado': a('convocatorias', 'Documento de la convocatoria reemplazado'),
  'convocatoria.documento_archivado': a('convocatorias', 'Documento de la convocatoria archivado'),
  'convocatoria.documento_restaurado': a('convocatorias', 'Documento de la convocatoria restaurado'),
  // Postulaciones y admisión
  'postulacion.creada': a('postulaciones', 'Postulación creada'),
  'postulacion.enviada': a('postulaciones', 'Postulación enviada'),
  'postulacion.revision_iniciada': a('postulaciones', 'Revisión iniciada'),
  'postulacion.correccion_solicitada': a('postulaciones', 'Corrección solicitada'),
  'postulacion.correccion_enviada': a('postulaciones', 'Corrección enviada'),
  'postulacion.validada': a('postulaciones', 'Postulación validada'),
  'postulacion.no_admitida': a('postulaciones', 'Postulación no admitida en la revisión'),
  'postulacion.no_admitida_automatica': a('postulaciones', 'Postulación no admitida (automático)'),
  'postulacion.archivo_subido': a('postulaciones', 'Archivo de la postulación subido'),
  'postulacion.archivo_reemplazado': a('postulaciones', 'Archivo de la postulación reemplazado'),
  'postulacion.archivo_quitado': a('postulaciones', 'Archivo de la postulación quitado'),
  'postulacion.documento_aprobado': a('postulaciones', 'Documento aprobado'),
  'postulacion.documento_rechazado': a('postulaciones', 'Documento rechazado'),
  'postulacion.borrador_descartado': a('postulaciones', 'Borrador de postulación descartado'),
  'postulacion.documentos_eliminados_retencion': a('postulaciones', 'Documentos eliminados por la política de retención'),
  'admision.admitida': a('admision', 'Postulación admitida'),
  'admision.no_admitida': a('admision', 'Postulación no admitida'),
  'admision.lista_espera': a('admision', 'Postulación en lista de espera'),
  'admision.oferta_aceptada': a('admision', 'Oferta de vacante aceptada'),
  'admision.oferta_rechazada': a('admision', 'Oferta de vacante rechazada'),
  'admision.cupo_asignado': a('cupos', 'Cupo asignado'),
  'admision.cupo_liberado': a('cupos', 'Cupo liberado'),
  'oferta.enviada': a('cupos', 'Oferta de vacante enviada'),
  'oferta.aceptada': a('cupos', 'Oferta de vacante aceptada'),
  'oferta.rechazada': a('cupos', 'Oferta de vacante rechazada'),
  'oferta.vencida': a('cupos', 'Oferta de vacante vencida'),
  'oferta.anulada': a('cupos', 'Oferta de vacante anulada'),
  // Matrículas
  'matricula.registrada': a('matriculas', 'Matrícula registrada'),
  'matricula.retirada': a('matriculas', 'Matrícula retirada'),
  'matricula.finalizada': a('matriculas', 'Matrícula finalizada'),
  // Cursos
  'curso.creado': a('cursos', 'Curso creado'),
  'curso.editado': a('cursos', 'Curso editado'),
  'modulo.creado': a('cursos', 'Módulo creado'),
  'modulo.editado': a('cursos', 'Módulo editado'),
  'modulo.quitado': a('cursos', 'Módulo quitado'),
  'asignatura.creada': a('cursos', 'Asignatura creada'),
  'asignatura.editada': a('cursos', 'Asignatura editada'),
  'asignatura.quitada': a('cursos', 'Asignatura quitada'),
  // Grupos
  'conjunto_grupos.creado': a('grupos', 'Conjunto de grupos creado'),
  'conjunto_grupos.editado': a('grupos', 'Conjunto de grupos editado'),
  'conjunto_grupos.inscripcion_abierta': a('grupos', 'Inscripción a grupos abierta'),
  'conjunto_grupos.inscripcion_cerrada': a('grupos', 'Inscripción a grupos cerrada'),
  'conjunto_grupos.archivado': a('grupos', 'Conjunto de grupos archivado'),
  'conjunto_grupos.restaurado': a('grupos', 'Conjunto de grupos restaurado'),
  'conjunto_grupos.repartido': a('grupos', 'Estudiantes repartidos en grupos'),
  'conjunto_grupos.borrado': a('grupos', 'Conjunto de grupos borrado'),
  'grupo.creado': a('grupos', 'Grupo creado'),
  'grupo.editado': a('grupos', 'Grupo editado'),
  'grupo.archivado': a('grupos', 'Grupo archivado'),
  'grupo.restaurado': a('grupos', 'Grupo restaurado'),
  'grupo.borrado': a('grupos', 'Grupo borrado'),
  'pertenencia_grupo.creada': a('grupos', 'Estudiante añadido a un grupo'),
  'pertenencia_grupo.movida': a('grupos', 'Estudiante movido de grupo'),
  'pertenencia_grupo.quitada': a('grupos', 'Estudiante quitado de un grupo'),
  'pertenencia_grupo.cerrada': a('grupos', 'Pertenencia a un grupo cerrada'),
  // Actividades, entregas y plazos
  'actividad.creada': a('actividades', 'Actividad creada'),
  'actividad.editada': a('actividades', 'Actividad editada'),
  'actividad.publicada': a('actividades', 'Actividad publicada'),
  'actividad.publicacion_retirada': a('actividades', 'Publicación de actividad retirada'),
  'actividad.borrada': a('actividades', 'Actividad borrada'),
  'actividad.adjunto_agregado': a('actividades', 'Adjunto de actividad agregado'),
  'actividad.adjunto_retirado': a('actividades', 'Adjunto de actividad retirado'),
  'entrega.intento_enviado': a('actividades', 'Entrega enviada'),
  'plazo.solicitado': a('plazos', 'Plazo solicitado'),
  'plazo.aprobado': a('plazos', 'Plazo aprobado'),
  'plazo.rechazado': a('plazos', 'Plazo rechazado'),
  'plazo.concedido': a('plazos', 'Plazo concedido'),
  'plazo.cancelado': a('plazos', 'Plazo cancelado'),
  // Banco de preguntas y evaluaciones
  'tema_pregunta.creado': a('banco', 'Tema del banco creado'),
  'tema_pregunta.editado': a('banco', 'Tema del banco editado'),
  'pregunta.creada': a('banco', 'Pregunta creada'),
  'pregunta.tema_cambiado': a('banco', 'Tema de la pregunta cambiado'),
  'pregunta.version_creada': a('banco', 'Versión de la pregunta creada'),
  'pregunta.archivada': a('banco', 'Pregunta archivada'),
  'pregunta.copiada': a('banco', 'Pregunta copiada'),
  'evaluacion.creada': a('evaluaciones', 'Evaluación creada'),
  'evaluacion.editada': a('evaluaciones', 'Evaluación editada'),
  'evaluacion.preguntas_actualizadas': a('evaluaciones', 'Preguntas de la evaluación actualizadas'),
  'evaluacion.pregunta_actualizada': a('evaluaciones', 'Pregunta de la evaluación actualizada'),
  'evaluacion.publicada': a('evaluaciones', 'Evaluación publicada'),
  'evaluacion.publicacion_retirada': a('evaluaciones', 'Publicación de evaluación retirada'),
  'evaluacion.borrada': a('evaluaciones', 'Evaluación borrada'),
  'evaluacion.intento_iniciado': a('evaluaciones', 'Intento de evaluación iniciado'),
  'evaluacion.intento_avanzado': a('evaluaciones', 'Intento de evaluación avanzado'),
  'evaluacion.intento_enviado': a('evaluaciones', 'Intento de evaluación enviado'),
  'evaluacion.intento_cerrado_automaticamente': a('evaluaciones', 'Intento de evaluación cerrado automáticamente'),
  'evaluacion.intento_limite_ampliado': a('plazos', 'Límite de intentos ampliado'),
  'evaluacion.adjunto_agregado': a('evaluaciones', 'Adjunto de respuesta agregado'),
  'evaluacion.adjunto_retirado': a('evaluaciones', 'Adjunto de respuesta retirado'),
  'evaluacion.invalidada': a('invalidaciones', 'Evaluación invalidada'),
  // Calificaciones
  'calificacion.calificada': a('calificaciones', 'Actividad calificada'),
  'calificacion.nota_modificada': a('calificaciones', 'Nota modificada'),
  'calificacion.intento_cambiado': a('calificaciones', 'Intento calificado cambiado'),
  'calificacion.retroalimentacion': a('calificaciones', 'Retroalimentación modificada'),
  'calificacion.penalizacion': a('calificaciones', 'Penalización aplicada'),
  'calificacion.ajuste_individual': a('calificaciones', 'Ajuste individual de nota'),
  'calificacion.sin_entrega': a('calificaciones', 'Nota registrada sin entrega'),
  'calificacion.archivo_agregado': a('calificaciones', 'Archivo de retroalimentación agregado'),
  'calificacion.archivo_retirado': a('calificaciones', 'Archivo de retroalimentación retirado'),
  'evaluacion_calificacion.calificada': a('calificaciones', 'Evaluación calificada'),
  'evaluacion_calificacion.intento_cambiado': a('calificaciones', 'Intento de evaluación calificado cambiado'),
  'evaluacion_calificacion.nota_recalculada': a('calificaciones', 'Nota de evaluación recalculada'),
  'evaluacion_calificacion.retroalimentacion': a('calificaciones', 'Retroalimentación de evaluación modificada'),
  'evaluacion_calificacion.no_rendida': a('calificaciones', 'Evaluación no rendida registrada'),
  'evaluacion_calificacion.archivo_agregado': a('calificaciones', 'Archivo de retroalimentación de evaluación agregado'),
  'evaluacion_calificacion.archivo_retirado': a('calificaciones', 'Archivo de retroalimentación de evaluación retirado'),
  'evaluacion.pregunta_revisada': a('calificaciones', 'Pregunta de evaluación revisada'),
  'evaluacion.pregunta_ajustada': a('calificaciones', 'Puntaje de pregunta ajustado'),
  'evaluacion.no_rendida_registrada': a('calificaciones', 'Evaluación no rendida registrada'),
  'plantilla.creada': a('calificaciones', 'Plantilla de calificación creada'),
  'plantilla.editada': a('calificaciones', 'Plantilla de calificación editada'),
  'plantilla.activada': a('calificaciones', 'Plantilla de calificación activada'),
  'plantilla.desactivada': a('calificaciones', 'Plantilla de calificación desactivada'),
  'plan.plantilla_asignada': a('calificaciones', 'Plantilla asignada al plan de calificación'),
  'ponderacion.creada': a('calificaciones', 'Ponderación creada'),
  'ponderacion.modificada': a('calificaciones', 'Ponderación modificada'),
  'ponderacion.retirada': a('calificaciones', 'Ponderación retirada'),
  // Cierres y publicaciones
  'calificaciones.cerradas': a('cierres', 'Calificaciones cerradas'),
  'calificaciones.reabiertas': a('cierres', 'Calificaciones reabiertas'),
  'calificaciones.publicadas': a('cierres', 'Resultados publicados'),
  'calificacion.publicadas': a('cierres', 'Calificaciones de la actividad publicadas'),
  'evaluacion.calificaciones_publicadas': a('cierres', 'Calificaciones de la evaluación publicadas'),
  // Seguimiento
  'seguimiento.compromiso_estado': a('seguimiento', 'Estado del compromiso cambiado'),
  'seguimiento.registro_anulado': a('seguimiento', 'Registro de seguimiento anulado'),
  // Configuración y archivos
  'institucion.datos_actualizados': a('configuracion', 'Datos institucionales actualizados'),
  'institucion.logotipo_actualizado': a('configuracion', 'Logotipo institucional actualizado'),
  'institucion.logotipo_retirado': a('configuracion', 'Logotipo institucional retirado'),
  'institucion.tema_actualizado': a('configuracion', 'Colores institucionales actualizados'),
  'institucion.tema_restaurado': a('configuracion', 'Colores institucionales restablecidos'),
  'retencion.configuracion_actualizada': a('configuracion', 'Configuración de retención actualizada'),
  'retencion.ejecutada': a('configuracion', 'Retención de datos ejecutada'),
  'notificacion.configuracion_actualizada': a('configuracion', 'Configuración de notificaciones actualizada'),
  'archivo.descargado': a('archivos', 'Archivo descargado'),
  'archivo.amenaza_detectada': a('archivos', 'Amenaza detectada en un archivo'),
  // Reportes y exportaciones (§17, D-353): solo se audita exportar, no consultar en pantalla (D-338)
  'reporte.exportado': a('reportes', 'Reporte exportado'),
} as const satisfies Record<string, InfoAccion>;

/** Acción de auditoría: solo las del catálogo (D-331). */
export type AccionAuditoria = keyof typeof ACCIONES_AUDITORIA;

export function etiquetaDeAccion(accion: string): string {
  return (ACCIONES_AUDITORIA as Record<string, InfoAccion>)[accion]?.etiqueta ?? accion;
}

export function categoriaDeAccion(accion: string): CategoriaAuditoria {
  return (ACCIONES_AUDITORIA as Record<string, InfoAccion>)[accion]?.categoria ?? 'otras';
}

/**
 * Cómo se conoce el programa de un evento (D-327):
 * - `programa`: se resuelve al escribir a partir del recurso (resolutor-programa.ts);
 * - `global`: el recurso no pertenece a un programa, el programa queda nulo;
 * - `explicito`: solo se conoce si quien audita lo indica (p. ej. un archivo).
 */
export type AmbitoRecurso = 'programa' | 'global' | 'explicito';

export interface InfoRecurso {
  etiqueta: string;
  ambito: AmbitoRecurso;
}

const r = <A extends AmbitoRecurso>(ambito: A, etiqueta: string): { ambito: A; etiqueta: string } => ({ ambito, etiqueta });

export const RECURSOS_AUDITORIA = {
  usuario: r('global', 'Usuario'),
  facultad: r('global', 'Facultad'),
  periodo: r('global', 'Período académico'),
  tipo_documento: r('global', 'Tipo de documento'),
  plantilla_calificacion: r('global', 'Plantilla de calificación'),
  configuracion_notificacion: r('global', 'Configuración de notificaciones'),
  configuracion_institucional: r('global', 'Configuración institucional'),
  configuracion_retencion: r('global', 'Configuración de retención'),
  archivo: r('explicito', 'Archivo'),
  reporte: r('explicito', 'Reporte'),
  programa: r('programa', 'Programa'),
  asignacion_coordinador: r('programa', 'Asignación de responsable'),
  convocatoria: r('programa', 'Convocatoria'),
  postulacion: r('programa', 'Postulación'),
  oferta_vacante: r('programa', 'Oferta de vacante'),
  matricula: r('programa', 'Matrícula'),
  curso: r('programa', 'Curso'),
  modulo: r('programa', 'Módulo'),
  asignatura: r('programa', 'Asignatura'),
  asignacion_tutor: r('programa', 'Asignación de tutor'),
  actividad: r('programa', 'Actividad'),
  intento_entrega: r('programa', 'Entrega'),
  calificacion: r('programa', 'Calificación de actividad'),
  solicitud_plazo: r('programa', 'Solicitud de plazo'),
  evaluacion: r('programa', 'Evaluación'),
  intento_evaluacion: r('programa', 'Intento de evaluación'),
  pregunta_intento: r('programa', 'Pregunta de un intento'),
  calificacion_evaluacion: r('programa', 'Calificación de evaluación'),
  tema_pregunta: r('programa', 'Tema del banco de preguntas'),
  pregunta: r('programa', 'Pregunta'),
  conjunto_grupos: r('programa', 'Conjunto de grupos'),
  grupo: r('programa', 'Grupo'),
  pertenencia_grupo: r('programa', 'Pertenencia a un grupo'),
  registro_seguimiento: r('programa', 'Registro de seguimiento'),
  compromiso: r('programa', 'Compromiso de seguimiento'),
  plan_calificacion: r('programa', 'Plan de calificación'),
  ponderacion: r('programa', 'Ponderación'),
  cierre_calificacion: r('programa', 'Cierre de calificaciones'),
} as const satisfies Record<string, InfoRecurso>;

export type RecursoAuditoria = keyof typeof RECURSOS_AUDITORIA;

/** Recursos cuyo programa se resuelve al escribir; exige un resolutor por cada uno (no compila si falta). */
export type RecursoConPrograma = {
  [K in RecursoAuditoria]: (typeof RECURSOS_AUDITORIA)[K]['ambito'] extends 'programa' ? K : never;
}[RecursoAuditoria];

export function etiquetaDeRecurso(recurso: string): string {
  return (RECURSOS_AUDITORIA as Record<string, InfoRecurso>)[recurso]?.etiqueta ?? recurso;
}

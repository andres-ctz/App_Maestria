import { tutorAlcanzaAsignatura } from '../cursos/alcance-tutor.js';
import { ETIQUETA_ESTADO_CURSO, estadoDeCurso } from '../cursos/estado.js';
import { leerEstadoBloqueando } from '../cursos/estructura.js';
import type { EstadoConvocatoria, Prisma } from '../generated/prisma/client.js';
import { conflicto, noEncontrado } from '../institucional/comun.js';
import { gestionEvaluaciones } from './reglas.js';

export type Tx = Prisma.TransactionClient;

/** Tiempo máximo de las transacciones que bloquean (los bloqueos esperan en cola). */
export const OPCIONES_TX = { timeout: 15_000 };
/** La publicación solo se retira si falta más que esto para que sea visible (como en las actividades). */
export const MARGEN_RETIRO_MS = 60_000;

/**
 * D-260: fechas concedidas (extensiones y reaperturas aprobadas «seleccionados») a las matrículas VISIBLES de la evaluación. Con
 * `cierreEfectivo(e, fechas)` da el MAYOR cierre efectivo de todos: hasta entonces nadie ve lo que el tutor dejó para «al cierre».
 */
export async function fechasConcedidasVisibles(cliente: Pick<Tx, 'destinatarioPlazo'>, evaluacionId: string, estadoMatricula: 'vigente' | 'finalizada'): Promise<Date[]> {
  const filas = await cliente.destinatarioPlazo.findMany({
    where: { evaluacionId, matricula: { estado: estadoMatricula }, solicitud: { estado: 'aprobada', alcance: 'seleccionados', nuevaFecha: { not: null } } },
    select: { solicitud: { select: { nuevaFecha: true } } },
  });
  return filas.map((f) => f.solicitud.nuevaFecha!);
}

export const MENSAJE_ASIGNATURA = 'La asignatura no existe.';

export function soloLectura(estado: EstadoConvocatoria) {
  return conflicto('evaluaciones-solo-lectura', `Con el curso en estado «${ETIQUETA_ESTADO_CURSO[estadoDeCurso(estado)]}» las evaluaciones y el banco son de solo lectura.`);
}

/**
 * Convocatoria FOR SHARE y alcance del tutor sobre la asignatura; 404 si no la alcanza (o el curso está Cancelado, D-159) y 409 si el
 * curso es de solo consulta (D-184). Es el primer bloqueo de TODA escritura del tutor (orden: convocatoria → evaluación → intento).
 */
export async function exigirGestion(tx: Tx, usuarioId: string, asignaturaId: string, mensaje = MENSAJE_ASIGNATURA): Promise<EstadoConvocatoria> {
  const a = await tx.asignatura.findUnique({ where: { id: asignaturaId }, select: { curso: { select: { convocatoriaId: true } } } });
  if (!a) throw noEncontrado(mensaje);
  const estado = await leerEstadoBloqueando(tx, a.curso.convocatoriaId);
  if (gestionEvaluaciones(estado) === 'sin_acceso' || !(await tutorAlcanzaAsignatura(tx, usuarioId, asignaturaId))) throw noEncontrado(mensaje);
  if (gestionEvaluaciones(estado) !== 'gestion') throw soloLectura(estado);
  return estado;
}

/** Lectura: el tutor alcanza la asignatura y el curso no está Cancelado; si no, 404. */
export async function exigirLectura(tx: Tx | { asignatura: Tx['asignatura']; asignacionTutor: Tx['asignacionTutor'] }, usuarioId: string, asignaturaId: string, mensaje = MENSAJE_ASIGNATURA) {
  const a = await (tx as Tx).asignatura.findUnique({
    where: { id: asignaturaId },
    select: { id: true, nombre: true, curso: { select: { id: true, nombre: true, convocatoria: { select: { id: true, estado: true } } } } },
  });
  if (!a || a.curso.convocatoria.estado === 'cancelada' || !(await tutorAlcanzaAsignatura(tx as Tx, usuarioId, asignaturaId))) throw noEncontrado(mensaje);
  return a;
}

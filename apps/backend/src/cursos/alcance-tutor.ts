import type { Prisma } from '../generated/prisma/client.js';
import type { AuditoriaService } from '../auditoria/auditoria.service.js';

/**
 * Alcance del tutor (D-085, D-089). Funciones y no un servicio para poder usarlas desde otros módulos sin ciclos.
 * Solo cuentan las asignaciones `activa`: una suspendida o finalizada no da acceso. Un curso Cancelado no da acceso.
 * La asignación del curso completo alcanza todas sus asignaturas, también las que se creen después.
 */
export interface AlcanceDeCurso {
  /** Asignación al curso completo: alcanza todas las asignaturas. */
  completo: boolean;
  /** Asignaturas con asignación propia (aunque también tenga la del curso completo). */
  asignaturaIds: string[];
}

export async function cursosDeTutor(tx: Prisma.TransactionClient, usuarioId: string): Promise<Map<string, AlcanceDeCurso>> {
  const filas = await tx.asignacionTutor.findMany({
    where: { tutorId: usuarioId, estado: 'activa', curso: { convocatoria: { estado: { not: 'cancelada' } } } },
    select: { cursoId: true, asignaturaId: true },
    orderBy: { id: 'asc' },
  });
  const cursos = new Map<string, AlcanceDeCurso>();
  for (const f of filas) {
    const alcance = cursos.get(f.cursoId) ?? { completo: false, asignaturaIds: [] };
    if (f.asignaturaId) alcance.asignaturaIds.push(f.asignaturaId);
    else alcance.completo = true;
    cursos.set(f.cursoId, alcance);
  }
  return cursos;
}

export async function tutorAlcanzaAsignatura(tx: Prisma.TransactionClient, usuarioId: string, asignaturaId: string): Promise<boolean> {
  const a = await tx.asignatura.findUnique({ where: { id: asignaturaId }, select: { cursoId: true } });
  if (!a) return false;
  const alcance = (await cursosDeTutor(tx, usuarioId)).get(a.cursoId);
  return !!alcance && (alcance.completo || alcance.asignaturaIds.includes(asignaturaId));
}

/**
 * Finaliza, dentro de la transacción de quien llama, las asignaciones vigentes que cumplan `donde`
 * (D-090: convocatoria cancelada; D-092: se quitó el rol tutor). Cada una con su auditoría. Devuelve cuántas finalizó.
 */
export async function finalizarAsignacionesVigentes(
  tx: Prisma.TransactionClient,
  auditoria: Pick<AuditoriaService, 'registrar'>,
  donde: Prisma.AsignacionTutorWhereInput,
  motivo: string,
  actor: { id: string; direccionIp?: string | null },
): Promise<number> {
  const vigentes = await tx.asignacionTutor.findMany({
    where: { AND: [donde, { estado: { in: ['activa', 'suspendida'] } }] },
    select: { id: true, estado: true, tutorId: true, cursoId: true, asignaturaId: true },
    orderBy: { id: 'asc' },
  });
  let finalizadas = 0;
  for (const a of vigentes) {
    const { count } = await tx.asignacionTutor.updateMany({
      where: { id: a.id, estado: { in: ['activa', 'suspendida'] } },
      data: { estado: 'finalizada', fechaFin: new Date(), motivo, asignadoPorId: actor.id },
    });
    if (count !== 1) continue;
    finalizadas += 1;
    await auditoria.registrar(
      {
        actorId: actor.id,
        accion: 'asignacion_tutor.finalizada',
        recurso: 'asignacion_tutor',
        recursoId: a.id,
        valorAnterior: { estado: a.estado },
        valorNuevo: { estado: 'finalizada', tutorId: a.tutorId, cursoId: a.cursoId, asignaturaId: a.asignaturaId, origen: 'automatica' },
        motivo,
        direccionIp: actor.direccionIp,
      },
      tx,
    );
  }
  return finalizadas;
}

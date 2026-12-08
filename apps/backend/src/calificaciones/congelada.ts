import type { Prisma } from '../generated/prisma/client.js';
import { conflicto } from '../institucional/comun.js';

/**
 * D-166: mientras la asignatura tenga un cierre vigente (cerrado o publicado) no se escribe nada que cambie sus notas: 409 `asignatura-cerrada`.
 * Se llama DENTRO de la transacción de la escritura, después de sus bloqueos habituales (convocatoria → plan → actividad o evaluación). Toma la
 * asignatura FOR SHARE: cerrar la toma FOR UPDATE, así un cierre en curso espera a las escrituras abiertas y las posteriores lo ven.
 */
export async function asignaturaCongelada(tx: Prisma.TransactionClient, asignaturaId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM asignaturas WHERE id = ${asignaturaId} FOR SHARE`;
  const vigente = await tx.cierreCalificacion.findFirst({ where: { asignaturaId, estado: { in: ['cerrado', 'publicado'] } }, select: { numero: true } });
  if (vigente) {
    throw conflicto('asignatura-cerrada', 'Las calificaciones de la asignatura están cerradas: un administrador debe reabrir el cierre para cambiarlas.');
  }
}

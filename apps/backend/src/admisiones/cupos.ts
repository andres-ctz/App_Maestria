import type { Prisma } from '../generated/prisma/client.js';
import { noEncontrado } from '../institucional/comun.js';

/**
 * Bloquea la fila de la convocatoria hasta el fin de la transacción: quien reserva o asigna cupos
 * espera a que termine el anterior (D-031). Orden fijo: primero la convocatoria, después la postulación.
 */
export async function bloquearConvocatoria(tx: Prisma.TransactionClient, id: string): Promise<{ id: string; cupos: number }> {
  const filas = await tx.$queryRaw<{ id: string; cupos: number }[]>`SELECT id, cupos FROM convocatorias WHERE id = ${id} FOR UPDATE`;
  if (!filas[0]) throw noEncontrado('La convocatoria no existe.');
  return filas[0];
}

/** Cupos ocupados (D-032): asignaciones vigentes y ofertas pendientes. Nunca se guardan: se calculan. */
export async function contarOcupados(tx: Prisma.TransactionClient, convocatoriaId: string) {
  const asignados = await tx.asignacionCupo.count({ where: { convocatoriaId, liberadaEn: null } });
  const reservados = await tx.ofertaVacante.count({ where: { convocatoriaId, estado: 'pendiente' } });
  return { asignados, reservados, ocupados: asignados + reservados };
}

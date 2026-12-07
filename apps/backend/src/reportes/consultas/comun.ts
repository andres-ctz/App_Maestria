import type { Prisma } from '../../generated/prisma/client.js';
import { fechaHoraVista, ZONA_INSTITUCIONAL, type FechaHoraVista } from '../../comun/zona-horaria.js';
import { ddMmAaaa } from '../../admisiones/fechas.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { ContextoConsulta, FechaVista } from '../tipos.js';

/** Fecha de calendario (`@db.Date`, medianoche UTC) como `{ iso, texto }`. */
export function vistaFecha(fecha: Date | null | undefined): FechaVista | null {
  if (!fecha) return null;
  const iso = fecha.toISOString().slice(0, 10);
  return { iso, texto: ddMmAaaa(iso) };
}

/** Instante en hora de Guayaquil (`fechaHoraVista`). */
export const vistaFechaHora = (instante: Date | null | undefined): FechaHoraVista | null => (instante ? fechaHoraVista(instante, ZONA_INSTITUCIONAL) : null);

export const nombreCompleto = (u: { nombres: string; apellidos: string }) => `${u.nombres} ${u.apellidos}`;

/** Condición sobre `programaId` que combina el alcance de quien consulta con el filtro (ya validado dentro del alcance). */
export function condicionPrograma(ctx: ContextoConsulta): Prisma.StringFilter | undefined {
  if (ctx.filtros.programaId) return { equals: ctx.filtros.programaId, ...(ctx.alcance && { in: ctx.alcance }) };
  return ctx.alcance ? { in: ctx.alcance } : undefined;
}

/**
 * Cupos por convocatoria, calculados al leer (D-031, D-032): asignaciones vigentes y ofertas pendientes aún vigentes.
 * Una oferta pendiente con la fecha límite vencida ya no reserva (el temporizador la marcará Vencida); aquí no se escribe.
 */
export async function cuposPorConvocatoria(prisma: PrismaService, ids: string[], ahora: Date): Promise<Map<string, { asignados: number; reservados: number }>> {
  const resultado = new Map<string, { asignados: number; reservados: number }>(ids.map((id) => [id, { asignados: 0, reservados: 0 }]));
  if (!ids.length) return resultado;
  const [asignaciones, ofertas] = await Promise.all([
    prisma.asignacionCupo.groupBy({ by: ['convocatoriaId'], where: { convocatoriaId: { in: ids }, liberadaEn: null }, _count: { _all: true } }),
    prisma.ofertaVacante.groupBy({ by: ['convocatoriaId'], where: { convocatoriaId: { in: ids }, estado: 'pendiente', fechaLimite: { gt: ahora } }, _count: { _all: true } }),
  ]);
  for (const a of asignaciones) resultado.get(a.convocatoriaId)!.asignados = a._count._all;
  for (const o of ofertas) resultado.get(o.convocatoriaId)!.reservados = o._count._all;
  return resultado;
}

export const disponibles = (cupos: number, c: { asignados: number; reservados: number }) => Math.max(0, cupos - c.asignados - c.reservados);

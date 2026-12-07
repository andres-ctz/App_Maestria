import type { Prisma } from '../../generated/prisma/client.js';
import { fechaHoraVista, zonaInstitucional, type FechaHoraVista } from '../../comun/zona-horaria.js';
import { ddMmAaaa, diaDelLimite } from '../../admisiones/fechas.js';
import type { PrismaService } from '../../prisma/prisma.service.js';
import type { ContextoConsulta, FechaVista } from '../tipos.js';

/** Fecha de calendario (`@db.Date`, medianoche UTC) como `{ iso, texto }`. */
export function vistaFecha(fecha: Date | null | undefined): FechaVista | null {
  if (!fecha) return null;
  const iso = fecha.toISOString().slice(0, 10);
  return { iso, texto: ddMmAaaa(iso) };
}

/** Instante en hora de Guayaquil (`fechaHoraVista`). */
export const vistaFechaHora = (instante: Date | null | undefined): FechaHoraVista | null => (instante ? fechaHoraVista(instante, zonaInstitucional()) : null);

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

/** Día de calendario (America/Guayaquil) de un instante, como fecha de reporte. */
export function vistaFechaDeInstante(instante: Date | null | undefined): FechaVista | null {
  if (!instante) return null;
  // `diaDelLimite` descuenta 1 ms (límites al final del día): se suma para obtener el día del propio instante.
  return vistaFecha(new Date(`${diaDelLimite(new Date(instante.getTime() + 1), zonaInstitucional())}T00:00:00Z`));
}

const esTutor = (ctx: ContextoConsulta) => ctx.quien.tipo === 'tutor';

/**
 * Cursos que alcanza quien consulta con los filtros del reporte: gestión por programa (alcance de la coordinación) y el tutor solo por sus
 * cursos con asignación activa (D-356). El alcance de `programaId`, `convocatoriaId`, `cursoId` ya se comprobó (404 fuera).
 */
export function dondeCursos(ctx: ContextoConsulta): Prisma.CursoWhereInput {
  const f = ctx.filtros;
  const programa = condicionPrograma(ctx);
  return {
    AND: [
      esTutor(ctx) ? { id: { in: [...(ctx.cursosTutor?.keys() ?? [])] } } : {},
      f.cursoId ? { id: f.cursoId } : {},
      f.convocatoriaId ? { convocatoriaId: f.convocatoriaId } : {},
      programa ? { convocatoria: { programaId: programa } } : {},
    ],
  };
}

/** Asignaturas que alcanza quien consulta: para el tutor, las de su asignación al curso completo y las suyas sueltas. */
export function dondeAsignaturas(ctx: ContextoConsulta): Prisma.AsignaturaWhereInput {
  const f = ctx.filtros;
  const alcance = ctx.cursosTutor ?? new Map<string, { completo: boolean; asignaturaIds: string[] }>();
  const completos = [...alcance].filter(([, a]) => a.completo).map(([id]) => id);
  const sueltas = [...alcance.values()].flatMap((a) => a.asignaturaIds);
  return {
    AND: [
      { curso: dondeCursos(ctx) },
      esTutor(ctx) ? { OR: [{ cursoId: { in: completos } }, { id: { in: sueltas } }] } : {},
      f.asignaturaId ? { id: f.asignaturaId } : {},
    ],
  };
}

/** ¿El tutor alcanza esta asignatura? */
export const tutorAlcanza = (ctx: ContextoConsulta, cursoId: string, asignaturaId: string): boolean => {
  const a = ctx.cursosTutor?.get(cursoId);
  return !!a && (a.completo || a.asignaturaIds.includes(asignaturaId));
};

/** Estados de matrícula que cuentan en los reportes de personas (como el seguimiento: las retiradas solo si se piden). */
export const estadosMatricula = (incluirRetiradas: boolean | undefined): ('vigente' | 'finalizada' | 'retirada')[] =>
  incluirRetiradas ? ['vigente', 'finalizada', 'retirada'] : ['vigente', 'finalizada'];

/** Matrículas del alcance (programa o cursos del tutor) con los filtros de programa, convocatoria y curso. */
export function dondeMatriculasDeCursos(ctx: ContextoConsulta): Prisma.MatriculaWhereInput {
  const f = ctx.filtros;
  const programa = condicionPrograma(ctx);
  const tutor = esTutor(ctx);
  const convocatoria: Prisma.ConvocatoriaWhereInput = {
    ...(programa && { programaId: programa }),
    ...(f.convocatoriaId && { id: f.convocatoriaId }),
    ...(tutor ? { curso: { id: f.cursoId ?? { in: [...(ctx.cursosTutor?.keys() ?? [])] } } } : f.cursoId ? { curso: { id: f.cursoId } } : {}),
  };
  return { estado: { in: estadosMatricula(f.incluirRetiradas) }, convocatoria };
}

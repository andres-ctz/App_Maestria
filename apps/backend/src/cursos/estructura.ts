import type { EstadoConvocatoria, Prisma } from '../generated/prisma/client.js';
import { conflicto, noEncontrado } from '../institucional/comun.js';

/**
 * Funciones compartidas con convocatorias (crear y duplicar): son funciones y no un servicio para que
 * `ConvocatoriasModule` no dependa de `CursosModule` (evita ciclos de módulos).
 */

/**
 * Bloquea la fila de la convocatoria con FOR SHARE (no impide otras escrituras de estructura, pero sí que
 * `cambiarEstado` la actualice hasta terminar la transacción) y devuelve su estado leído en esa misma consulta.
 */
export async function leerEstadoBloqueando(tx: Prisma.TransactionClient, convocatoriaId: string): Promise<EstadoConvocatoria> {
  const filas = await tx.$queryRaw<{ estado: EstadoConvocatoria }[]>`SELECT estado::text AS estado FROM convocatorias WHERE id = ${convocatoriaId} FOR SHARE`;
  if (!filas[0]) throw noEncontrado('La convocatoria no existe.');
  return filas[0].estado;
}

/** D-076 y D-078: el curso nace con la convocatoria y copia su nombre y descripción. */
export async function crearCursoDeConvocatoria(
  tx: Prisma.TransactionClient,
  convocatoria: { id: string; nombre: string; descripcion: string | null },
  origenId: string | null = null,
): Promise<string> {
  const curso = await tx.curso.create({
    data: { convocatoriaId: convocatoria.id, nombre: convocatoria.nombre, descripcion: convocatoria.descripcion, origenId },
    select: { id: true },
  });
  return curso.id;
}

/** D-079: copia módulos y asignaturas con ids nuevos y el mismo orden. Devuelve cuántos copió. */
export async function copiarEstructura(
  tx: Prisma.TransactionClient,
  origenCursoId: string,
  nuevoCursoId: string,
): Promise<{ modulos: number; asignaturas: number }> {
  const modulos = await tx.moduloCurso.findMany({
    where: { cursoId: origenCursoId },
    select: { id: true, nombre: true, descripcion: true, orden: true },
    orderBy: [{ orden: 'asc' }, { id: 'asc' }],
  });
  const nuevoId = new Map<string, string>();
  for (const m of modulos) {
    const copia = await tx.moduloCurso.create({
      data: { cursoId: nuevoCursoId, nombre: m.nombre, descripcion: m.descripcion, orden: m.orden },
      select: { id: true },
    });
    nuevoId.set(m.id, copia.id);
  }
  const asignaturas = await tx.asignatura.findMany({
    where: { cursoId: origenCursoId },
    select: { moduloId: true, nombre: true, descripcion: true, orden: true },
    orderBy: [{ orden: 'asc' }, { id: 'asc' }],
  });
  if (asignaturas.length) {
    await tx.asignatura.createMany({
      data: asignaturas.map((a) => ({
        cursoId: nuevoCursoId,
        moduloId: a.moduloId ? moduloCopiado(nuevoId, a.moduloId) : null,
        nombre: a.nombre,
        descripcion: a.descripcion,
        orden: a.orden,
      })),
    });
  }
  return { modulos: modulos.length, asignaturas: asignaturas.length };
}

/** Una asignatura nunca se copia «sin módulo» por una lectura inconsistente: se avisa para reintentar. */
function moduloCopiado(nuevoId: Map<string, string>, moduloId: string): string {
  const copia = nuevoId.get(moduloId);
  if (!copia) {
    throw conflicto('estructura-inconsistente', 'La estructura del curso de origen cambió mientras se copiaba. Inténtalo de nuevo.');
  }
  return copia;
}

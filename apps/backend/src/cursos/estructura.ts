import type { Prisma } from '../generated/prisma/client.js';

/**
 * Funciones compartidas con convocatorias (crear y duplicar): son funciones y no un servicio para que
 * `ConvocatoriasModule` no dependa de `CursosModule` (evita ciclos de módulos).
 */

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
        moduloId: a.moduloId ? (nuevoId.get(a.moduloId) ?? null) : null,
        nombre: a.nombre,
        descripcion: a.descripcion,
        orden: a.orden,
      })),
    });
  }
  return { modulos: modulos.length, asignaturas: asignaturas.length };
}

import type { AuditoriaService } from '../auditoria/auditoria.service.js';
import { estadoDeCurso } from '../cursos/estado.js';
import { Prisma, type EstadoConvocatoria } from '../generated/prisma/client.js';

/**
 * Funciones de grupos que usan otros módulos (matrículas), sueltas y con la transacción como parámetro para no crear
 * ciclos de módulos, como `finalizarAsignacionesVigentes`.
 */

/** D-112: con el curso En preparación o En curso se gestionan los grupos; Suspendido o Finalizado solo se consultan; Cancelado no da acceso. */
export type EstadoGestionGrupos = 'gestion' | 'lectura' | 'sin_acceso';

export function estadoGestionGrupos(estado: EstadoConvocatoria): EstadoGestionGrupos {
  switch (estadoDeCurso(estado)) {
    case 'en_preparacion':
    case 'en_curso':
      return 'gestion';
    case 'suspendido':
    case 'finalizado':
      return 'lectura';
    case 'cancelado':
      return 'sin_acceso';
  }
}

/**
 * D-108: al retirarse la matrícula, el estudiante sale de sus grupos y la pertenencia queda en el historial con sus fechas.
 * Se llama dentro de la transacción del retiro, DESPUÉS de actualizar la matrícula (que ya está bloqueada). Orden de bloqueos:
 * matrícula → grupos en orden de id; nunca el conjunto. Cada pertenencia cerrada deja su auditoría. Devuelve cuántas cerró.
 */
export async function cerrarPertenenciasDeMatricula(
  tx: Prisma.TransactionClient,
  auditoria: Pick<AuditoriaService, 'registrar'>,
  matriculaId: string,
  motivo: string,
  actor: { id: string; direccionIp?: string | null },
): Promise<number> {
  const abiertas = await tx.pertenenciaGrupo.findMany({
    where: { matriculaId, fechaFin: null },
    select: { id: true, grupoId: true, conjuntoId: true },
    orderBy: { id: 'asc' },
  });
  if (!abiertas.length) return 0;
  // Los mismos grupos en el mismo orden en todas las operaciones: así dos retiros o un movimiento no se cruzan (sin 40P01).
  const grupos = [...new Set(abiertas.map((p) => p.grupoId))].sort();
  await tx.$queryRaw`SELECT id FROM grupos WHERE id IN (${Prisma.join(grupos)}) ORDER BY id FOR UPDATE`;
  let cerradas = 0;
  for (const p of abiertas) {
    const { count } = await tx.pertenenciaGrupo.updateMany({
      where: { id: p.id, fechaFin: null },
      data: { fechaFin: new Date(), causaFin: 'retiro_matricula', motivoFin: motivo, finalizadoPorId: actor.id },
    });
    if (count !== 1) continue;
    cerradas += 1;
    await auditoria.registrar(
      {
        actorId: actor.id,
        accion: 'pertenencia_grupo.cerrada',
        recurso: 'pertenencia_grupo',
        recursoId: p.id,
        valorAnterior: { grupoId: p.grupoId, conjuntoId: p.conjuntoId, matriculaId },
        valorNuevo: { causaFin: 'retiro_matricula' },
        motivo,
        direccionIp: actor.direccionIp,
      },
      tx,
    );
  }
  return cerradas;
}

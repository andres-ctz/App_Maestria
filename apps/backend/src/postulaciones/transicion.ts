import type { Prisma, EstadoPostulacion } from '../generated/prisma/client.js';
import type { AuditoriaService } from '../auditoria/auditoria.service.js';
import type { AccionAuditoria } from '../auditoria/catalogo.js';
import { conflicto } from '../institucional/comun.js';
import type { Actor } from '../usuarios/usuarios.service.js';

/**
 * Cambia el estado de una postulación solo si nadie lo cambió entretanto, y deja historial y
 * auditoría en la misma transacción (§6.3). Lo usan postulaciones y admisiones.
 * Devuelve el id de la fila del historial, que identifica el hecho (p. ej. para su notificación).
 * `updateMany` no actualiza `@updatedAt`, por eso se asigna a mano.
 */
export async function transicionPostulacion(
  tx: Prisma.TransactionClient,
  auditoria: AuditoriaService,
  p: { id: string; estado: EstadoPostulacion },
  destino: EstadoPostulacion,
  actor: Actor,
  motivo: string | null,
  extra: Prisma.PostulacionUpdateManyMutationInput,
  accion: AccionAuditoria,
): Promise<string> {
  const { count } = await tx.postulacion.updateMany({
    where: { id: p.id, estado: p.estado },
    data: { estado: destino, actualizadoEn: new Date(), ...extra },
  });
  if (count !== 1) throw conflicto('estado-cambiado', 'La postulación cambió mientras tanto. Vuelve a cargarla.');
  const historial = await tx.historialPostulacion.create({ data: { postulacionId: p.id, estadoAnterior: p.estado, estadoNuevo: destino, actorId: actor.id, motivo } });
  await auditoria.registrar(
    {
      actorId: actor.id,
      accion,
      recurso: 'postulacion',
      recursoId: p.id,
      valorAnterior: { estado: p.estado },
      valorNuevo: { estado: destino },
      motivo,
      direccionIp: actor.direccionIp,
    },
    tx,
  );
  return historial.id;
}

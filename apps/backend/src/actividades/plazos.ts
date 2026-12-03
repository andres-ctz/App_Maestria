import type { AuditoriaService } from '../auditoria/auditoria.service.js';
import type { Prisma } from '../generated/prisma/client.js';

/**
 * Plazos por sujeto (fase C, D-168…D-178). Una concesión es la `nuevaFecha` de una solicitud APROBADA con alcance «seleccionados»;
 * su destinatario es una matrícula (actividad individual) o un grupo (grupal, D-169). Lo «para todos» ya está en el plazo general
 * vigente de la actividad. Aquí solo se leen y se asignan; quien decide el plazo es `plazoEfectivo` (`reglas.ts`).
 */
export interface ConcesionPlazo {
  matriculaId: string | null;
  grupoId: string | null;
  nuevaFecha: Date;
}

/** Quien entrega: una matrícula (individual) o un grupo (grupal; nulo si el estudiante no está en ningún grupo del conjunto). */
export interface SujetoPlazo {
  matriculaId?: string | null;
  grupoId?: string | null;
}

type Cliente = Pick<Prisma.TransactionClient, 'destinatarioPlazo'>;

/** Concesiones aprobadas de las actividades, en una sola consulta. */
export async function concesionesDeActividades(cliente: Cliente, actividadIds: string[]): Promise<Map<string, ConcesionPlazo[]>> {
  const mapa = new Map<string, ConcesionPlazo[]>();
  if (!actividadIds.length) return mapa;
  const filas = await cliente.destinatarioPlazo.findMany({
    where: { actividadId: { in: actividadIds }, solicitud: { estado: 'aprobada', alcance: 'seleccionados' } },
    select: { actividadId: true, matriculaId: true, grupoId: true, solicitud: { select: { nuevaFecha: true } } },
  });
  for (const f of filas) {
    const lista = mapa.get(f.actividadId) ?? [];
    lista.push({ matriculaId: f.matriculaId, grupoId: f.grupoId, nuevaFecha: f.solicitud.nuevaFecha });
    mapa.set(f.actividadId, lista);
  }
  return mapa;
}

/** Fechas de las concesiones que alcanzan al sujeto. */
export function concesionesDelSujeto(concesiones: ConcesionPlazo[] | undefined, sujeto: SujetoPlazo): Date[] {
  if (!concesiones?.length) return [];
  return concesiones
    .filter((c) => (sujeto.matriculaId && c.matriculaId === sujeto.matriculaId) || (sujeto.grupoId && c.grupoId === sujeto.grupoId))
    .map((c) => c.nuevaFecha);
}

/**
 * Cancela por el sistema (origen «sistema», sin usuario) las solicitudes de plazo PENDIENTES que cumplan el filtro, con su auditoría,
 * dentro de la transacción recibida. D-179: al finalizar o cancelar el curso; D-180: al conceder directamente quien ya tenía
 * solicitudes propias pendientes en la misma actividad. Devuelve cuántas canceló.
 */
export async function cancelarPendientesPorSistema(
  tx: Prisma.TransactionClient,
  auditoria: AuditoriaService,
  filtro: Prisma.SolicitudPlazoWhereInput,
  ahora: Date,
  contexto: { actorId: string | null; direccionIp?: string | null; razon: string },
): Promise<number> {
  const pendientes = await tx.solicitudPlazo.findMany({ where: { AND: [filtro, { estado: 'pendiente' }] }, select: { id: true, actividadId: true }, orderBy: { id: 'asc' } });
  let canceladas = 0;
  for (const s of pendientes) {
    // Solo si sigue pendiente: una resolución concurrente gana y esta no se toca.
    const { count } = await tx.solicitudPlazo.updateMany({ where: { id: s.id, estado: 'pendiente' }, data: { estado: 'cancelada', origenCancelacion: 'sistema', canceladoEn: ahora } });
    if (count !== 1) continue;
    canceladas += 1;
    await auditoria.registrar(
      {
        actorId: contexto.actorId,
        accion: 'plazo.cancelado',
        recurso: 'solicitud_plazo',
        recursoId: s.id,
        valorAnterior: { estado: 'pendiente' },
        valorNuevo: { estado: 'cancelada', origenCancelacion: 'sistema', actividadId: s.actividadId },
        motivo: contexto.razon,
        direccionIp: contexto.direccionIp,
      },
      tx,
    );
  }
  return canceladas;
}

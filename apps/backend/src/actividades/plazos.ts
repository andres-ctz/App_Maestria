import type { AuditoriaService } from '../auditoria/auditoria.service.js';
import type { Prisma } from '../generated/prisma/client.js';

/**
 * Plazos por sujeto (fase C, D-168…D-178; evaluaciones, D-245). Una concesión es la `nuevaFecha` (o, en «más tiempo», los
 * `minutosAdicionales`) de una solicitud APROBADA con alcance «seleccionados»; su destinatario es una matrícula (actividad individual o
 * evaluación) o un grupo (actividad grupal, D-169). Lo «para todos» ya está en el plazo general vigente. Aquí solo se leen y se
 * asignan; quien decide el plazo es `plazoEfectivo` (actividades) o `cierreEfectivo` (evaluaciones).
 */
export interface ConcesionPlazo {
  matriculaId: string | null;
  grupoId: string | null;
  /** Nulo solo en «más tiempo». */
  nuevaFecha: Date | null;
  /** Solo en «más tiempo». */
  minutosAdicionales: number | null;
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
    select: { actividadId: true, matriculaId: true, grupoId: true, solicitud: { select: { nuevaFecha: true, minutosAdicionales: true } } },
  });
  for (const f of filas) {
    const lista = mapa.get(f.actividadId!) ?? [];
    lista.push({ matriculaId: f.matriculaId, grupoId: f.grupoId, nuevaFecha: f.solicitud.nuevaFecha, minutosAdicionales: f.solicitud.minutosAdicionales });
    mapa.set(f.actividadId!, lista);
  }
  return mapa;
}

/**
 * Concesiones aprobadas (fecha o tiempo) de las evaluaciones, en una sola consulta (D-245, D-246). Con `matriculaIds`, solo las de esas
 * matrículas (lo que necesita quien consulta a un estudiante).
 */
export async function concesionesDeEvaluaciones(cliente: Cliente, evaluacionIds: string[], matriculaIds?: string[]): Promise<Map<string, ConcesionPlazo[]>> {
  const mapa = new Map<string, ConcesionPlazo[]>();
  if (!evaluacionIds.length || (matriculaIds && !matriculaIds.length)) return mapa;
  const filas = await cliente.destinatarioPlazo.findMany({
    where: { evaluacionId: { in: evaluacionIds }, ...(matriculaIds ? { matriculaId: { in: matriculaIds } } : {}), solicitud: { estado: 'aprobada', alcance: 'seleccionados' } },
    select: { evaluacionId: true, matriculaId: true, grupoId: true, solicitud: { select: { nuevaFecha: true, minutosAdicionales: true } } },
  });
  for (const f of filas) {
    const lista = mapa.get(f.evaluacionId!) ?? [];
    lista.push({ matriculaId: f.matriculaId, grupoId: f.grupoId, nuevaFecha: f.solicitud.nuevaFecha, minutosAdicionales: f.solicitud.minutosAdicionales });
    mapa.set(f.evaluacionId!, lista);
  }
  return mapa;
}

const alcanza = (c: ConcesionPlazo, sujeto: SujetoPlazo) => !!((sujeto.matriculaId && c.matriculaId === sujeto.matriculaId) || (sujeto.grupoId && c.grupoId === sujeto.grupoId));

/** Fechas de las concesiones que alcanzan al sujeto (las de «más tiempo» no llevan fecha). */
export function concesionesDelSujeto(concesiones: ConcesionPlazo[] | undefined, sujeto: SujetoPlazo): Date[] {
  if (!concesiones?.length) return [];
  return concesiones.filter((c) => c.nuevaFecha && alcanza(c, sujeto)).map((c) => c.nuevaFecha!);
}

/** Minutos de las concesiones de «más tiempo» que alcanzan al sujeto (D-246). */
export function minutosDelSujeto(concesiones: ConcesionPlazo[] | undefined, sujeto: SujetoPlazo): number[] {
  if (!concesiones?.length) return [];
  return concesiones.filter((c) => c.minutosAdicionales !== null && alcanza(c, sujeto)).map((c) => c.minutosAdicionales!);
}

/**
 * Cancela por el sistema (origen «sistema», sin usuario) las solicitudes de plazo PENDIENTES que cumplan el filtro, con su auditoría,
 * dentro de la transacción recibida. D-179: al finalizar o cancelar el curso; D-180: al conceder directamente quien ya tenía
 * solicitudes propias pendientes en la misma actividad o evaluación (D-245). Devuelve cuántas canceló.
 */
export async function cancelarPendientesPorSistema(
  tx: Prisma.TransactionClient,
  auditoria: AuditoriaService,
  filtro: Prisma.SolicitudPlazoWhereInput,
  ahora: Date,
  contexto: { actorId: string | null; direccionIp?: string | null; razon: string },
): Promise<number> {
  const pendientes = await tx.solicitudPlazo.findMany({ where: { AND: [filtro, { estado: 'pendiente' }] }, select: { id: true, actividadId: true, evaluacionId: true, actividad: { select: { asignatura: { select: { curso: { select: { convocatoria: { select: { programaId: true } } } } } } } }, evaluacion: { select: { asignatura: { select: { curso: { select: { convocatoria: { select: { programaId: true } } } } } } } } }, orderBy: { id: 'asc' } });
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
        programaId: (s.actividad?.asignatura ?? s.evaluacion?.asignatura)?.curso.convocatoria.programaId ?? null,
        valorAnterior: { estado: 'pendiente' },
        valorNuevo: { estado: 'cancelada', origenCancelacion: 'sistema', ...(s.actividadId ? { actividadId: s.actividadId } : { evaluacionId: s.evaluacionId }) },
        motivo: contexto.razon,
        direccionIp: contexto.direccionIp,
      },
      tx,
    );
  }
  return canceladas;
}

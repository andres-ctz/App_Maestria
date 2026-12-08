import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { anonimizableAutomaticamente, DIAS_TOKENS_CUENTA, postulacionVencida, restarAnios, restarDias, restarMeses, type DatosPostulacion, type Plazos } from './reglas.js';

/** Cliente de Prisma o de una transacción: la tarea vuelve a comprobar a los candidatos dentro de la transacción que los modifica. */
export type Cliente = Prisma.TransactionClient;

/**
 * Acota la retención a datos concretos. Solo lo usan las pruebas, para no tocar los datos del escenario de demostración ni los del
 * seed; en producción no se pasa y la tarea alcanza a todo. `usuarioIds` limita postulaciones, cuentas, sesiones, tokens, notificaciones
 * y archivos subidos; `prefijoEventos` limita los eventos de notificación (sin él, ninguno).
 */
export interface Alcance {
  usuarioIds: string[];
  prefijoEventos?: string;
}

export interface ArchivoCandidato {
  id: string;
  claveAlmacenamiento: string;
  formato: string;
}

export interface PostulacionCandidata {
  id: string;
  programaId: string;
  postulanteId: string;
  archivos: ArchivoCandidato[];
}

export interface Opciones {
  cliente?: Cliente;
  /** Solo estos identificadores (para volver a comprobarlos dentro de una transacción). */
  ids?: string[];
  tope?: number;
}

export interface ResumenRetencion {
  documentos: { postulaciones: number; archivos: number } | null;
  archivosSueltos: number | null;
  anonimizaciones: number | null;
  sesiones: number | null;
  enlacesCuenta: number | null;
  notificaciones: { envios: number; notificaciones: number; eventos: number } | null;
}

const PAGINA = 500;

/** Filtro de identificador de una página: después del cursor y, si se piden, solo entre los `ids` que además estén en `permitidos`. */
function filtroId(cursor?: string, ids?: string[], permitidos?: string[]): Prisma.StringFilter {
  const filtro: Prisma.StringFilter = {};
  if (cursor) filtro.gt = cursor;
  const lista = ids && permitidos ? ids.filter((i) => permitidos.includes(i)) : (ids ?? permitidos);
  if (lista) filtro.in = lista;
  return filtro;
}

const SELECCION_DATOS = {
  estado: true,
  enviadaEn: true,
  creadoEn: true,
  historial: { select: { creadoEn: true }, orderBy: { creadoEn: 'desc' }, take: 1 },
  matricula: { select: { id: true } },
  convocatoria: { select: { estado: true, cerradaEn: true, canceladaEn: true, actualizadoEn: true, programaId: true } },
} as const satisfies Prisma.PostulacionSelect;

type FilaDatos = Prisma.PostulacionGetPayload<{ select: typeof SELECCION_DATOS }>;

function aDatos(p: FilaDatos): DatosPostulacion {
  return {
    estado: p.estado,
    enviadaEn: p.enviadaEn,
    creadoEn: p.creadoEn,
    ultimoCambioEn: p.historial[0]?.creadoEn ?? null,
    tieneMatricula: p.matricula !== null,
    convocatoria: { estado: p.convocatoria.estado, cerradaEn: p.convocatoria.cerradaEn, canceladaEn: p.convocatoria.canceladaEn, actualizadoEn: p.convocatoria.actualizadoEn },
  };
}

/**
 * Qué datos entran en cada plazo de retención. La vista previa y la tarea usan estas mismas consultas: lo que se muestra es lo que se
 * borra. Las reglas están en `reglas.ts`; aquí solo se filtra grueso en la base y se decide con ellas.
 */
@Injectable()
export class CandidatosRetencion {
  constructor(private readonly prisma: PrismaService) {}

  /** Postulaciones de D-402 vencidas (D-403) que todavía tienen algún archivo sin eliminar. Nunca las que tienen matrícula. */
  async postulacionesConDocumentos(ahora: Date, plazos: Plazos, alcance?: Alcance, opciones: Opciones = {}): Promise<PostulacionCandidata[]> {
    if (plazos.documentosAnios === null) return [];
    const corte = restarAnios(ahora, plazos.documentosAnios);
    const cliente = opciones.cliente ?? this.prisma;
    const tope = opciones.tope ?? Infinity;
    const encontradas: PostulacionCandidata[] = [];
    let cursor: string | undefined;
    for (;;) {
      const filas = await cliente.postulacion.findMany({
        where: {
          id: filtroId(cursor, opciones.ids),
          ...(alcance ? { postulanteId: { in: alcance.usuarioIds } } : {}),
          convocatoria: { estado: { in: ['cerrada', 'cancelada'] } },
          matricula: { is: null },
          documentos: { some: { archivos: { some: { archivo: { estado: { not: 'eliminado' } } } } } },
        },
        select: {
          id: true,
          postulanteId: true,
          ...SELECCION_DATOS,
          documentos: { select: { archivos: { where: { archivo: { estado: { not: 'eliminado' } } }, select: { archivo: { select: { id: true, claveAlmacenamiento: true, formato: true } } } } } },
        },
        orderBy: { id: 'asc' },
        take: PAGINA,
      });
      for (const f of filas) {
        if (!postulacionVencida(aDatos(f), corte)) continue;
        encontradas.push({ id: f.id, programaId: f.convocatoria.programaId, postulanteId: f.postulanteId, archivos: f.documentos.flatMap((d) => d.archivos.map((a) => a.archivo)) });
        if (encontradas.length >= tope) return encontradas;
      }
      if (filas.length < PAGINA) return encontradas;
      cursor = filas[filas.length - 1]!.id;
    }
  }

  /**
   * Archivos de borradores descartados que quedaron sueltos (D-402): se localizan por la auditoría de `postulacion.borrador_descartado`, que
   * guarda sus identificadores. Con `corte`, solo los descartados antes de esa fecha; con `usuarioIds`, solo los subidos por esas personas.
   */
  async archivosSueltos(ahora: Date, plazos: Plazos | null, usuarioIds?: string[], opciones: Opciones & { sinPlazo?: boolean } = {}): Promise<ArchivoCandidato[]> {
    if (usuarioIds && usuarioIds.length === 0) return [];
    let desde: Prisma.Sql = Prisma.empty;
    if (!opciones.sinPlazo) {
      if (!plazos || plazos.documentosAnios === null) return [];
      desde = Prisma.sql`AND au.creado_en < ${restarAnios(ahora, plazos.documentosAnios)}`;
    }
    const cliente = opciones.cliente ?? this.prisma;
    const de = usuarioIds ? Prisma.sql`AND a.subido_por_id IN (${Prisma.join(usuarioIds)})` : Prisma.empty;
    const ids = opciones.ids ? Prisma.sql`AND a.id IN (${Prisma.join(opciones.ids)})` : Prisma.empty;
    if (opciones.ids && opciones.ids.length === 0) return [];
    const limite = Number.isFinite(opciones.tope ?? Infinity) ? Prisma.sql`LIMIT ${opciones.tope}` : Prisma.empty;
    return cliente.$queryRaw<ArchivoCandidato[]>(Prisma.sql`
      SELECT DISTINCT a.id, a.clave_almacenamiento AS "claveAlmacenamiento", a.formato
      FROM auditorias au
      CROSS JOIN LATERAL jsonb_array_elements_text(
        CASE WHEN jsonb_typeof(au.valor_anterior->'archivos') = 'array' THEN au.valor_anterior->'archivos' ELSE '[]'::jsonb END
      ) AS x(archivo_id)
      JOIN archivos a ON a.id = x.archivo_id
      WHERE au.accion = 'postulacion.borrador_descartado'
        AND a.estado::text <> 'eliminado'
        AND NOT EXISTS (SELECT 1 FROM archivos_documento ad WHERE ad.archivo_id = a.id)
        ${desde} ${de} ${ids}
      ORDER BY a.id ${limite}`);
  }

  /** Cuentas que la anonimización automática alcanza (D-405). */
  async usuariosAnonimizables(ahora: Date, plazos: Plazos, alcance?: Alcance, opciones: Opciones = {}): Promise<string[]> {
    if (plazos.anonimizacionAnios === null) return [];
    const corte = restarAnios(ahora, plazos.anonimizacionAnios);
    const cliente = opciones.cliente ?? this.prisma;
    const tope = opciones.tope ?? Infinity;
    const encontrados: string[] = [];
    let cursor: string | undefined;
    for (;;) {
      const filas = await cliente.usuario.findMany({
        where: {
          id: filtroId(cursor, opciones.ids, alcance?.usuarioIds),
          anonimizadoEn: null,
          protegida: false,
          matriculas: { none: {} },
          roles: { every: { rol: 'postulante' } },
          postulaciones: { some: { convocatoria: { estado: { in: ['cerrada', 'cancelada'] } } } },
        },
        select: { id: true, protegida: true, anonimizadoEn: true, roles: { select: { rol: true } }, postulaciones: { select: SELECCION_DATOS } },
        orderBy: { id: 'asc' },
        take: PAGINA,
      });
      for (const u of filas) {
        const cumple = anonimizableAutomaticamente(
          { protegida: u.protegida, anonimizadoEn: u.anonimizadoEn, roles: u.roles.map((r) => r.rol), matriculas: 0, postulaciones: u.postulaciones.map(aDatos) },
          corte,
        );
        if (!cumple) continue;
        encontrados.push(u.id);
        if (encontrados.length >= tope) return encontrados;
      }
      if (filas.length < PAGINA) return encontrados;
      cursor = filas[filas.length - 1]!.id;
    }
  }

  // ----------------------------------------------------------------------------- sesiones, tokens y notificaciones

  dondeSesiones(ahora: Date, plazos: Plazos, alcance?: Alcance): Prisma.SesionWhereInput | null {
    if (plazos.sesionesDias === null) return null;
    const corte = restarDias(ahora, plazos.sesionesDias);
    return { ...(alcance ? { usuarioId: { in: alcance.usuarioIds } } : {}), OR: [{ revocadaEn: { lt: corte } }, { revocadaEn: null, ultimaActividadEn: { lt: corte } }] };
  }

  /** Tokens usados o vencidos hace más de 90 días (D-407). Van con el plazo de las sesiones: sin él se conservan. */
  dondeEnlacesCuenta(ahora: Date, plazos: Plazos, alcance?: Alcance): Prisma.TokenCuentaWhereInput | null {
    if (plazos.sesionesDias === null) return null;
    const corte = restarDias(ahora, DIAS_TOKENS_CUENTA);
    return { ...(alcance ? { usuarioId: { in: alcance.usuarioIds } } : {}), OR: [{ usadoEn: { lt: corte } }, { usadoEn: null, expiraEn: { lt: corte } }] };
  }

  /** Orden de D-408: primero los envíos (los pendientes se respetan), luego las notificaciones sin envíos pendientes y al final los eventos ya procesados sin notificaciones. */
  dondeNotificaciones(ahora: Date, plazos: Plazos, alcance?: Alcance): { envios: Prisma.EnvioNotificacionWhereInput; notificaciones: Prisma.NotificacionWhereInput; eventos: Prisma.EventoNotificacionWhereInput } | null {
    if (plazos.notificacionesMeses === null) return null;
    const corte = restarMeses(ahora, plazos.notificacionesMeses);
    const deUsuarios = alcance ? { usuarioId: { in: alcance.usuarioIds } } : {};
    const borrable = { creadaEn: { lt: corte }, envios: { none: { estado: 'pendiente' as const } } };
    return {
      envios: { estado: { not: 'pendiente' }, notificacion: { creadaEn: { lt: corte }, ...deUsuarios } },
      notificaciones: { ...borrable, ...deUsuarios },
      eventos: {
        procesadoEn: { not: null, lt: corte },
        creadoEn: { lt: corte },
        notificaciones: { every: { ...borrable } },
        ...(alcance ? { claveEvento: { startsWith: alcance.prefijoEventos ?? '\u0000sin-eventos' } } : {}),
      },
    };
  }

  /** Cuántos registros se borrarían o anonimizarían hoy con estos plazos (D-413). No modifica nada. */
  async resumen(ahora: Date, plazos: Plazos, alcance?: Alcance): Promise<ResumenRetencion> {
    const postulaciones = plazos.documentosAnios === null ? null : await this.postulacionesConDocumentos(ahora, plazos, alcance);
    const sueltos = plazos.documentosAnios === null ? null : await this.archivosSueltos(ahora, plazos, alcance?.usuarioIds);
    const anonimizaciones = plazos.anonimizacionAnios === null ? null : (await this.usuariosAnonimizables(ahora, plazos, alcance)).length;
    const sesiones = this.dondeSesiones(ahora, plazos, alcance);
    const enlaces = this.dondeEnlacesCuenta(ahora, plazos, alcance);
    const notif = this.dondeNotificaciones(ahora, plazos, alcance);
    return {
      documentos: postulaciones ? { postulaciones: postulaciones.length, archivos: postulaciones.reduce((n, p) => n + p.archivos.length, 0) } : null,
      archivosSueltos: sueltos ? sueltos.length : null,
      anonimizaciones,
      sesiones: sesiones ? await this.prisma.sesion.count({ where: sesiones }) : null,
      enlacesCuenta: enlaces ? await this.prisma.tokenCuenta.count({ where: enlaces }) : null,
      notificaciones: notif
        ? {
            envios: await this.prisma.envioNotificacion.count({ where: notif.envios }),
            notificaciones: await this.prisma.notificacion.count({ where: notif.notificaciones }),
            eventos: await this.prisma.eventoNotificacion.count({ where: notif.eventos }),
          }
        : null,
    };
  }
}

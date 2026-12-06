import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { type FechaHoraVista, fechaHoraVista, finDelDiaEnZona, instanteEnZona } from '../comun/zona-horaria.js';
import type { CanalNotificacion, CategoriaNotificacion, EstadoEnvioNotificacion, Prisma, TipoNotificacion } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CATALOGO, debeNotificar, enlaceSeguro } from './catalogo.js';
import type { FiltroHistorialDto } from './dto.js';

export interface EventoEmitido {
  tipo: TipoNotificacion;
  /** Única por hecho: da idempotencia (p. ej. `evaluacion.invalidada:<id>`). */
  claveEvento: string;
  recurso: string;
  recursoId: string;
  /** Solo identificadores: nada sensible (D-297). */
  datos: Prisma.InputJsonObject;
}

/** Cliente de Prisma o de una transacción: el evento se escribe en la misma transacción que el cambio. */
type ClienteEscritura = Pick<PrismaService, 'eventoNotificacion'>;

export interface NotificacionVista {
  id: string;
  tipo: TipoNotificacion;
  categoria: CategoriaNotificacion;
  titulo: string;
  cuerpo: string;
  enlace: string | null;
  creadaEn: FechaHoraVista;
  leida: boolean;
}

export interface CanalHistorial {
  canal: CanalNotificacion;
  estado: EstadoEnvioNotificacion;
  intentos: number;
  ultimoIntentoEn: FechaHoraVista | null;
  siguienteIntentoEn: FechaHoraVista | null;
  error: string | null;
}

export interface HistorialVista {
  id: string;
  destinatario: { id: string; nombres: string; apellidos: string; correo: string };
  tipo: TipoNotificacion;
  categoria: CategoriaNotificacion;
  evento: { id: string; claveEvento: string; recurso: string; recursoId: string };
  creadaEn: FechaHoraVista;
  /** Una fila por canal: la interna siempre «enviado» (la propia notificación); el correo, según su envío. */
  canales: CanalHistorial[];
}

/** Escribe el evento con el cliente dado (una transacción). Repetir la misma clave no hace nada. */
export async function escribirEvento(cliente: ClienteEscritura, evento: EventoEmitido): Promise<void> {
  await cliente.eventoNotificacion.createMany({
    data: [{ tipo: evento.tipo, claveEvento: evento.claveEvento, recurso: evento.recurso, recursoId: evento.recursoId, datos: evento.datos }],
    skipDuplicates: true,
  });
}

const MAX_INTENTOS = 5;
const LOTE = 100;

/** Notificaciones (§14; D-290…D-305). Fase A: bandeja de salida, procesador y canal interno. */
@Injectable()
export class NotificacionesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificacionesService.name);
  private temporizador?: NodeJS.Timeout;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    const ejecutar = () => this.procesarPendientes().catch((error: unknown) => this.logger.error('No se pudieron procesar los eventos de notificación', error));
    void ejecutar();
    this.temporizador = setInterval(ejecutar, 60_000);
    this.temporizador.unref();
  }

  onModuleDestroy(): void {
    if (this.temporizador) clearInterval(this.temporizador);
  }

  // ================================================================================ emisión

  /** Inserta el evento en la bandeja de salida, dentro de la transacción del llamador. Repetir la misma clave no hace nada. */
  async emitir(evento: EventoEmitido, cliente: ClienteEscritura = this.prisma): Promise<void> {
    await escribirEvento(cliente, evento);
  }

  // ================================================================================ procesador

  /**
   * Convierte los eventos pendientes en notificaciones. Cada evento se reclama en su propia transacción con
   * `FOR UPDATE SKIP LOCKED` (dos procesadores no toman el mismo). Los destinatarios se resuelven ahora (D-305). Un evento que falla
   * suma un intento y se reintenta en la siguiente pasada hasta agotar los intentos.
   */
  async procesarPendientes(): Promise<{ eventos: number; notificaciones: number }> {
    const fallidos: string[] = [];
    let eventos = 0;
    let notificaciones = 0;
    // En pruebas se vacía la bandeja: varias suites emiten eventos que no limpian y no pueden depender del orden del lote.
    const limite = process.env.NODE_ENV === 'test' ? Number.POSITIVE_INFINITY : LOTE;
    while (eventos + fallidos.length < limite) {
      try {
        const creadas = await this.prisma.$transaction(async (tx) => {
          const [fila] = await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM eventos_notificacion
            WHERE procesado_en IS NULL AND intentos < ${MAX_INTENTOS} AND id <> ALL(${fallidos}::text[])
            ORDER BY creado_en, id LIMIT 1 FOR UPDATE SKIP LOCKED`;
          if (!fila) return null;
          try {
            return await this.procesarEvento(tx, fila.id);
          } catch (error) {
            fallidos.push(fila.id);
            throw Object.assign(error instanceof Error ? error : new Error(String(error)), { eventoId: fila.id });
          }
        });
        if (creadas === null) break;
        eventos += 1;
        notificaciones += creadas;
      } catch (error) {
        const eventoId = (error as { eventoId?: string }).eventoId;
        if (!eventoId) throw error;
        const mensaje = (error instanceof Error ? error.message : String(error)).slice(0, 500);
        await this.prisma.eventoNotificacion.update({ where: { id: eventoId }, data: { intentos: { increment: 1 }, error: mensaje } });
      }
    }
    return { eventos, notificaciones };
  }

  private async procesarEvento(tx: Prisma.TransactionClient, eventoId: string): Promise<number> {
    const evento = await tx.eventoNotificacion.findUniqueOrThrow({ where: { id: eventoId } });
    const definicion = CATALOGO[evento.tipo];
    let creadas = 0;
    if (definicion.activo) {
      const datos = evento.datos as Record<string, unknown>;
      const institucion = await tx.configuracionTipoNotificacion.findUnique({ where: { categoria: definicion.categoria }, select: { activo: true } });
      if (debeNotificar(institucion?.activo, undefined)) {
        const candidatos = await definicion.destinatarios(tx, datos);
        const activos = candidatos.length
          ? (await tx.usuario.findMany({ where: { id: { in: candidatos }, estado: 'activo' }, select: { id: true } })).map((u) => u.id)
          : [];
        const preferencias = activos.length
          ? await tx.preferenciaNotificacion.findMany({ where: { usuarioId: { in: activos }, categoria: definicion.categoria }, select: { usuarioId: true, canal: true, activo: true } })
          : [];
        const preferencia = new Map(preferencias.filter((p) => p.canal === 'interna').map((p) => [p.usuarioId, p.activo]));
        const preferenciaCorreo = new Map(preferencias.filter((p) => p.canal === 'correo').map((p) => [p.usuarioId, p.activo]));
        const enlace = enlaceSeguro(definicion.enlace(datos));
        const filas = activos.filter((id) => debeNotificar(institucion?.activo, preferencia.get(id))).map((usuarioId) => ({ eventoId, usuarioId, tipo: evento.tipo, titulo: definicion.titulo, cuerpo: definicion.cuerpo, enlace }));
        if (filas.length) creadas = (await tx.notificacion.createMany({ data: filas, skipDuplicates: true })).count;
        // Canal correo (D-291): institución Y preferencia de correo activas. El envío queda pendiente; lo manda EnviosCorreoService (D-298).
        const paraCorreo = definicion.canales.includes('correo') ? filas.filter((f) => debeNotificar(institucion?.activo, preferenciaCorreo.get(f.usuarioId))).map((f) => f.usuarioId) : [];
        if (paraCorreo.length) {
          const notificacionesCorreo = await tx.notificacion.findMany({ where: { eventoId, tipo: evento.tipo, usuarioId: { in: paraCorreo } }, select: { id: true } });
          await tx.envioNotificacion.createMany({ data: notificacionesCorreo.map((n) => ({ notificacionId: n.id, canal: 'correo' as const })), skipDuplicates: true });
        }
      }
    }
    await tx.eventoNotificacion.update({ where: { id: eventoId }, data: { procesadoEn: new Date(), error: null } });
    return creadas;
  }

  // ================================================================================ bandeja de la persona

  async listar(usuarioId: string, filtros: { soloNoLeidas?: boolean; pagina?: number; tamano?: number }) {
    const pagina = filtros.pagina ?? 1;
    const tamano = filtros.tamano ?? 20;
    const where: Prisma.NotificacionWhereInput = { usuarioId, ...(filtros.soloNoLeidas ? { leidaEn: null } : {}) };
    const [total, filas] = await Promise.all([
      this.prisma.notificacion.count({ where }),
      this.prisma.notificacion.findMany({ where, orderBy: [{ creadaEn: 'desc' }, { id: 'desc' }], skip: (pagina - 1) * tamano, take: tamano }),
    ]);
    const notificaciones: NotificacionVista[] = filas.map((n) => ({
      id: n.id,
      tipo: n.tipo,
      categoria: CATALOGO[n.tipo].categoria,
      titulo: n.titulo,
      cuerpo: n.cuerpo,
      enlace: n.enlace,
      creadaEn: fechaHoraVista(n.creadaEn),
      leida: n.leidaEn !== null,
    }));
    return { notificaciones, total, pagina, tamano };
  }

  async contador(usuarioId: string): Promise<{ sinLeer: number }> {
    return { sinLeer: await this.prisma.notificacion.count({ where: { usuarioId, leidaEn: null } }) };
  }

  /** Marca leída (solo la primera vez) y devuelve el enlace. De otra persona o inexistente: 404. */
  async abrir(usuarioId: string, id: string): Promise<{ enlace: string | null }> {
    await this.prisma.notificacion.updateMany({ where: { id, usuarioId, leidaEn: null }, data: { leidaEn: new Date() } });
    const n = await this.prisma.notificacion.findFirst({ where: { id, usuarioId }, select: { enlace: true } });
    if (!n) throw new NotFoundException({ error: 'notificacion-no-encontrada', message: 'No se encontró la notificación.' });
    return { enlace: n.enlace };
  }

  // ================================================================================ historial (§14.5, solo administrador)

  /**
   * Historial de notificaciones con el resultado de cada canal. Una fila por notificación; cada canal lleva su estado, intentos y error.
   * Una notificación coincide con los filtros de canal y estado si alguno de sus canales cumple ambos (la interna cuenta como «enviado»).
   */
  async historial(filtros: FiltroHistorialDto) {
    const pagina = filtros.pagina ?? 1;
    const tamano = filtros.tamano ?? 20;
    const y: Prisma.NotificacionWhereInput[] = [];
    const texto = filtros.usuario?.trim();
    if (texto) {
      y.push({ usuario: { OR: [{ correo: { contains: texto, mode: 'insensitive' } }, { nombres: { contains: texto, mode: 'insensitive' } }, { apellidos: { contains: texto, mode: 'insensitive' } }] } });
    }
    if (filtros.tipo && !(filtros.tipo in CATALOGO)) throw new BadRequestException({ error: 'tipo-no-valido', message: 'El tipo de notificación no es válido.' });
    if (filtros.tipo) y.push({ tipo: filtros.tipo as TipoNotificacion });
    if (filtros.categoria) y.push({ tipo: { in: (Object.keys(CATALOGO) as TipoNotificacion[]).filter((t) => CATALOGO[t].categoria === filtros.categoria) } });
    const desde = filtros.desde ? instanteEnZona(`${filtros.desde}T00:00`) : undefined;
    const hasta = filtros.hasta && instanteEnZona(`${filtros.hasta}T00:00`) ? finDelDiaEnZona(new Date(`${filtros.hasta}T00:00:00Z`)) : undefined;
    if ((filtros.desde && !desde) || (filtros.hasta && !hasta)) throw new BadRequestException({ error: 'fecha-no-valida', message: 'La fecha no es válida.' });
    if (desde || hasta) y.push({ creadaEn: { ...(desde ? { gte: desde } : {}), ...(hasta ? { lt: hasta } : {}) } });
    if (filtros.canal || filtros.estado) {
      const alternativas: Prisma.NotificacionWhereInput[] = [];
      if (filtros.canal !== 'correo' && (!filtros.estado || filtros.estado === 'enviado')) alternativas.push({});
      if (filtros.canal !== 'interna') alternativas.push({ envios: { some: { canal: 'correo', ...(filtros.estado ? { estado: filtros.estado } : {}) } } });
      y.push(alternativas.length ? { OR: alternativas } : { id: { in: [] } });
    }
    const where: Prisma.NotificacionWhereInput = { AND: y };
    const [total, filas] = await Promise.all([
      this.prisma.notificacion.count({ where }),
      this.prisma.notificacion.findMany({
        where,
        orderBy: [{ creadaEn: 'desc' }, { id: 'desc' }],
        skip: (pagina - 1) * tamano,
        take: tamano,
        select: {
          id: true,
          tipo: true,
          creadaEn: true,
          usuario: { select: { id: true, nombres: true, apellidos: true, correo: true } },
          evento: { select: { id: true, claveEvento: true, recurso: true, recursoId: true } },
          envios: { select: { canal: true, estado: true, intentos: true, ultimoIntentoEn: true, siguienteIntentoEn: true, error: true } },
        },
      }),
    ]);
    const historial: HistorialVista[] = filas.map((n) => ({
      id: n.id,
      destinatario: n.usuario,
      tipo: n.tipo,
      categoria: CATALOGO[n.tipo].categoria,
      evento: n.evento,
      creadaEn: fechaHoraVista(n.creadaEn),
      canales: [
        { canal: 'interna', estado: 'enviado', intentos: 1, ultimoIntentoEn: fechaHoraVista(n.creadaEn), siguienteIntentoEn: null, error: null },
        ...n.envios.map((e) => ({
          canal: e.canal,
          estado: e.estado,
          intentos: e.intentos,
          ultimoIntentoEn: e.ultimoIntentoEn ? fechaHoraVista(e.ultimoIntentoEn) : null,
          siguienteIntentoEn: e.siguienteIntentoEn ? fechaHoraVista(e.siguienteIntentoEn) : null,
          error: e.error,
        })),
      ],
    }));
    return { historial, total, pagina, tamano };
  }
}

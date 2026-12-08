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
/** Eventos por pasada (M3: las pruebas pasan su propio tamaño). */
export const LOTE_EVENTOS = 100;
/** Si una pasada llena el lote, se repite enseguida; este es el tope de pasadas seguidas por cada tic del temporizador. */
const MAX_PASADAS_SEGUIDAS = 10;

/** Notificaciones (§14; D-290…D-305). Fase A: bandeja de salida, procesador y canal interno. */
@Injectable()
export class NotificacionesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificacionesService.name);
  private temporizador?: NodeJS.Timeout;
  /** Evita solapar pasadas del temporizador si una tarda más que el intervalo. */
  private enMarcha = false;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    const ejecutar = async () => {
      if (this.enMarcha) return;
      this.enMarcha = true;
      try {
        await this.procesarVarias();
      } catch (error) {
        this.logger.error('No se pudieron procesar los eventos de notificación', error);
      } finally {
        this.enMarcha = false;
      }
    };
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

  /** Repite la pasada mientras llene el lote (hasta `maxPasadas`): un pico de eventos no espera al siguiente tic del temporizador. */
  async procesarVarias(lote: number = LOTE_EVENTOS, maxPasadas: number = MAX_PASADAS_SEGUIDAS): Promise<{ eventos: number; notificaciones: number; pasadas: number }> {
    const total = { eventos: 0, notificaciones: 0, pasadas: 0 };
    for (let i = 0; i < maxPasadas; i += 1) {
      const r = await this.procesarPendientes(lote);
      total.eventos += r.eventos;
      total.notificaciones += r.notificaciones;
      total.pasadas += 1;
      if (r.eventos + r.fallidos < lote) break;
    }
    return total;
  }

  /**
   * Convierte los eventos pendientes en notificaciones. Cada evento se reclama en su propia transacción con
   * `FOR UPDATE SKIP LOCKED` (dos procesadores no toman el mismo). Los destinatarios se resuelven ahora (D-305). Un evento que falla
   * suma un intento y se reintenta en la siguiente pasada hasta agotar los intentos
   * (entonces queda registrado con error y se cuenta como «evento fallido» en el historial). Un evento que aún no debe avisar (publicación
   * programada) se deja pendiente sin sumar intento. `lote`: máximo de eventos por pasada.
   */
  async procesarPendientes(lote: number = LOTE_EVENTOS): Promise<{ eventos: number; notificaciones: number; fallidos: number; diferidos: number }> {
    const fallidos: string[] = [];
    const diferidos: string[] = [];
    let eventos = 0;
    let notificaciones = 0;
    while (eventos + fallidos.length < lote) {
      try {
        const resultado = await this.prisma.$transaction(async (tx) => {
          const [fila] = await tx.$queryRaw<{ id: string }[]>`
            SELECT id FROM eventos_notificacion
            WHERE procesado_en IS NULL AND intentos < ${MAX_INTENTOS} AND id <> ALL(${[...fallidos, ...diferidos]}::text[])
            ORDER BY creado_en, id LIMIT 1 FOR UPDATE SKIP LOCKED`;
          if (!fila) return null;
          try {
            return { id: fila.id, creadas: await this.procesarEvento(tx, fila.id) };
          } catch (error) {
            fallidos.push(fila.id);
            throw Object.assign(error instanceof Error ? error : new Error(String(error)), { eventoId: fila.id });
          }
        });
        if (resultado === null) break;
        if (resultado.creadas === 'diferido') {
          diferidos.push(resultado.id);
          continue;
        }
        eventos += 1;
        notificaciones += resultado.creadas;
      } catch (error) {
        const eventoId = (error as { eventoId?: string }).eventoId;
        if (!eventoId) throw error;
        const mensaje = (error instanceof Error ? error.message : String(error)).slice(0, 500);
        const { intentos, tipo, claveEvento } = await this.prisma.eventoNotificacion.update({
          where: { id: eventoId },
          data: { intentos: { increment: 1 }, error: mensaje },
          select: { intentos: true, tipo: true, claveEvento: true },
        });
        if (intentos >= MAX_INTENTOS) this.logger.error(`El evento de notificación ${claveEvento} (${tipo}) agotó ${MAX_INTENTOS} intentos y no se procesará más: ${mensaje}`);
      }
    }
    return { eventos, notificaciones, fallidos: fallidos.length, diferidos: diferidos.length };
  }

  private async procesarEvento(tx: Prisma.TransactionClient, eventoId: string): Promise<number | 'diferido'> {
    const evento = await tx.eventoNotificacion.findUniqueOrThrow({ where: { id: eventoId } });
    const definicion = CATALOGO[evento.tipo];
    let creadas = 0;
    if (definicion.activo) {
      const datos = evento.datos as Record<string, unknown>;
      // Publicación programada: mientras no sea visible para el estudiante, el evento sigue pendiente (sin sumar intento).
      if (definicion.listoEn && ((await definicion.listoEn(tx, datos))?.getTime() ?? 0) > Date.now()) return 'diferido';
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
        // Canales independientes (D-291, D-317): cada uno exige institución Y su propia preferencia. Con el interno apagado y el correo activo,
        // la notificación existe solo para enviar el correo (`soloCorreo`) y no aparece en la bandeja ni en el contador.
        const paraCorreo = definicion.canales.includes('correo') ? activos.filter((id) => debeNotificar(institucion?.activo, preferenciaCorreo.get(id))) : [];
        const conCorreo = new Set(paraCorreo);
        const filas = activos
          .map((usuarioId) => ({ usuarioId, interna: debeNotificar(institucion?.activo, preferencia.get(usuarioId)) }))
          .filter((f) => f.interna || conCorreo.has(f.usuarioId))
          .map((f) => ({ eventoId, usuarioId: f.usuarioId, tipo: evento.tipo, titulo: definicion.titulo, cuerpo: definicion.cuerpoDe?.(datos) ?? definicion.cuerpo, enlace, soloCorreo: !f.interna }));
        if (filas.length) {
          await tx.notificacion.createMany({ data: filas, skipDuplicates: true });
          creadas = filas.filter((f) => !f.soloCorreo).length;
        }
        // El envío queda pendiente; lo manda EnviosCorreoService (D-298).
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
    const where: Prisma.NotificacionWhereInput = { usuarioId, soloCorreo: false, ...(filtros.soloNoLeidas ? { leidaEn: null } : {}) };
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
    return { sinLeer: await this.prisma.notificacion.count({ where: { usuarioId, soloCorreo: false, leidaEn: null } }) };
  }

  /** Marca leída (solo la primera vez) y devuelve el enlace. De otra persona o inexistente: 404. */
  async abrir(usuarioId: string, id: string): Promise<{ enlace: string | null }> {
    await this.prisma.notificacion.updateMany({ where: { id, usuarioId, soloCorreo: false, leidaEn: null }, data: { leidaEn: new Date() } });
    const n = await this.prisma.notificacion.findFirst({ where: { id, usuarioId, soloCorreo: false }, select: { enlace: true } });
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
      if (filtros.canal !== 'correo' && (!filtros.estado || filtros.estado === 'enviado')) alternativas.push({ soloCorreo: false });
      if (filtros.canal !== 'interna') alternativas.push({ envios: { some: { canal: 'correo', ...(filtros.estado ? { estado: filtros.estado } : {}) } } });
      y.push(alternativas.length ? { OR: alternativas } : { id: { in: [] } });
    }
    const where: Prisma.NotificacionWhereInput = { AND: y };
    const [total, filas, eventosFallidos] = await Promise.all([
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
          soloCorreo: true,
          usuario: { select: { id: true, nombres: true, apellidos: true, correo: true } },
          evento: { select: { id: true, claveEvento: true, recurso: true, recursoId: true } },
          envios: { select: { canal: true, estado: true, intentos: true, ultimoIntentoEn: true, siguienteIntentoEn: true, error: true } },
        },
      }),
      // Eventos que agotaron sus intentos sin procesarse: no generaron avisos y requieren atención (M4).
      this.prisma.eventoNotificacion.count({ where: { procesadoEn: null, intentos: { gte: MAX_INTENTOS } } }),
    ]);
    const historial: HistorialVista[] = filas.map((n) => ({
      id: n.id,
      destinatario: n.usuario,
      tipo: n.tipo,
      categoria: CATALOGO[n.tipo].categoria,
      evento: n.evento,
      creadaEn: fechaHoraVista(n.creadaEn),
      canales: [
        // Una notificación solo de correo (D-317) no tiene canal interno.
        ...(n.soloCorreo ? [] : [{ canal: 'interna' as const, estado: 'enviado' as const, intentos: 1, ultimoIntentoEn: fechaHoraVista(n.creadaEn), siguienteIntentoEn: null, error: null }]),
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
    return { historial, total, pagina, tamano, eventosFallidos };
  }
}

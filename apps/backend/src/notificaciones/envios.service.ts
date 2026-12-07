import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CorreoService, errorSinDestinatario } from '../correo/correo.service.js';
import { MarcaCorreoService } from '../correo/marca-correo.service.js';
import { correoNotificacion } from '../correo/plantillas.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { esEnlaceInterno } from './catalogo.js';

/** Intentos totales de un envío antes de pasar a «fallido» (D-298). */
export const MAX_INTENTOS_ENVIO = 5;
const ESPERAS_MINUTOS = [1, 5, 15, 60] as const;
export const LOTE_ENVIOS = 50;
/** Envíos que se mandan a la vez (M2). */
const CONCURRENCIA = 5;
/** Si una pasada llena el lote, se repite enseguida; tope de pasadas seguidas por cada tic del temporizador. */
const MAX_PASADAS_SEGUIDAS = 10;
/** Mientras se envía, el envío queda reservado este tiempo: si el proceso muere, se reintenta después. */
const RESERVA_MS = 5 * 60_000;

/** Espera (ms) antes del siguiente intento tras el fallo número `intentosHechos` (D-298: 1, 5, 15 y 60 min); `null` si ya no hay más. */
export function esperaDespuesDelIntento(intentosHechos: number): number | null {
  if (intentosHechos >= MAX_INTENTOS_ENVIO) return null;
  const minutos = ESPERAS_MINUTOS[Math.max(0, intentosHechos - 1)];
  return minutos === undefined ? null : minutos * 60_000;
}

/** Enlace absoluto: URL del frontend + ruta interna validada. Una ruta que no sea interna no se enlaza (devuelve `null`). */
export function enlaceAbsoluto(urlFrontend: string, enlace: string | null): string | null {
  if (enlace === null || !esEnlaceInterno(enlace)) return null;
  return `${urlFrontend.replace(/\/+$/, '')}${enlace}`;
}

/** Envía por correo las notificaciones con un envío pendiente (§14.1; D-297, D-298). Mismo patrón de temporizador que el procesador de eventos. */
@Injectable()
export class EnviosCorreoService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EnviosCorreoService.name);
  private temporizador?: NodeJS.Timeout;
  /** Evita solapar pasadas del temporizador si una tarda más que el intervalo. */
  private enMarcha = false;
  private readonly urlFrontend: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly correo: CorreoService,
    config: ConfigService,
    private readonly marcaCorreo?: MarcaCorreoService,
  ) {
    this.urlFrontend = config.get<string>('URL_FRONTEND', 'http://localhost:3000');
  }

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    const ejecutar = async () => {
      if (this.enMarcha) return;
      this.enMarcha = true;
      try {
        await this.procesarVarios();
      } catch (error) {
        this.logger.error('No se pudieron procesar los envíos de correo', error);
      } finally {
        this.enMarcha = false;
      }
    };
    this.temporizador = setInterval(ejecutar, 60_000);
    this.temporizador.unref();
  }

  onModuleDestroy(): void {
    if (this.temporizador) clearInterval(this.temporizador);
  }

  /** Repite la pasada mientras llene el lote (hasta `maxPasadas`): un pico de envíos no espera al siguiente tic del temporizador. */
  async procesarVarios(lote: number = LOTE_ENVIOS, maxPasadas: number = MAX_PASADAS_SEGUIDAS): Promise<{ enviados: number; reintentos: number; fallidos: number; omitidos: number; pasadas: number }> {
    const total = { enviados: 0, reintentos: 0, fallidos: 0, omitidos: 0, pasadas: 0 };
    for (let i = 0; i < maxPasadas; i += 1) {
      const r = await this.procesarEnvios(new Date(), lote);
      total.enviados += r.enviados;
      total.reintentos += r.reintentos;
      total.fallidos += r.fallidos;
      total.omitidos += r.omitidos;
      total.pasadas += 1;
      if (r.enviados + r.reintentos + r.fallidos + r.omitidos < lote) break;
    }
    return total;
  }

  /**
   * Reserva envíos vencidos con `FOR UPDATE SKIP LOCKED` (dos procesadores no toman el mismo) y los envía, hasta `lote` por pasada y
   * con `CONCURRENCIA` envíos a la vez.
   */
  async procesarEnvios(ahora: Date = new Date(), lote: number = LOTE_ENVIOS): Promise<{ enviados: number; reintentos: number; fallidos: number; omitidos: number }> {
    const resumen = { enviados: 0, reintentos: 0, fallidos: 0, omitidos: 0 };
    let reservados = 0;
    const trabajador = async (): Promise<void> => {
      while (reservados < lote) {
        reservados += 1; // se cuenta antes de esperar: los trabajadores no se pasan del lote
        const [fila] = await this.prisma.$queryRaw<{ id: string }[]>`
          UPDATE envios_notificacion SET siguiente_intento_en = ${new Date(ahora.getTime() + RESERVA_MS)}
          WHERE id = (
            SELECT id FROM envios_notificacion
            WHERE canal = 'correo' AND estado = 'pendiente' AND (siguiente_intento_en IS NULL OR siguiente_intento_en <= ${ahora})
            ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED)
          RETURNING id`;
        if (!fila) return;
        const resultado = await this.enviar(fila.id, ahora);
        resumen[resultado] += 1;
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCIA, lote) }, trabajador));
    return resumen;
  }

  private async enviar(envioId: string, ahora: Date): Promise<'enviados' | 'reintentos' | 'fallidos' | 'omitidos'> {
    const envio = await this.prisma.envioNotificacion.findUniqueOrThrow({
      where: { id: envioId },
      select: { intentos: true, notificacion: { select: { titulo: true, enlace: true, usuario: { select: { correo: true, estado: true } } } } },
    });
    const { titulo, enlace, usuario } = envio.notificacion;
    if (usuario.estado !== 'activo' || !usuario.correo) {
      await this.prisma.envioNotificacion.update({ where: { id: envioId }, data: { estado: 'omitido', siguienteIntentoEn: null, error: null } });
      return 'omitidos';
    }
    const intentos = envio.intentos + 1;
    let resultado: { ok: boolean; error?: string };
    try {
      resultado = await this.correo.enviar(correoNotificacion(usuario.correo, titulo, enlaceAbsoluto(this.urlFrontend, enlace), await this.marcaCorreo?.marcaParaCorreos()));
    } catch (error) {
      resultado = { ok: false, error: errorSinDestinatario(error, usuario.correo) };
    }
    if (resultado.ok) {
      await this.prisma.envioNotificacion.update({ where: { id: envioId }, data: { estado: 'enviado', intentos, ultimoIntentoEn: ahora, siguienteIntentoEn: null, error: null } });
      return 'enviados';
    }
    const espera = esperaDespuesDelIntento(intentos);
    await this.prisma.envioNotificacion.update({
      where: { id: envioId },
      data: {
        estado: espera === null ? 'fallido' : 'pendiente',
        intentos,
        ultimoIntentoEn: ahora,
        siguienteIntentoEn: espera === null ? null : new Date(ahora.getTime() + espera),
        error: (resultado.error ?? 'Error desconocido').slice(0, 300),
      },
    });
    return espera === null ? 'fallidos' : 'reintentos';
  }
}

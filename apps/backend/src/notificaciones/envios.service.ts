import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CorreoService, errorSinDestinatario } from '../correo/correo.service.js';
import { correoNotificacion } from '../correo/plantillas.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { esEnlaceInterno } from './catalogo.js';

/** Intentos totales de un envío antes de pasar a «fallido» (D-298). */
export const MAX_INTENTOS_ENVIO = 5;
const ESPERAS_MINUTOS = [1, 5, 15, 60] as const;
const LOTE = 50;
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
  private readonly urlFrontend: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly correo: CorreoService,
    config: ConfigService,
  ) {
    this.urlFrontend = config.get<string>('URL_FRONTEND', 'http://localhost:3000');
  }

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    const ejecutar = () => this.procesarEnvios().catch((error: unknown) => this.logger.error('No se pudieron procesar los envíos de correo', error));
    this.temporizador = setInterval(ejecutar, 60_000);
    this.temporizador.unref();
  }

  onModuleDestroy(): void {
    if (this.temporizador) clearInterval(this.temporizador);
  }

  /** Reserva un envío vencido con `FOR UPDATE SKIP LOCKED` (dos procesadores no toman el mismo) y lo envía. */
  async procesarEnvios(ahora: Date = new Date()): Promise<{ enviados: number; reintentos: number; fallidos: number; omitidos: number }> {
    const resumen = { enviados: 0, reintentos: 0, fallidos: 0, omitidos: 0 };
    for (let i = 0; i < LOTE; i += 1) {
      const [fila] = await this.prisma.$queryRaw<{ id: string }[]>`
        UPDATE envios_notificacion SET siguiente_intento_en = ${new Date(ahora.getTime() + RESERVA_MS)}
        WHERE id = (
          SELECT id FROM envios_notificacion
          WHERE canal = 'correo' AND estado = 'pendiente' AND (siguiente_intento_en IS NULL OR siguiente_intento_en <= ${ahora})
          ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED)
        RETURNING id`;
      if (!fila) break;
      const resultado = await this.enviar(fila.id, ahora);
      resumen[resultado] += 1;
    }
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
      resultado = await this.correo.enviar(correoNotificacion(usuario.correo, titulo, enlaceAbsoluto(this.urlFrontend, enlace)));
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

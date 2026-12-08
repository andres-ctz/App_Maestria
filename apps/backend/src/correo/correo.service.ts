import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { type Transporter } from 'nodemailer';

export interface Correo {
  para: string;
  asunto: string;
  texto: string;
  html: string;
}

/** Lo mínimo que se usa del transporte SMTP: permite inyectar uno falso en las pruebas (sin SMTP real). */
export type TransporteCorreo = Pick<Transporter, 'sendMail'>;
export const TRANSPORTE_CORREO = Symbol('TRANSPORTE_CORREO');

export interface ResultadoEnvio {
  ok: boolean;
  /** Mensaje truncado, sin la dirección del destinatario. */
  error?: string;
}

const MAX_ERROR = 300;
/** Tiempo máximo de conexión, saludo y silencio del socket SMTP (I3). */
const TIEMPO_SMTP_MS = 30_000;

/** Quita direcciones de correo y recorta el mensaje: no se guardan datos personales en el historial. */
export function errorSinDestinatario(error: unknown, para?: string): string {
  let texto = error instanceof Error ? error.message : String(error);
  if (para) texto = texto.split(para).join('[destinatario]');
  return texto.replace(/[^\s<>"',;]+@[^\s<>"',;]+/g, '[correo]').slice(0, MAX_ERROR);
}

/**
 * Envío de correos por SMTP. En desarrollo apunta a Mailpit (D-008, D-013): los correos no salen
 * a Internet y se revisan en http://localhost:8025.
 */
@Injectable()
export class CorreoService {
  private readonly logger = new Logger(CorreoService.name);
  private readonly transporte: TransporteCorreo;
  private readonly remitente: string;

  constructor(config: ConfigService, @Optional() @Inject(TRANSPORTE_CORREO) transporte?: TransporteCorreo) {
    this.transporte =
      transporte ??
      nodemailer.createTransport({
        host: config.get<string>('SMTP_HOST', '127.0.0.1'),
        port: config.get<number>('SMTP_PORT', 1025),
        secure: false,
        // Por debajo de la reserva de un envío (5 min): un SMTP colgado no deja el envío reservado ni el temporizador atascado.
        connectionTimeout: TIEMPO_SMTP_MS,
        greetingTimeout: TIEMPO_SMTP_MS,
        socketTimeout: TIEMPO_SMTP_MS,
      });
    this.remitente = config.get<string>('CORREO_REMITENTE', 'App Maestría <no-responder@posgrado.example>');
  }

  /** No lanza: devuelve `{ ok: false, error }` si el envío falla; quien llama decide si es un error para el usuario. */
  async enviar(correo: Correo): Promise<ResultadoEnvio> {
    try {
      await this.transporte.sendMail({ from: this.remitente, to: correo.para, subject: correo.asunto, text: correo.texto, html: correo.html });
      return { ok: true };
    } catch (error) {
      // No se registra el destinatario para no llenar los registros de datos personales.
      const mensaje = errorSinDestinatario(error, correo.para);
      this.logger.error(`No se pudo enviar el correo «${correo.asunto}»: ${mensaje}`);
      return { ok: false, error: mensaje };
    }
  }
}

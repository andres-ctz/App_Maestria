import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { type Transporter } from 'nodemailer';

export interface Correo {
  para: string;
  asunto: string;
  texto: string;
  html: string;
}

/**
 * Envío de correos por SMTP. En desarrollo apunta a Mailpit (D-008, D-013): los correos no salen
 * a Internet y se revisan en http://localhost:8025.
 */
@Injectable()
export class CorreoService {
  private readonly logger = new Logger(CorreoService.name);
  private readonly transporte: Transporter;
  private readonly remitente: string;

  constructor(config: ConfigService) {
    this.transporte = nodemailer.createTransport({
      host: config.get<string>('SMTP_HOST', '127.0.0.1'),
      port: config.get<number>('SMTP_PORT', 1025),
      secure: false,
    });
    this.remitente = config.get<string>('CORREO_REMITENTE', 'App Maestría <no-responder@posgrado.example>');
  }

  /** Devuelve false si el envío falla: quien llama decide si es un error para el usuario. */
  async enviar(correo: Correo): Promise<boolean> {
    try {
      await this.transporte.sendMail({ from: this.remitente, to: correo.para, subject: correo.asunto, text: correo.texto, html: correo.html });
      return true;
    } catch (error) {
      // No se registra el destinatario completo para no llenar los registros de datos personales.
      this.logger.error(`No se pudo enviar el correo «${correo.asunto}»: ${(error as Error).message}`);
      return false;
    }
  }
}

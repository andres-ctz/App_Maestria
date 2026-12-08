import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { TipoTokenCuenta } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { generarTokenSesion, hashToken } from './credenciales.js';

/**
 * Vigencias de los enlaces de un solo uso. El v0.3 no las fija.
 * - Activación de cuentas institucionales: 72 horas (propuesta, pendiente de aprobar).
 * - Recuperación de contraseña: 1 hora (propuesta, pendiente de aprobar).
 */
export const HORAS_VIGENCIA_ACTIVACION = 72;
export const MINUTOS_VIGENCIA_RECUPERACION = 60;

/** Emite enlaces de un solo uso para la cuenta. Solo se guarda el hash del token. */
@Injectable()
export class TokensCuentaService {
  private readonly urlFrontend: string;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
  ) {
    this.urlFrontend = config.get<string>('URL_FRONTEND', 'http://localhost:3000').replace(/\/+$/, '');
  }

  /** Invalida los enlaces anteriores del mismo tipo y crea uno nuevo: solo el último sirve. */
  async emitir(usuarioId: string, tipo: TipoTokenCuenta, vigenciaMs: number): Promise<string> {
    const token = generarTokenSesion();
    const ahora = new Date();
    await this.prisma.$transaction([
      this.prisma.tokenCuenta.updateMany({ where: { usuarioId, tipo, usadoEn: null }, data: { usadoEn: ahora } }),
      this.prisma.tokenCuenta.create({
        data: { usuarioId, tipo, tokenHash: hashToken(token), expiraEn: new Date(ahora.getTime() + vigenciaMs) },
      }),
    ]);
    return token;
  }

  /** Enlace de la página donde la persona crea su contraseña (activación o recuperación). */
  enlaceNuevaContrasena(token: string): string {
    return `${this.urlFrontend}/nueva-contrasena?token=${encodeURIComponent(token)}`;
  }
}

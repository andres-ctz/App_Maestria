import { Body, Controller, Get, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { CookieOptions, Request, Response } from 'express';
import { AuthService } from './auth.service.js';
import type { UsuarioSesion } from './auth.types.js';
import { NOMBRE_COOKIE_SESION } from './credenciales.js';
import { InicioSesionDto } from './dto/inicio-sesion.dto.js';
import { SesionGuard, UsuarioActual } from './sesion.guard.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService,
  ) {}

  /**
   * Cookie de sesión: httpOnly (JavaScript no la lee), SameSite=Lax y Secure en producción.
   * Sin Max-Age: la caducidad por inactividad la controla el servidor (30 minutos, D-005).
   */
  private opcionesCookie(): CookieOptions {
    return {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.get<string>('NODE_ENV') === 'production',
      path: '/',
    };
  }

  /** Máximo 10 intentos por minuto y dirección IP, para frenar ataques de fuerza bruta. */
  @Post('inicio-sesion')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async iniciarSesion(
    @Body() dto: InicioSesionDto,
    @Req() solicitud: Request,
    @Res({ passthrough: true }) respuesta: Response,
  ): Promise<{ usuario: UsuarioSesion }> {
    const { token, usuario } = await this.auth.iniciarSesion(dto.correo, dto.contrasena, {
      direccionIp: solicitud.ip,
      agenteUsuario: solicitud.get('user-agent'),
    });
    respuesta.cookie(NOMBRE_COOKIE_SESION, token, this.opcionesCookie());
    return { usuario };
  }

  @Get('sesion')
  @UseGuards(SesionGuard)
  sesion(@UsuarioActual() usuario: UsuarioSesion): { usuario: UsuarioSesion } {
    return { usuario };
  }

  @Post('cierre-sesion')
  @HttpCode(204)
  async cerrarSesion(@Req() solicitud: Request, @Res({ passthrough: true }) respuesta: Response): Promise<void> {
    const token = (solicitud.cookies as Record<string, string> | undefined)?.[NOMBRE_COOKIE_SESION];
    await this.auth.cerrarSesion(token);
    respuesta.clearCookie(NOMBRE_COOKIE_SESION, this.opcionesCookie());
  }
}

import { CanActivate, ExecutionContext, Injectable, createParamDecorator } from '@nestjs/common';
import type { SolicitudAutenticada, UsuarioSesion } from './auth.types.js';
import { AuthService } from './auth.service.js';
import { NOMBRE_COOKIE_SESION } from './credenciales.js';

/**
 * Exige una sesión válida (cookie `am_sesion`). Añade a la solicitud el usuario y el id de sesión.
 * Los permisos por rol y asignación se comprueban después, en cada módulo (§2.2).
 */
@Injectable()
export class SesionGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const solicitud = context.switchToHttp().getRequest<SolicitudAutenticada>();
    const token = (solicitud.cookies as Record<string, string> | undefined)?.[NOMBRE_COOKIE_SESION];
    const { sesionId, usuario } = await this.auth.validarSesion(token);
    solicitud.usuario = usuario;
    solicitud.sesionId = sesionId;
    return true;
  }
}

/** Usuario de la sesión actual. Solo en rutas protegidas con `SesionGuard`. */
export const UsuarioActual = createParamDecorator(
  (_dato: unknown, context: ExecutionContext): UsuarioSesion =>
    context.switchToHttp().getRequest<SolicitudAutenticada>().usuario,
);

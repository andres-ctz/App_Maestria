import { CanActivate, ExecutionContext, ForbiddenException, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Rol } from '../generated/prisma/client.js';
import type { SolicitudAutenticada } from './auth.types.js';

const CLAVE_ROLES = 'rolesRequeridos';

/** Roles que pueden usar la ruta. Se usa junto con `SesionGuard`, que va antes. */
export const RequiereRoles = (...roles: Rol[]) => SetMetadata(CLAVE_ROLES, roles);

/**
 * Comprueba que la CUENTA tenga alguno de los roles requeridos (§2.2). El rol activo que el
 * usuario elige en el frontend es solo de interfaz: el permiso lo dan los roles de la cuenta.
 * El alcance por asignación (programas, cursos) se comprueba después, en cada servicio.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requeridos = this.reflector.getAllAndOverride<Rol[] | undefined>(CLAVE_ROLES, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requeridos?.length) return true;

    const { usuario } = context.switchToHttp().getRequest<SolicitudAutenticada>();
    if (usuario?.roles.some((rol) => requeridos.includes(rol))) return true;
    throw new ForbiddenException({ error: 'sin-permiso', mensaje: 'No tienes permiso para esta operación.' });
  }
}

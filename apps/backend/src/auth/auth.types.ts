import type { Request } from 'express';
import type { EstadoUsuario, Rol } from '../generated/prisma/client.js';

/** Datos de la cuenta que la API devuelve. Nunca incluye el hash de la contraseña ni tokens. */
export interface UsuarioSesion {
  id: string;
  nombres: string;
  apellidos: string;
  correo: string;
  roles: Rol[];
  estado: EstadoUsuario;
  protegida: boolean;
  /** Solo en cuentas con rol postulante: lo que el frontend necesita para mostrar el menú. */
  situacion?: { tieneMatricula: boolean };
}

/** Códigos de error del inicio de sesión. Coinciden con `ErrorInicioSesion` del frontend. */
export type ErrorAutenticacion =
  | 'credenciales'
  | 'desactivada'
  | 'correo-no-verificado'
  | 'sesion-no-valida'
  | 'sesion-expirada';

export interface SolicitudAutenticada extends Request {
  usuario: UsuarioSesion;
  sesionId: string;
}

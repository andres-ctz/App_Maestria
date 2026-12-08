import { createHash, randomBytes } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';

/** La sesión termina tras 30 minutos de inactividad (§2.8, D-005). */
export const INACTIVIDAD_MAXIMA_MS = 30 * 60 * 1000;

/** La última actividad se actualiza como mucho una vez por minuto para no escribir en cada petición. */
export const INTERVALO_ACTUALIZACION_ACTIVIDAD_MS = 60 * 1000;

export const NOMBRE_COOKIE_SESION = 'am_sesion';

/**
 * Política de contraseñas (§2.8, D-005): mínimo 8 caracteres, con mayúsculas, minúsculas y números.
 * Se aplica al establecer o cambiar una contraseña, no al iniciar sesión.
 */
export function cumplePoliticaContrasena(contrasena: string): boolean {
  return (
    contrasena.length >= 8 &&
    /[A-ZÁÉÍÓÚÑ]/.test(contrasena) &&
    /[a-záéíóúñ]/.test(contrasena) &&
    /\d/.test(contrasena)
  );
}

/**
 * Hash Argon2id (D-005). Es el algoritmo por defecto de @node-rs/argon2 (m=19 MiB, t=2, p=1);
 * no se indica `Algorithm.Argon2id` porque es un const enum incompatible con isolatedModules.
 * La prueba de credenciales comprueba que el hash empieza por `$argon2id$`.
 */
export function hashContrasena(contrasena: string): Promise<string> {
  return hash(contrasena);
}

export async function verificarContrasena(hashGuardado: string, contrasena: string): Promise<boolean> {
  try {
    return await verify(hashGuardado, contrasena);
  } catch {
    // Un hash corrupto o con otro formato nunca debe permitir el acceso.
    return false;
  }
}

/** Token opaco de sesión: 32 bytes aleatorios. Solo viaja en la cookie; en la base se guarda su hash. */
export function generarTokenSesion(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function normalizarCorreo(correo: string): string {
  return correo.trim().toLowerCase();
}

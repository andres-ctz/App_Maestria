import { cumplePoliticaContrasena, hashContrasena } from '../auth/credenciales.js';
import type { PrismaService } from '../prisma/prisma.service.js';

export class ErrorRestablecer extends Error {}

/** Quita solo el salto de línea final que añaden `echo` o un archivo; el resto de la contraseña se respeta tal cual. */
export function limpiarContrasenaLeida(entrada: string): string {
  return entrada.replace(/\r?\n$/, '');
}

/**
 * Restablece la contraseña de una cuenta protegida (D-427, §2.9) y revoca sus sesiones. Sin registro interno: es un comando
 * de operación fuera de la aplicación. Si la cuenta no existe o no es protegida no cambia nada.
 */
export async function restablecerContrasenaProtegida(prisma: Pick<PrismaService, 'usuario' | 'sesion' | '$transaction'>, correo: string, contrasena: string): Promise<number> {
  if (!cumplePoliticaContrasena(contrasena)) {
    throw new ErrorRestablecer('La contraseña debe tener al menos 8 caracteres, con mayúsculas, minúsculas y números.');
  }
  const cuenta = await prisma.usuario.findUnique({ where: { correo }, select: { id: true, protegida: true, correoVerificadoEn: true } });
  if (!cuenta?.protegida) throw new ErrorRestablecer('No existe una cuenta protegida con ese correo. No se cambió nada.');
  const contrasenaHash = await hashContrasena(contrasena);
  return prisma.$transaction(async (tx) => {
    const ahora = new Date();
    await tx.usuario.update({ where: { id: cuenta.id }, data: { contrasenaHash, ...(cuenta.correoVerificadoEn ? {} : { correoVerificadoEn: ahora }) } });
    // Un enlace de activación o de recuperación pendiente no debe poder pisar la contraseña recién restablecida.
    await tx.tokenCuenta.updateMany({ where: { usuarioId: cuenta.id, usadoEn: null }, data: { usadoEn: ahora } });
    const { count } = await tx.sesion.updateMany({ where: { usuarioId: cuenta.id, revocadaEn: null }, data: { revocadaEn: ahora } });
    return count;
  });
}

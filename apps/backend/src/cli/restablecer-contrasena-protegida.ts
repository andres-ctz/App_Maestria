/**
 * Restablece la contraseña de una cuenta administrativa protegida (D-427, §2.9): `pnpm restablecer-contrasena-protegida --correo …`.
 * La nueva contraseña se lee por la entrada estándar (nunca en los argumentos, para que no quede en el historial del intérprete).
 * Sin servidor HTTP ni registro interno; revoca las sesiones de la cuenta. Se ejecuta compilado (`pnpm build` antes).
 */
import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { PrismaModule } from '../prisma/prisma.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { parsearArgumentosRestablecer, USO_RESTABLECER_CONTRASENA_PROTEGIDA } from './argumentos.js';
import { ErrorRestablecer, limpiarContrasenaLeida, restablecerContrasenaProtegida } from './restablecer-contrasena-protegida.logica.js';

@Module({ imports: [ConfigModule.forRoot({ isGlobal: true, envFilePath: ['../../.env', '.env'] }), PrismaModule] })
class RestablecerContrasenaModule {}

async function leerEntrada(): Promise<string> {
  const trozos: Buffer[] = [];
  for await (const trozo of process.stdin) trozos.push(trozo as Buffer);
  return Buffer.concat(trozos).toString('utf8');
}

async function main(): Promise<number> {
  const resultado = parsearArgumentosRestablecer(process.argv.slice(2));
  if (!resultado.ok) {
    console.error(`${resultado.error}\n${USO_RESTABLECER_CONTRASENA_PROTEGIDA}`);
    return 1;
  }
  if (process.stdin.isTTY) {
    console.error(`La contraseña se lee por la entrada estándar.\n${USO_RESTABLECER_CONTRASENA_PROTEGIDA}`);
    return 1;
  }
  const contrasena = limpiarContrasenaLeida(await leerEntrada());
  const app = await NestFactory.createApplicationContext(RestablecerContrasenaModule, { logger: ['error'] });
  try {
    const sesiones = await restablecerContrasenaProtegida(app.get(PrismaService), resultado.correo, contrasena);
    console.log(`Contraseña restablecida para ${resultado.correo}. Sesiones cerradas: ${sesiones}.`);
    return 0;
  } catch (error) {
    console.error(error instanceof ErrorRestablecer ? error.message : `No se pudo restablecer la contraseña: ${(error as Error).message}`);
    return 1;
  } finally {
    await app.close();
  }
}

process.exitCode = await main();

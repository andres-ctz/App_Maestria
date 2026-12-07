/**
 * Crea el primer administrador de una instalación nueva (D-385): `pnpm crear-administrador --correo … --nombres … --apellidos … --identificacion …`.
 * Arranca un contexto de aplicación Nest mínimo (sin servidor HTTP ni los módulos de la API) para reutilizar `UsuariosService`: la misma normalización, auditoría,
 * token de activación (D-041) y plantilla de correo que el alta normal. Se ejecuta compilado (`pnpm build` antes), también en producción.
 * Nunca imprime el token: la persona lo recibe solo por correo.
 */
import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AuditoriaModule } from '../auditoria/auditoria.module.js';
import { TokensCuentaService } from '../auth/tokens-cuenta.service.js';
import { CorreoModule } from '../correo/correo.module.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { UsuariosService } from '../usuarios/usuarios.service.js';
import { parsearArgumentos, USO_CREAR_ADMINISTRADOR } from './argumentos.js';

/** Módulo mínimo: sin los módulos de la API no arrancan sus tareas periódicas (ofertas vencidas, notificaciones) durante el comando. */
@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true, envFilePath: ['../../.env', '.env'] }), PrismaModule, AuditoriaModule, CorreoModule],
  providers: [UsuariosService, TokensCuentaService],
})
class CrearAdministradorModule {}

async function main(): Promise<number> {
  const resultado = parsearArgumentos(process.argv.slice(2));
  if (!resultado.ok) {
    console.error(`${resultado.error}\n${USO_CREAR_ADMINISTRADOR}`);
    return 1;
  }
  const app = await NestFactory.createApplicationContext(CrearAdministradorModule, { logger: ['error'] });
  try {
    const creada = await app.get(UsuariosService).crearAdministradorInicial(resultado.datos);
    console.log(`Administrador creado: ${creada.correo}. Se envió el correo de activación (vigencia de 72 horas).`);
    return 0;
  } catch (error) {
    const cuerpo = (error as { getResponse?: () => unknown }).getResponse?.() as { mensaje?: string } | undefined;
    console.error(cuerpo?.mensaje ?? `No se pudo crear el administrador: ${(error as Error).message}`);
    return 1;
  } finally {
    await app.close();
  }
}

process.exitCode = await main();

import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { AuthService } from '../auth/auth.service.js';
import { NOMBRE_COOKIE_SESION } from '../auth/credenciales.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ReportesModule } from './reportes.module.js';

/**
 * Límite de exportaciones por usuario (D-352) con el cableado REAL: ReportesModule con su AuthModule (el ThrottlerModule de verdad) y la
 * base local. Solo se sustituye la validación de la sesión. Solo con PRUEBAS_BD=true:
 *   PRUEBAS_BD=true pnpm test -- reportes-limite.integracion
 */
const jest = import.meta.jest;
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

describeBd('Límite de exportaciones con ReportesModule y AuthModule reales (PostgreSQL local)', () => {
  let app: INestApplication;
  let adminId: string;

  beforeAll(async () => {
    // Solo se sustituye la validación de la sesión (el token de la cookie es el id del usuario); el resto es el cableado de producción.
    jest.spyOn(AuthService.prototype, 'validarSesion').mockImplementation((async (token?: string) => ({
      sesionId: 'sesion-prueba',
      usuario: { id: token, nombres: 'Rosa', apellidos: 'Salazar', roles: ['administrador'] },
    })) as never);
    @Module({ imports: [ConfigModule.forRoot({ isGlobal: true, envFilePath: ['../../.env', '.env'] }), ReportesModule] })
    class ModuloPrueba {}
    app = await NestFactory.create(ModuloPrueba, { logger: ['error'], abortOnError: false });
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    await app.init();
    adminId = (await app.get(PrismaService).usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } })).id;
  });

  afterAll(async () => {
    await app?.close();
    jest.restoreAllMocks();
  });

  it('el 11.º archivo del mismo usuario en un minuto es 429; consultar en pantalla no cuenta', async () => {
    const pedir = () => request(app.getHttpServer()).get('/reportes/programas/exportar?formato=pdf').set({ Cookie: `${NOMBRE_COOKIE_SESION}=${adminId}` });
    for (let i = 0; i < 10; i += 1) expect((await pedir()).status).toBe(200);
    expect((await pedir()).status).toBe(429);
    expect((await request(app.getHttpServer()).get('/reportes/programas').set({ Cookie: `${NOMBRE_COOKIE_SESION}=${adminId}` })).status).toBe(200);
  });
});

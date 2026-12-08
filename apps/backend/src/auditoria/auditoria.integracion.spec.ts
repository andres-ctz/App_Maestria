import { randomBytes } from 'node:crypto';
import { Controller, Get, Module, type INestApplication, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import dotenv from 'dotenv';
import request from 'supertest';
import { AppModule } from '../app.module.js';
import { contextoPeticion, middlewareContextoPeticion } from '../comun/contexto-peticion.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuditoriaService } from './auditoria.service.js';

const jest = import.meta.jest;

/**
 * Auditoría contra la base local (solo con PRUEBAS_BD=true):
 *   PRUEBAS_BD=true pnpm test -- auditoria.integracion
 * La tabla es inalterable (§16): sus filas permanecen, por eso el actor es el administrador del seed.
 */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

describe('contexto de la petición registrado en AppModule', () => {
  it('AppModule aplica el middleware de contexto a todas las rutas', () => {
    const forRoutes = jest.fn();
    const apply = jest.fn(() => ({ forRoutes }));
    new AppModule().configure({ apply } as unknown as MiddlewareConsumer);
    expect(apply).toHaveBeenCalledWith(middlewareContextoPeticion);
    expect(forRoutes).toHaveBeenCalledWith('{*ruta}');
  });
});

describeBd('Auditoría — inalterable y con contexto (PostgreSQL local)', () => {
  let prisma: PrismaService;
  let auditoria: AuditoriaService;
  let actorId: string;
  let app: INestApplication;
  const sufijo = randomBytes(4).toString('hex');
  const ids = { facultad: '', programa: '' };
  const idsEventos: string[] = [];

  @Controller('prueba-auditoria')
  class ControladorPrueba {
    constructor(private readonly servicio: AuditoriaService) {}
    @Get()
    async registrar(): Promise<{ contexto: unknown }> {
      await this.servicio.registrar({ actorId, accion: 'usuario.creado', recurso: 'usuario', recursoId: `ctx-${sufijo}` });
      return { contexto: contextoPeticion() };
    }
  }

  beforeAll(async () => {
    dotenv.config({ path: '../../.env', quiet: true });
    dotenv.config({ path: '.env', override: true, quiet: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    auditoria = new AuditoriaService(prisma);
    actorId = (await prisma.usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } })).id;

    // Mismo montaje que producción: trust proxy loopback, prefijo global y el middleware aplicado a todas las rutas.
    @Module({ controllers: [ControladorPrueba], providers: [{ provide: AuditoriaService, useValue: auditoria }] })
    class ModuloPrueba implements NestModule {
      configure(consumer: MiddlewareConsumer): void {
        consumer.apply(middlewareContextoPeticion).forRoutes('{*ruta}');
      }
    }
    const nest = await NestFactory.create<NestExpressApplication>(ModuloPrueba, { logger: false });
    nest.set('trust proxy', 'loopback');
    nest.setGlobalPrefix('api/v1');
    await nest.init();
    app = nest;
  });

  afterAll(async () => {
    await app?.close();
    if (prisma) {
      await prisma.programa.deleteMany({ where: { id: ids.programa } });
      await prisma.facultad.deleteMany({ where: { id: ids.facultad } });
      await prisma.$disconnect();
    }
  });

  async function evento(accionRecursoId: string) {
    return prisma.auditoria.findFirstOrThrow({ where: { recursoId: accionRecursoId }, orderBy: { creadoEn: 'desc' } });
  }

  it('UPDATE, DELETE y TRUNCATE sobre auditorias fallan', async () => {
    await auditoria.registrar({ actorId, accion: 'usuario.creado', recurso: 'usuario', recursoId: `inalt-${sufijo}` });
    const fila = await evento(`inalt-${sufijo}`);
    idsEventos.push(fila.id);
    await expect(prisma.auditoria.update({ where: { id: fila.id }, data: { motivo: 'cambiado' } })).rejects.toThrow(/no se puede modificar/);
    await expect(prisma.auditoria.delete({ where: { id: fila.id } })).rejects.toThrow(/no se puede modificar/);
    await expect(prisma.auditoria.deleteMany({ where: { id: fila.id } })).rejects.toThrow(/no se puede modificar/);
    await expect(prisma.$executeRawUnsafe('TRUNCATE TABLE auditorias')).rejects.toThrow(/no se puede modificar/);
    await expect(prisma.$executeRawUnsafe('TRUNCATE TABLE auditorias CASCADE')).rejects.toThrow(/no se puede modificar/);
    expect(await prisma.auditoria.count({ where: { id: fila.id } })).toBe(1);
  });

  it('el programa de un recurso se guarda al escribir y sobrevive al borrado del recurso (sin clave foránea, D-327)', async () => {
    const facultad = await prisma.facultad.create({ data: { codigo: `ZA${sufijo}`, nombre: 'Facultad de auditoría' }, select: { id: true } });
    ids.facultad = facultad.id;
    const programa = await prisma.programa.create({ data: { codigo: `ZA${sufijo}`, nombre: 'Programa de auditoría', facultadId: facultad.id, modalidad: 'virtual' }, select: { id: true } });
    ids.programa = programa.id;

    await auditoria.registrar({ actorId, accion: 'programa.editado', recurso: 'programa', recursoId: programa.id });
    expect((await evento(programa.id)).programaId).toBe(programa.id);

    // Recurso global: sin programa. Recurso inexistente sin programa explícito: sin programa.
    await auditoria.registrar({ actorId, accion: 'usuario.creado', recurso: 'usuario', recursoId: actorId });
    expect((await prisma.auditoria.findFirstOrThrow({ where: { recurso: 'usuario', recursoId: actorId }, orderBy: { creadoEn: 'desc' } })).programaId).toBeNull();
    await auditoria.registrar({ actorId, accion: 'convocatoria.editada', recurso: 'convocatoria', recursoId: `no-existe-${sufijo}` });
    expect((await evento(`no-existe-${sufijo}`)).programaId).toBeNull();

    // El recurso se borra en la misma operación: el programa se pasa explícito y el evento lo conserva aunque luego el programa desaparezca.
    await prisma.$transaction(async (tx) => {
      const programaId = await auditoria.resolverPrograma('programa', programa.id, tx);
      await auditoria.registrar({ actorId, accion: 'grupo.borrado', recurso: 'grupo', recursoId: `grupo-${sufijo}`, programaId }, tx);
    });
    await prisma.programa.delete({ where: { id: programa.id } });
    ids.programa = '';
    expect((await evento(`grupo-${sufijo}`)).programaId).toBe(programa.id);
  });

  it('una petición con X-Forwarded-For desde loopback guarda esa IP y el agente de usuario', async () => {
    await request(app.getHttpServer()).get('/api/v1/prueba-auditoria').set('X-Forwarded-For', '203.0.113.50').set('User-Agent', 'Navegador-de-prueba/1.0').expect(200);
    const fila = await evento(`ctx-${sufijo}`);
    expect(fila.direccionIp).toBe('203.0.113.50');
    expect(fila.agenteUsuario).toBe('Navegador-de-prueba/1.0');
  });

  it('un proceso del sistema (sin petición) guarda IP y agente nulos', async () => {
    await auditoria.registrar({ actorId: null, accion: 'convocatoria.preparacion_automatica', recurso: 'convocatoria', recursoId: `sis-${sufijo}` });
    const fila = await evento(`sis-${sufijo}`);
    expect(fila.actorId).toBeNull();
    expect(fila.direccionIp).toBeNull();
    expect(fila.agenteUsuario).toBeNull();
  });

  it('las claves sensibles no llegan a la base (D-336)', async () => {
    await auditoria.registrar({ actorId, accion: 'usuario.creado', recurso: 'usuario', recursoId: `san-${sufijo}`, valorNuevo: { correo: 'a@correo.example', contrasena: 'secreta', anidado: { token: 'abc' } } });
    const fila = await evento(`san-${sufijo}`);
    expect(fila.valorNuevo).toEqual({ correo: 'a@correo.example', contrasena: '[omitido]', anidado: { token: '[omitido]' } });
  });
});

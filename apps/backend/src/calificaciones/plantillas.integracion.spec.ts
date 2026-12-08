import { randomBytes } from 'node:crypto';
import { BadRequestException, ConflictException, ExecutionContext, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import dotenv from 'dotenv';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PlantillasCalificacionController } from './plantillas.controller.js';
import { PlantillasCalificacionService } from './plantillas.service.js';

/**
 * Plantillas institucionales de calificación (§12.1) contra la base local. Solo con PRUEBAS_BD=true:
 *   PRUEBAS_BD=true pnpm test -- plantillas.integracion
 * Crea sus plantillas con un sufijo propio y las borra al terminar (la auditoría es inalterable y se conserva).
 */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

async function codigo(promesa: Promise<unknown>): Promise<string> {
  try {
    await promesa;
  } catch (e) {
    if (e instanceof BadRequestException || e instanceof ConflictException || e instanceof NotFoundException) return (e.getResponse() as { error: string }).error;
    throw e;
  }
  throw new Error('Se esperaba un error');
}

describeBd('Plantillas de calificación (base local)', () => {
  let prisma: PrismaService;
  let servicio: PlantillasCalificacionService;
  let admin: { id: string; direccionIp: string };
  const sufijo = randomBytes(4).toString('hex');
  const creadas: string[] = [];

  const crear = async (categorias: Array<{ nombre: string; puntos: number }>, nombre = `Plantilla ${sufijo} ${creadas.length}`) => {
    const p = await servicio.crear(admin, { nombre, categorias });
    creadas.push(p.id);
    return p;
  };

  beforeAll(async () => {
    dotenv.config({ path: '../../.env' });
    dotenv.config({ path: '.env', override: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    const raiz = await prisma.usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } });
    admin = { id: raiz.id, direccionIp: '::1' };
    servicio = new PlantillasCalificacionService(prisma, new AuditoriaService(prisma));
  });

  afterAll(async () => {
    if (!prisma) return;
    try {
      await prisma.plantillaCalificacion.deleteMany({ where: { id: { in: creadas } } });
    } finally {
      await prisma.$disconnect();
    }
  });

  it('crea una plantilla inactiva con categorías ordenadas y puntos con dos decimales', async () => {
    const p = await crear([{ nombre: 'Tareas', puntos: 33.33 }, { nombre: 'Examen', puntos: 33.33 }, { nombre: 'Proyecto', puntos: 33.34 }]);
    expect(p.estado).toBe('inactiva');
    expect(p.version).toBe(1);
    expect(p.totalPuntos).toBe('100.00');
    expect(p.categorias.map((c) => c.nombre)).toEqual(['Tareas', 'Examen', 'Proyecto']);
    expect(p.categorias[0].puntos).toBe('33.33');
  });

  it('edita nombre y categorías, sube la versión y audita valores anterior y nuevo', async () => {
    const p = await crear([{ nombre: 'A', puntos: 60 }]);
    const e = await servicio.editar(admin, p.id, { nombre: `${p.nombre} editada`, categorias: [{ nombre: 'A', puntos: 40 }, { nombre: 'B', puntos: 10 }] });
    expect(e.version).toBe(2);
    expect(e.totalPuntos).toBe('50.00');
    const reg = await prisma.auditoria.findFirstOrThrow({ where: { accion: 'plantilla.editada', recursoId: p.id } });
    expect((reg.valorAnterior as { version: number }).version).toBe(1);
    expect((reg.valorNuevo as { version: number; categorias: unknown[] }).version).toBe(2);
    expect((reg.valorNuevo as { categorias: unknown[] }).categorias).toHaveLength(2);
  });

  it('activa con suma exacta de 100 y audita; desactiva y audita', async () => {
    const p = await crear([{ nombre: 'A', puntos: 6.67 }, { nombre: 'B', puntos: 93.33 }]);
    expect((await servicio.activar(admin, p.id)).estado).toBe('activa');
    expect(await prisma.auditoria.count({ where: { accion: 'plantilla.activada', recursoId: p.id } })).toBe(1);
    expect((await servicio.desactivar(admin, p.id)).estado).toBe('inactiva');
    expect(await prisma.auditoria.count({ where: { accion: 'plantilla.desactivada', recursoId: p.id } })).toBe(1);
    expect(await codigo(servicio.desactivar(admin, p.id))).toBe('ya-inactiva');
  });

  it('rechaza activar con 99,99 (409 suma-distinta-de-100, con la suma en el mensaje)', async () => {
    const p = await crear([{ nombre: 'A', puntos: 50 }, { nombre: 'B', puntos: 49.99 }]);
    try {
      await servicio.activar(admin, p.id);
      throw new Error('Se esperaba un error');
    } catch (e) {
      expect(e).toBeInstanceOf(ConflictException);
      const r = (e as ConflictException).getResponse() as { error: string; mensaje: string };
      expect(r.error).toBe('suma-distinta-de-100');
      expect(r.mensaje).toContain('99.99');
    }
    expect((await servicio.obtener(p.id)).estado).toBe('inactiva');
  });

  it('una plantilla activa solo se edita si sigue sumando 100', async () => {
    const p = await crear([{ nombre: 'A', puntos: 100 }]);
    await servicio.activar(admin, p.id);
    expect(await codigo(servicio.editar(admin, p.id, { nombre: p.nombre, categorias: [{ nombre: 'A', puntos: 90 }] }))).toBe('suma-distinta-de-100');
    const e = await servicio.editar(admin, p.id, { nombre: p.nombre, categorias: [{ nombre: 'A', puntos: 70 }, { nombre: 'B', puntos: 30 }] });
    expect(e.estado).toBe('activa');
    expect(e.version).toBe(2);
  });

  it('rechaza nombres de categoría repetidos (400) al crear y al editar', async () => {
    expect(await codigo(servicio.crear(admin, { nombre: `Dup ${sufijo}`, categorias: [{ nombre: 'Tareas', puntos: 50 }, { nombre: ' tareas ', puntos: 50 }] }))).toBe('categoria-duplicada');
    const p = await crear([{ nombre: 'A', puntos: 100 }]);
    expect(await codigo(servicio.editar(admin, p.id, { nombre: p.nombre, categorias: [{ nombre: 'X', puntos: 50 }, { nombre: 'x', puntos: 50 }] }))).toBe('categoria-duplicada');
  });

  it('la base también impide categorías con el mismo nombre y puntos inválidos', async () => {
    const p = await crear([{ nombre: 'A', puntos: 100 }]);
    await expect(prisma.categoriaPlantilla.create({ data: { plantillaId: p.id, nombre: 'a', puntos: 1 } })).rejects.toThrow();
    await expect(prisma.categoriaPlantilla.create({ data: { plantillaId: p.id, nombre: 'Cero', puntos: 0 } })).rejects.toThrow();
  });

  it('lista, obtiene y responde 404 si no existe', async () => {
    const p = await crear([{ nombre: 'A', puntos: 100 }]);
    expect((await servicio.listar()).some((x) => x.id === p.id)).toBe(true);
    expect((await servicio.obtener(p.id)).categorias).toHaveLength(1);
    await expect(servicio.obtener('no-existe')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('registra la auditoría de la creación', async () => {
    const p = await crear([{ nombre: 'A', puntos: 100 }]);
    const reg = await prisma.auditoria.findFirstOrThrow({ where: { accion: 'plantilla.creada', recursoId: p.id } });
    expect(reg.actorId).toBe(admin.id);
  });

  describe('permisos (RolesGuard sobre el controlador)', () => {
    const guard = new RolesGuard(new Reflector());
    const contexto = (rol: string, metodo: keyof PlantillasCalificacionController) =>
      ({
        getHandler: () => PlantillasCalificacionController.prototype[metodo],
        getClass: () => PlantillasCalificacionController,
        switchToHttp: () => ({ getRequest: () => ({ usuario: { roles: [rol] } }) }),
      }) as unknown as ExecutionContext;

    it.each(['coordinador', 'tutor', 'postulante'])('%s recibe 403 en todas las rutas', (rol) => {
      for (const metodo of ['listar', 'obtener', 'crear', 'editar', 'activar', 'desactivar'] as const) {
        expect(() => guard.canActivate(contexto(rol, metodo))).toThrow(ForbiddenException);
      }
    });

    it('el administrador pasa', () => {
      expect(guard.canActivate(contexto('administrador', 'crear'))).toBe(true);
    });
  });
});

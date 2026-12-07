import { jest } from '@jest/globals';
import { BadRequestException, ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { RolesGuard } from '../auth/roles.guard.js';
import { AuditoriaController } from './auditoria.controller.js';
import { ACCIONES_AUDITORIA } from './catalogo.js';
import { FiltroAuditoriaDto } from './consulta.dto.js';
import { ACCIONES_SOLO_ADMINISTRACION, AuditoriaConsultaService, RECURSOS_SOLO_ADMINISTRACION } from './consulta.service.js';
import { codificarCursor, decodificarCursor } from './cursor.js';

const errores = (q: Record<string, unknown>) => validateSync(plainToInstance(FiltroAuditoriaDto, q), { whitelist: true, forbidNonWhitelisted: true });

describe('cursor de la auditoría (D-332)', () => {
  it('codifica y decodifica sin pérdida', () => {
    const c = { creadoEn: new Date('2026-12-05T04:59:59.123Z'), id: 'clx1abc_-9' };
    const texto = codificarCursor(c);
    expect(texto).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodificarCursor(texto)).toEqual(c);
  });

  it.each(['', '%%%', 'abc', Buffer.from('2026-12-05|x').toString('base64url'), Buffer.from('2026-12-05T04:59:59.123Z').toString('base64url'), Buffer.from('2026-12-05T04:59:59.123Z|a|b').toString('base64url'), Buffer.from('2026-13-45T04:59:59.123Z|a').toString('base64url'), Buffer.from('2026-12-05T04:59:59.123Z|a b').toString('base64url')])(
    'un cursor inválido da 400: %p',
    (texto) => {
      expect(() => decodificarCursor(texto)).toThrow(BadRequestException);
    },
  );
});

describe('filtros de la consulta (DTO)', () => {
  it('acepta filtros válidos', () => {
    expect(errores({ desde: '2026-12-01', hasta: '2026-12-05', categoria: 'convocatorias', accion: 'usuario.creado', recurso: 'usuario', recursoId: 'abc_1-2', origen: 'sistema', tamano: '100', actor: 'a@b.example' })).toHaveLength(0);
  });
  it.each([{ desde: '05/12/2026' }, { categoria: 'x' }, { accion: 'no.existe' }, { recurso: 'x' }, { recursoId: 'a b' }, { programaId: '../x' }, { origen: 'otro' }, { tamano: '0' }, { tamano: '101' }, { tamano: 'a' }, { otro: 'x' }])('rechaza %p', (q) => {
    expect(errores(q).length).toBeGreaterThan(0);
  });
});

describe('catálogo para el coordinador (D-335)', () => {
  const servicio = new AuditoriaConsultaService(null as never);
  it('administración recibe todo', () => {
    const c = servicio.catalogo(undefined);
    expect(c.acciones).toHaveLength(Object.keys(ACCIONES_AUDITORIA).length);
    expect(c.recursos.map((r) => r.clave)).toEqual(expect.arrayContaining([...RECURSOS_SOLO_ADMINISTRACION]));
  });
  it('indica el alcance real y no ofrece «otras» porque ninguna acción la usa', () => {
    expect(servicio.catalogo(undefined).alcance).toBe('global');
    expect(servicio.catalogo(['p1']).alcance).toBe('programas');
    expect(Object.values(ACCIONES_AUDITORIA).some((i) => i.categoria === 'otras')).toBe(false);
    expect(servicio.catalogo(undefined).categorias.map((x) => x.clave)).not.toContain('otras');
    expect(servicio.catalogo(['p1']).categorias.map((x) => x.clave)).not.toContain('otras');
  });
  it('el coordinador no recibe cierres, plantillas, planes ni ponderaciones', () => {
    const c = servicio.catalogo(['p1']);
    const claves = c.acciones.map((a) => a.clave);
    expect(claves).not.toContain('calificaciones.cerradas');
    expect(claves).not.toContain('calificacion.publicadas');
    expect(claves).not.toContain('plantilla.creada');
    expect(claves).not.toContain('ponderacion.creada');
    expect(claves).toContain('convocatoria.creada');
    expect(c.recursos.map((r) => r.clave)).not.toContain('ponderacion');
    expect(c.categorias.map((x) => x.clave)).not.toContain('cierres');
    expect(ACCIONES_SOLO_ADMINISTRACION.length).toBeGreaterThan(5);
  });
});

describe('filtro por categoría «otras»', () => {
  async function filtroDe(categoria: string) {
    const findMany = jest.fn(async (..._a: unknown[]) => []);
    await new AuditoriaConsultaService({ auditoria: { findMany } } as never).listar(undefined, { categoria } as never);
    return (findMany.mock.calls[0]![0] as { where: { AND: unknown[] } }).where.AND;
  }
  it('«otras» = acciones fuera del catálogo', async () => {
    expect(await filtroDe('otras')).toContainEqual({ accion: { notIn: Object.keys(ACCIONES_AUDITORIA) } });
  });
  it('una categoría del catálogo = sus acciones', async () => {
    const c = (await filtroDe('cuentas')) as { accion?: { in: string[] } }[];
    expect(c.find((x) => x.accion?.in)?.accion?.in).toContain('usuario.creado');
  });
});

describe('permisos del controlador', () => {
  const guard = new RolesGuard(new Reflector());
  const contexto = (metodo: string, roles: string[]) =>
    ({
      getHandler: () => (AuditoriaController.prototype as unknown as Record<string, () => void>)[metodo],
      getClass: () => AuditoriaController,
      switchToHttp: () => ({ getRequest: () => ({ usuario: { roles } }) }),
    }) as unknown as ExecutionContext;
  it.each(['catalogo', 'listar', 'detalle'])('%s: tutor y postulante 403; administrador y coordinador pasan', (metodo) => {
    expect(() => guard.canActivate(contexto(metodo, ['tutor']))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(contexto(metodo, ['postulante']))).toThrow(ForbiddenException);
    expect(guard.canActivate(contexto(metodo, ['administrador']))).toBe(true);
    expect(guard.canActivate(contexto(metodo, ['coordinador']))).toBe(true);
  });
  it('solo expone rutas GET', () => {
    const metodos = Object.getOwnPropertyNames(AuditoriaController.prototype).filter((n) => n !== 'constructor');
    expect(metodos.sort()).toEqual(['catalogo', 'detalle', 'listar']);
  });
});

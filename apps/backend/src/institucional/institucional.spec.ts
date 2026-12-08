import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { AuditoriaService } from '../auditoria/auditoria.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { aFecha, normalizarCodigo } from './comun.js';
import { FacultadesService } from './facultades.service.js';
import { PeriodosService } from './periodos.service.js';
import { ProgramasService } from './programas.service.js';

const jest = import.meta.jest;
const admin = { id: 'u-admin', direccionIp: '::1' };

async function codigo(promesa: Promise<unknown>): Promise<string> {
  try {
    await promesa;
  } catch (e) {
    if (e instanceof BadRequestException || e instanceof ConflictException || e instanceof NotFoundException || e instanceof ForbiddenException) {
      return (e.getResponse() as { error: string }).error;
    }
    throw e;
  }
  throw new Error('Se esperaba un error');
}

function prismaBase(extra: Record<string, unknown> = {}) {
  const tx = {
    facultad: { create: jest.fn(async () => ({ id: 'f1' })), update: jest.fn() },
    programa: { create: jest.fn(async () => ({ id: 'p1' })), update: jest.fn() },
    periodoAcademico: { create: jest.fn(async () => ({ id: 'pe1' })), update: jest.fn() },
    asignacionCoordinador: {
      create: jest.fn(async () => ({ id: 'a2' })),
      update: jest.fn(),
      updateMany: jest.fn(async () => ({ count: 1 })),
      findUniqueOrThrow: jest.fn(async ({ where }: { where: { id: string } }) => ({
        id: where.id, estado: where.id === 'a1' ? 'finalizada' : 'activa', fechaInicio: new Date('2026-12-08T10:00:00Z'), fechaFin: null, motivo: null,
        coordinador: { id: 'u', nombres: 'N', apellidos: 'A', correo: 'c@x.example' },
      })),
    },
    programaPeriodo: { create: jest.fn(), delete: jest.fn() },
  };
  return {
    tx,
    prisma: {
      facultad: { findUnique: jest.fn(), findMany: jest.fn() },
      programa: { findUnique: jest.fn(), findMany: jest.fn() },
      periodoAcademico: { findUnique: jest.fn(), findMany: jest.fn() },
      asignacionCoordinador: { findUnique: jest.fn(), findMany: jest.fn() },
      usuario: { findUnique: jest.fn() },
      $transaction: jest.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
      ...extra,
    },
  };
}

const auditoria = () => ({ registrar: jest.fn() });

describe('utilidades', () => {
  it('normaliza códigos y valida fechas reales', () => {
    expect(normalizarCodigo(' mgp-1 ')).toBe('MGP-1');
    expect(aFecha('2026-03-02', 'fecha').toISOString()).toBe('2026-03-02T00:00:00.000Z');
    expect(() => aFecha('2026-02-30', 'fecha')).toThrow(BadRequestException);
  });
});

describe('FacultadesService', () => {
  const facultad = (programas: { estado: string }[]) => ({ id: 'f1', codigo: 'FED', nombre: 'Educación', descripcion: null, estado: 'activo', programas });

  it('no desactiva una facultad con programas activos (§4.1)', async () => {
    const { prisma } = prismaBase();
    prisma.facultad.findUnique.mockResolvedValue(facultad([{ estado: 'activo' }, { estado: 'inactivo' }]));
    const s = new FacultadesService(prisma as unknown as PrismaService, auditoria() as unknown as AuditoriaService);
    await expect(codigo(s.cambiarEstado(admin, 'f1', 'inactivo'))).resolves.toBe('programas-activos');
  });

  it('desactiva si todos sus programas están inactivos y lo audita', async () => {
    const { prisma, tx } = prismaBase();
    prisma.facultad.findUnique.mockResolvedValue(facultad([{ estado: 'inactivo' }]));
    const a = auditoria();
    const s = new FacultadesService(prisma as unknown as PrismaService, a as unknown as AuditoriaService);
    await s.cambiarEstado(admin, 'f1', 'inactivo', 'Reestructuración');
    expect(tx.facultad.update).toHaveBeenCalledWith({ where: { id: 'f1' }, data: { estado: 'inactivo' } });
    expect(a.registrar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'facultad.desactivada', motivo: 'Reestructuración' }), tx);
  });
});

describe('PeriodosService', () => {
  it('exige fechas coherentes y motivo para desactivar (D-043)', async () => {
    const { prisma } = prismaBase();
    const s = new PeriodosService(prisma as unknown as PrismaService, auditoria() as unknown as AuditoriaService);
    await expect(
      codigo(s.crear(admin, { codigo: '2026-I', nombre: 'P', fechaInicio: '2026-08-01', fechaFin: '2026-03-01' })),
    ).resolves.toBe('fechas-incoherentes');

    prisma.periodoAcademico.findUnique.mockResolvedValue({
      id: 'pe1', codigo: '2026-I', nombre: 'P', estado: 'activo', programas: [],
      fechaInicio: new Date('2026-03-01T00:00:00Z'), fechaFin: new Date('2026-08-01T00:00:00Z'),
    });
    await expect(codigo(s.cambiarEstado(admin, 'pe1', 'inactivo'))).resolves.toBe('motivo-obligatorio');
  });

  it('el coordinador solo ve períodos activos de sus programas, y de cada uno solo sus programas', async () => {
    const { prisma } = prismaBase();
    prisma.periodoAcademico.findMany.mockResolvedValue([
      {
        id: 'pe1', codigo: '2026-I', nombre: 'P', estado: 'activo',
        fechaInicio: new Date('2026-03-01T00:00:00Z'), fechaFin: new Date('2026-08-01T00:00:00Z'),
        programas: [{ programa: { id: 'p1', codigo: 'MGP', nombre: 'A' } }, { programa: { id: 'p9', codigo: 'X', nombre: 'Ajeno' } }],
      },
    ]);
    const s = new PeriodosService(prisma as unknown as PrismaService, auditoria() as unknown as AuditoriaService);
    const r = await s.listar({}, ['p1']);
    const where = (prisma.periodoAcademico.findMany.mock.calls[0] as unknown as [{ where: Record<string, unknown> }])[0].where;
    expect(where).toEqual({ estado: 'activo', programas: { some: { programaId: { in: ['p1'] } } } });
    expect(r[0].programas.map((p) => p.codigo)).toEqual(['MGP']);
  });
});

describe('ProgramasService', () => {
  const programa = (extra: Record<string, unknown> = {}) => ({
    id: 'p1', codigo: 'MGP', nombre: 'Gestión Pública', modalidad: 'hibrida', descripcion: null, informacionAcademica: null,
    duracionValor: 18, duracionUnidad: 'meses', estado: 'activo',
    facultad: { id: 'f1', codigo: 'FCS', nombre: 'Sociales', estado: 'activo' },
    periodos: [], coordinadores: [], ...extra,
  });

  function servicio() {
    const base = prismaBase();
    const a = auditoria();
    return { ...base, a, s: new ProgramasService(base.prisma as unknown as PrismaService, a as unknown as AuditoriaService) };
  }

  it('para el coordinador, un programa ajeno es «no encontrado»', async () => {
    const { s } = servicio();
    await expect(codigo(s.buscar('p1', ['p2']))).resolves.toBe('no-encontrado');
  });

  it('el coordinador solo accede por asignaciones activas (las suspendidas no cuentan)', async () => {
    const { s, prisma } = servicio();
    prisma.asignacionCoordinador.findMany.mockResolvedValue([{ programaId: 'p1' }]);
    await expect(s.programasDeCoordinador('u-coord')).resolves.toEqual(['p1']);
    expect(prisma.asignacionCoordinador.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { coordinadorId: 'u-coord', estado: 'activa' } }),
    );
  });

  it('no activa un programa de una facultad inactiva', async () => {
    const { s, prisma } = servicio();
    prisma.programa.findUnique.mockResolvedValue(programa({ estado: 'inactivo', facultad: { id: 'f1', codigo: 'FCS', nombre: 'S', estado: 'inactivo' } }));
    await expect(codigo(s.cambiarEstado(admin, 'p1', 'activo'))).resolves.toBe('facultad-inactiva');
  });

  it('solo asigna coordinadores activos con el rol de coordinador', async () => {
    const { s, prisma } = servicio();
    prisma.programa.findUnique.mockResolvedValue(programa());
    prisma.usuario.findUnique.mockResolvedValueOnce({ estado: 'activo', correo: 't@x.example', roles: [{ rol: 'tutor' }] });
    await expect(codigo(s.asignarCoordinador(admin, 'p1', 'u2'))).resolves.toBe('sin-rol-coordinador');
    prisma.usuario.findUnique.mockResolvedValueOnce({ estado: 'inactivo', correo: 'c@x.example', roles: [{ rol: 'coordinador' }] });
    await expect(codigo(s.asignarCoordinador(admin, 'p1', 'u3'))).resolves.toBe('cuenta-inactiva');
  });

  it('transiciones de asignación: suspender, reactivar y finalizar con motivo; finalizada no vuelve', async () => {
    const { s, prisma, tx, a } = servicio();
    prisma.programa.findUnique.mockResolvedValue(programa());
    const asignacion = (estado: string) => ({ id: 'a1', estado, programaId: 'p1', coordinadorId: 'u-coord' });

    prisma.asignacionCoordinador.findUnique.mockResolvedValueOnce(asignacion('activa'));
    await s.cambiarAsignacion(admin, 'a1', 'suspender', 'Licencia');
    expect(tx.asignacionCoordinador.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ estado: 'suspendida', motivo: 'Licencia' }) }),
    );

    prisma.asignacionCoordinador.findUnique.mockResolvedValueOnce(asignacion('suspendida'));
    await s.cambiarAsignacion(admin, 'a1', 'finalizar', 'Fin de cohorte');
    expect(tx.asignacionCoordinador.update).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ estado: 'finalizada', fechaFin: expect.any(Date) }) }),
    );
    expect(a.registrar).toHaveBeenLastCalledWith(expect.objectContaining({ accion: 'asignacion.finalizada' }), tx);

    prisma.asignacionCoordinador.findUnique.mockResolvedValueOnce(asignacion('finalizada'));
    await expect(codigo(s.cambiarAsignacion(admin, 'a1', 'reactivar', 'Error'))).resolves.toBe('cambio-no-permitido');
    prisma.asignacionCoordinador.findUnique.mockResolvedValueOnce(asignacion('activa'));
    await expect(codigo(s.cambiarAsignacion(admin, 'a1', 'suspender', '  '))).resolves.toBe('motivo-obligatorio');
  });

  it('reasignar finaliza la vigente y crea la nueva en una transacción, con auditoría (D-429)', async () => {
    const { s, prisma, tx, a } = servicio();
    prisma.asignacionCoordinador.findUnique.mockResolvedValue({ id: 'a1', estado: 'suspendida', programaId: 'p1', coordinadorId: 'u-coord', programa: { codigo: 'MGP', estado: 'activo' } });
    prisma.usuario.findUnique.mockResolvedValue({ estado: 'activo', correo: 'n@x.example', roles: [{ rol: 'coordinador' }] });
    const r = await s.reasignarCoordinador(admin, 'a1', 'u-nuevo', ' Relevo ');
    expect(tx.asignacionCoordinador.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'a1', estado: { in: ['activa', 'suspendida'] } }, data: expect.objectContaining({ estado: 'finalizada', motivo: 'Relevo' }) }),
    );
    expect(tx.asignacionCoordinador.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ coordinadorId: 'u-nuevo', programaId: 'p1', motivo: 'Relevo' }) }));
    expect(a.registrar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'programa.coordinador_reasignado', recursoId: 'a2' }), tx);
    expect(r.anterior.id).toBe('a1');
    expect(r.nueva.id).toBe('a2');
  });

  it('reasignar exige asignación vigente, coordinador distinto, activo y con el rol', async () => {
    const { s, prisma } = servicio();
    const fila = (estado: string, coordinadorId = 'u-coord') => ({ id: 'a1', estado, programaId: 'p1', coordinadorId, programa: { codigo: 'MGP', estado: 'activo' } });
    prisma.asignacionCoordinador.findUnique.mockResolvedValueOnce(null);
    await expect(codigo(s.reasignarCoordinador(admin, 'a1', 'u2', 'Relevo'))).resolves.toBe('no-encontrado');
    prisma.asignacionCoordinador.findUnique.mockResolvedValueOnce(fila('finalizada'));
    await expect(codigo(s.reasignarCoordinador(admin, 'a1', 'u2', 'Relevo'))).resolves.toBe('asignacion-no-vigente');
    prisma.asignacionCoordinador.findUnique.mockResolvedValueOnce({ ...fila('activa'), programa: { codigo: 'MGP', estado: 'inactivo' } });
    await expect(codigo(s.reasignarCoordinador(admin, 'a1', 'u2', 'Relevo'))).resolves.toBe('programa-inactivo');
    prisma.asignacionCoordinador.findUnique.mockResolvedValueOnce(fila('activa'));
    await expect(codigo(s.reasignarCoordinador(admin, 'a1', 'u-coord', 'Relevo'))).resolves.toBe('mismo-coordinador');
    prisma.asignacionCoordinador.findUnique.mockResolvedValue(fila('activa'));
    prisma.usuario.findUnique.mockResolvedValueOnce({ estado: 'activo', correo: 't@x.example', roles: [{ rol: 'tutor' }] });
    await expect(codigo(s.reasignarCoordinador(admin, 'a1', 'u2', 'Relevo'))).resolves.toBe('sin-rol-coordinador');
    prisma.usuario.findUnique.mockResolvedValueOnce({ estado: 'inactivo', correo: 'c@x.example', roles: [{ rol: 'coordinador' }] });
    await expect(codigo(s.reasignarCoordinador(admin, 'a1', 'u3', 'Relevo'))).resolves.toBe('cuenta-inactiva');
    prisma.usuario.findUnique.mockResolvedValueOnce({ estado: 'activo', correo: 'c@x.example', roles: [{ rol: 'coordinador' }] });
    await expect(codigo(s.reasignarCoordinador(admin, 'a1', 'u2', '   '))).resolves.toBe('motivo-obligatorio');
  });

  it('el coordinador edita sus programas, pero no el código ni la facultad (D-045)', async () => {
    const { s, prisma, tx, a } = servicio();
    prisma.programa.findUnique.mockResolvedValue(programa());
    prisma.facultad.findUnique.mockResolvedValue({ estado: 'activo' });
    const dto = { codigo: 'mgp', nombre: 'Gestión Pública y Gobierno', facultadId: 'f1', modalidad: 'virtual' as const };

    await expect(codigo(s.editar(admin, 'p1', dto, ['p2']))).resolves.toBe('no-encontrado');
    await expect(codigo(s.editar(admin, 'p1', { ...dto, codigo: 'MGP2' }, ['p1']))).resolves.toBe('campo-reservado');
    await expect(codigo(s.editar(admin, 'p1', { ...dto, facultadId: 'f2' }, ['p1']))).resolves.toBe('campo-reservado');

    await s.editar(admin, 'p1', dto, ['p1']);
    expect(tx.programa.update).toHaveBeenCalledWith({ where: { id: 'p1' }, data: expect.objectContaining({ nombre: 'Gestión Pública y Gobierno', modalidad: 'virtual' }) });
    expect(a.registrar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'programa.editado' }), tx);
  });

  it('solo asocia períodos activos', async () => {
    const { s, prisma } = servicio();
    prisma.programa.findUnique.mockResolvedValue(programa());
    prisma.periodoAcademico.findUnique.mockResolvedValue({ estado: 'inactivo', codigo: '2025-II' });
    await expect(codigo(s.asociarPeriodo(admin, 'p1', 'pe9'))).resolves.toBe('periodo-inactivo');
  });
});

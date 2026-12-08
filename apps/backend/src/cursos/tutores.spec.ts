import { BadRequestException, ConflictException, ForbiddenException, NotFoundException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuditoriaService } from '../auditoria/auditoria.service.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Prisma, type EstadoAsignacion, type EstadoConvocatoria } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { cursosDeTutor, tutorAlcanzaAsignatura } from './alcance-tutor.js';
import { CursoTutoresController, AsignacionesTutorController, TutorCursosController } from './tutores.controller.js';
import { TutoresService, esSoloLectura, matriculasVisibles } from './tutores.service.js';
import type { NotificacionesService } from '../notificaciones/notificaciones.service.js';

/** Los avisos se prueban en las suites de integración: aquí la emisión no hace nada. */
const SIN_AVISOS = { emitir: async () => undefined } as unknown as NotificacionesService;

const jest = import.meta.jest;
const admin = { id: 'u-admin', direccionIp: '::1' };

async function codigo(promesa: Promise<unknown>): Promise<string> {
  try {
    await promesa;
  } catch (e) {
    if (e instanceof BadRequestException || e instanceof ConflictException || e instanceof NotFoundException) {
      return (e.getResponse() as { error: string }).error;
    }
    throw e;
  }
  throw new Error('Se esperaba un error');
}

const errorPrisma = (c: string) => new Prisma.PrismaClientKnownRequestError('x', { code: c, clientVersion: 'test' });
const tutorOk = { correo: 'lquishpe@posgrado.example', estado: 'activo', roles: [{ rol: 'tutor' }] };
const asignacion = (estado: EstadoAsignacion = 'activa', extra: Record<string, unknown> = {}) => ({
  id: 'at1',
  estado,
  tutorId: 't1',
  cursoId: 'k1',
  asignaturaId: null as string | null,
  curso: { convocatoria: { id: 'c1' } },
  ...extra,
});

function servicio(estadoConvocatoria: EstadoConvocatoria = 'en_curso') {
  const db = {
    curso: { findUnique: jest.fn(async () => ({ convocatoria: { id: 'c1', programaId: 'p1' } })) },
    usuario: { findUnique: jest.fn(async () => tutorOk as unknown) },
    asignatura: { findFirst: jest.fn(async () => ({ id: 'a1' }) as unknown) },
    asignacionTutor: {
      findUnique: jest.fn(async () => asignacion() as unknown),
      findMany: jest.fn(async () => [] as unknown[]),
      create: jest.fn(async () => ({ id: 'at2' })),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    $queryRaw: jest.fn(async (..._a: unknown[]) => [{ estado: estadoConvocatoria }]),
    $transaction: jest.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(db)),
  };
  const auditoria = { registrar: jest.fn() };
  const s = new TutoresService(db as unknown as PrismaService, auditoria as unknown as AuditoriaService, SIN_AVISOS);
  const listar = jest.spyOn(s, 'listarDeCurso').mockResolvedValue([]);
  return { s, db, auditoria, listar };
}

describe('asignar (D-085, D-089, D-092, D-093)', () => {
  it('crea la asignación del curso completo con el responsable y audita', async () => {
    const { s, db, auditoria } = servicio();
    const r = await s.asignar(admin, 'k1', { tutorId: 't1', motivo: '  Cubre el curso  ' });
    expect(r.asignacionId).toBe('at2');
    expect(db.asignacionTutor.create).toHaveBeenCalledWith({
      data: { tutorId: 't1', cursoId: 'k1', asignaturaId: null, asignadoPorId: 'u-admin', motivo: 'Cubre el curso' },
      select: { id: true },
    });
    expect(auditoria.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ actorId: 'u-admin', accion: 'asignacion_tutor.creada', recurso: 'asignacion_tutor', recursoId: 'at2', motivo: 'Cubre el curso' }),
      db,
    );
  });

  it('con asignatura la comprueba en el curso; una ajena es un 400', async () => {
    const { s, db } = servicio();
    await s.asignar(admin, 'k1', { tutorId: 't1', asignaturaId: 'a1' });
    expect(db.asignatura.findFirst).toHaveBeenCalledWith({ where: { id: 'a1', cursoId: 'k1' }, select: { id: true } });
    db.asignatura.findFirst.mockResolvedValue(null);
    await expect(codigo(s.asignar(admin, 'k1', { tutorId: 't1', asignaturaId: 'otra' }))).resolves.toBe('asignatura-invalida');
  });

  it('bloquea la convocatoria con FOR SHARE antes de escribir', async () => {
    const { s, db } = servicio();
    await s.asignar(admin, 'k1', { tutorId: 't1' });
    const sql = (db.$queryRaw.mock.calls[0]![0] as TemplateStringsArray).join('?');
    expect(sql).toContain('FOR SHARE');
    expect(db.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(db.asignacionTutor.create.mock.invocationCallOrder[0]!);
  });

  it.each(['borrador', 'programada', 'abierta', 'preparacion', 'en_curso', 'suspendida'] as const)('con la convocatoria %s se puede asignar', async (estado) => {
    const { s } = servicio(estado);
    await expect(s.asignar(admin, 'k1', { tutorId: 't1' })).resolves.toBeDefined();
  });

  it.each(['cerrada', 'cancelada'] as const)('con la convocatoria %s no se puede asignar (D-089)', async (estado) => {
    const { s, db } = servicio(estado);
    await expect(codigo(s.asignar(admin, 'k1', { tutorId: 't1' }))).resolves.toBe('curso-no-admite-asignaciones');
    expect(db.asignacionTutor.create).not.toHaveBeenCalled();
  });

  it('exige el rol tutor y la cuenta activa, leídos en la transacción (D-092)', async () => {
    const { s, db } = servicio();
    db.usuario.findUnique.mockResolvedValue({ ...tutorOk, roles: [{ rol: 'coordinador' }] });
    await expect(codigo(s.asignar(admin, 'k1', { tutorId: 't1' }))).resolves.toBe('sin-rol-tutor');
    db.usuario.findUnique.mockResolvedValue({ ...tutorOk, estado: 'inactivo' });
    await expect(codigo(s.asignar(admin, 'k1', { tutorId: 't1' }))).resolves.toBe('cuenta-inactiva');
    db.usuario.findUnique.mockResolvedValue(null);
    await expect(codigo(s.asignar(admin, 'k1', { tutorId: 't1' }))).resolves.toBe('no-encontrado');
    expect(db.asignacionTutor.create).not.toHaveBeenCalled();
  });

  it('un tutor que también es coordinador o administrador se puede asignar (D-095)', async () => {
    const { s, db } = servicio();
    db.usuario.findUnique.mockResolvedValue({ ...tutorOk, roles: [{ rol: 'tutor' }, { rol: 'coordinador' }, { rol: 'administrador' }] });
    await expect(s.asignar(admin, 'k1', { tutorId: 't1' })).resolves.toBeDefined();
  });

  it('el curso inexistente es un 404', async () => {
    const { s, db } = servicio();
    db.curso.findUnique.mockResolvedValue(null as never);
    await expect(codigo(s.asignar(admin, 'nada', { tutorId: 't1' }))).resolves.toBe('no-encontrado');
  });

  it('la asignación vigente repetida es un 409 (P2002) y una asignatura sin pareja en la base, un 400 (P2003)', async () => {
    const { s, db } = servicio();
    db.asignacionTutor.create.mockRejectedValueOnce(errorPrisma('P2002'));
    await expect(codigo(s.asignar(admin, 'k1', { tutorId: 't1' }))).resolves.toBe('ya-asignado');
    db.asignacionTutor.create.mockRejectedValueOnce(errorPrisma('P2003'));
    await expect(codigo(s.asignar(admin, 'k1', { tutorId: 't1', asignaturaId: 'a1' }))).resolves.toBe('asignatura-invalida');
  });
});

describe('cambiar (D-093)', () => {
  const casos: [string, EstadoAsignacion, 'suspender' | 'reactivar' | 'finalizar', EstadoAsignacion | null][] = [
    ['suspender una activa', 'activa', 'suspender', 'suspendida'],
    ['reactivar una suspendida', 'suspendida', 'reactivar', 'activa'],
    ['finalizar una activa', 'activa', 'finalizar', 'finalizada'],
    ['finalizar una suspendida', 'suspendida', 'finalizar', 'finalizada'],
    ['suspender una suspendida', 'suspendida', 'suspender', null],
    ['reactivar una activa', 'activa', 'reactivar', null],
    ['suspender una finalizada', 'finalizada', 'suspender', null],
    ['reactivar una finalizada', 'finalizada', 'reactivar', null],
    ['finalizar una finalizada (es definitivo)', 'finalizada', 'finalizar', null],
  ];

  it.each(casos)('%s', async (_n, desde, cambio, hasta) => {
    const { s, db, auditoria } = servicio();
    db.asignacionTutor.findUnique.mockResolvedValue(asignacion(desde));
    if (!hasta) {
      await expect(codigo(s.cambiar(admin, 'at1', cambio, 'Motivo'))).resolves.toBe('cambio-no-permitido');
      expect(db.asignacionTutor.updateMany).not.toHaveBeenCalled();
      return;
    }
    await s.cambiar(admin, 'at1', cambio, '  Licencia  ');
    const llamada = db.asignacionTutor.updateMany.mock.calls[0]![0] as { where: unknown; data: Record<string, unknown> };
    // Condicionado al estado leído, no un update por id.
    expect(llamada.where).toEqual({ id: 'at1', estado: { in: expect.arrayContaining([desde]) } });
    expect(llamada.data).toMatchObject({ estado: hasta, motivo: 'Licencia', asignadoPorId: 'u-admin' });
    expect('fechaFin' in llamada.data).toBe(hasta === 'finalizada');
    const accion = { suspendida: 'suspendida', activa: 'reactivada', finalizada: 'finalizada' }[hasta];
    expect(auditoria.registrar).toHaveBeenCalledWith(expect.objectContaining({ accion: `asignacion_tutor.${accion}`, motivo: 'Licencia' }), db);
  });

  it('el motivo es obligatorio y no puede ser solo espacios', async () => {
    const { s, db } = servicio();
    await expect(codigo(s.cambiar(admin, 'at1', 'suspender', '   '))).resolves.toBe('motivo-obligatorio');
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('si otra persona la cambió entretanto (updateMany sin filas) responde 409 y no audita', async () => {
    const { s, db, auditoria } = servicio();
    db.asignacionTutor.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(codigo(s.cambiar(admin, 'at1', 'suspender', 'Motivo'))).resolves.toBe('estado-cambiado');
    expect(auditoria.registrar).not.toHaveBeenCalled();
  });

  it('una asignación inexistente es un 404', async () => {
    const { s, db } = servicio();
    db.asignacionTutor.findUnique.mockResolvedValue(null);
    await expect(codigo(s.cambiar(admin, 'nada', 'finalizar', 'Motivo'))).resolves.toBe('no-encontrado');
  });

  it.each(['cerrada', 'cancelada'] as const)('con la convocatoria %s solo se puede finalizar (D-089)', async (estado) => {
    const { s, db } = servicio(estado);
    await expect(codigo(s.cambiar(admin, 'at1', 'suspender', 'Motivo'))).resolves.toBe('curso-no-admite-asignaciones');
    db.asignacionTutor.findUnique.mockResolvedValue(asignacion('suspendida'));
    await expect(codigo(s.cambiar(admin, 'at1', 'reactivar', 'Motivo'))).resolves.toBe('curso-no-admite-asignaciones');
    await expect(s.cambiar(admin, 'at1', 'finalizar', 'Motivo')).resolves.toBeDefined();
  });

  it('reactivar y suspender se permiten con el curso suspendido', async () => {
    const { s, db } = servicio('suspendida');
    await expect(s.cambiar(admin, 'at1', 'suspender', 'Motivo')).resolves.toBeDefined();
    db.asignacionTutor.findUnique.mockResolvedValue(asignacion('suspendida'));
    await expect(s.cambiar(admin, 'at1', 'reactivar', 'Motivo')).resolves.toBeDefined();
  });

  it('reactivar comprueba la cuenta y el rol tutor (D-092); suspender y finalizar no', async () => {
    const { s, db } = servicio();
    db.asignacionTutor.findUnique.mockResolvedValue(asignacion('suspendida'));
    db.usuario.findUnique.mockResolvedValue({ ...tutorOk, estado: 'inactivo' });
    await expect(codigo(s.cambiar(admin, 'at1', 'reactivar', 'Motivo'))).resolves.toBe('cuenta-inactiva');
    db.usuario.findUnique.mockResolvedValue({ ...tutorOk, roles: [{ rol: 'coordinador' }] });
    await expect(codigo(s.cambiar(admin, 'at1', 'reactivar', 'Motivo'))).resolves.toBe('sin-rol-tutor');
    expect(db.asignacionTutor.updateMany).not.toHaveBeenCalled();
    await expect(s.cambiar(admin, 'at1', 'finalizar', 'Motivo')).resolves.toBeDefined();
  });
});

describe('reasignar (D-093)', () => {
  it('finaliza la anterior y crea la nueva con el mismo alcance, en una operación y con la auditoría de la reasignación y la de la nueva', async () => {
    const { s, db, auditoria } = servicio();
    db.asignacionTutor.findUnique.mockResolvedValue(asignacion('suspendida', { asignaturaId: 'a1' }));
    const r = await s.reasignar(admin, 'at1', { nuevoTutorId: 't2', motivo: 'Cambio de carga' });
    expect(r.asignacionId).toBe('at2');
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(db.asignacionTutor.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'at1', estado: { in: ['activa', 'suspendida'] } }, data: expect.objectContaining({ estado: 'finalizada', motivo: 'Cambio de carga' }) }),
    );
    expect(db.asignacionTutor.create).toHaveBeenCalledWith({
      data: { tutorId: 't2', cursoId: 'k1', asignaturaId: 'a1', asignadoPorId: 'u-admin', motivo: 'Cambio de carga' },
      select: { id: true },
    });
    expect(auditoria.registrar).toHaveBeenCalledTimes(2);
    expect(auditoria.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ accion: 'asignacion_tutor.creada', recursoId: 'at2', valorNuevo: expect.objectContaining({ asignacionAnteriorId: 'at1', tutorId: 't2' }) }),
      db,
    );
    expect(auditoria.registrar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'asignacion_tutor.reasignada', recursoId: 'at1', motivo: 'Cambio de carga' }), db);
  });

  it('rechaza el mismo tutor, una finalizada, un nuevo sin rol y un curso cerrado', async () => {
    const { s, db } = servicio();
    await expect(codigo(s.reasignar(admin, 'at1', { nuevoTutorId: 't1', motivo: 'Motivo' }))).resolves.toBe('mismo-tutor');
    db.usuario.findUnique.mockResolvedValue({ ...tutorOk, roles: [] });
    await expect(codigo(s.reasignar(admin, 'at1', { nuevoTutorId: 't2', motivo: 'Motivo' }))).resolves.toBe('sin-rol-tutor');
    db.asignacionTutor.findUnique.mockResolvedValue(asignacion('finalizada'));
    await expect(codigo(s.reasignar(admin, 'at1', { nuevoTutorId: 't2', motivo: 'Motivo' }))).resolves.toBe('cambio-no-permitido');
    expect(db.asignacionTutor.create).not.toHaveBeenCalled();
    const otro = servicio('cerrada');
    await expect(codigo(otro.s.reasignar(admin, 'at1', { nuevoTutorId: 't2', motivo: 'Motivo' }))).resolves.toBe('curso-no-admite-asignaciones');
  });

  it('si el nuevo ya tiene la asignación (P2002) o la anterior cambió, responde 409', async () => {
    const { s, db } = servicio();
    db.asignacionTutor.create.mockRejectedValueOnce(errorPrisma('P2002'));
    await expect(codigo(s.reasignar(admin, 'at1', { nuevoTutorId: 't2', motivo: 'Motivo' }))).resolves.toBe('ya-asignado');
    db.asignacionTutor.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(codigo(s.reasignar(admin, 'at1', { nuevoTutorId: 't2', motivo: 'Motivo' }))).resolves.toBe('estado-cambiado');
  });

  it('el motivo es obligatorio', async () => {
    const { s } = servicio();
    await expect(codigo(s.reasignar(admin, 'at1', { nuevoTutorId: 't2', motivo: '  ' }))).resolves.toBe('motivo-obligatorio');
  });
});

describe('listarDeCurso: alcance del coordinador', () => {
  it('un curso de otro programa o inexistente es un 404', async () => {
    const db = { curso: { findUnique: jest.fn(async () => ({ convocatoria: { programaId: 'p1' } })) }, asignacionTutor: { findMany: jest.fn(async () => []) } };
    const s = new TutoresService(db as unknown as PrismaService, {} as AuditoriaService, SIN_AVISOS);
    await expect(codigo(s.listarDeCurso('k1', ['p9']))).resolves.toBe('no-encontrado');
    expect(db.asignacionTutor.findMany).not.toHaveBeenCalled();
    await expect(s.listarDeCurso('k1', ['p1'])).resolves.toEqual([]);
    await expect(s.listarDeCurso('k1')).resolves.toEqual([]);
    db.curso.findUnique.mockResolvedValueOnce(null as never);
    await expect(codigo(s.listarDeCurso('k1'))).resolves.toBe('no-encontrado');
  });

  it('vigentes primero y luego el historial, con motivos', async () => {
    const f = (id: string, estado: EstadoAsignacion, fin: string | null) => ({
      id,
      estado,
      fechaInicio: new Date('2026-10-01T00:00:00Z'),
      fechaFin: fin ? new Date(fin) : null,
      motivo: estado === 'finalizada' ? 'Cambio' : null,
      tutor: { id: 't', nombres: 'A', apellidos: 'B', correo: 'a@b.example', estado: 'activo' },
      asignatura: null,
      asignadoPor: { id: 'u', nombres: 'R', apellidos: 'S' },
    });
    const db = {
      curso: { findUnique: jest.fn(async () => ({ convocatoria: { programaId: 'p1' } })) },
      asignacionTutor: { findMany: jest.fn(async () => [f('a', 'finalizada', '2026-11-01T00:00:00Z'), f('b', 'activa', null), f('c', 'finalizada', '2026-11-20T00:00:00Z'), f('d', 'suspendida', null)]) },
    };
    const s = new TutoresService(db as unknown as PrismaService, {} as AuditoriaService, SIN_AVISOS);
    const r = await s.listarDeCurso('k1');
    expect(r.map((x) => x.id)).toEqual(['b', 'd', 'c', 'a']);
    expect(r[2]).toMatchObject({ motivo: 'Cambio', fechaFin: '2026-11-20T00:00:00.000Z' });
  });
});

describe('alcance del tutor (D-085, D-089)', () => {
  it('cursosDeTutor consulta solo asignaciones activas de la sesión en cursos no cancelados', async () => {
    const tx = { asignacionTutor: { findMany: jest.fn(async () => [{ cursoId: 'k1', asignaturaId: null }, { cursoId: 'k2', asignaturaId: 'a1' }, { cursoId: 'k2', asignaturaId: 'a2' }]) } };
    const r = await cursosDeTutor(tx as never, 'u-tutor');
    expect(tx.asignacionTutor.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tutorId: 'u-tutor', estado: 'activa', curso: { convocatoria: { estado: { not: 'cancelada' } } } } }),
    );
    expect(r.get('k1')).toEqual({ completo: true, asignaturaIds: [] });
    expect(r.get('k2')).toEqual({ completo: false, asignaturaIds: ['a1', 'a2'] });
  });

  it('la asignación del curso alcanza cualquier asignatura del curso, incluso las futuras; la de una asignatura, solo esa', async () => {
    const tx = {
      asignatura: { findUnique: jest.fn(async ({ where }: { where: { id: string } }) => (where.id === 'nada' ? null : { cursoId: 'k1' })) },
      asignacionTutor: { findMany: jest.fn(async () => [{ cursoId: 'k1', asignaturaId: null }]) },
    };
    await expect(tutorAlcanzaAsignatura(tx as never, 'u', 'a-nueva')).resolves.toBe(true);
    await expect(tutorAlcanzaAsignatura(tx as never, 'u', 'nada')).resolves.toBe(false);
    tx.asignacionTutor.findMany.mockResolvedValue([{ cursoId: 'k1', asignaturaId: 'a1' }] as never);
    await expect(tutorAlcanzaAsignatura(tx as never, 'u', 'a1')).resolves.toBe(true);
    await expect(tutorAlcanzaAsignatura(tx as never, 'u', 'a2')).resolves.toBe(false);
    tx.asignacionTutor.findMany.mockResolvedValue([] as never);
    await expect(tutorAlcanzaAsignatura(tx as never, 'u', 'a1')).resolves.toBe(false);
  });

  it('un curso que no alcanza es un 404 y los estudiantes salen sin identificación ni teléfono', async () => {
    const db = {
      asignacionTutor: { findMany: jest.fn(async () => [{ cursoId: 'k1', asignaturaId: 'a1' }]) },
      curso: {
        findUnique: jest.fn(async () => ({
          id: 'k1',
          nombre: 'C',
          descripcion: null,
          origenId: null,
          convocatoria: { id: 'c1', nombre: 'C', estado: 'cerrada', fechaInicio: null, fechaFin: null, programa: { id: 'p', codigo: 'MGP', nombre: 'P' }, periodo: { id: 'q', codigo: '2026-II', nombre: 'Q' } },
          modulos: [],
          asignaturas: [
            { id: 'a1', moduloId: null, nombre: 'A1', descripcion: null, orden: 1 },
            { id: 'a2', moduloId: null, nombre: 'A2', descripcion: null, orden: 2 },
          ],
        })),
      },
      matricula: { findMany: jest.fn(async () => [{ id: 'm1', estudiante: { nombres: 'Valeria', apellidos: 'Gutiérrez', correo: 'valeria@correo.example' } }]) },
    };
    const s = new TutoresService(db as unknown as PrismaService, {} as AuditoriaService, SIN_AVISOS);
    await expect(codigo(s.cursoDeTutor('u', 'otro'))).resolves.toBe('no-encontrado');
    const c = await s.cursoDeTutor('u', 'k1');
    expect(c.soloLectura).toBe(true);
    expect(c.asignaturasDirectas.map((a) => [a.id, a.alcanzada])).toEqual([['a1', true], ['a2', false]]);
    expect(c.estudiantes).toEqual([{ matriculaId: 'm1', nombres: 'Valeria', apellidos: 'Gutiérrez', correo: 'valeria@correo.example' }]);
    expect(db.matricula.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { convocatoriaId: 'c1', estado: 'finalizada' }, select: { id: true, estudiante: { select: { nombres: true, apellidos: true, correo: true } } } }),
    );
  });

  it('los controladores del tutor usan solo el usuario de la sesión', async () => {
    const tutores = { misCursosTutor: jest.fn(async () => []), cursoDeTutor: jest.fn(async () => ({})) };
    const c = new TutorCursosController(tutores as unknown as TutoresService);
    await c.listar({ usuario: { id: 'u-sesion' } } as never);
    await c.detalle({ usuario: { id: 'u-sesion' } } as never, 'k1');
    expect(tutores.misCursosTutor).toHaveBeenCalledWith('u-sesion');
    expect(tutores.cursoDeTutor).toHaveBeenCalledWith('u-sesion', 'k1');
  });
});

describe('roles de las rutas (RolesGuard con los metadatos reales)', () => {
  const guard = new RolesGuard(new Reflector());
  function pasa(roles: string[], clase: new (...args: never[]) => object, metodo: string): boolean {
    const ctx = {
      getHandler: () => (clase.prototype as Record<string, () => void>)[metodo],
      getClass: () => clase,
      switchToHttp: () => ({ getRequest: () => ({ usuario: { roles } }) }),
    } as unknown as ExecutionContext;
    try {
      return guard.canActivate(ctx);
    } catch (e) {
      if (e instanceof ForbiddenException) return false;
      throw e;
    }
  }

  it('GET /cursos/:id/tutores: administrador y coordinador; tutor y postulante no', () => {
    expect(pasa(['administrador'], CursoTutoresController, 'listar')).toBe(true);
    expect(pasa(['coordinador'], CursoTutoresController, 'listar')).toBe(true);
    expect(pasa(['tutor'], CursoTutoresController, 'listar')).toBe(false);
    expect(pasa(['postulante'], CursoTutoresController, 'listar')).toBe(false);
  });

  it('POST /cursos/:id/tutores: solo el administrador (el coordinador recibe 403)', () => {
    expect(pasa(['administrador'], CursoTutoresController, 'asignar')).toBe(true);
    expect(pasa(['coordinador'], CursoTutoresController, 'asignar')).toBe(false);
    expect(pasa(['tutor'], CursoTutoresController, 'asignar')).toBe(false);
    expect(pasa(['postulante'], CursoTutoresController, 'asignar')).toBe(false);
  });

  it.each(['suspender', 'reactivar', 'finalizar', 'reasignar'])('POST /asignaciones-tutor/:id/%s: solo el administrador', (metodo) => {
    expect(pasa(['administrador'], AsignacionesTutorController, metodo)).toBe(true);
    expect(pasa(['coordinador'], AsignacionesTutorController, metodo)).toBe(false);
    expect(pasa(['tutor'], AsignacionesTutorController, metodo)).toBe(false);
    expect(pasa(['postulante'], AsignacionesTutorController, metodo)).toBe(false);
  });

  it.each(['listar', 'detalle'])('/tutor/cursos (%s): solo el tutor', (metodo) => {
    expect(pasa(['tutor'], TutorCursosController, metodo)).toBe(true);
    expect(pasa(['administrador'], TutorCursosController, metodo)).toBe(false);
    expect(pasa(['coordinador'], TutorCursosController, metodo)).toBe(false);
    expect(pasa(['postulante'], TutorCursosController, metodo)).toBe(false);
  });
});

describe('vista del tutor según el estado del curso (D-089, D-098, D-100)', () => {
  it('solo lectura en Finalizado y Suspendido', () => {
    expect(esSoloLectura('finalizado')).toBe(true);
    expect(esSoloLectura('suspendido')).toBe(true);
    expect(esSoloLectura('en_curso')).toBe(false);
    expect(esSoloLectura('en_preparacion')).toBe(false);
  });

  it('en Finalizado ve las matrículas Finalizadas; en el resto, las Vigentes', () => {
    expect(matriculasVisibles('finalizado')).toBe('finalizada');
    expect(matriculasVisibles('en_curso')).toBe('vigente');
    expect(matriculasVisibles('suspendido')).toBe('vigente');
  });
});

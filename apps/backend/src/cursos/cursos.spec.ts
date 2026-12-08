import { BadRequestException, ConflictException, ForbiddenException, NotFoundException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuditoriaService } from '../auditoria/auditoria.service.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { ConvocatoriasController } from '../convocatorias/convocatorias.controller.js';
import { Prisma, type EstadoConvocatoria } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { AsignaturasController, CursosController, MiCursoController, ModulosController } from './cursos.controller.js';
import { CursosService } from './cursos.service.js';
import { edicionDeEstructura, estadoDeCurso } from './estado.js';
import { copiarEstructura } from './estructura.js';

const jest = import.meta.jest;
const admin = { id: 'u-admin', direccionIp: '::1' };
const ESTADOS: EstadoConvocatoria[] = ['borrador', 'programada', 'abierta', 'preparacion', 'en_curso', 'cerrada', 'suspendida', 'cancelada'];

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

const conv = (estado: EstadoConvocatoria = 'borrador', programaId = 'p1') => ({ id: 'c1', estado, programaId });
const sel = { id: true };

function servicio() {
  const db = {
    curso: { findMany: jest.fn(async () => [] as unknown[]), findUnique: jest.fn(), findUniqueOrThrow: jest.fn(async () => ({ nombre: 'Curso', descripcion: null })), update: jest.fn() },
    moduloCurso: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      aggregate: jest.fn(async () => ({ _max: { orden: 2 } })),
      create: jest.fn(async () => ({ id: 'm9' })),
      update: jest.fn(),
      delete: jest.fn(),
    },
    asignatura: {
      findUnique: jest.fn(),
      aggregate: jest.fn(async () => ({ _max: { orden: null as number | null } })),
      count: jest.fn(async () => 0),
      create: jest.fn(async () => ({ id: 'a9' })),
      update: jest.fn(),
      delete: jest.fn(),
    },
    matricula: { findMany: jest.fn(async () => [] as unknown[]) },
    asignacionTutor: { count: jest.fn(async () => 0), findMany: jest.fn(async () => [] as unknown[]) },
    conjuntoGrupos: { count: jest.fn(async () => 0) },
    actividad: { count: jest.fn(async () => 0) },
    // El estado se lee con SELECT … FOR SHARE: aquí sale de la entidad que acaba de devolver su findUnique.
    $queryRaw: jest.fn(async () => {
      const lecturas = [db.curso.findUnique, db.moduloCurso.findUnique, db.asignatura.findUnique].filter((f) => f.mock.calls.length);
      const ultima = lecturas.sort((a, b) => Math.max(...b.mock.invocationCallOrder) - Math.max(...a.mock.invocationCallOrder))[0]!;
      const entidad = (await ultima.mock.results.at(-1)!.value) as { convocatoria?: { estado: EstadoConvocatoria }; curso?: { convocatoria: { estado: EstadoConvocatoria } } };
      return [{ estado: (entidad.convocatoria ?? entidad.curso!.convocatoria).estado }];
    }),
    $transaction: jest.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(db)),
  };
  const auditoria = { registrar: jest.fn(), resolverPrograma: jest.fn(async () => 'pg1') };
  const s = new CursosService(db as unknown as PrismaService, auditoria as unknown as AuditoriaService);
  // Tras escribir, el servicio vuelve a leer el curso: aquí no interesa su forma.
  const buscar = jest.spyOn(s, 'buscar').mockResolvedValue({ id: 'k1' } as never);
  return { s, db, auditoria, buscar };
}

function cursoDe(estado: EstadoConvocatoria = 'borrador', programaId = 'p1') {
  return { id: 'k1', convocatoria: conv(estado, programaId) };
}
function moduloDe(estado: EstadoConvocatoria = 'borrador', programaId = 'p1') {
  return { id: 'm1', cursoId: 'k1', nombre: 'Fundamentos', descripcion: null, orden: 1, curso: { convocatoria: conv(estado, programaId) } };
}
function asignaturaDe(estado: EstadoConvocatoria = 'borrador', moduloId: string | null = 'm1', programaId = 'p1') {
  return { id: 'a1', cursoId: 'k1', moduloId, nombre: 'Redacción', descripcion: null, orden: 1, curso: { convocatoria: conv(estado, programaId) } };
}
const error = (codigoPrisma: string) => new Prisma.PrismaClientKnownRequestError('x', { code: codigoPrisma, clientVersion: 'test' });

describe('estado derivado del curso (D-077)', () => {
  it.each([
    ['borrador', 'en_preparacion'],
    ['programada', 'en_preparacion'],
    ['abierta', 'en_preparacion'],
    ['preparacion', 'en_preparacion'],
    ['en_curso', 'en_curso'],
    ['cerrada', 'finalizado'],
    ['suspendida', 'suspendido'],
    ['cancelada', 'cancelado'],
  ] as const)('%s → %s', (estado, esperado) => {
    expect(estadoDeCurso(estado)).toBe(esperado);
  });

  it('la edición de la estructura sigue D-080', () => {
    expect(ESTADOS.map((e) => [e, edicionDeEstructura(e)])).toEqual([
      ['borrador', 'libre'],
      ['programada', 'libre'],
      ['abierta', 'libre'],
      ['preparacion', 'libre'],
      ['en_curso', 'parcial'],
      ['cerrada', 'lectura'],
      ['suspendida', 'lectura'],
      ['cancelada', 'lectura'],
    ]);
  });
});

describe('alcance del coordinador: un curso de otro programa es un 404', () => {
  const ajeno = ['p9'];

  it('GET del curso', async () => {
    const db = { curso: { findUnique: jest.fn(async () => ({ id: 'k1', convocatoria: { programa: { id: 'p1' }, estado: 'borrador' } })) } };
    const s = new CursosService(db as unknown as PrismaService, {} as AuditoriaService);
    await expect(codigo(s.buscar('k1', ajeno))).resolves.toBe('no-encontrado');
    db.curso.findUnique.mockResolvedValueOnce(null as never);
    await expect(codigo(s.buscar('k1'))).resolves.toBe('no-encontrado');
  });

  it('PUT del curso y creación de módulos y asignaturas', async () => {
    const { s, db, auditoria } = servicio();
    db.curso.findUnique.mockResolvedValue(cursoDe('borrador', 'p1'));
    await expect(codigo(s.editarCurso(admin, 'k1', { nombre: 'X' }, ajeno))).resolves.toBe('no-encontrado');
    await expect(codigo(s.crearModulo(admin, 'k1', { nombre: 'X' }, ajeno))).resolves.toBe('no-encontrado');
    await expect(codigo(s.crearAsignatura(admin, 'k1', { nombre: 'X' }, ajeno))).resolves.toBe('no-encontrado');
    expect(db.curso.update).not.toHaveBeenCalled();
    expect(db.moduloCurso.create).not.toHaveBeenCalled();
    expect(db.asignatura.create).not.toHaveBeenCalled();
    expect(auditoria.registrar).not.toHaveBeenCalled();
  });

  it('PUT y quitar de módulos y asignaturas por su id', async () => {
    const { s, db, auditoria } = servicio();
    db.moduloCurso.findUnique.mockResolvedValue(moduloDe('borrador', 'p1'));
    db.asignatura.findUnique.mockResolvedValue(asignaturaDe('borrador', 'm1', 'p1'));
    await expect(codigo(s.editarModulo(admin, 'm1', { nombre: 'X' }, ajeno))).resolves.toBe('no-encontrado');
    await expect(codigo(s.quitarModulo(admin, 'm1', ajeno))).resolves.toBe('no-encontrado');
    await expect(codigo(s.editarAsignatura(admin, 'a1', { nombre: 'X' }, ajeno))).resolves.toBe('no-encontrado');
    await expect(codigo(s.quitarAsignatura(admin, 'a1', ajeno))).resolves.toBe('no-encontrado');
    expect(db.moduloCurso.update).not.toHaveBeenCalled();
    expect(db.moduloCurso.delete).not.toHaveBeenCalled();
    expect(db.asignatura.update).not.toHaveBeenCalled();
    expect(db.asignatura.delete).not.toHaveBeenCalled();
    expect(auditoria.registrar).not.toHaveBeenCalled();
  });

  it('el coordinador del programa sí puede', async () => {
    const { s, db } = servicio();
    db.curso.findUnique.mockResolvedValue(cursoDe('borrador', 'p1'));
    await expect(s.crearModulo(admin, 'k1', { nombre: 'Fundamentos' }, ['p1'])).resolves.toMatchObject({ moduloId: 'm9' });
  });

  it('el listado se limita al alcance y lo combina con el filtro de programa', async () => {
    const { s, db } = servicio();
    await s.listar({ programaId: 'p2', estado: 'en_preparacion' }, ['p1']);
    const where = (db.curso.findMany.mock.calls[0] as unknown as [{ where: { convocatoria: { AND: unknown[] } } }])[0].where;
    expect(where.convocatoria.AND).toEqual([
      { programaId: { in: ['p1'] } },
      { programaId: 'p2' },
      {},
      { estado: { in: ['borrador', 'programada', 'abierta', 'preparacion'] } },
    ]);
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

  const rutas: [new (...args: never[]) => object, string][] = [
    [CursosController, 'listar'],
    [CursosController, 'detalle'],
    [CursosController, 'editar'],
    [CursosController, 'crearModulo'],
    [CursosController, 'crearAsignatura'],
    [ModulosController, 'editar'],
    [ModulosController, 'quitar'],
    [AsignaturasController, 'editar'],
    [AsignaturasController, 'quitar'],
  ];

  it.each(rutas)('%p.%s: tutor y postulante reciben 403; administrador y coordinador pasan', (clase, metodo) => {
    expect(pasa(['tutor'], clase, metodo)).toBe(false);
    expect(pasa(['postulante'], clase, metodo)).toBe(false);
    expect(pasa(['administrador'], clase, metodo)).toBe(true);
    expect(pasa(['coordinador'], clase, metodo)).toBe(true);
  });

  it('duplicar convocatoria (que ahora copia la estructura) es solo del administrador', () => {
    expect(pasa(['administrador'], ConvocatoriasController, 'duplicar')).toBe(true);
    expect(pasa(['coordinador'], ConvocatoriasController, 'duplicar')).toBe(false);
    expect(pasa(['tutor'], ConvocatoriasController, 'duplicar')).toBe(false);
    expect(pasa(['postulante'], ConvocatoriasController, 'duplicar')).toBe(false);
  });

  it('/mi-curso es solo del postulante', () => {
    expect(pasa(['postulante'], MiCursoController, 'listar')).toBe(true);
    expect(pasa(['administrador'], MiCursoController, 'listar')).toBe(false);
    expect(pasa(['coordinador'], MiCursoController, 'listar')).toBe(false);
    expect(pasa(['tutor'], MiCursoController, 'listar')).toBe(false);
  });
});

describe('edición de la estructura según el estado (D-080)', () => {
  const LIBRES: EstadoConvocatoria[] = ['borrador', 'programada', 'abierta', 'preparacion'];
  const LECTURA: EstadoConvocatoria[] = ['cerrada', 'suspendida', 'cancelada'];

  it.each(LIBRES)('%s: todo se permite, incluso quitar y mover', async (estado) => {
    const { s, db } = servicio();
    db.curso.findUnique.mockResolvedValue(cursoDe(estado));
    db.moduloCurso.findUnique.mockResolvedValue(moduloDe(estado));
    db.moduloCurso.findFirst.mockResolvedValue({ id: 'm2' });
    db.asignatura.findUnique.mockResolvedValue(asignaturaDe(estado, 'm1'));
    await s.crearModulo(admin, 'k1', { nombre: 'Nuevo' });
    await s.crearAsignatura(admin, 'k1', { nombre: 'Nueva', moduloId: 'm2' });
    await s.editarModulo(admin, 'm1', { nombre: 'Otro nombre' });
    await s.editarAsignatura(admin, 'a1', { nombre: 'Redacción', moduloId: 'm2' });
    await s.quitarAsignatura(admin, 'a1');
    await s.quitarModulo(admin, 'm1');
    expect(db.moduloCurso.delete).toHaveBeenCalled();
    expect(db.asignatura.delete).toHaveBeenCalled();
  });

  describe('en_curso: solo crear y editar nombre, descripción y orden', () => {
    it('crea y renombra', async () => {
      const { s, db } = servicio();
      db.curso.findUnique.mockResolvedValue(cursoDe('en_curso'));
      db.moduloCurso.findUnique.mockResolvedValue(moduloDe('en_curso'));
      db.asignatura.findUnique.mockResolvedValue(asignaturaDe('en_curso', 'm1'));
      await s.crearModulo(admin, 'k1', { nombre: 'Nuevo' });
      await s.crearAsignatura(admin, 'k1', { nombre: 'Nueva' });
      await s.editarCurso(admin, 'k1', { nombre: 'Curso renombrado' });
      await s.editarModulo(admin, 'm1', { nombre: 'Renombrado', orden: 3 });
      await s.editarAsignatura(admin, 'a1', { nombre: 'Renombrada', descripcion: 'Texto', orden: 2 });
      // moduloId igual al actual no es mover.
      await s.editarAsignatura(admin, 'a1', { nombre: 'Renombrada', moduloId: 'm1' });
      expect(db.asignatura.update).toHaveBeenCalledTimes(2);
    });

    it('no quita ni mueve (409 estructura-bloqueada)', async () => {
      const { s, db } = servicio();
      db.moduloCurso.findUnique.mockResolvedValue(moduloDe('en_curso'));
      db.asignatura.findUnique.mockResolvedValue(asignaturaDe('en_curso', 'm1'));
      await expect(codigo(s.quitarModulo(admin, 'm1'))).resolves.toBe('estructura-bloqueada');
      await expect(codigo(s.quitarAsignatura(admin, 'a1'))).resolves.toBe('estructura-bloqueada');
      await expect(codigo(s.editarAsignatura(admin, 'a1', { nombre: 'X', moduloId: 'm2' }))).resolves.toBe('estructura-bloqueada');
      await expect(codigo(s.editarAsignatura(admin, 'a1', { nombre: 'X', moduloId: null }))).resolves.toBe('estructura-bloqueada');
      expect(db.moduloCurso.delete).not.toHaveBeenCalled();
      expect(db.asignatura.delete).not.toHaveBeenCalled();
      expect(db.asignatura.update).not.toHaveBeenCalled();
    });
  });

  it.each(LECTURA)('%s: solo lectura, todo es 409 estructura-solo-lectura', async (estado) => {
    const { s, db, auditoria } = servicio();
    db.curso.findUnique.mockResolvedValue(cursoDe(estado));
    db.moduloCurso.findUnique.mockResolvedValue(moduloDe(estado));
    db.asignatura.findUnique.mockResolvedValue(asignaturaDe(estado, 'm1'));
    const llamadas = [
      s.editarCurso(admin, 'k1', { nombre: 'X' }),
      s.crearModulo(admin, 'k1', { nombre: 'X' }),
      s.crearAsignatura(admin, 'k1', { nombre: 'X' }),
      s.editarModulo(admin, 'm1', { nombre: 'X' }),
      s.quitarModulo(admin, 'm1'),
      s.editarAsignatura(admin, 'a1', { nombre: 'X' }),
      s.quitarAsignatura(admin, 'a1'),
    ];
    for (const llamada of llamadas) await expect(codigo(llamada)).resolves.toBe('estructura-solo-lectura');
    expect(auditoria.registrar).not.toHaveBeenCalled();
  });
});

describe('reglas de módulos y asignaturas (D-081, §19.6)', () => {
  it('no se quita un módulo con asignaturas (409)', async () => {
    const { s, db, auditoria } = servicio();
    db.moduloCurso.findUnique.mockResolvedValue(moduloDe());
    db.asignatura.count.mockResolvedValue(2);
    await expect(codigo(s.quitarModulo(admin, 'm1'))).resolves.toBe('modulo-con-asignaturas');
    expect(db.moduloCurso.delete).not.toHaveBeenCalled();
    expect(auditoria.registrar).not.toHaveBeenCalled();
  });

  it('si la FK RESTRICT lo detecta primero (P2003) también es 409', async () => {
    const { s, db } = servicio();
    db.moduloCurso.findUnique.mockResolvedValue(moduloDe());
    db.moduloCurso.delete.mockRejectedValue(error('P2003'));
    await expect(codigo(s.quitarModulo(admin, 'm1'))).resolves.toBe('modulo-con-asignaturas');
  });

  it('un nombre repetido en el curso es 409 nombre-duplicado (módulo y asignatura)', async () => {
    const { s, db } = servicio();
    db.curso.findUnique.mockResolvedValue(cursoDe());
    db.moduloCurso.findUnique.mockResolvedValue(moduloDe());
    db.asignatura.findUnique.mockResolvedValue(asignaturaDe());
    db.moduloCurso.create.mockRejectedValue(error('P2002'));
    db.moduloCurso.update.mockRejectedValue(error('P2002'));
    db.asignatura.create.mockRejectedValue(error('P2002'));
    db.asignatura.update.mockRejectedValue(error('P2002'));
    await expect(codigo(s.crearModulo(admin, 'k1', { nombre: 'Fundamentos' }))).resolves.toBe('nombre-duplicado');
    await expect(codigo(s.editarModulo(admin, 'm1', { nombre: 'Fundamentos' }))).resolves.toBe('nombre-duplicado');
    await expect(codigo(s.crearAsignatura(admin, 'k1', { nombre: 'Redacción' }))).resolves.toBe('nombre-duplicado');
    await expect(codigo(s.editarAsignatura(admin, 'a1', { nombre: 'Redacción' }))).resolves.toBe('nombre-duplicado');
  });

  it('un módulo de otro curso (o inexistente) es 400 modulo-invalido al crear y al mover', async () => {
    const { s, db } = servicio();
    db.curso.findUnique.mockResolvedValue(cursoDe());
    db.asignatura.findUnique.mockResolvedValue(asignaturaDe('borrador', 'm1'));
    db.moduloCurso.findFirst.mockResolvedValue(null);
    await expect(codigo(s.crearAsignatura(admin, 'k1', { nombre: 'X', moduloId: 'm-otro-curso' }))).resolves.toBe('modulo-invalido');
    await expect(codigo(s.editarAsignatura(admin, 'a1', { nombre: 'X', moduloId: 'm-otro-curso' }))).resolves.toBe('modulo-invalido');
    expect(db.moduloCurso.findFirst).toHaveBeenCalledWith({ where: { id: 'm-otro-curso', cursoId: 'k1' }, select: sel });
    expect(db.asignatura.create).not.toHaveBeenCalled();
    expect(db.asignatura.update).not.toHaveBeenCalled();
  });

  it('al crear va al final del grupo (orden siguiente) y los nombres se normalizan', async () => {
    const { s, db } = servicio();
    db.curso.findUnique.mockResolvedValue(cursoDe());
    await s.crearModulo(admin, 'k1', { nombre: '  Módulo   uno ' });
    expect(db.moduloCurso.create).toHaveBeenCalledWith({ data: { cursoId: 'k1', nombre: 'Módulo uno', descripcion: null, orden: 3 }, select: sel });
    await s.crearAsignatura(admin, 'k1', { nombre: 'Directa' });
    expect(db.asignatura.aggregate).toHaveBeenCalledWith({ where: { cursoId: 'k1', moduloId: null }, _max: { orden: true } });
    expect(db.asignatura.create).toHaveBeenCalledWith({ data: { cursoId: 'k1', moduloId: null, nombre: 'Directa', descripcion: null, orden: 1 }, select: sel });
  });

  it('mover una asignatura a «sin módulo» con moduloId null', async () => {
    const { s, db } = servicio();
    db.asignatura.findUnique.mockResolvedValue(asignaturaDe('borrador', 'm1'));
    await s.editarAsignatura(admin, 'a1', { nombre: 'Redacción', moduloId: null });
    expect(db.asignatura.update).toHaveBeenCalledWith({ where: { id: 'a1' }, data: { moduloId: null, nombre: 'Redacción', descripcion: null, orden: 1 } });
  });
});

describe('bloqueo de la convocatoria (carrera con cambiarEstado)', () => {
  it('antes de comprobar el estado y de escribir, bloquea la convocatoria con FOR SHARE (nunca FOR UPDATE)', async () => {
    const { s, db } = servicio();
    db.curso.findUnique.mockResolvedValue(cursoDe('borrador'));
    db.moduloCurso.findUnique.mockResolvedValue(moduloDe('borrador'));
    db.asignatura.findUnique.mockResolvedValue(asignaturaDe('borrador'));
    const orden = (f: { mock: { invocationCallOrder: number[] } }) => f.mock.invocationCallOrder[0]!;
    const casos: [string, () => Promise<unknown>, { mock: { invocationCallOrder: number[] } }][] = [
      ['crearModulo', () => s.crearModulo(admin, 'k1', { nombre: 'Nuevo' }), db.moduloCurso.create],
      ['editarModulo', () => s.editarModulo(admin, 'm1', { nombre: 'Otro' }), db.moduloCurso.update],
      ['crearAsignatura', () => s.crearAsignatura(admin, 'k1', { nombre: 'Nueva' }), db.asignatura.create],
      ['editarAsignatura', () => s.editarAsignatura(admin, 'a1', { nombre: 'Otra' }), db.asignatura.update],
      ['quitarAsignatura', () => s.quitarAsignatura(admin, 'a1'), db.asignatura.delete],
    ];
    for (const [, accion, escritura] of casos) {
      db.$queryRaw.mockClear();
      await accion();
      expect(db.$queryRaw).toHaveBeenCalledTimes(1);
      expect(orden(db.$queryRaw)).toBeLessThan(orden(escritura));
    }
    const sql = (db.$queryRaw.mock.calls[0] as unknown as [string[]])[0].join(' ');
    expect(sql).toContain('FOR SHARE');
    expect(sql).not.toContain('FOR UPDATE');
  });

  it('si el estado leído con el bloqueo es solo lectura, rechaza sin escribir', async () => {
    const { s, db } = servicio();
    db.curso.findUnique.mockResolvedValue(cursoDe('cerrada'));
    await expect(codigo(s.crearModulo(admin, 'k1', { nombre: 'Nuevo' }))).resolves.toBe('estructura-solo-lectura');
    expect(db.$queryRaw).toHaveBeenCalledTimes(1);
    expect(db.moduloCurso.create).not.toHaveBeenCalled();
  });

  it('una convocatoria que desaparece entre la lectura y el bloqueo es 404', async () => {
    const { s, db } = servicio();
    db.curso.findUnique.mockResolvedValue(cursoDe());
    db.$queryRaw.mockResolvedValueOnce([]);
    await expect(codigo(s.crearModulo(admin, 'k1', { nombre: 'Nuevo' }))).resolves.toBe('no-encontrado');
  });
});

describe('nombres en blanco (400, no 500)', () => {
  it('un nombre de solo espacios es 400 nombre-vacio en curso, módulo y asignatura', async () => {
    const { s, db } = servicio();
    db.curso.findUnique.mockResolvedValue(cursoDe());
    db.moduloCurso.findUnique.mockResolvedValue(moduloDe());
    db.asignatura.findUnique.mockResolvedValue(asignaturaDe());
    const vacio = ' \t  ';
    await expect(codigo(s.editarCurso(admin, 'k1', { nombre: vacio }))).resolves.toBe('nombre-vacio');
    await expect(codigo(s.crearModulo(admin, 'k1', { nombre: vacio }))).resolves.toBe('nombre-vacio');
    await expect(codigo(s.editarModulo(admin, 'm1', { nombre: vacio }))).resolves.toBe('nombre-vacio');
    await expect(codigo(s.crearAsignatura(admin, 'k1', { nombre: vacio }))).resolves.toBe('nombre-vacio');
    await expect(codigo(s.editarAsignatura(admin, 'a1', { nombre: vacio }))).resolves.toBe('nombre-vacio');
    expect(db.moduloCurso.create).not.toHaveBeenCalled();
    expect(db.asignatura.update).not.toHaveBeenCalled();
  });
});

describe('copia de la estructura', () => {
  it('una asignatura cuyo módulo no se copió es un 409 (no se deja sin módulo en silencio)', async () => {
    const tx = {
      moduloCurso: { findMany: jest.fn(async () => [{ id: 'm1', nombre: 'A', descripcion: null, orden: 1 }]), create: jest.fn(async () => ({ id: 'n1' })) },
      asignatura: { findMany: jest.fn(async () => [{ moduloId: 'm2', nombre: 'X', descripcion: null, orden: 1 }]), createMany: jest.fn() },
    };
    await expect(codigo(copiarEstructura(tx as never, 'k1', 'k2'))).resolves.toBe('estructura-inconsistente');
    expect(tx.asignatura.createMany).not.toHaveBeenCalled();
  });
});

describe('auditoría de cada cambio, dentro de la transacción', () => {
  it('registra curso, módulos y asignaturas con el actor, el recurso y los valores', async () => {
    const { s, db, auditoria } = servicio();
    db.curso.findUnique.mockResolvedValue(cursoDe());
    db.moduloCurso.findUnique.mockResolvedValue(moduloDe());
    db.moduloCurso.findFirst.mockResolvedValue({ id: 'm1' });
    db.asignatura.findUnique.mockResolvedValue(asignaturaDe());
    await s.editarCurso(admin, 'k1', { nombre: 'Nuevo nombre' });
    await s.crearModulo(admin, 'k1', { nombre: 'M' });
    await s.editarModulo(admin, 'm1', { nombre: 'M2' });
    await s.crearAsignatura(admin, 'k1', { nombre: 'A', moduloId: 'm1' });
    await s.editarAsignatura(admin, 'a1', { nombre: 'A2' });
    await s.quitarAsignatura(admin, 'a1');
    await s.quitarModulo(admin, 'm1');
    const acciones = auditoria.registrar.mock.calls.map((c) => (c[0] as { accion: string }).accion);
    expect(acciones).toEqual(['curso.editado', 'modulo.creado', 'modulo.editado', 'asignatura.creada', 'asignatura.editada', 'asignatura.quitada', 'modulo.quitado']);
    for (const c of auditoria.registrar.mock.calls) {
      expect(c[0]).toMatchObject({ actorId: 'u-admin', direccionIp: '::1' });
      expect(c[1]).toBe(db);
    }
    // Quitar guarda los datos borrados.
    const quitada = auditoria.registrar.mock.calls.find((c) => (c[0] as { accion: string }).accion === 'asignatura.quitada')![0] as { valorAnterior: unknown };
    expect(quitada.valorAnterior).toMatchObject({ id: 'a1', cursoId: 'k1', moduloId: 'm1', nombre: 'Redacción' });
    // D-327: el recurso se borra en la operación, así que el programa se resuelve antes y se pasa explícito.
    expect(auditoria.resolverPrograma).toHaveBeenCalledWith('asignatura', 'a1', db);
    expect(auditoria.resolverPrograma).toHaveBeenCalledWith('modulo', 'm1', db);
    for (const accion of ['asignatura.quitada', 'modulo.quitado']) {
      expect(auditoria.registrar.mock.calls.find((c) => (c[0] as { accion: string }).accion === accion)![0]).toMatchObject({ programaId: 'pg1' });
    }
  });

  it('si la auditoría falla, la transacción falla (el cambio no queda sin registro)', async () => {
    const { s, db, auditoria } = servicio();
    db.curso.findUnique.mockResolvedValue(cursoDe());
    auditoria.registrar.mockRejectedValue(new Error('auditoría caída'));
    await expect(s.crearModulo(admin, 'k1', { nombre: 'M' })).rejects.toThrow('auditoría caída');
  });
});

describe('/mi-curso (D-082)', () => {
  const fila = (estado: EstadoConvocatoria = 'en_curso') => ({
    id: 'mat1',
    convocatoria: {
      curso: {
        id: 'k1',
        nombre: 'Curso',
        descripcion: null,
        origenId: 'k0',
        convocatoria: {
          id: 'c1',
          nombre: 'Convocatoria',
          estado,
          fechaInicio: new Date('2026-11-02T00:00:00Z'),
          fechaFin: new Date('2027-01-29T00:00:00Z'),
          programa: { id: 'p1', codigo: 'MGP', nombre: 'Gestión Pública' },
          periodo: { id: 'pe1', codigo: '2026-II', nombre: 'P' },
        },
        modulos: [{ id: 'm1', nombre: 'Fundamentos', descripcion: null, orden: 1, asignaturas: [] }],
        asignaturas: [{ id: 'a1', moduloId: null, nombre: 'Estadística', descripcion: null, orden: 1 }],
      },
    },
  });

  it('sin matrícula devuelve una lista vacía y solo consulta las Vigentes y Finalizadas (nunca Retiradas) del propio usuario (D-126)', async () => {
    const { s, db } = servicio();
    await expect(s.misCursos('u-valeria')).resolves.toEqual([]);
    expect(db.matricula.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { estudianteId: 'u-valeria', estado: { in: ['vigente', 'finalizada'] } } }));
  });

  it('D-126: con la matrícula Finalizada y el curso Finalizado marca soloLectura; Vigente en curso, no', async () => {
    const { s, db } = servicio();
    db.matricula.findMany.mockResolvedValue([{ ...fila('cerrada'), estado: 'finalizada' }]);
    const [fin] = await s.misCursos('u-valeria');
    expect(fin).toMatchObject({ estado: 'finalizado', soloLectura: true });
    db.matricula.findMany.mockResolvedValue([{ ...fila('en_curso'), estado: 'vigente' }]);
    const [vig] = await s.misCursos('u-valeria');
    expect(vig).toMatchObject({ estado: 'en_curso', soloLectura: false });
  });

  it('con matrícula vigente devuelve la estructura, el estado derivado y fechas ISO, sin datos internos', async () => {
    const { s, db } = servicio();
    db.matricula.findMany.mockResolvedValue([fila()]);
    const [c] = await s.misCursos('u-valeria');
    expect(c).toMatchObject({
      matriculaId: 'mat1',
      id: 'k1',
      estado: 'en_curso',
      estadoEtiqueta: 'En curso',
      fechaInicio: '2026-11-02',
      fechaFin: '2027-01-29',
      programa: { codigo: 'MGP' },
    });
    expect(c!.modulos).toHaveLength(1);
    expect(c!.asignaturasDirectas).toHaveLength(1);
    expect(c).not.toHaveProperty('origenId');
    expect(c).not.toHaveProperty('edicion');
  });

  it('D-088 y D-096: tutores del curso aparecen una vez y en cada asignatura solo los específicos; solo activas y con cuenta activa, sin más datos', async () => {
    const { s, db } = servicio();
    db.matricula.findMany.mockResolvedValue([fila()]);
    db.asignacionTutor.findMany.mockResolvedValue([
      { cursoId: 'k1', asignaturaId: null, tutor: { nombres: 'Lucía', apellidos: 'Quishpe', correo: 'lquishpe@posgrado.example' } },
      { cursoId: 'k1', asignaturaId: 'a1', tutor: { nombres: 'Andrés', apellidos: 'Villacís', correo: 'avillacis@posgrado.example' } },
    ]);
    const [c] = await s.misCursos('u-valeria');
    expect(db.asignacionTutor.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { cursoId: { in: ['k1'] }, estado: 'activa', tutor: { estado: 'activo' } },
        select: { cursoId: true, asignaturaId: true, tutor: { select: { nombres: true, apellidos: true, correo: true } } },
      }),
    );
    expect(c!.tutoresCurso).toEqual([{ nombres: 'Lucía', apellidos: 'Quishpe', correo: 'lquishpe@posgrado.example' }]);
    expect(c!.asignaturasDirectas[0]!.tutores).toEqual([{ nombres: 'Andrés', apellidos: 'Villacís', correo: 'avillacis@posgrado.example' }]);
  });

  it('D-091: una asignatura con asignaciones de tutor no se quita (409 asignatura-con-tutores), también si lo detecta la clave foránea', async () => {
    const { s, db } = servicio();
    db.asignatura.findUnique.mockResolvedValue(asignaturaDe());
    db.asignacionTutor.count.mockResolvedValueOnce(2);
    await expect(codigo(s.quitarAsignatura(admin, 'a1'))).resolves.toBe('asignatura-con-tutores');
    expect(db.asignatura.delete).not.toHaveBeenCalled();
    db.asignatura.delete.mockRejectedValueOnce(error('P2003'));
    await expect(codigo(s.quitarAsignatura(admin, 'a1'))).resolves.toBe('asignatura-con-tutores');
  });

  it('D-121: con conjuntos de grupos no se quita (409 asignatura-con-grupos), también si lo detecta la clave foránea', async () => {
    const { s, db } = servicio();
    db.asignatura.findUnique.mockResolvedValue(asignaturaDe());
    db.conjuntoGrupos.count.mockResolvedValueOnce(1);
    await expect(codigo(s.quitarAsignatura(admin, 'a1'))).resolves.toBe('asignatura-con-grupos');
    expect(db.asignatura.delete).not.toHaveBeenCalled();
    const fk = new Prisma.PrismaClientKnownRequestError('FK', { code: 'P2003', clientVersion: 'test', meta: { constraint: 'conjuntos_grupos_asignatura_id_fkey' } });
    db.asignatura.delete.mockRejectedValueOnce(fk);
    await expect(codigo(s.quitarAsignatura(admin, 'a1'))).resolves.toBe('asignatura-con-grupos');
  });

  it('D-152: con actividades no se quita (409 asignatura-con-actividades), también si lo detecta la clave foránea', async () => {
    const { s, db } = servicio();
    db.asignatura.findUnique.mockResolvedValue(asignaturaDe());
    db.actividad.count.mockResolvedValueOnce(1);
    await expect(codigo(s.quitarAsignatura(admin, 'a1'))).resolves.toBe('asignatura-con-actividades');
    expect(db.asignatura.delete).not.toHaveBeenCalled();
    const fk = new Prisma.PrismaClientKnownRequestError('FK', { code: 'P2003', clientVersion: 'test', meta: { constraint: 'actividades_asignatura_id_fkey' } });
    db.asignatura.delete.mockRejectedValueOnce(fk);
    await expect(codigo(s.quitarAsignatura(admin, 'a1'))).resolves.toBe('asignatura-con-actividades');
  });

  it('una convocatoria sin curso se omite en lugar de fallar', async () => {
    const { s, db } = servicio();
    db.matricula.findMany.mockResolvedValue([{ id: 'mat1', convocatoria: { curso: null } }]);
    await expect(s.misCursos('u-valeria')).resolves.toEqual([]);
  });

  it('el controlador usa siempre el usuario de la sesión, sin parámetros de la petición', async () => {
    const misCursos = jest.fn(async () => []);
    const c = new MiCursoController({ misCursos } as unknown as CursosService);
    await c.listar({ usuario: { id: 'u-sesion' } } as never);
    expect(misCursos).toHaveBeenCalledWith('u-sesion');
  });
});

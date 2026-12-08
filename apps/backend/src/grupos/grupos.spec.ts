import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuditoriaService } from '../auditoria/auditoria.service.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { Prisma, type EstadoConvocatoria } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { CursoGruposController, MisGruposController, TutorGruposController } from './grupos.controller.js';
import { GruposService, hoyEnEcuador, inscripcionVencida } from './grupos.service.js';
import { cerrarPertenenciasDeMatricula, estadoGestionGrupos } from './pertenencias.js';
import type { NotificacionesService } from '../notificaciones/notificaciones.service.js';

/** Los avisos se prueban en las suites de integración: aquí la emisión no hace nada. */
const SIN_AVISOS = { emitir: async () => undefined } as unknown as NotificacionesService;

const jest = import.meta.jest;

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

const errorPrisma = (c: string, message = 'x') => new Prisma.PrismaClientKnownRequestError(message, { code: c, clientVersion: 'test' });
const tutor = { id: 't1', direccionIp: '::1' };
const est = { id: 'e1', direccionIp: '::1' };

interface Opciones {
  estado?: EstadoConvocatoria;
  /** Asignaciones activas del tutor (`cursosDeTutor`). */
  asignaciones?: { cursoId: string; asignaturaId: string | null }[];
  conjunto?: Partial<{ modo: 'manual' | 'inscripcion'; inscripcionAbierta: boolean; fechaLimiteInscripcion: Date | null; archivadoEn: Date | null }>;
  grupo?: { integrantes: number; capacidadMaxima: number };
}

function servicio(o: Opciones = {}) {
  const estado = o.estado ?? 'en_curso';
  const conjunto = { id: 'cj1', asignaturaId: 'a1', nombre: 'Ensayo', modo: 'inscripcion', inscripcionAbierta: true, fechaLimiteInscripcion: null as Date | null, archivadoEn: null as Date | null, ...o.conjunto };
  const grupo = o.grupo ?? { integrantes: 0, capacidadMaxima: 3 };
  const db = {
    asignatura: { findUnique: jest.fn(async () => ({ id: 'a1', nombre: 'Redacción', cursoId: 'k1', curso: { id: 'k1', nombre: 'Curso', convocatoriaId: 'c1', convocatoria: { id: 'c1', estado } } }) as unknown) },
    asignacionTutor: { findMany: jest.fn(async () => (o.asignaciones ?? [{ cursoId: 'k1', asignaturaId: null }]) as unknown[]) },
    conjuntoGrupos: {
      findUnique: jest.fn(async (): Promise<unknown> => conjunto),
      create: jest.fn(async () => ({ id: 'cj2' })),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    grupo: {
      findUnique: jest.fn(async (): Promise<unknown> => ({ id: 'g1', conjuntoId: 'cj1', conjunto: { asignatura: { curso: { convocatoriaId: 'c1' } } } })),
      findFirst: jest.fn(async () => ({ id: 'g1', conjuntoId: 'cj1', nombre: 'Grupo 1', capacidadMaxima: 3, capacidadMinima: null, archivadoEn: null }) as unknown),
      count: jest.fn(async () => 1),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    matricula: { findFirst: jest.fn(async (): Promise<unknown> => ({ id: 'm1', estudianteId: 'e1' })), findMany: jest.fn(async () => [] as unknown[]) },
    pertenenciaGrupo: {
      findFirst: jest.fn(async (): Promise<unknown> => null),
      findUnique: jest.fn(async (): Promise<unknown> => ({ conjuntoId: 'cj1', id: 'p1', grupoId: 'g1', matriculaId: 'm1', estudianteId: 'e1', fechaFin: null })),
      findMany: jest.fn(async () => [] as unknown[]),
      create: jest.fn(async () => ({ id: 'p1' })),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
    $queryRaw: jest.fn(async (strings: TemplateStringsArray) => {
      const sql = strings.join('?');
      if (sql.includes('FROM convocatorias')) return [{ estado }];
      if (sql.includes('FROM grupos')) return [{ id: 'g1', integrantes: grupo.integrantes, capacidad_maxima: grupo.capacidadMaxima }];
      if (sql.includes('FROM matriculas')) return [{ id: 'm1' }];
      return [{ id: 'x' }];
    }),
    $transaction: jest.fn(async (fn: (t: unknown) => Promise<unknown>) => fn(db)),
  };
  const auditoria = { registrar: jest.fn(), resolverPrograma: jest.fn(async () => 'pg1') };
  const s = new GruposService(db as unknown as PrismaService, auditoria as unknown as AuditoriaService, SIN_AVISOS);
  jest.spyOn(s as never as { conjunto: () => Promise<unknown> }, 'conjunto').mockResolvedValue({ id: 'cj1' });
  jest.spyOn(s, 'misGrupos').mockResolvedValue({ cursos: [] });
  return { s, db, auditoria };
}

describe('estadoGestionGrupos (D-112)', () => {
  it.each([
    ['borrador', 'gestion'],
    ['programada', 'gestion'],
    ['abierta', 'gestion'],
    ['preparacion', 'gestion'],
    ['en_curso', 'gestion'],
    ['suspendida', 'lectura'],
    ['cerrada', 'lectura'],
    ['cancelada', 'sin_acceso'],
  ] as const)('con la convocatoria %s es %s', (estado, esperado) => {
    expect(estadoGestionGrupos(estado)).toBe(esperado);
  });
});

describe('fecha límite de inscripción (D-117)', () => {
  const fecha = new Date('2026-12-02T00:00:00Z');
  it('vence al terminar el día en Ecuador, no a medianoche UTC', () => {
    expect(hoyEnEcuador(new Date('2026-12-03T03:00:00Z'))).toBe('2026-12-02'); // 22:00 en Guayaquil
    expect(inscripcionVencida(fecha, new Date('2026-12-03T03:00:00Z'))).toBe(false);
    expect(inscripcionVencida(fecha, new Date('2026-12-02T14:00:00Z'))).toBe(false);
    expect(inscripcionVencida(fecha, new Date('2026-12-03T05:00:00Z'))).toBe(true); // 00:00 del 03/12 en Guayaquil
    expect(inscripcionVencida(null)).toBe(false);
  });
});

describe('alcance del tutor (D-103)', () => {
  it('sin asignación activa, todas las escrituras y lecturas son 404', async () => {
    const { s } = servicio({ asignaciones: [] });
    const dto = { nombre: 'X', modo: 'manual' as const, cantidadGrupos: 1, capacidadMaxima: 2 };
    await expect(codigo(s.crearConjunto(tutor, 'a1', dto))).resolves.toBe('no-encontrado');
    await expect(codigo(s.editarConjunto(tutor, 'cj1', { nombre: 'X' }))).resolves.toBe('no-encontrado');
    await expect(codigo(s.abrirInscripcion(tutor, 'cj1', {}))).resolves.toBe('no-encontrado');
    await expect(codigo(s.cerrarInscripcion(tutor, 'cj1'))).resolves.toBe('no-encontrado');
    await expect(codigo(s.agregarGrupo(tutor, 'cj1', { capacidadMaxima: 2 }))).resolves.toBe('no-encontrado');
    await expect(codigo(s.editarGrupo(tutor, 'g1', { nombre: 'X', capacidadMaxima: 2 }))).resolves.toBe('no-encontrado');
    await expect(codigo(s.borrarGrupo(tutor, 'g1'))).resolves.toBe('no-encontrado');
    await expect(codigo(s.borrarConjunto(tutor, 'cj1'))).resolves.toBe('no-encontrado');
    await expect(codigo(s.asignar(tutor, 'g1', { matriculaId: 'm1' }))).resolves.toBe('no-encontrado');
    await expect(codigo(s.mover(tutor, 'p1', { grupoDestinoId: 'g2', motivo: 'Motivo' }))).resolves.toBe('no-encontrado');
    await expect(codigo(s.quitar(tutor, 'p1', 'Motivo'))).resolves.toBe('no-encontrado');
    await expect(codigo(s.repartirFaltantes(tutor, 'cj1'))).resolves.toBe('no-encontrado');
    await expect(codigo(s.deAsignaturaParaTutor('t1', 'a1'))).resolves.toBe('no-encontrado');
  });

  it('el tutor de otra asignatura del mismo curso no toca esta', async () => {
    const { s, db } = servicio({ asignaciones: [{ cursoId: 'k1', asignaturaId: 'otra' }] });
    await expect(codigo(s.cerrarInscripcion(tutor, 'cj1'))).resolves.toBe('no-encontrado');
    expect(db.conjuntoGrupos.updateMany).not.toHaveBeenCalled();
  });

  it('con la asignatura propia sí; un curso Cancelado es 404 aunque la asignación siga', async () => {
    const { s } = servicio({ asignaciones: [{ cursoId: 'k1', asignaturaId: 'a1' }] });
    await expect(s.cerrarInscripcion(tutor, 'cj1')).resolves.toBeDefined();
    const c = servicio({ estado: 'cancelada' });
    await expect(codigo(c.s.cerrarInscripcion(tutor, 'cj1'))).resolves.toBe('no-encontrado');
  });

  it.each(['suspendida', 'cerrada'] as const)('con la convocatoria %s las escrituras son 409 grupos-solo-lectura', async (estado) => {
    const { s, db } = servicio({ estado });
    await expect(codigo(s.cerrarInscripcion(tutor, 'cj1'))).resolves.toBe('grupos-solo-lectura');
    await expect(codigo(s.asignar(tutor, 'g1', { matriculaId: 'm1' }))).resolves.toBe('grupos-solo-lectura');
    await expect(codigo(s.crearConjunto(tutor, 'a1', { nombre: 'X', modo: 'manual', cantidadGrupos: 1, capacidadMaxima: 1 }))).resolves.toBe('grupos-solo-lectura');
    expect(db.conjuntoGrupos.create).not.toHaveBeenCalled();
    expect(db.pertenenciaGrupo.create).not.toHaveBeenCalled();
  });

  it('bloquea en el orden fijo: convocatoria, conjunto y grupo, antes de escribir', async () => {
    const { s, db } = servicio();
    await s.asignar(tutor, 'g1', { matriculaId: 'm1' });
    const sqls = db.$queryRaw.mock.calls.map((c) => (c[0] as unknown as TemplateStringsArray).join('?'));
    const pos = (t: string) => sqls.findIndex((x) => x.includes(t));
    expect(sqls[pos('FROM convocatorias')]).toContain('FOR SHARE');
    expect(sqls[pos('FROM conjuntos_grupos')]).toContain('FOR UPDATE');
    expect(sqls[pos('FROM matriculas')]).toContain('FOR SHARE');
    expect(sqls[pos('FROM grupos')]).toContain('FOR UPDATE');
    expect(pos('FROM convocatorias')).toBeLessThan(pos('FROM conjuntos_grupos'));
    expect(pos('FROM conjuntos_grupos')).toBeLessThan(pos('FROM matriculas'));
    expect(pos('FROM matriculas')).toBeLessThan(pos('FROM grupos'));
    expect(db.$queryRaw.mock.invocationCallOrder.at(-1)!).toBeLessThan(db.pertenenciaGrupo.create.mock.invocationCallOrder[0]!);
  });
});

describe('asignar, mover y reglas de capacidad', () => {
  it('un grupo lleno rechaza al tutor (D-113) y el estudiante ya ubicado se mueve, no se asigna', async () => {
    const lleno = servicio({ grupo: { integrantes: 3, capacidadMaxima: 3 } });
    await expect(codigo(lleno.s.asignar(tutor, 'g1', { matriculaId: 'm1' }))).resolves.toBe('grupo-lleno');
    expect(lleno.db.pertenenciaGrupo.create).not.toHaveBeenCalled();
    const { s, db } = servicio();
    db.pertenenciaGrupo.findFirst.mockResolvedValueOnce({ id: 'p0' });
    await expect(codigo(s.asignar(tutor, 'g1', { matriculaId: 'm1' }))).resolves.toBe('ya-en-grupo');
  });

  it('una matrícula de otro curso es 404 y una no vigente, 409', async () => {
    const { s, db } = servicio();
    db.matricula.findFirst.mockResolvedValueOnce(null);
    await expect(codigo(s.asignar(tutor, 'g1', { matriculaId: 'ajena' }))).resolves.toBe('no-encontrado');
    db.$queryRaw.mockImplementation(async (strings: TemplateStringsArray) => (strings.join('?').includes('FROM matriculas') ? [] : strings.join('?').includes('FROM convocatorias') ? [{ estado: 'en_curso' }] : [{ id: 'g1', integrantes: 0, capacidad_maxima: 3 }]));
    await expect(codigo(s.asignar(tutor, 'g1', { matriculaId: 'm1' }))).resolves.toBe('matricula-no-vigente');
  });

  it('mover y quitar exigen motivo (D-114)', async () => {
    const { s } = servicio();
    await expect(codigo(s.mover(tutor, 'p1', { grupoDestinoId: 'g2', motivo: '  ' }))).resolves.toBe('motivo-obligatorio');
    await expect(codigo(s.quitar(tutor, 'p1', 'ab'))).resolves.toBe('motivo-obligatorio');
  });

  it('el respaldo de la base se traduce: 23505 (P2002) → ya-en-grupo y 23514 → grupo-lleno', async () => {
    const a = servicio();
    a.db.pertenenciaGrupo.create.mockRejectedValueOnce(errorPrisma('P2002'));
    await expect(codigo(a.s.asignar(tutor, 'g1', { matriculaId: 'm1' }))).resolves.toBe('ya-en-grupo');
    const b = servicio();
    b.db.pertenenciaGrupo.create.mockRejectedValueOnce(errorPrisma('P2004', 'violates check constraint "grupos_integrantes"'));
    await expect(codigo(b.s.asignar(tutor, 'g1', { matriculaId: 'm1' }))).resolves.toBe('grupo-lleno');
  });

  it('el HINT del disparador de inserción se traduce a matricula-no-vigente; otro CHECK no se confunde con grupo lleno', async () => {
    const a = servicio();
    a.db.pertenenciaGrupo.create.mockRejectedValueOnce(errorPrisma('P2010', 'raise_exception HINT: matricula-no-vigente'));
    await expect(codigo(a.s.asignar(tutor, 'g1', { matriculaId: 'm1' }))).resolves.toBe('matricula-no-vigente');
    const b = servicio();
    b.db.pertenenciaGrupo.create.mockRejectedValueOnce(errorPrisma('P2004', 'violates check constraint "pertenencias_grupo_fin"'));
    await expect(b.s.asignar(tutor, 'g1', { matriculaId: 'm1' })).rejects.toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
  });

  it('valida capacidades y la fecha límite al crear', async () => {
    const { s } = servicio();
    const base = { nombre: 'X', modo: 'inscripcion' as const };
    await expect(codigo(s.crearConjunto(tutor, 'a1', base))).resolves.toBe('grupos-requeridos');
    await expect(codigo(s.crearConjunto(tutor, 'a1', { ...base, cantidadGrupos: 2, capacidadMaxima: 3, capacidadMinima: 4 }))).resolves.toBe('capacidad-invalida');
    await expect(codigo(s.crearConjunto(tutor, 'a1', { ...base, cantidadGrupos: 2, capacidadMaxima: 3, fechaLimiteInscripcion: '2020-01-01' }))).resolves.toBe('fecha-limite-pasada');
    await expect(codigo(s.crearConjunto(tutor, 'a1', { ...base, cantidadGrupos: 2, capacidadMaxima: 3, fechaLimiteInscripcion: '2031-02-30' }))).resolves.toBe('fecha-invalida');
    await expect(codigo(s.crearConjunto(tutor, 'a1', { nombre: 'X', modo: 'manual', cantidadGrupos: 1, capacidadMaxima: 3, fechaLimiteInscripcion: '2031-01-01' }))).resolves.toBe('fecha-limite-solo-inscripcion');
  });
});

describe('unirse (D-104, D-105, D-112)', () => {
  it('une al estudiante con su matrícula de la sesión, origen inscripción y auditoría a su nombre', async () => {
    const { s, db, auditoria } = servicio();
    await s.unirse(est, 'g1');
    expect(db.matricula.findFirst).toHaveBeenCalledWith({ where: { estudianteId: 'e1', convocatoriaId: 'c1', estado: 'vigente' }, select: { id: true } });
    expect(db.pertenenciaGrupo.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ grupoId: 'g1', conjuntoId: 'cj1', matriculaId: 'm1', estudianteId: 'e1', origen: 'inscripcion', registradoPorId: 'e1' }),
      select: { id: true },
    });
    expect(auditoria.registrar).toHaveBeenCalledWith(expect.objectContaining({ actorId: 'e1', accion: 'pertenencia_grupo.creada' }), db);
  });

  it('conjunto manual, inscripción cerrada o vencida: 409 sin escribir', async () => {
    const casos: [Opciones['conjunto'], string][] = [
      [{ modo: 'manual', inscripcionAbierta: false }, 'conjunto-manual'],
      [{ inscripcionAbierta: false }, 'inscripcion-cerrada'],
      [{ fechaLimiteInscripcion: new Date('2020-01-01T00:00:00Z') }, 'inscripcion-vencida'],
    ];
    for (const [conjunto, esperado] of casos) {
      const { s, db } = servicio({ conjunto });
      await expect(codigo(s.unirse(est, 'g1'))).resolves.toBe(esperado);
      expect(db.pertenenciaGrupo.create).not.toHaveBeenCalled();
    }
  });

  it('con la fecha límite de hoy todavía se puede', async () => {
    const hoy = new Date(`${hoyEnEcuador()}T00:00:00Z`);
    const { s } = servicio({ conjunto: { fechaLimiteInscripcion: hoy } });
    await expect(s.unirse(est, 'g1')).resolves.toBeDefined();
  });

  it('con el curso Suspendido es 409 de solo lectura; Cancelado y sin matrícula vigente, 404', async () => {
    await expect(codigo(servicio({ estado: 'suspendida' }).s.unirse(est, 'g1'))).resolves.toBe('grupos-solo-lectura');
    await expect(codigo(servicio({ estado: 'cancelada' }).s.unirse(est, 'g1'))).resolves.toBe('no-encontrado');
    const { s, db } = servicio();
    db.matricula.findFirst.mockResolvedValueOnce(null); // estudiante de otro curso o retirado
    await expect(codigo(s.unirse(est, 'g1'))).resolves.toBe('no-encontrado');
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });

  it('ya en un grupo del conjunto o grupo lleno: 409 (también con el respaldo de la base)', async () => {
    const a = servicio();
    a.db.pertenenciaGrupo.findFirst.mockResolvedValueOnce({ id: 'p0' });
    await expect(codigo(a.s.unirse(est, 'g1'))).resolves.toBe('ya-en-grupo');
    await expect(codigo(servicio({ grupo: { integrantes: 3, capacidadMaxima: 3 } }).s.unirse(est, 'g1'))).resolves.toBe('grupo-lleno');
    const b = servicio();
    b.db.pertenenciaGrupo.create.mockRejectedValueOnce(errorPrisma('P2002'));
    await expect(codigo(b.s.unirse(est, 'g1'))).resolves.toBe('ya-en-grupo');
  });
});

describe('«Mi curso»: datos mínimos (D-110, D-118)', () => {
  it('no consulta ni devuelve identificación ni teléfono y oculta los integrantes de los demás grupos', async () => {
    const db = {
      matricula: {
        findMany: jest.fn(async () => [
          {
            id: 'm1',
            convocatoria: {
              estado: 'en_curso',
              curso: {
                id: 'k1',
                nombre: 'Curso',
                asignaturas: [
                  {
                    id: 'a1',
                    nombre: 'Redacción',
                    conjuntosGrupos: [
                      {
                        id: 'cj1',
                        nombre: 'Ensayo',
                        descripcion: null,
                        modo: 'inscripcion',
                        inscripcionAbierta: true,
                        fechaLimiteInscripcion: null,
                        grupos: [
                          { id: 'g1', nombre: 'Grupo 1', capacidadMaxima: 2, capacidadMinima: null, integrantes: 1 },
                          { id: 'g2', nombre: 'Grupo 2', capacidadMaxima: 2, capacidadMinima: null, integrantes: 2 },
                        ],
                      },
                    ],
                  },
                ],
              },
            },
          },
        ]),
      },
      pertenenciaGrupo: {
        // Simula la base: la propia en g1, y un compañero en g1 y una persona ajena en g2 que solo salen si la consulta los pide.
        findMany: jest.fn(async (args: { where: { matriculaId?: unknown; grupoId?: { in: string[] }; estudianteId?: { not: string } } }) => {
          if (args.where.matriculaId) return [{ matriculaId: 'm1', conjuntoId: 'cj1', grupoId: 'g1' }];
          const filas = [
            { grupoId: 'g1', estudianteId: 'e2', estudiante: { nombres: 'Ana', apellidos: 'Compañera', correo: 'ana@correo.example' } },
            { grupoId: 'g2', estudianteId: 'e3', estudiante: { nombres: 'Beto', apellidos: 'Ajeno', correo: 'beto@correo.example' } },
          ];
          return filas.filter((f) => args.where.grupoId!.in.includes(f.grupoId) && f.estudianteId !== args.where.estudianteId!.not);
        }),
      },
    };
    const s = new GruposService(db as unknown as PrismaService, {} as AuditoriaService, SIN_AVISOS);
    const r = await s.misGrupos('e1');
    const c = r.cursos[0]!.asignaturas[0]!.conjuntos[0]!;
    expect(c.gruposDisponibles).toEqual([]); // ya está en g1: no ofrece otros
    expect(c.puedeUnirse).toBe(false);
    expect(c.miGrupo?.id).toBe('g1');
    expect(c.miGrupo?.companeros).toEqual([{ nombres: 'Ana', apellidos: 'Compañera', correo: 'ana@correo.example' }]); // nadie de g2
    const consultas = JSON.stringify([db.matricula.findMany.mock.calls, db.pertenenciaGrupo.findMany.mock.calls]);
    expect(consultas).not.toMatch(/telefono|numeroIdentificacion|tipoIdentificacion|fechaNacimiento|direccion/);
    // D-126: Vigentes y Finalizadas (nunca Retiradas); D-127: nunca lo archivado.
    expect(db.matricula.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { estudianteId: 'e1', estado: { in: ['vigente', 'finalizada'] } } }));
    expect(JSON.stringify(db.matricula.findMany.mock.calls)).toContain('"archivadoEn":null');
  });
});

describe('archivar y restaurar (D-127, D-124, D-120)', () => {
  const archivado = new Date('2026-12-02T10:00:00Z');

  it('archiva un grupo sin integrantes con auditoría, y no uno con integrantes vigentes', async () => {
    const { s, db, auditoria } = servicio({ grupo: { integrantes: 0, capacidadMaxima: 3 } });
    await s.archivarGrupo(tutor, 'g1');
    expect(db.grupo.updateMany).toHaveBeenCalledWith({ where: { id: 'g1', archivadoEn: null }, data: { archivadoEn: expect.any(Date), archivadoPorId: 't1' } });
    expect(auditoria.registrar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'grupo.archivado', recursoId: 'g1' }), db);
    const con = servicio({ grupo: { integrantes: 1, capacidadMaxima: 3 } });
    await expect(codigo(con.s.archivarGrupo(tutor, 'g1'))).resolves.toBe('grupo-con-integrantes');
    expect(con.db.grupo.updateMany).not.toHaveBeenCalled();
  });

  it('D-124: no se archiva el último grupo sin archivar de un conjunto', async () => {
    const { s, db } = servicio();
    db.grupo.count.mockResolvedValueOnce(0);
    await expect(codigo(s.archivarGrupo(tutor, 'g1'))).resolves.toBe('ultimo-grupo-activo');
    expect(db.grupo.updateMany).not.toHaveBeenCalled();
  });

  it('un grupo ya archivado o de un conjunto archivado no se vuelve a archivar; restaurar exige el conjunto activo', async () => {
    const a = servicio();
    a.db.grupo.findFirst.mockResolvedValueOnce({ id: 'g1', conjuntoId: 'cj1', nombre: 'G', capacidadMaxima: 3, capacidadMinima: null, archivadoEn: archivado });
    await expect(codigo(a.s.archivarGrupo(tutor, 'g1'))).resolves.toBe('grupo-ya-archivado');
    const b = servicio({ conjunto: { archivadoEn: archivado } });
    await expect(codigo(b.s.archivarGrupo(tutor, 'g1'))).resolves.toBe('conjunto-archivado');
    await expect(codigo(b.s.restaurarGrupo(tutor, 'g1'))).resolves.toBe('conjunto-archivado');
  });

  it('restaura un grupo archivado y rechaza restaurar uno que no lo está', async () => {
    const { s, db, auditoria } = servicio();
    await expect(codigo(s.restaurarGrupo(tutor, 'g1'))).resolves.toBe('grupo-no-archivado');
    db.grupo.findFirst.mockResolvedValueOnce({ id: 'g1', conjuntoId: 'cj1', nombre: 'G', capacidadMaxima: 3, capacidadMinima: null, archivadoEn: archivado });
    await s.restaurarGrupo(tutor, 'g1');
    expect(db.grupo.updateMany).toHaveBeenCalledWith({ where: { id: 'g1', archivadoEn: { not: null } }, data: { archivadoEn: null, archivadoPorId: null } });
    expect(auditoria.registrar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'grupo.restaurado' }), db);
  });

  it('archiva un conjunto sin integrantes vigentes (auditoría) y rechaza uno con integrantes', async () => {
    const { s, db, auditoria } = servicio();
    db.pertenenciaGrupo.count = jest.fn(async () => 0);
    await s.archivarConjunto(tutor, 'cj1');
    expect(db.conjuntoGrupos.updateMany).toHaveBeenCalledWith({ where: { id: 'cj1', archivadoEn: null }, data: { archivadoEn: expect.any(Date), archivadoPorId: 't1' } });
    expect(auditoria.registrar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'conjunto_grupos.archivado' }), db);
    const con = servicio();
    con.db.pertenenciaGrupo.count = jest.fn(async () => 2);
    await expect(codigo(con.s.archivarConjunto(tutor, 'cj1'))).resolves.toBe('conjunto-con-integrantes');
    expect(con.db.conjuntoGrupos.updateMany).not.toHaveBeenCalled();
  });

  it('restaura un conjunto archivado; uno activo es 409; ya archivado también', async () => {
    const a = servicio();
    await expect(codigo(a.s.restaurarConjunto(tutor, 'cj1'))).resolves.toBe('conjunto-no-archivado');
    const b = servicio({ conjunto: { archivadoEn: archivado } });
    await b.s.restaurarConjunto(tutor, 'cj1');
    expect(b.auditoria.registrar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'conjunto_grupos.restaurado' }), b.db);
    await expect(codigo(b.s.archivarConjunto(tutor, 'cj1'))).resolves.toBe('conjunto-ya-archivado');
  });

  it('archivar y restaurar respetan el alcance (404) y el estado de gestión (409 de solo lectura)', async () => {
    const sin = servicio({ asignaciones: [] });
    for (const f of [sin.s.archivarGrupo(tutor, 'g1'), sin.s.restaurarGrupo(tutor, 'g1'), sin.s.archivarConjunto(tutor, 'cj1'), sin.s.restaurarConjunto(tutor, 'cj1')]) {
      await expect(codigo(f)).resolves.toBe('no-encontrado');
    }
    const lectura = servicio({ estado: 'cerrada' });
    await expect(codigo(lectura.s.archivarGrupo(tutor, 'g1'))).resolves.toBe('grupos-solo-lectura');
    await expect(codigo(lectura.s.archivarConjunto(tutor, 'cj1'))).resolves.toBe('grupos-solo-lectura');
  });

  it('un grupo o conjunto archivado no admite integrantes: asignar, mover, repartir (409) y unirse (404)', async () => {
    const g = servicio();
    g.db.grupo.findFirst.mockResolvedValueOnce({ id: 'g1', conjuntoId: 'cj1', nombre: 'G', capacidadMaxima: 3, capacidadMinima: null, archivadoEn: archivado });
    await expect(codigo(g.s.asignar(tutor, 'g1', { matriculaId: 'm1' }))).resolves.toBe('grupo-archivado');
    const c = servicio({ conjunto: { archivadoEn: archivado } });
    await expect(codigo(c.s.asignar(tutor, 'g1', { matriculaId: 'm1' }))).resolves.toBe('conjunto-archivado');
    await expect(codigo(c.s.repartirFaltantes(tutor, 'cj1'))).resolves.toBe('conjunto-archivado');
    await expect(codigo(c.s.unirse(est, 'g1'))).resolves.toBe('no-encontrado');
    const m = servicio();
    m.db.grupo.findFirst.mockResolvedValueOnce({ id: 'g2', archivadoEn: archivado });
    await expect(codigo(m.s.mover(tutor, 'p1', { grupoDestinoId: 'g2', motivo: 'Motivo' }))).resolves.toBe('grupo-archivado');
    expect(c.db.pertenenciaGrupo.create).not.toHaveBeenCalled();
    expect(m.db.pertenenciaGrupo.updateMany).not.toHaveBeenCalled();
    const u = servicio();
    u.db.grupo.findUnique.mockResolvedValueOnce({ id: 'g1', conjuntoId: 'cj1', archivadoEn: archivado, conjunto: { asignatura: { curso: { convocatoriaId: 'c1' } } } });
    await expect(codigo(u.s.unirse(est, 'g1'))).resolves.toBe('no-encontrado');
  });
});

describe('repartir (D-111, D-119)', () => {
  function conReparto(faltantes: number, grupos: { id: string; nombre: string; integrantes: number; capacidad: number }[]) {
    const { s, db, auditoria } = servicio();
    db.$queryRaw.mockImplementation(async (strings: TemplateStringsArray) => {
      const sql = strings.join('?');
      if (sql.includes('FROM convocatorias')) return [{ estado: 'en_curso' }];
      if (sql.includes('FROM matriculas')) return Array.from({ length: faltantes }, (_, i) => ({ id: `m${i}` }));
      if (sql.includes('FROM grupos')) return grupos.map((g) => ({ id: g.id, integrantes: g.integrantes, capacidad_maxima: g.capacidad }));
      return [{ id: 'x' }];
    });
    db.matricula.findMany.mockResolvedValue(Array.from({ length: faltantes }, (_, i) => ({ id: `m${i}`, estudianteId: `e${i}`, estudiante: { nombres: 'N', apellidos: `A${i}`, correo: `c${i}@correo.example` } })));
    (db as unknown as { grupo: { findMany: unknown } }).grupo.findMany = jest.fn(async () => grupos.map((g) => ({ id: g.id, nombre: g.nombre })));
    return { s, db, auditoria };
  }

  it('reparte equilibrado: 5 personas en 2 grupos amplios quedan 3 y 2', async () => {
    const { s, db } = conReparto(5, [{ id: 'g1', nombre: 'G1', integrantes: 0, capacidad: 10 }, { id: 'g2', nombre: 'G2', integrantes: 0, capacidad: 10 }]);
    const r = await s.repartirFaltantes(tutor, 'cj1');
    expect(r.noUbicados).toEqual([]);
    const porGrupo = (id: string) => r.asignados.filter((a) => a.grupoId === id).length;
    expect([porGrupo('g1'), porGrupo('g2')].sort()).toEqual([2, 3]);
    expect(db.pertenenciaGrupo.create).toHaveBeenCalledTimes(5);
    for (const [arg] of db.pertenenciaGrupo.create.mock.calls) expect(arg).toMatchObject({ data: { origen: 'reparto', registradoPorId: 't1' } });
  });

  it('respeta la capacidad: parte de lo ya ocupado y devuelve a los que no caben', async () => {
    const { s, auditoria } = conReparto(4, [{ id: 'g1', nombre: 'G1', integrantes: 2, capacidad: 3 }, { id: 'g2', nombre: 'G2', integrantes: 0, capacidad: 2 }]);
    const r = await s.repartirFaltantes(tutor, 'cj1');
    expect(r.asignados).toHaveLength(3); // 1 plaza en g1 y 2 en g2
    expect(r.noUbicados).toHaveLength(1);
    expect(r.asignados.filter((a) => a.grupoId === 'g1')).toHaveLength(1);
    expect(r.asignados.filter((a) => a.grupoId === 'g2')).toHaveLength(2);
    expect(auditoria.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ accion: 'conjunto_grupos.repartido', valorNuevo: expect.objectContaining({ asignados: 3, distribucion: { g1: 1, g2: 2 } }) }),
      expect.anything(),
    );
  });
});

describe('retiro de la matrícula (D-108)', () => {
  it('cierra las pertenencias vigentes con causa, motivo y auditoría, bloqueando los grupos por id', async () => {
    const tx = {
      pertenenciaGrupo: {
        findMany: jest.fn(async () => [{ id: 'p2', grupoId: 'gB', conjuntoId: 'c1' }, { id: 'p1', grupoId: 'gA', conjuntoId: 'c2' }]),
        updateMany: jest.fn().mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 }),
      },
      $queryRaw: jest.fn(async () => []),
    };
    const auditoria = { registrar: jest.fn() };
    const n = await cerrarPertenenciasDeMatricula(tx as never, auditoria, 'm1', 'Se retiró', { id: 'u-admin', direccionIp: '::1' });
    expect(n).toBe(1);
    expect(tx.$queryRaw.mock.calls[0]![0].join('?')).toContain('ORDER BY id FOR UPDATE');
    expect(tx.$queryRaw.mock.calls[0]!.slice(1)).toEqual([expect.anything()]); // Prisma.join de los dos grupos
    expect(tx.pertenenciaGrupo.updateMany).toHaveBeenCalledWith({
      where: { id: 'p2', fechaFin: null },
      data: { fechaFin: expect.any(Date), causaFin: 'retiro_matricula', motivoFin: 'Se retiró', finalizadoPorId: 'u-admin' },
    });
    expect(auditoria.registrar).toHaveBeenCalledTimes(1);
    expect(auditoria.registrar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'pertenencia_grupo.cerrada', recursoId: 'p2', motivo: 'Se retiró' }), tx);
  });

  it('sin pertenencias no bloquea nada', async () => {
    const tx = { pertenenciaGrupo: { findMany: jest.fn(async () => []) }, $queryRaw: jest.fn() };
    expect(await cerrarPertenenciasDeMatricula(tx as never, { registrar: jest.fn() }, 'm1', 'x', { id: 'a' })).toBe(0);
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });
});

describe('controladores: roles y verbos', () => {
  const reflector = new Reflector();
  const roles = (clase: object) => reflector.get<string[]>('rolesRequeridos', clase as never);
  const metodos = (clase: { prototype: object }) =>
    Object.getOwnPropertyNames(clase.prototype)
      .filter((n) => n !== 'constructor')
      .map((n) => ({ n, verbo: Reflect.getMetadata('method', (clase.prototype as Record<string, object>)[n]!) as number }));

  it('el tutor gestiona, el estudiante consulta y se une, y administrador y coordinador solo consultan (D-103)', () => {
    expect(roles(TutorGruposController)).toEqual(['tutor']);
    expect(roles(MisGruposController)).toEqual(['postulante']);
    expect(roles(CursoGruposController)).toEqual(['administrador', 'coordinador']);
    expect(metodos(CursoGruposController).map((m) => m.verbo)).toEqual([0]); // RequestMethod.GET
    expect(metodos(MisGruposController).map((m) => [m.n, m.verbo])).toEqual([['listar', 0], ['unirse', 1]]);
  });

  it('RolesGuard rechaza a un administrador en las rutas del tutor y a un tutor en las del estudiante', () => {
    const guard = new RolesGuard(reflector);
    const contexto = (rol: string, clase: new (...a: never[]) => unknown, metodo: string) =>
      ({
        getHandler: () => (clase as unknown as { prototype: Record<string, () => void> }).prototype[metodo],
        getClass: () => clase,
        switchToHttp: () => ({ getRequest: () => ({ usuario: { roles: [rol] } }) }),
      }) as never;
    expect(() => guard.canActivate(contexto('administrador', TutorGruposController as never, 'asignar'))).toThrow();
    expect(() => guard.canActivate(contexto('coordinador', TutorGruposController as never, 'mover'))).toThrow();
    expect(() => guard.canActivate(contexto('tutor', MisGruposController as never, 'unirse'))).toThrow();
    expect(guard.canActivate(contexto('postulante', MisGruposController as never, 'unirse'))).toBe(true);
    expect(guard.canActivate(contexto('tutor', TutorGruposController as never, 'mover'))).toBe(true);
  });
});

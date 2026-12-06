import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import dotenv from 'dotenv';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { ArchivosService } from '../archivos/archivos.service.js';
import type { CorreoService } from '../correo/correo.service.js';
import type { TokensCuentaService } from '../auth/tokens-cuenta.service.js';
import { ConvocatoriasService } from '../convocatorias/convocatorias.service.js';
import { MatriculasService } from '../matriculas/matriculas.service.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { UsuariosService } from '../usuarios/usuarios.service.js';
import { CursosService } from './cursos.service.js';
import { TutoresService } from './tutores.service.js';

/**
 * Asignaciones de tutores contra la base de datos local. Solo con PRUEBAS_BD=true:
 *   PRUEBAS_BD=true pnpm test -- tutores.integracion
 * Crea sus propios datos ficticios (facultad, programa, período, tutores) y los borra al terminar, aunque una
 * prueba falle. La auditoría es inalterable y permanece.
 */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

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

describeBd('Tutores — restricciones de PostgreSQL y servicios (base local)', () => {
  let prisma: PrismaService;
  let convocatorias: ConvocatoriasService;
  let cursos: CursosService;
  let tutores: TutoresService;
  let usuarios: UsuariosService;
  let matriculas: MatriculasService;
  let actor: { id: string; direccionIp: string };
  let carpeta: string;
  const estudiantesCreados: string[] = [];
  const postulacionesCreadas: string[] = [];
  const base: { facultadId?: string; programaId?: string; periodoId?: string } = {};
  const tutoresCreados: string[] = [];
  const sufijo = randomBytes(4).toString('hex');
  let contador = 0;
  let cedula = 0;

  const FECHAS = {
    aperturaPostulaciones: new Date('2026-09-14T00:00:00Z'),
    cierrePostulaciones: new Date('2026-10-16T00:00:00Z'),
    fechaInicio: new Date('2026-11-02T00:00:00Z'),
    fechaFin: new Date('2027-01-29T00:00:00Z'),
  };

  const nuevoCurso = async () => {
    contador += 1;
    const vista = await convocatorias.crear(actor, {
      nombre: `Tutores ${sufijo} ${contador}`,
      descripcion: 'Descripción de integración',
      programaId: base.programaId!,
      periodoId: base.periodoId!,
      cupos: 5,
    });
    const curso = await prisma.curso.findUniqueOrThrow({ where: { convocatoriaId: vista.id } });
    const asignatura = (nombre: string) => prisma.asignatura.create({ data: { cursoId: curso.id, nombre }, select: { id: true } });
    return { convocatoriaId: vista.id, cursoId: curso.id, asignatura };
  };

  const nuevoTutor = async (roles: ('tutor' | 'coordinador')[] = ['tutor'], estado: 'activo' | 'inactivo' = 'activo') => {
    cedula += 1;
    const u = await prisma.usuario.create({
      data: {
        tipoIdentificacion: 'cedula',
        numeroIdentificacion: `99${(Number.parseInt(sufijo, 16) % 1_000_000).toString().padStart(6, '0')}${String(cedula).padStart(2, '0')}`,
        nombres: 'Tutor',
        apellidos: `Prueba ${sufijo} ${cedula}`,
        correo: `tutor.${sufijo}.${cedula}@posgrado.example`,
        telefono: '+593990000099',
        estado,
        roles: { create: roles.map((rol) => ({ rol })) },
      },
      select: { id: true },
    });
    tutoresCreados.push(u.id);
    return u.id;
  };

  const crear = (tutorId: string, cursoId: string, asignaturaId: string | null = null) =>
    prisma.asignacionTutor.create({ data: { tutorId, cursoId, asignaturaId, asignadoPorId: actor.id }, select: { id: true } });

  async function paso(accion: () => Promise<unknown>): Promise<void> {
    try {
      await accion();
    } catch (error) {
      console.warn('Limpieza de tutores.integracion:', error instanceof Error ? error.message : error);
    }
  }

  beforeAll(async () => {
    dotenv.config({ path: '../../.env' });
    dotenv.config({ path: '.env', override: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    carpeta = await mkdtemp(join(tmpdir(), 'tutores-'));
    const config = { get: (k: string) => (k === 'TIME_ZONE' ? 'America/Guayaquil' : k === 'ALMACENAMIENTO_DIR' ? carpeta : undefined) } as unknown as ConfigService;
    const auditoria = new AuditoriaService(prisma);
    cursos = new CursosService(prisma, auditoria);
    tutores = new TutoresService(prisma, auditoria);
    matriculas = new MatriculasService(prisma, auditoria, new ArchivosService(config, auditoria), new NotificacionesService(prisma), config);
    convocatorias = new ConvocatoriasService(prisma, auditoria, config, matriculas);
    usuarios = new UsuariosService(prisma, auditoria, {} as TokensCuentaService, {} as CorreoService);

    const admin = await prisma.usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } });
    actor = { id: admin.id, direccionIp: '::1' };
    const facultad = await prisma.facultad.create({ data: { codigo: `ZT${sufijo}`, nombre: 'Facultad de integración (tutores)' }, select: { id: true } });
    base.facultadId = facultad.id;
    const programa = await prisma.programa.create({
      data: { codigo: `ZT${sufijo}`, nombre: 'Programa de integración (tutores)', facultadId: facultad.id, modalidad: 'virtual' },
      select: { id: true },
    });
    base.programaId = programa.id;
    const periodo = await prisma.periodoAcademico.create({
      data: { codigo: `ZT${sufijo}`, nombre: 'Período de integración (tutores)', fechaInicio: new Date('2026-09-01T00:00:00Z'), fechaFin: new Date('2027-08-01T00:00:00Z') },
      select: { id: true },
    });
    base.periodoId = periodo.id;
    await prisma.programaPeriodo.create({ data: { programaId: programa.id, periodoId: periodo.id } });
  });

  afterAll(async () => {
    if (!prisma) return;
    try {
      const convocatoriasIds = base.programaId
        ? (await prisma.convocatoria.findMany({ where: { programaId: base.programaId }, select: { id: true } })).map((c) => c.id)
        : [];
      const cursosIds = (await prisma.curso.findMany({ where: { convocatoriaId: { in: convocatoriasIds } }, select: { id: true } })).map((c) => c.id);
      // También las asignaciones de las pruebas que se hicieron sobre cursos ajenos (el de la matrícula de ejemplo).
      const mats = await prisma.matricula.findMany({ where: { convocatoriaId: { in: convocatoriasIds } }, select: { id: true, comprobanteId: true } });
      await paso(() => prisma.historialMatricula.deleteMany({ where: { matriculaId: { in: mats.map((m) => m.id) } } }));
      await paso(() => prisma.matricula.deleteMany({ where: { id: { in: mats.map((m) => m.id) } } }));
      await paso(() => prisma.archivo.deleteMany({ where: { id: { in: mats.map((m) => m.comprobanteId) } } }));
      await paso(() => prisma.asignacionCupo.deleteMany({ where: { convocatoriaId: { in: convocatoriasIds } } }));
      await paso(() => prisma.decisionAdmision.deleteMany({ where: { postulacionId: { in: postulacionesCreadas } } }));
      await paso(() => prisma.postulacion.updateMany({ where: { id: { in: postulacionesCreadas } }, data: { estado: 'borrador' } }));
      await paso(() => prisma.postulacion.deleteMany({ where: { id: { in: postulacionesCreadas } } }));
      await paso(() => prisma.asignacionTutor.deleteMany({ where: { OR: [{ cursoId: { in: cursosIds } }, { tutorId: { in: tutoresCreados } }] } }));
      await paso(() => prisma.asignatura.deleteMany({ where: { cursoId: { in: cursosIds } } }));
      await paso(() => prisma.moduloCurso.deleteMany({ where: { cursoId: { in: cursosIds } } }));
      await paso(() => prisma.curso.deleteMany({ where: { id: { in: cursosIds }, origenId: { not: null } } }));
      await paso(() => prisma.curso.deleteMany({ where: { id: { in: cursosIds } } }));
      await paso(() => prisma.convocatoria.updateMany({ where: { id: { in: convocatoriasIds } }, data: { origenId: null } }));
      await paso(() => prisma.convocatoria.deleteMany({ where: { id: { in: convocatoriasIds } } }));
      await paso(() => prisma.usuarioRol.deleteMany({ where: { usuarioId: { in: [...tutoresCreados, ...estudiantesCreados] } } }));
      await paso(() => prisma.usuario.deleteMany({ where: { id: { in: [...tutoresCreados, ...estudiantesCreados] } } }));
      if (base.programaId) await paso(() => prisma.programaPeriodo.deleteMany({ where: { programaId: base.programaId } }));
      if (base.periodoId) await paso(() => prisma.periodoAcademico.deleteMany({ where: { id: base.periodoId } }));
      if (base.programaId) await paso(() => prisma.programa.deleteMany({ where: { id: base.programaId } }));
      if (base.facultadId) await paso(() => prisma.facultad.deleteMany({ where: { id: base.facultadId } }));
    } finally {
      await prisma.$disconnect();
      if (carpeta) await rm(carpeta, { recursive: true, force: true });
    }
  });

  // ------------------------------------------------------------------------------- restricciones de la base

  it('PostgreSQL rechaza una segunda asignación vigente del mismo tutor al mismo curso completo; una finalizada no cuenta', async () => {
    const { cursoId } = await nuevoCurso();
    const t = await nuevoTutor();
    const primera = await crear(t, cursoId);
    await expect(crear(t, cursoId)).rejects.toMatchObject({ code: 'P2002' });
    await prisma.asignacionTutor.update({ where: { id: primera.id }, data: { estado: 'suspendida' } });
    await expect(crear(t, cursoId)).rejects.toMatchObject({ code: 'P2002' }); // suspendida sigue vigente
    await prisma.asignacionTutor.update({ where: { id: primera.id }, data: { estado: 'finalizada', fechaFin: new Date() } });
    await expect(crear(t, cursoId)).resolves.toBeDefined();
  });

  it('el mismo tutor puede tener la del curso y la de una asignatura; la asignatura repetida se rechaza; otro tutor sí puede', async () => {
    const { cursoId, asignatura } = await nuevoCurso();
    const a = await asignatura('Redacción');
    const t = await nuevoTutor();
    const u = await nuevoTutor();
    await crear(t, cursoId);
    await crear(t, cursoId, a.id);
    await expect(crear(t, cursoId, a.id)).rejects.toMatchObject({ code: 'P2002' });
    await expect(crear(u, cursoId, a.id)).resolves.toBeDefined(); // una asignatura, varios tutores (D-085)
  });

  it('el CHECK exige fecha de fin si y solo si está finalizada', async () => {
    const { cursoId } = await nuevoCurso();
    const t = await nuevoTutor();
    await expect(
      prisma.asignacionTutor.create({ data: { tutorId: t, cursoId, asignadoPorId: actor.id, estado: 'finalizada' } }),
    ).rejects.toThrow(/asignaciones_tutor_fin|check/i);
    await expect(
      prisma.asignacionTutor.create({ data: { tutorId: t, cursoId, asignadoPorId: actor.id, estado: 'activa', fechaFin: new Date() } }),
    ).rejects.toThrow(/asignaciones_tutor_fin|check/i);
  });

  it('una asignatura de otro curso falla por la clave foránea compuesta (§19.6)', async () => {
    const a = await nuevoCurso();
    const b = await nuevoCurso();
    const deB = await b.asignatura('Ajena');
    const t = await nuevoTutor();
    await expect(crear(t, a.cursoId, deB.id)).rejects.toMatchObject({ code: 'P2003' });
  });

  it('el servicio traduce la asignatura ajena a 400, la repetida a 409 y exige rol tutor y cuenta activa', async () => {
    const a = await nuevoCurso();
    const b = await nuevoCurso();
    const deB = await b.asignatura('Ajena');
    const t = await nuevoTutor();
    await expect(codigo(tutores.asignar(actor, a.cursoId, { tutorId: t, asignaturaId: deB.id }))).resolves.toBe('asignatura-invalida');
    await tutores.asignar(actor, a.cursoId, { tutorId: t });
    await expect(codigo(tutores.asignar(actor, a.cursoId, { tutorId: t }))).resolves.toBe('ya-asignado');
    const solo = await nuevoTutor(['coordinador']);
    await expect(codigo(tutores.asignar(actor, a.cursoId, { tutorId: solo }))).resolves.toBe('sin-rol-tutor');
    const inactivo = await nuevoTutor(['tutor'], 'inactivo');
    await expect(codigo(tutores.asignar(actor, a.cursoId, { tutorId: inactivo }))).resolves.toBe('cuenta-inactiva');
    const ambos = await nuevoTutor(['tutor', 'coordinador']);
    await expect(tutores.asignar(actor, a.cursoId, { tutorId: ambos })).resolves.toBeDefined(); // D-095
  });

  // ------------------------------------------------------------------------------- estados y motivos

  it('suspender, reactivar, finalizar y reasignar dejan historial, fechas y auditoría; finalizar es definitivo', async () => {
    const { cursoId } = await nuevoCurso();
    const t = await nuevoTutor();
    const u = await nuevoTutor();
    const { asignacionId } = await tutores.asignar(actor, cursoId, { tutorId: t });
    await expect(codigo(tutores.cambiar(actor, asignacionId, 'suspender', ' '))).resolves.toBe('motivo-obligatorio');
    await tutores.cambiar(actor, asignacionId, 'suspender', 'Licencia');
    await expect(codigo(tutores.cambiar(actor, asignacionId, 'suspender', 'Otra vez'))).resolves.toBe('cambio-no-permitido');
    await tutores.cambiar(actor, asignacionId, 'reactivar', 'Regresa');
    const r = await tutores.reasignar(actor, asignacionId, { nuevoTutorId: u, motivo: 'Cambio de carga' });
    const lista = await tutores.listarDeCurso(cursoId);
    expect(lista.map((x) => [x.tutor.id, x.estado])).toEqual([[u, 'activa'], [t, 'finalizada']]);
    expect(lista[1]).toMatchObject({ id: asignacionId, motivo: 'Cambio de carga' });
    expect(lista[1]!.fechaFin).not.toBeNull();
    expect(r.asignacionId).toBe(lista[0]!.id);
    await expect(codigo(tutores.cambiar(actor, asignacionId, 'reactivar', 'Intento'))).resolves.toBe('cambio-no-permitido');
    await expect(codigo(tutores.cambiar(actor, asignacionId, 'finalizar', 'Intento'))).resolves.toBe('cambio-no-permitido');
    const acciones = (await prisma.auditoria.findMany({ where: { recursoId: asignacionId }, select: { accion: true }, orderBy: { creadoEn: 'asc' } })).map((x) => x.accion);
    expect(acciones).toEqual(['asignacion_tutor.creada', 'asignacion_tutor.suspendida', 'asignacion_tutor.reactivada', 'asignacion_tutor.reasignada']);
  });

  it('con la convocatoria cerrada solo se finaliza; el tutor ve el curso en solo lectura', async () => {
    const { cursoId, convocatoriaId } = await nuevoCurso();
    const t = await nuevoTutor();
    const { asignacionId } = await tutores.asignar(actor, cursoId, { tutorId: t });
    await prisma.convocatoria.update({ where: { id: convocatoriaId }, data: { estado: 'cerrada', cerradaEn: new Date(), ...FECHAS } });
    await expect(codigo(tutores.cambiar(actor, asignacionId, 'suspender', 'Motivo'))).resolves.toBe('curso-no-admite-asignaciones');
    await expect(codigo(tutores.asignar(actor, cursoId, { tutorId: await nuevoTutor() }))).resolves.toBe('curso-no-admite-asignaciones');
    expect((await tutores.cursoDeTutor(t, cursoId)).soloLectura).toBe(true);
    await expect(tutores.cambiar(actor, asignacionId, 'finalizar', 'Cierre')).resolves.toBeDefined();
    await expect(codigo(tutores.cursoDeTutor(t, cursoId))).resolves.toBe('no-encontrado'); // finalizada: sin acceso
  });

  it('concurrencia: dos finalizar a la vez, uno gana y el otro recibe 409; el estado final es coherente', async () => {
    const { cursoId } = await nuevoCurso();
    const t = await nuevoTutor();
    const { asignacionId } = await tutores.asignar(actor, cursoId, { tutorId: t });
    const r = await Promise.allSettled([tutores.cambiar(actor, asignacionId, 'finalizar', 'Uno'), tutores.cambiar(actor, asignacionId, 'finalizar', 'Dos')]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    const rechazo = r.find((x) => x.status === 'rejected') as PromiseRejectedResult;
    expect(rechazo.reason).toBeInstanceOf(ConflictException);
    expect(await prisma.auditoria.count({ where: { recursoId: asignacionId, accion: 'asignacion_tutor.finalizada' } })).toBe(1);
  });

  it('concurrencia: suspender y finalizar a la vez terminan finalizadas, sin pisarse', async () => {
    const { cursoId } = await nuevoCurso();
    const t = await nuevoTutor();
    const { asignacionId } = await tutores.asignar(actor, cursoId, { tutorId: t });
    await Promise.allSettled([tutores.cambiar(actor, asignacionId, 'suspender', 'Uno'), tutores.cambiar(actor, asignacionId, 'finalizar', 'Dos')]);
    const a = await prisma.asignacionTutor.findUniqueOrThrow({ where: { id: asignacionId } });
    expect(a.estado).toBe('finalizada');
    expect(a.fechaFin).not.toBeNull();
  });

  // ------------------------------------------------------------------------------- alcance

  it('la asignación del curso alcanza asignaturas futuras; la de una asignatura, solo esa; suspendida no da acceso', async () => {
    const { cursoId, asignatura } = await nuevoCurso();
    const a1 = await asignatura('Redacción');
    const completo = await nuevoTutor();
    const puntual = await nuevoTutor();
    const { asignacionId: idCompleto } = await tutores.asignar(actor, cursoId, { tutorId: completo });
    await tutores.asignar(actor, cursoId, { tutorId: puntual, asignaturaId: a1.id });
    const futura = await asignatura('Creada después');

    const vistaCompleto = await tutores.cursoDeTutor(completo, cursoId);
    expect(vistaCompleto.alcanceCompleto).toBe(true);
    expect(vistaCompleto.asignaturasDirectas.map((a) => [a.nombre, a.alcanzada]).sort()).toEqual([['Creada después', true], ['Redacción', true]]);
    const vistaPuntual = await tutores.cursoDeTutor(puntual, cursoId);
    expect(vistaPuntual.asignaturasDirectas.find((a) => a.id === a1.id)!.alcanzada).toBe(true);
    expect(vistaPuntual.asignaturasDirectas.find((a) => a.id === futura.id)!.alcanzada).toBe(false);

    await tutores.cambiar(actor, idCompleto, 'suspender', 'Licencia');
    await expect(codigo(tutores.cursoDeTutor(completo, cursoId))).resolves.toBe('no-encontrado');
    expect(await tutores.misCursosTutor(completo)).toEqual([]);
    expect((await tutores.misCursosTutor(puntual)).map((c) => c.id)).toEqual([cursoId]);
  });

  it('un tutor no ve un curso ajeno ni uno cancelado; el coordinador de otro programa recibe 404', async () => {
    const { cursoId, convocatoriaId } = await nuevoCurso();
    const otro = await nuevoCurso();
    const t = await nuevoTutor();
    await tutores.asignar(actor, cursoId, { tutorId: t });
    await expect(codigo(tutores.cursoDeTutor(t, otro.cursoId))).resolves.toBe('no-encontrado');
    await expect(codigo(tutores.listarDeCurso(cursoId, ['otro-programa']))).resolves.toBe('no-encontrado');
    await expect(tutores.listarDeCurso(cursoId, [base.programaId!])).resolves.toHaveLength(1);
    await prisma.convocatoria.update({ where: { id: convocatoriaId }, data: { estado: 'cancelada' } });
    await expect(codigo(tutores.cursoDeTutor(t, cursoId))).resolves.toBe('no-encontrado');
    expect(await tutores.misCursosTutor(t)).toEqual([]);
  });

  // ------------------------------------------------------------------------------- estructura, duplicado, cancelación, roles

  it('D-091: una asignatura con asignaciones (vigentes o finalizadas) no se quita; la base también lo impide', async () => {
    const { cursoId, asignatura } = await nuevoCurso();
    const a = await asignatura('Con tutor');
    const t = await nuevoTutor();
    const { asignacionId } = await tutores.asignar(actor, cursoId, { tutorId: t, asignaturaId: a.id });
    await expect(codigo(cursos.quitarAsignatura(actor, a.id))).resolves.toBe('asignatura-con-tutores');
    await tutores.cambiar(actor, asignacionId, 'finalizar', 'Fin');
    await expect(codigo(cursos.quitarAsignatura(actor, a.id))).resolves.toBe('asignatura-con-tutores');
    await expect(prisma.asignatura.delete({ where: { id: a.id } })).rejects.toMatchObject({ code: 'P2003' });
    expect(await prisma.asignatura.count({ where: { id: a.id } })).toBe(1);
  });

  it('D-079: duplicar la convocatoria no copia las asignaciones de tutor', async () => {
    const { cursoId, convocatoriaId, asignatura } = await nuevoCurso();
    const a = await asignatura('Copiable');
    const t = await nuevoTutor();
    await tutores.asignar(actor, cursoId, { tutorId: t });
    await tutores.asignar(actor, cursoId, { tutorId: t, asignaturaId: a.id });
    const copia = await convocatorias.duplicar(actor, convocatoriaId);
    const cursoCopia = await prisma.curso.findUniqueOrThrow({ where: { convocatoriaId: copia.id }, select: { id: true } });
    expect(await prisma.asignatura.count({ where: { cursoId: cursoCopia.id } })).toBe(1);
    expect(await prisma.asignacionTutor.count({ where: { cursoId: cursoCopia.id } })).toBe(0);
    expect(await prisma.asignacionTutor.count({ where: { cursoId } })).toBe(2);
  });

  it('D-090: cancelar la convocatoria finaliza sus asignaciones vigentes con el motivo y fecha de fin; suspenderla no las toca', async () => {
    const { cursoId, convocatoriaId } = await nuevoCurso();
    const t = await nuevoTutor();
    const u = await nuevoTutor();
    const { asignacionId } = await tutores.asignar(actor, cursoId, { tutorId: t });
    await tutores.asignar(actor, cursoId, { tutorId: u });
    await tutores.cambiar(actor, asignacionId, 'suspender', 'Licencia');
    await prisma.convocatoria.update({ where: { id: convocatoriaId }, data: { estado: 'programada', ...FECHAS } });
    await convocatorias.cambiarEstado(actor, convocatoriaId, 'suspender', 'Presupuesto');
    expect(await prisma.asignacionTutor.count({ where: { cursoId, estado: { not: 'finalizada' } } })).toBe(2);
    await convocatorias.cambiarEstado(actor, convocatoriaId, 'cancelar', 'Error');
    const filas = await prisma.asignacionTutor.findMany({ where: { cursoId } });
    expect(filas.map((f) => [f.estado, f.motivo, f.fechaFin !== null])).toEqual([
      ['finalizada', 'Convocatoria cancelada', true],
      ['finalizada', 'Convocatoria cancelada', true],
    ]);
    expect(await prisma.auditoria.count({ where: { recursoId: { in: filas.map((f) => f.id) }, accion: 'asignacion_tutor.finalizada' } })).toBe(2);
  });

  it('D-092: quitar el rol tutor finaliza sus asignaciones vigentes; desactivar no las toca y se cuentan', async () => {
    const a = await nuevoCurso();
    const t = await nuevoTutor(['tutor', 'coordinador']);
    const { asignacionId } = await tutores.asignar(actor, a.cursoId, { tutorId: t });
    await tutores.asignar(actor, (await nuevoCurso()).cursoId, { tutorId: t });
    await usuarios.desactivar(actor, t);
    expect(await usuarios.asignacionesTutorVigentes(t)).toBe(2);
    await usuarios.reactivar(actor, t);
    await usuarios.actualizarRoles(actor, t, ['coordinador']);
    expect(await usuarios.asignacionesTutorVigentes(t)).toBe(0);
    const fila = await prisma.asignacionTutor.findUniqueOrThrow({ where: { id: asignacionId } });
    expect(fila).toMatchObject({ estado: 'finalizada', motivo: 'Se retiró el rol de tutor' });
    expect(fila.fechaFin).not.toBeNull();
  });

  // ------------------------------------------------------------------------------- Mi curso

  it('«Mi curso» muestra solo tutores activos con cuenta activa, sin teléfono ni identificación', async () => {
    const valeria = await prisma.usuario.findUnique({ where: { correo: 'valeria.gutierrez@correo.example' }, select: { id: true } });
    const matricula = valeria && (await prisma.matricula.findFirst({ where: { estudianteId: valeria.id, estado: 'vigente' }, select: { convocatoria: { select: { curso: { select: { id: true } } } } } }));
    const cursoId = matricula?.convocatoria.curso?.id;
    if (!valeria || !cursoId) throw new Error('Falta la matrícula de ejemplo del seed (pnpm prisma:seed).');
    const visible = await nuevoTutor();
    const suspendido = await nuevoTutor();
    const inactivo = await nuevoTutor(['tutor']);
    await tutores.asignar(actor, cursoId, { tutorId: visible });
    const { asignacionId } = await tutores.asignar(actor, cursoId, { tutorId: suspendido });
    await tutores.asignar(actor, cursoId, { tutorId: inactivo });
    await tutores.cambiar(actor, asignacionId, 'suspender', 'Licencia');
    await prisma.usuario.update({ where: { id: inactivo }, data: { estado: 'inactivo' } });

    const [curso] = (await cursos.misCursos(valeria.id)).filter((c) => c.id === cursoId);
    const correos = curso!.tutoresCurso.map((t) => t.correo);
    expect(correos).toContain(`tutor.${sufijo}.${cedula - 2}@posgrado.example`);
    expect(correos).not.toContain(`tutor.${sufijo}.${cedula - 1}@posgrado.example`);
    expect(correos).not.toContain(`tutor.${sufijo}.${cedula}@posgrado.example`);
    for (const t of curso!.tutoresCurso) expect(Object.keys(t).sort()).toEqual(['apellidos', 'correo', 'nombres']);

    expect(await cursos.misCursos(visible)).toEqual([]); // sin matrícula, nada
  });

  it('un estudiante con matrícula Retirada en un curso con tutores no ve ningún curso ni tutor', async () => {
    const { cursoId, convocatoriaId } = await nuevoCurso();
    const t = await nuevoTutor();
    await tutores.asignar(actor, cursoId, { tutorId: t });
    await prisma.convocatoria.update({ where: { id: convocatoriaId }, data: { estado: 'en_curso', ...FECHAS } });
    cedula += 1;
    const e = await prisma.usuario.create({
      data: {
        tipoIdentificacion: 'cedula',
        numeroIdentificacion: `98${(Number.parseInt(sufijo, 16) % 1_000_000).toString().padStart(6, '0')}${String(cedula).padStart(2, '0')}`,
        nombres: 'Estudiante',
        apellidos: `Retirada ${sufijo}`,
        correo: `retirada.${sufijo}.${cedula}@correo.example`,
        telefono: '+593990000097',
      },
      select: { id: true },
    });
    estudiantesCreados.push(e.id);
    const p = await prisma.postulacion.create({
      data: { convocatoriaId, postulanteId: e.id, estado: 'admitida', datosEnviados: {}, enviadaEn: new Date(), validadaEn: new Date() },
      select: { id: true },
    });
    postulacionesCreadas.push(p.id);
    await prisma.asignacionCupo.create({ data: { convocatoriaId, postulacionId: p.id, asignadoPorId: actor.id } });
    const m = await matriculas.registrar(actor, p.id);
    // Vigente: ve el curso con su tutor. Retirada: nada.
    expect((await cursos.misCursos(e.id)).map((c) => c.tutoresCurso.length)).toEqual([1]);
    await matriculas.retirar(actor, m.id, 'Prueba de integración');
    expect(await cursos.misCursos(e.id)).toEqual([]);
  });

  // ------------------------------------------------------------------------------- concurrencia con otras operaciones

  it('concurrencia: asignar mientras se quita el rol tutor no deja asignaciones vigentes de un tutor sin rol', async () => {
    const { cursoId } = await nuevoCurso();
    for (let i = 0; i < 5; i += 1) {
      const t = await nuevoTutor(['tutor', 'coordinador']);
      await Promise.allSettled([tutores.asignar(actor, cursoId, { tutorId: t }), usuarios.actualizarRoles(actor, t, ['coordinador'])]);
      expect(await prisma.usuarioRol.count({ where: { usuarioId: t, rol: 'tutor' } })).toBe(0);
      expect(await prisma.asignacionTutor.count({ where: { tutorId: t, estado: { not: 'finalizada' } } })).toBe(0);
    }
  });

  it('concurrencia: asignar y reactivar mientras se cancela la convocatoria no dejan asignaciones vigentes', async () => {
    for (let i = 0; i < 4; i += 1) {
      const { cursoId, convocatoriaId } = await nuevoCurso();
      await prisma.convocatoria.update({ where: { id: convocatoriaId }, data: { estado: 'programada', ...FECHAS } });
      const suspendida = await nuevoTutor();
      const { asignacionId } = await tutores.asignar(actor, cursoId, { tutorId: suspendida });
      await tutores.cambiar(actor, asignacionId, 'suspender', 'Licencia');
      const nuevo = await nuevoTutor();
      await Promise.allSettled([
        tutores.asignar(actor, cursoId, { tutorId: nuevo }),
        tutores.cambiar(actor, asignacionId, 'reactivar', 'Regresa'),
        convocatorias.cambiarEstado(actor, convocatoriaId, 'cancelar', 'Error'),
      ]);
      expect((await prisma.convocatoria.findUniqueOrThrow({ where: { id: convocatoriaId } })).estado).toBe('cancelada');
      expect(await prisma.asignacionTutor.count({ where: { cursoId, estado: { not: 'finalizada' } } })).toBe(0);
    }
  });
});

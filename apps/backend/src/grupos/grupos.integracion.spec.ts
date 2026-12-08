import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import dotenv from 'dotenv';
import { ArchivosService } from '../archivos/archivos.service.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { ConvocatoriasService } from '../convocatorias/convocatorias.service.js';
import { CursosService } from '../cursos/cursos.service.js';
import { TutoresService } from '../cursos/tutores.service.js';
import { MatriculasService } from '../matriculas/matriculas.service.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { GruposService, type ConjuntoVista } from './grupos.service.js';

/**
 * Grupos de estudiantes contra la base de datos local. Solo con PRUEBAS_BD=true:
 *   PRUEBAS_BD=true pnpm test -- grupos.integracion
 * Crea sus propios datos ficticios (facultad, programa, período, curso, tutores, estudiantes con matrícula) y los borra al
 * terminar, aunque una prueba falle. La auditoría es inalterable y permanece, y referencia a quien actuó (actor_id con clave
 * foránea): por eso el tutor y los estudiantes que ACTÚAN son usuarios de prueba fijos y reutilizables (upsert por correo) que
 * no se borran; al terminar se dejan inactivos. Los demás usuarios temporales (que no actúan) sí se borran.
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

/** Códigos de error de un resultado de Promise.allSettled (los rechazos que no son HTTP se devuelven como texto). */
function codigos(resultados: PromiseSettledResult<unknown>[]): string[] {
  return resultados.map((r) => {
    if (r.status === 'fulfilled') return 'ok';
    const e = r.reason as { getResponse?: () => { error: string }; message?: string };
    return e.getResponse ? e.getResponse().error : `INESPERADO: ${e.message ?? String(r.reason)}`;
  });
}

describeBd('Grupos — restricciones de PostgreSQL, servicios y concurrencia (base local)', () => {
  let prisma: PrismaService;
  let convocatorias: ConvocatoriasService;
  let cursos: CursosService;
  let tutores: TutoresService;
  let matriculas: MatriculasService;
  let grupos: GruposService;
  let admin: { id: string; direccionIp: string };
  let carpeta: string;
  const base: { facultadId?: string; programaId?: string; periodoId?: string } = {};
  const sufijo = randomBytes(4).toString('hex');
  const usuariosCreados: string[] = [];
  const fijos: string[] = [];
  const postulacionesCreadas: string[] = [];
  let contador = 0;
  let cedula = 0;

  const FECHAS = {
    aperturaPostulaciones: new Date('2026-09-14T00:00:00Z'),
    cierrePostulaciones: new Date('2026-10-16T00:00:00Z'),
    fechaInicio: new Date('2026-11-02T00:00:00Z'),
    fechaFin: new Date('2027-01-29T00:00:00Z'),
  };

  async function paso(accion: () => Promise<unknown>): Promise<void> {
    try {
      await accion();
    } catch (error) {
      console.warn('Limpieza de grupos.integracion:', error instanceof Error ? error.message : error);
    }
  }

  const usuario = async (roles: ('tutor' | 'postulante')[], nombres: string) => {
    cedula += 1;
    const u = await prisma.usuario.create({
      data: {
        tipoIdentificacion: 'cedula',
        numeroIdentificacion: `99${(Number.parseInt(sufijo, 16) % 1_000_000).toString().padStart(6, '0')}${String(cedula).padStart(3, '0')}`,
        nombres,
        apellidos: `Grupos ${sufijo} ${String(cedula).padStart(3, '0')}`,
        correo: `grupos.${sufijo}.${cedula}@correo.example`,
        telefono: '+593990000098',
        roles: { create: roles.map((rol) => ({ rol })) },
      },
      select: { id: true },
    });
    usuariosCreados.push(u.id);
    return u.id;
  };

  /** Usuario de prueba fijo y reutilizable (upsert por correo). No se borra: su auditoría lo referencia. */
  const usuarioFijo = async (rol: 'tutor' | 'postulante', correo: string, nombres: string, numero: number) => {
    const u = await prisma.usuario.upsert({
      where: { correo },
      create: {
        tipoIdentificacion: 'cedula',
        numeroIdentificacion: `99000010${String(numero).padStart(2, '0')}`,
        nombres,
        apellidos: 'Pruebas de grupos',
        correo,
        telefono: '+593990000099',
        roles: { create: [{ rol }] },
      },
      update: { estado: 'activo' },
      select: { id: true },
    });
    fijos.push(u.id);
    return u.id;
  };

  /** Matrícula Vigente creada directamente (sin PDF) con su postulación, cupo y comprobante. */
  const nuevoEstudiante = async (convocatoriaId: string, indice: number) => {
    const estudianteId = await usuarioFijo('postulante', `estudiante.pruebas-grupos.${indice + 1}@correo.example`, `Estudiante${indice + 1}`, indice + 1);
    const p = await prisma.postulacion.create({
      data: { convocatoriaId, postulanteId: estudianteId, estado: 'admitida', datosEnviados: {}, enviadaEn: new Date(), validadaEn: new Date() },
      select: { id: true },
    });
    postulacionesCreadas.push(p.id);
    const cupo = await prisma.asignacionCupo.create({ data: { convocatoriaId, postulacionId: p.id, asignadoPorId: admin.id }, select: { id: true } });
    const archivo = await prisma.archivo.create({
      data: { claveAlmacenamiento: `grupos-${sufijo}-${randomBytes(6).toString("hex")}`, nombreOriginal: 'c.pdf', tamano: 1, formato: 'pdf', tipoMime: 'application/pdf', checksum: 'a'.repeat(64), subidoPorId: admin.id },
      select: { id: true },
    });
    const m = await prisma.matricula.create({
      data: {
        codigo: randomBytes(8).toString('hex').toUpperCase(),
        postulacionId: p.id,
        convocatoriaId,
        estudianteId,
        asignacionCupoId: cupo.id,
        responsableId: admin.id,
        comprobanteId: archivo.id,
      },
      select: { id: true },
    });
    await prisma.historialMatricula.create({ data: { matriculaId: m.id, estadoAnterior: null, estadoNuevo: 'vigente', actorId: admin.id } });
    return { estudianteId, matriculaId: m.id };
  };

  /** Curso En curso con una asignatura, un tutor asignado al curso completo y `n` estudiantes con matrícula Vigente. */
  const escenario = async (n = 0, desde = 0) => {
    contador += 1;
    const vista = await convocatorias.crear(admin, {
      nombre: `Grupos ${sufijo} ${contador}`,
      descripcion: 'Descripción de integración',
      programaId: base.programaId!,
      periodoId: base.periodoId!,
      cupos: 50,
    });
    await prisma.convocatoria.update({ where: { id: vista.id }, data: { estado: 'en_curso', ...FECHAS } });
    const curso = await prisma.curso.findUniqueOrThrow({ where: { convocatoriaId: vista.id } });
    const asignatura = await prisma.asignatura.create({ data: { cursoId: curso.id, nombre: 'Redacción' }, select: { id: true } });
    const tutorId = await usuarioFijo('tutor', 'tutor.pruebas-grupos@posgrado.example', 'Tutor', 50);
    await tutores.asignar(admin, curso.id, { tutorId });
    const tutor = { id: tutorId, direccionIp: '::1' };
    const estudiantes: { estudianteId: string; matriculaId: string }[] = [];
    for (let i = 0; i < n; i += 1) estudiantes.push(await nuevoEstudiante(vista.id, desde + i));
    return { convocatoriaId: vista.id, cursoId: curso.id, asignaturaId: asignatura.id, tutor, estudiantes };
  };

  const crearConjunto = async (e: Awaited<ReturnType<typeof escenario>>, modo: 'manual' | 'inscripcion', cantidadGrupos = 2, capacidadMaxima = 5, nombre = `Conjunto ${++contador}`) => {
    const { conjunto } = await grupos.crearConjunto(e.tutor, e.asignaturaId, { nombre, modo, cantidadGrupos, capacidadMaxima });
    return conjunto;
  };

  /** El contador de integrantes de cada grupo coincide con sus pertenencias vigentes. */
  async function contadoresCuadran(conjuntoId: string): Promise<void> {
    const gs = await prisma.grupo.findMany({ where: { conjuntoId }, select: { id: true, integrantes: true, capacidadMaxima: true } });
    for (const g of gs) {
      const reales = await prisma.pertenenciaGrupo.count({ where: { grupoId: g.id, fechaFin: null } });
      expect(g.integrantes).toBe(reales);
      expect(reales).toBeLessThanOrEqual(g.capacidadMaxima);
    }
  }

  const abiertas = (conjuntoId: string) => prisma.pertenenciaGrupo.count({ where: { conjuntoId, fechaFin: null } });
  const idsDeGrupos = (c: ConjuntoVista) => c.grupos.map((g) => g.id);

  beforeAll(async () => {
    dotenv.config({ path: '../../.env' });
    dotenv.config({ path: '.env', override: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    carpeta = await mkdtemp(join(tmpdir(), 'grupos-'));
    const config = { get: (k: string) => (k === 'TIME_ZONE' ? 'America/Guayaquil' : k === 'ALMACENAMIENTO_DIR' ? carpeta : undefined) } as unknown as ConfigService;
    const raiz = await prisma.usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } });
    admin = { id: raiz.id, direccionIp: '::1' };
    const auditoria = new AuditoriaService(prisma);
    cursos = new CursosService(prisma, auditoria);
    tutores = new TutoresService(prisma, auditoria);
    grupos = new GruposService(prisma, auditoria);
    matriculas = new MatriculasService(prisma, auditoria, new ArchivosService(config, auditoria), new NotificacionesService(prisma), config);
    convocatorias = new ConvocatoriasService(prisma, auditoria, config, matriculas);

    const facultad = await prisma.facultad.create({ data: { codigo: `ZG${sufijo}`, nombre: 'Facultad de integración (grupos)' }, select: { id: true } });
    base.facultadId = facultad.id;
    const programa = await prisma.programa.create({
      data: { codigo: `ZG${sufijo}`, nombre: 'Programa de integración (grupos)', facultadId: facultad.id, modalidad: 'virtual' },
      select: { id: true },
    });
    base.programaId = programa.id;
    const periodo = await prisma.periodoAcademico.create({
      data: { codigo: `ZG${sufijo}`, nombre: 'Período de integración (grupos)', fechaInicio: new Date('2026-09-01T00:00:00Z'), fechaFin: new Date('2027-08-01T00:00:00Z') },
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
      const asignaturasIds = (await prisma.asignatura.findMany({ where: { cursoId: { in: cursosIds } }, select: { id: true } })).map((a) => a.id);
      const conjuntosIds = (await prisma.conjuntoGrupos.findMany({ where: { asignaturaId: { in: asignaturasIds } }, select: { id: true } })).map((c) => c.id);
      const mats = await prisma.matricula.findMany({ where: { convocatoriaId: { in: convocatoriasIds } }, select: { id: true, comprobanteId: true } });
      await paso(() => prisma.pertenenciaGrupo.deleteMany({ where: { conjuntoId: { in: conjuntosIds } } }));
      await paso(() => prisma.grupo.deleteMany({ where: { conjuntoId: { in: conjuntosIds } } }));
      await paso(() => prisma.conjuntoGrupos.deleteMany({ where: { id: { in: conjuntosIds } } }));
      await paso(() => prisma.asignacionTutor.deleteMany({ where: { cursoId: { in: cursosIds } } }));
      await paso(() => prisma.historialMatricula.deleteMany({ where: { matriculaId: { in: mats.map((m) => m.id) } } }));
      await paso(() => prisma.matricula.deleteMany({ where: { id: { in: mats.map((m) => m.id) } } }));
      await paso(() => prisma.archivo.deleteMany({ where: { id: { in: mats.map((m) => m.comprobanteId) } } }));
      await paso(() => prisma.asignacionCupo.deleteMany({ where: { convocatoriaId: { in: convocatoriasIds } } }));
      await paso(() => prisma.decisionAdmision.deleteMany({ where: { postulacionId: { in: postulacionesCreadas } } }));
      await paso(() => prisma.postulacion.updateMany({ where: { id: { in: postulacionesCreadas } }, data: { estado: 'borrador' } }));
      await paso(() => prisma.postulacion.deleteMany({ where: { id: { in: postulacionesCreadas } } }));
      await paso(() => prisma.asignatura.deleteMany({ where: { id: { in: asignaturasIds } } }));
      await paso(() => prisma.curso.deleteMany({ where: { id: { in: cursosIds } } }));
      await paso(() => prisma.convocatoria.deleteMany({ where: { id: { in: convocatoriasIds } } }));
      // Los usuarios fijos quedan (su auditoría los referencia) pero inactivos.
      await paso(() => prisma.usuario.updateMany({ where: { id: { in: fijos } }, data: { estado: 'inactivo' } }));
      await paso(() => prisma.usuarioRol.deleteMany({ where: { usuarioId: { in: usuariosCreados } } }));
      await paso(() => prisma.usuario.deleteMany({ where: { id: { in: usuariosCreados } } }));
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

  it('el índice parcial deja una sola pertenencia vigente por conjunto y matrícula; una cerrada no cuenta (D-107)', async () => {
    const e = await escenario(1);
    const [m] = e.estudiantes;
    const c = await crearConjunto(e, 'manual', 2, 5);
    const nueva = (grupoId: string, conjuntoId = c.id, extra: object = {}) =>
      prisma.pertenenciaGrupo.create({ data: { grupoId, conjuntoId, matriculaId: m!.matriculaId, estudianteId: m!.estudianteId, origen: 'tutor', registradoPorId: admin.id, ...extra }, select: { id: true } });
    const [g1, g2] = idsDeGrupos(c);
    const primera = await nueva(g1!);
    await expect(nueva(g2!)).rejects.toMatchObject({ code: 'P2002' });
    await expect(nueva(g1!)).rejects.toMatchObject({ code: 'P2002' });
    await prisma.pertenenciaGrupo.update({ where: { id: primera.id }, data: { fechaFin: new Date(), causaFin: 'movido' } });
    await expect(nueva(g2!)).resolves.toBeDefined();
    // En otro conjunto sí puede estar a la vez.
    const otro = await crearConjunto(e, 'manual', 1, 5);
    await expect(nueva(otro.grupos[0]!.id, otro.id)).resolves.toBeDefined();
    await contadoresCuadran(c.id);
    await contadoresCuadran(otro.id);
  });

  it('los CHECK de capacidad rechazan valores inválidos y desbordes aunque el INSERT sea directo (D-106, D-113)', async () => {
    const e = await escenario(2);
    const c = await crearConjunto(e, 'manual', 1, 1);
    const grupo = (extra: object) => prisma.grupo.create({ data: { conjuntoId: c.id, nombre: `X${++contador}`, capacidadMaxima: 3, ...extra }, select: { id: true } });
    await expect(grupo({ capacidadMaxima: 0 })).rejects.toThrow();
    await expect(grupo({ capacidadMinima: 0 })).rejects.toThrow();
    await expect(grupo({ capacidadMinima: 4 })).rejects.toThrow();
    await expect(grupo({ integrantes: 4 })).rejects.toThrow();
    await expect(grupo({ integrantes: -1 })).rejects.toThrow();
    await expect(grupo({ capacidadMinima: 3 })).resolves.toBeDefined();
    // Dos integrantes en un grupo de capacidad 1: el segundo falla por el CHECK del contador.
    const g = c.grupos[0]!.id;
    const nueva = (i: number) =>
      prisma.pertenenciaGrupo.create({ data: { grupoId: g, conjuntoId: c.id, matriculaId: e.estudiantes[i]!.matriculaId, estudianteId: e.estudiantes[i]!.estudianteId, origen: 'tutor', registradoPorId: admin.id } });
    await nueva(0);
    await expect(nueva(1)).rejects.toThrow();
    expect(await prisma.pertenenciaGrupo.count({ where: { grupoId: g } })).toBe(1);
    // No se baja la máxima por debajo de los integrantes ni con SQL directo.
    await expect(prisma.$executeRaw`UPDATE grupos SET capacidad_maxima = 1, integrantes = 2 WHERE id = ${g}`).rejects.toThrow();
    await contadoresCuadran(c.id);
  });

  it('el CHECK de conjunto: solo el modo inscripción puede tener la inscripción abierta', async () => {
    const e = await escenario();
    await expect(
      prisma.conjuntoGrupos.create({ data: { asignaturaId: e.asignaturaId, nombre: 'Manual abierto', modo: 'manual', inscripcionAbierta: true, creadoPorId: admin.id } }),
    ).rejects.toThrow();
    await expect(
      prisma.conjuntoGrupos.create({ data: { asignaturaId: e.asignaturaId, nombre: 'Manual con fecha', modo: 'manual', fechaLimiteInscripcion: new Date('2030-01-01T00:00:00Z'), creadoPorId: admin.id } }),
    ).rejects.toThrow();
  });

  it('los nombres son únicos sin distinguir mayúsculas: conjunto por asignatura y grupo por conjunto (D-120)', async () => {
    const e = await escenario();
    await grupos.crearConjunto(e.tutor, e.asignaturaId, { nombre: 'Ensayo final', modo: 'manual', cantidadGrupos: 1, capacidadMaxima: 3 });
    await expect(codigo(grupos.crearConjunto(e.tutor, e.asignaturaId, { nombre: 'ENSAYO FINAL', modo: 'manual', cantidadGrupos: 1, capacidadMaxima: 3 }))).resolves.toBe('nombre-duplicado');
    await expect(prisma.conjuntoGrupos.create({ data: { asignaturaId: e.asignaturaId, nombre: 'ensayo final', modo: 'manual', creadoPorId: admin.id } })).rejects.toMatchObject({ code: 'P2002' });
    const c = await crearConjunto(e, 'manual', 2, 3);
    await expect(codigo(grupos.agregarGrupo(e.tutor, c.id, { nombre: 'GRUPO 1', capacidadMaxima: 2 }))).resolves.toBe('nombre-duplicado');
    await expect(prisma.grupo.create({ data: { conjuntoId: c.id, nombre: 'grupo 2', capacidadMaxima: 1 } })).rejects.toMatchObject({ code: 'P2002' });
    await expect(codigo(grupos.crearConjunto(e.tutor, e.asignaturaId, { nombre: 'Otro', modo: 'manual', grupos: [{ nombre: 'A', capacidadMaxima: 1 }, { nombre: 'a', capacidadMaxima: 1 }] }))).resolves.toBe('nombre-duplicado');
  });

  it('las claves compuestas: el conjunto copiado debe ser el del grupo y la persona, la de la matrícula; la matrícula, de la misma convocatoria', async () => {
    const a = await escenario(1);
    const b = await escenario(1, 4); // otra persona
    const ca = await crearConjunto(a, 'manual', 1, 3);
    const cb = await crearConjunto(b, 'manual', 1, 3);
    const [ma] = a.estudiantes;
    const [mb] = b.estudiantes;
    const crear = (data: object) => prisma.pertenenciaGrupo.create({ data: { origen: 'tutor', registradoPorId: admin.id, ...data } as never });
    // Conjunto ajeno al grupo.
    await expect(crear({ grupoId: ca.grupos[0]!.id, conjuntoId: cb.id, matriculaId: ma!.matriculaId, estudianteId: ma!.estudianteId })).rejects.toThrow();
    // Persona distinta a la de la matrícula.
    await expect(crear({ grupoId: ca.grupos[0]!.id, conjuntoId: ca.id, matriculaId: ma!.matriculaId, estudianteId: mb!.estudianteId })).rejects.toThrow();
    // Matrícula de otra convocatoria.
    await expect(crear({ grupoId: ca.grupos[0]!.id, conjuntoId: ca.id, matriculaId: mb!.matriculaId, estudianteId: mb!.estudianteId })).rejects.toThrow(/convocatoria/);
    expect(await abiertas(ca.id)).toBe(0);
  });

  it('una pertenencia solo se cierra: no se reabre, no cambia de grupo y su historial no se modifica (D-108)', async () => {
    const e = await escenario(1);
    const c = await crearConjunto(e, 'manual', 2, 3);
    const [m] = e.estudiantes;
    const p = await prisma.pertenenciaGrupo.create({
      data: { grupoId: c.grupos[0]!.id, conjuntoId: c.id, matriculaId: m!.matriculaId, estudianteId: m!.estudianteId, origen: 'tutor', registradoPorId: admin.id },
      select: { id: true },
    });
    await expect(prisma.pertenenciaGrupo.update({ where: { id: p.id }, data: { grupoId: c.grupos[1]!.id } })).rejects.toThrow(/solo se cierra/);
    await expect(prisma.pertenenciaGrupo.update({ where: { id: p.id }, data: { fechaFin: new Date() } })).rejects.toThrow(); // fecha sin causa
    await prisma.pertenenciaGrupo.update({ where: { id: p.id }, data: { fechaFin: new Date(), causaFin: 'quitado', motivoFin: 'Prueba', finalizadoPorId: admin.id } });
    await expect(prisma.pertenenciaGrupo.update({ where: { id: p.id }, data: { fechaFin: null, causaFin: null, motivoFin: null } })).rejects.toThrow(/terminada/);
    await contadoresCuadran(c.id);
  });

  // ------------------------------------------------------------------------------- tutor: crear, asignar, mover, quitar

  it('el tutor crea, asigna, mueve y quita con historial, motivos, contadores y auditoría (D-103, D-108, D-114)', async () => {
    const e = await escenario(3);
    const [a, b, d] = e.estudiantes;
    const c = await crearConjunto(e, 'manual', 2, 2);
    const [g1, g2] = idsDeGrupos(c);
    expect(c.sinGrupo).toHaveLength(3);
    expect(c.inscripcionAbierta).toBe(false);

    let v = await grupos.asignar(e.tutor, g1!, { matriculaId: a!.matriculaId });
    v = await grupos.asignar(e.tutor, g1!, { matriculaId: b!.matriculaId, motivo: ' Pidió trabajar con su compañero ' });
    expect(v.grupos[0]).toMatchObject({ totalIntegrantes: 2, plazasLibres: 0 });
    expect(v.sinGrupo.map((x) => x.matriculaId)).toEqual([d!.matriculaId]);
    await expect(codigo(grupos.asignar(e.tutor, g1!, { matriculaId: d!.matriculaId }))).resolves.toBe('grupo-lleno'); // D-113
    await expect(codigo(grupos.asignar(e.tutor, g2!, { matriculaId: a!.matriculaId }))).resolves.toBe('ya-en-grupo');

    const pertenenciaA = v.grupos[0]!.integrantes.find((i) => i.matriculaId === a!.matriculaId)!;
    expect(Object.keys(pertenenciaA).sort()).toEqual(['apellidos', 'correo', 'desde', 'matriculaId', 'motivo', 'nombres', 'origen', 'pertenenciaId']);
    await expect(codigo(grupos.mover(e.tutor, pertenenciaA.pertenenciaId, { grupoDestinoId: g2!, motivo: ' ' }))).resolves.toBe('motivo-obligatorio');
    await expect(codigo(grupos.mover(e.tutor, pertenenciaA.pertenenciaId, { grupoDestinoId: g1!, motivo: 'Mismo' }))).resolves.toBe('mismo-grupo');
    v = await grupos.mover(e.tutor, pertenenciaA.pertenenciaId, { grupoDestinoId: g2!, motivo: 'Equilibrar el trabajo' });
    expect(v.grupos.map((g) => g.totalIntegrantes)).toEqual([1, 1]);
    expect(v.historial).toHaveLength(1);
    expect(v.historial[0]).toMatchObject({ causaFin: 'movido', motivoFin: 'Equilibrar el trabajo', grupo: 'Grupo 1', matriculaId: a!.matriculaId });
    // El mover ya no puede repetirse sobre la pertenencia cerrada.
    await expect(codigo(grupos.mover(e.tutor, pertenenciaA.pertenenciaId, { grupoDestinoId: g1!, motivo: 'Otra vez' }))).resolves.toBe('pertenencia-cambiada');

    const nueva = v.grupos[1]!.integrantes[0]!;
    await expect(codigo(grupos.quitar(e.tutor, nueva.pertenenciaId, ''))).resolves.toBe('motivo-obligatorio');
    v = await grupos.quitar(e.tutor, nueva.pertenenciaId, 'Cambio de sección');
    expect(v.sinGrupo.map((x) => x.matriculaId).sort()).toEqual([a!.matriculaId, d!.matriculaId].sort());
    expect(v.historial.map((h) => h.causaFin).sort()).toEqual(['movido', 'quitado']);
    await contadoresCuadran(c.id);

    // Auditoría de ESTE conjunto (por id de pertenencia): actor, acción y motivo exactos.
    const ids = (await prisma.pertenenciaGrupo.findMany({ where: { conjuntoId: c.id }, select: { id: true } })).map((x) => x.id);
    const filas = await prisma.auditoria.findMany({ where: { recurso: 'pertenencia_grupo', recursoId: { in: ids } }, select: { accion: true, actorId: true, motivo: true } });
    expect(filas.every((f) => f.actorId === e.tutor.id)).toBe(true);
    const por = (accion: string) => filas.filter((f) => f.accion === accion).map((f) => f.motivo).sort();
    expect(por('pertenencia_grupo.creada')).toEqual([null, 'Pidió trabajar con su compañero'].sort());
    expect(por('pertenencia_grupo.movida')).toEqual(['Equilibrar el trabajo']);
    expect(por('pertenencia_grupo.quitada')).toEqual(['Cambio de sección']);
    expect(filas).toHaveLength(4);
  });

  it('D-113: no se baja la capacidad máxima por debajo de los integrantes; la mínima solo marca el grupo (D-106)', async () => {
    const e = await escenario(2);
    const c = await crearConjunto(e, 'manual', 1, 3);
    const g = c.grupos[0]!.id;
    await grupos.asignar(e.tutor, g, { matriculaId: e.estudiantes[0]!.matriculaId });
    await grupos.asignar(e.tutor, g, { matriculaId: e.estudiantes[1]!.matriculaId });
    await expect(codigo(grupos.editarGrupo(e.tutor, g, { nombre: 'Grupo 1', capacidadMaxima: 1 }))).resolves.toBe('capacidad-menor-que-integrantes');
    await expect(codigo(grupos.editarGrupo(e.tutor, g, { nombre: 'Grupo 1', capacidadMaxima: 3, capacidadMinima: 4 }))).resolves.toBe('capacidad-invalida');
    const v = await grupos.editarGrupo(e.tutor, g, { nombre: 'Equipo A', capacidadMaxima: 3, capacidadMinima: 3 });
    expect(v.grupos[0]).toMatchObject({ nombre: 'Equipo A', porDebajoDelMinimo: true, capacidadMinima: 3 });
    expect((await grupos.editarGrupo(e.tutor, g, { nombre: 'Equipo A', capacidadMaxima: 2, capacidadMinima: 2 })).grupos[0]!.porDebajoDelMinimo).toBe(false);
  });

  it('D-109, D-115: un grupo o conjunto con historial no se borra; uno que nunca tuvo integrantes, sí', async () => {
    const e = await escenario(1);
    const c = await crearConjunto(e, 'manual', 2, 3);
    const [g1, g2] = idsDeGrupos(c);
    const v = await grupos.asignar(e.tutor, g1!, { matriculaId: e.estudiantes[0]!.matriculaId });
    await expect(codigo(grupos.borrarGrupo(e.tutor, g1!))).resolves.toBe('grupo-con-historial');
    await expect(codigo(grupos.borrarConjunto(e.tutor, c.id))).resolves.toBe('conjunto-con-historial');
    await grupos.quitar(e.tutor, v.grupos[0]!.integrantes[0]!.pertenenciaId, 'Prueba de borrado');
    await expect(codigo(grupos.borrarGrupo(e.tutor, g1!))).resolves.toBe('grupo-con-historial'); // quitado, pero el historial queda
    await expect(codigo(grupos.borrarConjunto(e.tutor, c.id))).resolves.toBe('conjunto-con-historial');
    expect((await grupos.borrarGrupo(e.tutor, g2!)).grupos.map((g) => g.id)).toEqual([g1]);
    await expect(codigo(grupos.borrarGrupo(e.tutor, g1!))).resolves.toBe('grupo-con-historial'); // ya no es el último, pero tiene historial
    const vacio = await crearConjunto(e, 'manual', 1, 2);
    await expect(codigo(grupos.borrarGrupo(e.tutor, vacio.grupos[0]!.id))).resolves.toBe('ultimo-grupo');
    const restante = await grupos.borrarConjunto(e.tutor, vacio.id);
    expect(restante.conjuntos.map((x) => x.id)).toEqual([c.id]);
    expect(await prisma.conjuntoGrupos.count({ where: { id: vacio.id } })).toBe(0);
  });

  it('D-121: una asignatura con conjuntos no se quita, y la base también lo impide', async () => {
    const e = await escenario();
    // Con el curso En curso no se quitan asignaturas (D-080): se vuelve a Programada para llegar a la regla de los grupos.
    await prisma.convocatoria.update({ where: { id: e.convocatoriaId }, data: { estado: 'programada' } });
    await crearConjunto(e, 'manual', 1, 2);
    await expect(codigo(cursos.quitarAsignatura(admin, e.asignaturaId))).resolves.toBe('asignatura-con-grupos');
    await expect(prisma.asignatura.delete({ where: { id: e.asignaturaId } })).rejects.toMatchObject({ code: 'P2003' });
  });

  // ------------------------------------------------------------------------------- inscripción

  it('inscripción: abrir y cerrar, fecha límite (D-117), uno por conjunto, sin salir ni cambiarse (D-104, D-105)', async () => {
    const e = await escenario(2);
    const [a, b] = e.estudiantes;
    const c = await crearConjunto(e, 'inscripcion', 2, 1);
    const [g1, g2] = idsDeGrupos(c);
    const ea = { id: a!.estudianteId, direccionIp: '::1' };
    const eb = { id: b!.estudianteId, direccionIp: '::1' };

    await expect(codigo(grupos.unirse(ea, g1!))).resolves.toBe('inscripcion-cerrada');
    await expect(codigo(grupos.abrirInscripcion(e.tutor, c.id, { fechaLimiteInscripcion: '2020-01-01' }))).resolves.toBe('fecha-limite-pasada');
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Guayaquil' });
    await grupos.abrirInscripcion(e.tutor, c.id, { fechaLimiteInscripcion: hoy });
    await expect(codigo(grupos.abrirInscripcion(e.tutor, c.id, {}))).resolves.toBe('inscripcion-ya-abierta');

    let mis = await grupos.misGrupos(ea.id);
    const antes = mis.cursos[0]!.asignaturas[0]!.conjuntos[0]!;
    expect(antes).toMatchObject({ puedeUnirse: true, miGrupo: null, inscripcionVencida: false });
    expect(antes.gruposDisponibles.map((g) => [g.nombre, g.plazasLibres])).toEqual([['Grupo 1', 1], ['Grupo 2', 1]]);
    expect(Object.keys(antes.gruposDisponibles[0]!).sort()).toEqual(['id', 'nombre', 'plazasLibres']); // D-118

    mis = await grupos.unirse(ea, g1!);
    const propio = mis.cursos[0]!.asignaturas[0]!.conjuntos[0]!;
    expect(propio).toMatchObject({ puedeUnirse: false, gruposDisponibles: [] });
    expect(propio.miGrupo).toMatchObject({ id: g1, nombre: 'Grupo 1', companeros: [] });
    await expect(codigo(grupos.unirse(ea, g2!))).resolves.toBe('ya-en-grupo'); // sin cambiarse
    await expect(codigo(grupos.unirse(eb, g1!))).resolves.toBe('grupo-lleno');
    // El estudiante B ve su oferta sin los integrantes del grupo lleno.
    const deB = (await grupos.misGrupos(eb.id)).cursos[0]!.asignaturas[0]!.conjuntos[0]!;
    expect(deB.gruposDisponibles.map((g) => g.nombre)).toEqual(['Grupo 2']);
    await grupos.unirse(eb, g2!);

    // Compañeros: nombres, apellidos y correo, nunca identificación ni teléfono (D-110).
    await grupos.cerrarInscripcion(e.tutor, c.id);
    await expect(codigo(grupos.cerrarInscripcion(e.tutor, c.id))).resolves.toBe('inscripcion-ya-cerrada');
    await grupos.editarGrupo(e.tutor, g1!, { nombre: 'Grupo 1', capacidadMaxima: 2 });
    const mover = (await grupos.deAsignaturaParaTutor(e.tutor.id, e.asignaturaId)).conjuntos[0]!.grupos[1]!.integrantes[0]!;
    await grupos.mover(e.tutor, mover.pertenenciaId, { grupoDestinoId: g1!, motivo: 'Trabajan juntos' });
    const juntos = (await grupos.misGrupos(ea.id)).cursos[0]!.asignaturas[0]!.conjuntos[0]!.miGrupo!;
    expect(juntos.companeros).toHaveLength(1);
    expect(Object.keys(juntos.companeros[0]!).sort()).toEqual(['apellidos', 'correo', 'nombres']);
    await contadoresCuadran(c.id);

    // Quien se une queda como actor de su propia incorporación.
    const porInscripcion = await prisma.pertenenciaGrupo.findMany({ where: { conjuntoId: c.id, origen: 'inscripcion' }, select: { id: true, estudianteId: true } });
    expect(porInscripcion).toHaveLength(2);
    for (const p of porInscripcion) {
      const f = await prisma.auditoria.findMany({ where: { recursoId: p.id, accion: 'pertenencia_grupo.creada' }, select: { actorId: true } });
      expect(f).toEqual([{ actorId: p.estudianteId }]);
    }

    // Conjunto manual: no admite inscripción.
    const m = await crearConjunto(e, 'manual', 1, 3);
    await expect(codigo(grupos.abrirInscripcion(e.tutor, m.id, {}))).resolves.toBe('conjunto-manual');
    await expect(codigo(grupos.unirse(ea, m.grupos[0]!.id))).resolves.toBe('conjunto-manual');
  });

  it('la fecha límite vencida (guardada en el pasado) cierra la inscripción para el estudiante', async () => {
    const e = await escenario(1);
    const c = await crearConjunto(e, 'inscripcion', 1, 3);
    await grupos.abrirInscripcion(e.tutor, c.id, {});
    await prisma.conjuntoGrupos.update({ where: { id: c.id }, data: { fechaLimiteInscripcion: new Date('2020-01-01T00:00:00Z') } });
    const est = { id: e.estudiantes[0]!.estudianteId, direccionIp: '::1' };
    await expect(codigo(grupos.unirse(est, c.grupos[0]!.id))).resolves.toBe('inscripcion-vencida');
    expect((await grupos.misGrupos(est.id)).cursos[0]!.asignaturas[0]!.conjuntos[0]).toMatchObject({ inscripcionVencida: true, puedeUnirse: false, gruposDisponibles: [] });
  });

  // ------------------------------------------------------------------------------- archivar (D-127)

  it('D-127 y D-124: un grupo se archiva solo sin integrantes vigentes, conserva su historial, no admite a nadie, mantiene su nombre y se restaura', async () => {
    const e = await escenario(2);
    const c = await crearConjunto(e, 'manual', 3, 5);
    const [g0, g1, g2] = idsDeGrupos(c) as [string, string, string];
    const [a, b] = e.estudiantes as [(typeof e.estudiantes)[0], (typeof e.estudiantes)[0]];
    const colocado = await grupos.asignar(e.tutor, g0, { matriculaId: a.matriculaId });
    await expect(codigo(grupos.archivarGrupo(e.tutor, g0))).resolves.toBe('grupo-con-integrantes');
    await grupos.quitar(e.tutor, colocado.grupos[0]!.integrantes[0]!.pertenenciaId, 'Cambio de plan');
    const archivado = await grupos.archivarGrupo(e.tutor, g0);
    expect(archivado.grupos[0]).toMatchObject({ id: g0, archivado: true });
    expect(archivado.grupos[0]!.archivadoEn).not.toBeNull();
    expect(archivado.historial).toHaveLength(1); // conserva su historial
    expect(await prisma.grupo.findUniqueOrThrow({ where: { id: g0 } })).toMatchObject({ archivadoPorId: e.tutor.id });
    await expect(codigo(grupos.archivarGrupo(e.tutor, g0))).resolves.toBe('grupo-ya-archivado');
    // No admite integrantes: ni asignar, ni mover hacia él.
    await expect(codigo(grupos.asignar(e.tutor, g0, { matriculaId: b.matriculaId }))).resolves.toBe('grupo-archivado');
    const enG1 = await grupos.asignar(e.tutor, g1, { matriculaId: b.matriculaId });
    const pb = enG1.grupos[1]!.integrantes[0]!.pertenenciaId;
    await expect(codigo(grupos.mover(e.tutor, pb, { grupoDestinoId: g0, motivo: 'Prueba' }))).resolves.toBe('grupo-archivado');
    // D-120: el nombre sigue ocupado; D-124: el último grupo sin archivar no se archiva ni se borra.
    await expect(codigo(grupos.agregarGrupo(e.tutor, c.id, { nombre: archivado.grupos[0]!.nombre.toUpperCase(), capacidadMaxima: 2 }))).resolves.toBe('nombre-duplicado');
    await grupos.quitar(e.tutor, pb, 'Libera el grupo');
    await grupos.archivarGrupo(e.tutor, g1);
    await expect(codigo(grupos.archivarGrupo(e.tutor, g2))).resolves.toBe('ultimo-grupo-activo');
    await expect(codigo(grupos.borrarGrupo(e.tutor, g2))).resolves.toBe('ultimo-grupo');
    // El reparto solo usa grupos sin archivar.
    const reparto = await grupos.repartirFaltantes(e.tutor, c.id);
    expect(reparto.asignados.map((x) => x.grupoId)).toEqual([g2, g2]);
    await contadoresCuadran(c.id);
    // Restaurar.
    const restaurado = await grupos.restaurarGrupo(e.tutor, g0);
    expect(restaurado.grupos[0]).toMatchObject({ archivado: false, archivadoEn: null });
    await expect(codigo(grupos.restaurarGrupo(e.tutor, g0))).resolves.toBe('grupo-no-archivado');
    expect(await prisma.auditoria.count({ where: { accion: { in: ['grupo.archivado', 'grupo.restaurado'] }, recursoId: g0 } })).toBe(2);
  });

  it('D-127: un conjunto se archiva sin integrantes, el estudiante no lo ve ni se une, y al restaurarlo vuelve a funcionar', async () => {
    const e = await escenario(1);
    const c = await crearConjunto(e, 'inscripcion', 1, 3, 'Ensayo archivable');
    await grupos.abrirInscripcion(e.tutor, c.id, {});
    const est = { id: e.estudiantes[0]!.estudianteId, direccionIp: '::1' };
    const dentro = await grupos.unirse(est, c.grupos[0]!.id);
    expect(dentro.cursos[0]!.asignaturas[0]!.conjuntos[0]!.miGrupo).not.toBeNull();
    await expect(codigo(grupos.archivarConjunto(e.tutor, c.id))).resolves.toBe('conjunto-con-integrantes');
    const lleno = await grupos.deAsignaturaParaTutor(e.tutor.id, e.asignaturaId);
    await grupos.quitar(e.tutor, lleno.conjuntos[0]!.grupos[0]!.integrantes[0]!.pertenenciaId, 'Cambio de plan');

    const archivado = await grupos.archivarConjunto(e.tutor, c.id);
    expect(archivado).toMatchObject({ id: c.id, archivado: true });
    expect(archivado.historial).toHaveLength(1);
    await expect(codigo(grupos.archivarConjunto(e.tutor, c.id))).resolves.toBe('conjunto-ya-archivado');
    // Al estudiante nunca se le muestra; al tutor y al administrador, sí (con la marca).
    expect(JSON.stringify(await grupos.misGrupos(est.id))).not.toContain(c.id);
    await expect(codigo(grupos.unirse(est, c.grupos[0]!.id))).resolves.toBe('no-encontrado');
    expect((await grupos.deAsignaturaParaTutor(e.tutor.id, e.asignaturaId)).conjuntos[0]).toMatchObject({ id: c.id, archivado: true });
    expect((await grupos.deCurso(e.cursoId)).asignaturas[0]!.conjuntos[0]).toMatchObject({ id: c.id, archivado: true });
    // Sin integrantes nuevos: asignar, repartir; y el grupo no se toca aparte.
    await expect(codigo(grupos.asignar(e.tutor, c.grupos[0]!.id, { matriculaId: e.estudiantes[0]!.matriculaId }))).resolves.toBe('conjunto-archivado');
    await expect(codigo(grupos.repartirFaltantes(e.tutor, c.id))).resolves.toBe('conjunto-archivado');
    await expect(codigo(grupos.restaurarGrupo(e.tutor, c.grupos[0]!.id))).resolves.toBe('conjunto-archivado');
    expect(await abiertas(c.id)).toBe(0);
    // D-120: el nombre sigue ocupado.
    await expect(codigo(grupos.crearConjunto(e.tutor, e.asignaturaId, { nombre: 'ENSAYO ARCHIVABLE', modo: 'manual', cantidadGrupos: 1, capacidadMaxima: 1 }))).resolves.toBe('nombre-duplicado');
    // Restaurar.
    expect(await grupos.restaurarConjunto(e.tutor, c.id)).toMatchObject({ archivado: false, archivadoEn: null });
    await expect(codigo(grupos.restaurarConjunto(e.tutor, c.id))).resolves.toBe('conjunto-no-archivado');
    expect((await grupos.unirse(est, c.grupos[0]!.id)).cursos[0]!.asignaturas[0]!.conjuntos[0]!.miGrupo).not.toBeNull();
    expect(await prisma.auditoria.count({ where: { accion: { in: ['conjunto_grupos.archivado', 'conjunto_grupos.restaurado'] }, recursoId: c.id } })).toBe(2);
  });

  it('D-127: archivar es del tutor con alcance y con el curso en gestión (404 y 409 de solo lectura)', async () => {
    const e = await escenario(0);
    const c = await crearConjunto(e, 'manual', 2, 3);
    const ajeno = { id: await usuario(['tutor'], 'Ajeno'), direccionIp: '::1' };
    await expect(codigo(grupos.archivarGrupo(ajeno, c.grupos[0]!.id))).resolves.toBe('no-encontrado');
    await expect(codigo(grupos.archivarConjunto(ajeno, c.id))).resolves.toBe('no-encontrado');
    await expect(codigo(grupos.restaurarConjunto(ajeno, c.id))).resolves.toBe('no-encontrado');
    await convocatorias.cambiarEstado(admin, e.convocatoriaId, 'cerrar', 'Fin del curso');
    await expect(codigo(grupos.archivarGrupo(e.tutor, c.grupos[0]!.id))).resolves.toBe('grupos-solo-lectura');
    await expect(codigo(grupos.archivarConjunto(e.tutor, c.id))).resolves.toBe('grupos-solo-lectura');
  });

  // ------------------------------------------------------------------------------- D-126

  it('D-126: con el curso Finalizado el estudiante sigue viendo su curso, tutores y grupo en solo consulta; sin «Unirme»; el retirado no ve nada', async () => {
    const e = await escenario(2);
    const c = await crearConjunto(e, 'inscripcion', 2, 3);
    await grupos.abrirInscripcion(e.tutor, c.id, {});
    const est = { id: e.estudiantes[0]!.estudianteId, direccionIp: '::1' };
    const retirado = { id: e.estudiantes[1]!.estudianteId, direccionIp: '::1' };
    await grupos.unirse(est, c.grupos[0]!.id);
    await matriculas.retirar(admin, e.estudiantes[1]!.matriculaId, 'Prueba D-126');
    expect((await cursos.misCursos(est.id))[0]).toMatchObject({ soloLectura: false });

    await convocatorias.cambiarEstado(admin, e.convocatoriaId, 'cerrar', 'Fin del curso');
    expect((await prisma.matricula.findUniqueOrThrow({ where: { id: e.estudiantes[0]!.matriculaId } })).estado).toBe('finalizada');
    const [curso] = await cursos.misCursos(est.id);
    expect(curso).toMatchObject({ id: e.cursoId, estado: 'finalizado', soloLectura: true });
    expect(curso!.tutoresCurso).toHaveLength(1); // asignación activa (D-088)
    expect(curso!.asignaturasDirectas.map((a) => a.id)).toContain(e.asignaturaId);
    const mis = (await grupos.misGrupos(est.id)).cursos[0]!;
    expect(mis).toMatchObject({ id: e.cursoId, soloLectura: true });
    const vista = mis.asignaturas[0]!.conjuntos[0]!;
    expect(vista).toMatchObject({ puedeUnirse: false, gruposDisponibles: [] });
    expect(vista.miGrupo?.id).toBe(c.grupos[0]!.id);
    await expect(codigo(grupos.unirse(est, c.grupos[1]!.id))).resolves.toBe('no-encontrado'); // unirse exige Vigente
    // La matrícula Retirada sigue sin ver nada.
    // (los estudiantes de prueba son fijos y pueden tener matrículas de otras pruebas: se comprueba este curso)
    expect((await cursos.misCursos(retirado.id)).map((x) => x.id)).not.toContain(e.cursoId);
    expect(JSON.stringify(await grupos.misGrupos(retirado.id))).not.toContain(c.id);
  });

  it('D-112: con el curso Suspendido o Finalizado los grupos solo se consultan; Cancelado no da acceso', async () => {
    const e = await escenario(1);
    const c = await crearConjunto(e, 'inscripcion', 1, 3);
    await grupos.abrirInscripcion(e.tutor, c.id, {});
    const est = { id: e.estudiantes[0]!.estudianteId, direccionIp: '::1' };
    await convocatorias.cambiarEstado(admin, e.convocatoriaId, 'suspender', 'Presupuesto');
    await expect(codigo(grupos.unirse(est, c.grupos[0]!.id))).resolves.toBe('grupos-solo-lectura');
    await expect(codigo(grupos.cerrarInscripcion(e.tutor, c.id))).resolves.toBe('grupos-solo-lectura');
    await expect(codigo(grupos.asignar(e.tutor, c.grupos[0]!.id, { matriculaId: e.estudiantes[0]!.matriculaId }))).resolves.toBe('grupos-solo-lectura');
    await expect(codigo(grupos.crearConjunto(e.tutor, e.asignaturaId, { nombre: 'Nuevo', modo: 'manual', cantidadGrupos: 1, capacidadMaxima: 1 }))).resolves.toBe('grupos-solo-lectura');
    const lectura = await grupos.deAsignaturaParaTutor(e.tutor.id, e.asignaturaId);
    expect(lectura.soloLectura).toBe(true);
    expect((await grupos.indiceDeTutor(e.tutor.id)).cursos[0]!.soloLectura).toBe(true);
    expect((await grupos.misGrupos(est.id)).cursos[0]).toMatchObject({ soloLectura: true });
    expect((await grupos.misGrupos(est.id)).cursos[0]!.asignaturas[0]!.conjuntos[0]!.puedeUnirse).toBe(false);

    await convocatorias.cambiarEstado(admin, e.convocatoriaId, 'cancelar', 'Error');
    await expect(codigo(grupos.deAsignaturaParaTutor(e.tutor.id, e.asignaturaId))).resolves.toBe('no-encontrado');
    await expect(codigo(grupos.cerrarInscripcion(e.tutor, c.id))).resolves.toBe('no-encontrado');
  });

  // ------------------------------------------------------------------------------- alcance

  it('alcance: un tutor de otra asignatura o con la asignación suspendida recibe 404; el coordinador ajeno, 404; el de su programa, ve el historial (D-103, D-122)', async () => {
    const e = await escenario(1);
    const otraAsignatura = await prisma.asignatura.create({ data: { cursoId: e.cursoId, nombre: 'Estadística' }, select: { id: true } });
    const puntual = await usuario(['tutor'], 'Puntual');
    await tutores.asignar(admin, e.cursoId, { tutorId: puntual, asignaturaId: otraAsignatura.id });
    const ajeno = { id: puntual, direccionIp: '::1' };
    const c = await crearConjunto(e, 'manual', 1, 3);
    // Tutor de Estadística no toca Redacción del mismo curso.
    await expect(codigo(grupos.deAsignaturaParaTutor(puntual, e.asignaturaId))).resolves.toBe('no-encontrado');
    await expect(codigo(grupos.crearConjunto(ajeno, e.asignaturaId, { nombre: 'Intruso', modo: 'manual', cantidadGrupos: 1, capacidadMaxima: 1 }))).resolves.toBe('no-encontrado');
    await expect(codigo(grupos.editarConjunto(ajeno, c.id, { nombre: 'Intruso' }))).resolves.toBe('no-encontrado');
    await expect(codigo(grupos.asignar(ajeno, c.grupos[0]!.id, { matriculaId: e.estudiantes[0]!.matriculaId }))).resolves.toBe('no-encontrado');
    await expect(codigo(grupos.repartirFaltantes(ajeno, c.id))).resolves.toBe('no-encontrado');
    const colocado = await grupos.asignar(e.tutor, c.grupos[0]!.id, { matriculaId: e.estudiantes[0]!.matriculaId });
    const pid = colocado.grupos[0]!.integrantes[0]!.pertenenciaId;
    await expect(codigo(grupos.mover(ajeno, pid, { grupoDestinoId: c.grupos[0]!.id, motivo: 'Intruso' }))).resolves.toBe('no-encontrado');
    await expect(codigo(grupos.quitar(ajeno, pid, 'Intruso'))).resolves.toBe('no-encontrado');
    await expect(codigo(grupos.editarGrupo(ajeno, c.grupos[0]!.id, { nombre: 'Intruso', capacidadMaxima: 2 }))).resolves.toBe('no-encontrado');
    await expect(codigo(grupos.borrarGrupo(ajeno, c.grupos[0]!.id))).resolves.toBe('no-encontrado');
    await expect(codigo(grupos.agregarGrupo(ajeno, c.id, { capacidadMaxima: 2 }))).resolves.toBe('no-encontrado');
    await expect(codigo(grupos.abrirInscripcion(ajeno, c.id, {}))).resolves.toBe('no-encontrado');
    await expect(codigo(grupos.cerrarInscripcion(ajeno, c.id))).resolves.toBe('no-encontrado');
    await expect(codigo(grupos.borrarConjunto(ajeno, c.id))).resolves.toBe('no-encontrado');
    expect(await abiertas(c.id)).toBe(1); // nada cambió
    // Un tutor del curso con la asignación suspendida pierde el acceso.
    const { asignacionId } = await tutores.asignar(admin, e.cursoId, { tutorId: await usuario(['tutor'], 'Suspendido') });
    const suspendido = (await prisma.asignacionTutor.findUniqueOrThrow({ where: { id: asignacionId } })).tutorId;
    await tutores.cambiar(admin, asignacionId, 'suspender', 'Licencia');
    await expect(codigo(grupos.deAsignaturaParaTutor(suspendido, e.asignaturaId))).resolves.toBe('no-encontrado');
    expect((await grupos.indiceDeTutor(suspendido)).cursos).toEqual([]);
    // Un tutor del curso ve su asignatura en el índice.
    expect((await grupos.indiceDeTutor(puntual)).cursos[0]!.asignaturas.map((a) => a.id)).toEqual([otraAsignatura.id]);
    expect((await grupos.indiceDeTutor(e.tutor.id)).cursos[0]!.asignaturas.map((a) => [a.id, a.totalConjuntos]).sort()).toEqual(
      [[e.asignaturaId, 1], [otraAsignatura.id, 0]].sort(),
    );
    // Administrador y coordinador consultan.
    const consulta = await grupos.deCurso(e.cursoId, [base.programaId!]);
    expect(consulta.asignaturas.map((a) => a.id)).toEqual([e.asignaturaId]);
    await expect(codigo(grupos.deCurso(e.cursoId, ['otro-programa']))).resolves.toBe('no-encontrado');
    await expect(grupos.deCurso(e.cursoId)).resolves.toBeDefined();
  });

  it('un estudiante de otro curso, o con matrícula retirada, no se une a un grupo ajeno (404)', async () => {
    const a = await escenario(1);
    const b = await escenario(1, 4); // otra persona
    const ca = await crearConjunto(a, 'inscripcion', 1, 3);
    await grupos.abrirInscripcion(a.tutor, ca.id, {});
    const deB = { id: b.estudiantes[0]!.estudianteId, direccionIp: '::1' };
    await expect(codigo(grupos.unirse(deB, ca.grupos[0]!.id))).resolves.toBe('no-encontrado');
    expect(JSON.stringify(await grupos.misGrupos(deB.id))).not.toContain(ca.id); // el conjunto de otro curso no aparece
    await matriculas.retirar(admin, a.estudiantes[0]!.matriculaId, 'Prueba');
    await expect(codigo(grupos.unirse({ id: a.estudiantes[0]!.estudianteId, direccionIp: '::1' }, ca.grupos[0]!.id))).resolves.toBe('no-encontrado');
    await expect(codigo(grupos.asignar(a.tutor, ca.grupos[0]!.id, { matriculaId: a.estudiantes[0]!.matriculaId }))).resolves.toBe('matricula-no-vigente');
    await expect(codigo(grupos.asignar(a.tutor, ca.grupos[0]!.id, { matriculaId: b.estudiantes[0]!.matriculaId }))).resolves.toBe('no-encontrado');
  });

  // ------------------------------------------------------------------------------- reparto (D-111, D-119)

  it('repartir deja a los que faltan equilibrados, respeta la capacidad y devuelve a los no ubicados', async () => {
    const e = await escenario(7);
    const c = await crearConjunto(e, 'manual', 3, 2); // 6 plazas para 7 personas
    const ya = e.estudiantes[0]!;
    await grupos.asignar(e.tutor, c.grupos[0]!.id, { matriculaId: ya.matriculaId });
    const r = await grupos.repartirFaltantes(e.tutor, c.id);
    expect(r.asignados).toHaveLength(5);
    expect(r.noUbicados).toHaveLength(1);
    expect(r.conjunto.grupos.map((g) => g.totalIntegrantes)).toEqual([2, 2, 2]);
    expect(r.conjunto.sinGrupo).toHaveLength(1);
    expect(r.conjunto.sinGrupo[0]!.matriculaId).toBe(r.noUbicados[0]!.matriculaId);
    expect(Object.keys(r.asignados[0]!).sort()).toEqual(['apellidos', 'correo', 'grupo', 'grupoId', 'matriculaId', 'nombres']);
    expect(await prisma.pertenenciaGrupo.count({ where: { conjuntoId: c.id, origen: 'reparto' } })).toBe(5);
    await contadoresCuadran(c.id);

    // Equilibrio con grupos sin tope práctico: 5 personas en 2 grupos de 10 → 3 y 2.
    const f = await escenario(5);
    const d = await crearConjunto(f, 'manual', 2, 10);
    expect((await grupos.repartirFaltantes(f.tutor, d.id)).conjunto.grupos.map((g) => g.totalIntegrantes).sort()).toEqual([2, 3]);
    // Repetirlo no cambia nada.
    const otra = await grupos.repartirFaltantes(f.tutor, d.id);
    expect(otra.asignados).toEqual([]);
    expect(await prisma.pertenenciaGrupo.count({ where: { conjuntoId: d.id } })).toBe(5);
    const accion = await prisma.auditoria.findFirst({ where: { recursoId: d.id, accion: 'conjunto_grupos.repartido' }, select: { valorNuevo: true }, orderBy: { creadoEn: 'asc' } });
    expect(accion?.valorNuevo).toMatchObject({ asignados: 5, noUbicados: [] });
    const porReparto = (await prisma.pertenenciaGrupo.findMany({ where: { conjuntoId: d.id, origen: 'reparto' }, select: { id: true } })).map((x) => x.id).sort();
    const auditadas = (accion!.valorNuevo as { pertenencias: { pertenenciaId: string }[] }).pertenencias.map((x) => x.pertenenciaId).sort();
    expect(auditadas).toEqual(porReparto);
    expect(porReparto).toHaveLength(5);
    expect((await prisma.auditoria.findFirstOrThrow({ where: { recursoId: d.id, accion: 'conjunto_grupos.repartido' }, select: { actorId: true } })).actorId).toBe(f.tutor.id);
  });

  // ------------------------------------------------------------------------------- retiro y cierre de convocatoria

  it('D-108: el retiro de la matrícula cierra sus pertenencias con fechas y causa; el contador cuadra; las demás siguen', async () => {
    const e = await escenario(2);
    const [a, b] = e.estudiantes;
    const c1 = await crearConjunto(e, 'manual', 1, 3);
    const c2 = await crearConjunto(e, 'manual', 1, 3);
    for (const c of [c1, c2]) {
      await grupos.asignar(e.tutor, c.grupos[0]!.id, { matriculaId: a!.matriculaId });
      await grupos.asignar(e.tutor, c.grupos[0]!.id, { matriculaId: b!.matriculaId });
    }
    await matriculas.retirar(admin, a!.matriculaId, 'Se retiró del curso');
    const cerradas = await prisma.pertenenciaGrupo.findMany({ where: { matriculaId: a!.matriculaId } });
    expect(cerradas).toHaveLength(2);
    for (const p of cerradas) {
      expect(p).toMatchObject({ causaFin: 'retiro_matricula', motivoFin: 'Se retiró del curso', finalizadoPorId: admin.id });
      expect(p.fechaFin).not.toBeNull();
    }
    expect(await prisma.pertenenciaGrupo.count({ where: { matriculaId: b!.matriculaId, fechaFin: null } })).toBe(2);
    await contadoresCuadran(c1.id);
    await contadoresCuadran(c2.id);
    const vista = (await grupos.deAsignaturaParaTutor(e.tutor.id, e.asignaturaId)).conjuntos[0]!;
    expect(vista.grupos[0]!.totalIntegrantes).toBe(1);
    expect(vista.historial).toHaveLength(1);
    expect(vista.sinGrupo).toEqual([]); // la retirada ya no cuenta
    expect(await prisma.auditoria.count({ where: { accion: 'pertenencia_grupo.cerrada', recursoId: { in: cerradas.map((p) => p.id) } } })).toBe(2);
  });

  it('D-108: la cancelación de la convocatoria cierra las pertenencias; el cierre (Finalizado) no las toca y se consultan', async () => {
    const e = await escenario(2);
    const c = await crearConjunto(e, 'manual', 1, 5);
    for (const m of e.estudiantes) await grupos.asignar(e.tutor, c.grupos[0]!.id, { matriculaId: m.matriculaId });
    await convocatorias.cambiarEstado(admin, e.convocatoriaId, 'cerrar', 'Fin del curso');
    expect((await prisma.convocatoria.findUniqueOrThrow({ where: { id: e.convocatoriaId } })).estado).toBe('cerrada');
    expect(await abiertas(c.id)).toBe(2);
    const lectura = await grupos.deAsignaturaParaTutor(e.tutor.id, e.asignaturaId);
    expect(lectura.soloLectura).toBe(true);
    expect(lectura.conjuntos[0]!.grupos[0]!.integrantes).toHaveLength(2);
    expect(lectura.curso.estado).toBe('finalizado');
    // Un curso Finalizado ya no admite escrituras.
    await expect(codigo(grupos.quitar(e.tutor, lectura.conjuntos[0]!.grupos[0]!.integrantes[0]!.pertenenciaId, 'Intento'))).resolves.toBe('grupos-solo-lectura');

    const f = await escenario(3);
    const d = await crearConjunto(f, 'manual', 2, 5);
    for (const [i, m] of f.estudiantes.entries()) await grupos.asignar(f.tutor, d.grupos[i % 2]!.id, { matriculaId: m.matriculaId });
    await prisma.convocatoria.update({ where: { id: f.convocatoriaId }, data: { estado: 'programada' } });
    await convocatorias.cambiarEstado(admin, f.convocatoriaId, 'cancelar', 'Error de captura');
    expect(await abiertas(d.id)).toBe(0);
    const cerradas = await prisma.pertenenciaGrupo.findMany({ where: { conjuntoId: d.id } });
    expect(cerradas.map((p) => [p.causaFin, p.motivoFin])).toEqual(Array(3).fill(['retiro_matricula', 'Convocatoria cancelada']));
    await contadoresCuadran(d.id);
  });

  // ------------------------------------------------------------------------------- concurrencia (sin 40P01)

  const sinInterbloqueos = (...lotes: PromiseSettledResult<unknown>[][]) => {
    for (const r of lotes.flat()) {
      if (r.status === 'rejected') {
        const texto = `${(r.reason as { code?: string }).code ?? ''} ${(r.reason as Error).message ?? ''}`;
        expect(texto).not.toMatch(/40P01|deadlock|interbloqueo/i);
      }
    }
  };

  it('concurrencia: varios estudiantes se unen a un grupo de capacidad 1 y solo uno entra', async () => {
    for (let i = 0; i < 3; i += 1) {
      const e = await escenario(6);
      const c = await crearConjunto(e, 'inscripcion', 1, 1);
      await grupos.abrirInscripcion(e.tutor, c.id, {});
      const r = await Promise.allSettled(e.estudiantes.map((m) => grupos.unirse({ id: m.estudianteId, direccionIp: '::1' }, c.grupos[0]!.id)));
      sinInterbloqueos(r);
      const cs = codigos(r);
      expect(cs.filter((x) => x === 'ok')).toHaveLength(1);
      expect(cs.filter((x) => x === 'grupo-lleno')).toHaveLength(5);
      expect(await abiertas(c.id)).toBe(1);
      await contadoresCuadran(c.id);
    }
  });

  it('concurrencia: el mismo estudiante en dos grupos del conjunto a la vez deja una sola pertenencia', async () => {
    for (let i = 0; i < 3; i += 1) {
      const e = await escenario(1);
      const c = await crearConjunto(e, 'inscripcion', 2, 3);
      await grupos.abrirInscripcion(e.tutor, c.id, {});
      const est = { id: e.estudiantes[0]!.estudianteId, direccionIp: '::1' };
      const r = await Promise.allSettled([grupos.unirse(est, c.grupos[0]!.id), grupos.unirse(est, c.grupos[1]!.id), grupos.asignar(e.tutor, c.grupos[1]!.id, { matriculaId: e.estudiantes[0]!.matriculaId })]);
      sinInterbloqueos(r);
      expect(codigos(r).filter((x) => x === 'ok')).toHaveLength(1);
      expect(codigos(r).filter((x) => x === 'ya-en-grupo')).toHaveLength(2);
      expect(await abiertas(c.id)).toBe(1);
      await contadoresCuadran(c.id);
    }
  });

  it('concurrencia: unirse y cerrar la inscripción a la vez dejan un estado coherente', async () => {
    for (let i = 0; i < 4; i += 1) {
      const e = await escenario(3);
      const c = await crearConjunto(e, 'inscripcion', 1, 5);
      await grupos.abrirInscripcion(e.tutor, c.id, {});
      const r = await Promise.allSettled([
        ...e.estudiantes.map((m) => grupos.unirse({ id: m.estudianteId, direccionIp: '::1' }, c.grupos[0]!.id)),
        grupos.cerrarInscripcion(e.tutor, c.id),
      ]);
      sinInterbloqueos(r);
      expect(codigos(r).filter((x) => x !== 'ok' && x !== 'inscripcion-cerrada')).toEqual([]);
      expect((await prisma.conjuntoGrupos.findUniqueOrThrow({ where: { id: c.id } })).inscripcionAbierta).toBe(false);
      // Los que entraron lo hicieron antes del cierre; los demás recibieron «inscripcion-cerrada».
      expect(await abiertas(c.id)).toBe(codigos(r).slice(0, 3).filter((x) => x === 'ok').length);
      await contadoresCuadran(c.id);
    }
  });

  it('concurrencia: unirse y retirar la matrícula a la vez no dejan una pertenencia vigente de una matrícula retirada', async () => {
    for (let i = 0; i < 5; i += 1) {
      const e = await escenario(2);
      const c = await crearConjunto(e, 'inscripcion', 2, 5);
      await grupos.abrirInscripcion(e.tutor, c.id, {});
      const [a, b] = e.estudiantes;
      const r = await Promise.allSettled([
        grupos.unirse({ id: a!.estudianteId, direccionIp: '::1' }, c.grupos[0]!.id),
        matriculas.retirar(admin, a!.matriculaId, 'Retiro simultáneo'),
        grupos.unirse({ id: b!.estudianteId, direccionIp: '::1' }, c.grupos[0]!.id),
        grupos.asignar(e.tutor, c.grupos[1]!.id, { matriculaId: a!.matriculaId }),
      ]);
      sinInterbloqueos(r);
      expect(codigos(r).filter((x) => x.startsWith('INESPERADO'))).toEqual([]);
      expect((await prisma.matricula.findUniqueOrThrow({ where: { id: a!.matriculaId } })).estado).toBe('retirada');
      expect(await prisma.pertenenciaGrupo.count({ where: { matriculaId: a!.matriculaId, fechaFin: null } })).toBe(0);
      expect(await prisma.pertenenciaGrupo.count({ where: { matriculaId: b!.matriculaId, fechaFin: null } })).toBe(1);
      await contadoresCuadran(c.id);
    }
  });

  it('concurrencia: unirse y cancelar la convocatoria a la vez no dejan pertenencias vigentes', async () => {
    for (let i = 0; i < 3; i += 1) {
      const e = await escenario(4);
      await prisma.convocatoria.update({ where: { id: e.convocatoriaId }, data: { estado: 'programada' } });
      const c = await crearConjunto(e, 'inscripcion', 2, 5);
      await grupos.abrirInscripcion(e.tutor, c.id, {});
      const r = await Promise.allSettled([
        ...e.estudiantes.map((m, k) => grupos.unirse({ id: m.estudianteId, direccionIp: '::1' }, c.grupos[k % 2]!.id)),
        convocatorias.cambiarEstado(admin, e.convocatoriaId, 'cancelar', 'Error'),
        matriculas.retirar(admin, e.estudiantes[0]!.matriculaId, 'Retiro individual'),
      ]);
      sinInterbloqueos(r);
      expect((await prisma.convocatoria.findUniqueOrThrow({ where: { id: e.convocatoriaId } })).estado).toBe('cancelada');
      expect(await abiertas(c.id)).toBe(0);
      expect(await prisma.matricula.count({ where: { convocatoriaId: e.convocatoriaId, estado: 'vigente' } })).toBe(0);
      await contadoresCuadran(c.id);
    }
  });

  it('concurrencia: repartir y unirse a la vez respetan capacidad y «uno por conjunto»', async () => {
    for (let i = 0; i < 3; i += 1) {
      const e = await escenario(8);
      const c = await crearConjunto(e, 'inscripcion', 2, 3); // 6 plazas para 8
      await grupos.abrirInscripcion(e.tutor, c.id, {});
      const r = await Promise.allSettled([
        grupos.repartirFaltantes(e.tutor, c.id),
        ...e.estudiantes.slice(0, 4).map((m, k) => grupos.unirse({ id: m.estudianteId, direccionIp: '::1' }, c.grupos[k % 2]!.id)),
      ]);
      sinInterbloqueos(r);
      expect(codigos(r).filter((x) => x.startsWith('INESPERADO'))).toEqual([]);
      expect(await abiertas(c.id)).toBe(6);
      const repetidas = await prisma.pertenenciaGrupo.groupBy({ by: ['matriculaId'], where: { conjuntoId: c.id, fechaFin: null }, _count: { _all: true } });
      expect(repetidas.every((g) => g._count._all === 1)).toBe(true);
      await contadoresCuadran(c.id);
    }
  });

  it('concurrencia: dos movimientos a la vez (a un grupo con una plaza, y de la misma pertenencia) no desbordan ni se pisan', async () => {
    for (let i = 0; i < 3; i += 1) {
      const e = await escenario(3);
      const c = await crearConjunto(e, 'manual', 3, 2);
      const [g1, g2, g3] = idsDeGrupos(c);
      const [a, b, d] = e.estudiantes;
      await grupos.asignar(e.tutor, g1!, { matriculaId: a!.matriculaId });
      await grupos.asignar(e.tutor, g2!, { matriculaId: b!.matriculaId });
      await grupos.asignar(e.tutor, g3!, { matriculaId: d!.matriculaId });
      const v = await grupos.asignar(e.tutor, g3!, { matriculaId: (await nuevoEstudiante(e.convocatoriaId, 3)).matriculaId });
      const pa = v.grupos[0]!.integrantes[0]!.pertenenciaId;
      const pb = v.grupos[1]!.integrantes[0]!.pertenenciaId;
      // g3 está lleno (2/2); a y b compiten por moverse a g1/g2 respectivamente, y a también hacia g2.
      const r = await Promise.allSettled([
        grupos.mover(e.tutor, pa, { grupoDestinoId: g2!, motivo: 'Uno' }),
        grupos.mover(e.tutor, pa, { grupoDestinoId: g3!, motivo: 'Dos' }),
        grupos.mover(e.tutor, pb, { grupoDestinoId: g1!, motivo: 'Tres' }),
        grupos.mover(e.tutor, pb, { grupoDestinoId: g3!, motivo: 'Cuatro' }),
      ]);
      sinInterbloqueos(r);
      expect(codigos(r).filter((x) => x.startsWith('INESPERADO'))).toEqual([]);
      expect(await abiertas(c.id)).toBe(4);
      expect(await prisma.pertenenciaGrupo.count({ where: { matriculaId: a!.matriculaId, fechaFin: null } })).toBe(1);
      expect(await prisma.pertenenciaGrupo.count({ where: { matriculaId: b!.matriculaId, fechaFin: null } })).toBe(1);
      await contadoresCuadran(c.id);
    }
  });
});

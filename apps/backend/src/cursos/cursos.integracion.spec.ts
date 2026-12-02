import { randomBytes } from 'node:crypto';
import { BadRequestException, ConflictException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import dotenv from 'dotenv';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { ConvocatoriasService } from '../convocatorias/convocatorias.service.js';
import { Prisma } from '../generated/prisma/client.js';
import type { MatriculasService } from '../matriculas/matriculas.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CursosService } from './cursos.service.js';
import { leerEstadoBloqueando } from './estructura.js';

/**
 * Cursos, módulos y asignaturas contra la base de datos local. Solo con PRUEBAS_BD=true:
 *   PRUEBAS_BD=true pnpm test -- cursos.integracion
 * Crea sus propios datos ficticios (facultad, programa y período propios) y los borra al terminar,
 * aunque una prueba falle. La auditoría es inalterable y permanece.
 */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

describeBd('Cursos — restricciones de PostgreSQL y servicios (base local)', () => {
  let prisma: PrismaService;
  let convocatorias: ConvocatoriasService;
  let cursos: CursosService;
  let actor: { id: string; direccionIp: string };
  let base: { facultadId?: string; programaId?: string; periodoId?: string } = {};
  const sufijo = randomBytes(4).toString('hex');
  let contador = 0;

  /** Fuera de Borrador la convocatoria exige las cuatro fechas (CHECK de la base). */
  const FECHAS = {
    aperturaPostulaciones: new Date('2026-09-14T00:00:00Z'),
    cierrePostulaciones: new Date('2026-10-16T00:00:00Z'),
    fechaInicio: new Date('2026-11-02T00:00:00Z'),
    fechaFin: new Date('2027-01-29T00:00:00Z'),
  };

  const nuevaConvocatoria = async () => {
    contador += 1;
    const vista = await convocatorias.crear(actor, {
      nombre: `Cursos ${sufijo} ${contador}`,
      descripcion: 'Descripción de integración',
      programaId: base.programaId!,
      periodoId: base.periodoId!,
      cupos: 5,
    });
    const curso = await prisma.curso.findUniqueOrThrow({ where: { convocatoriaId: vista.id } });
    return { convocatoriaId: vista.id, curso };
  };

  /** Cada paso va aparte: si uno falla, los demás se intentan igualmente. */
  async function paso(accion: () => Promise<unknown>): Promise<void> {
    try {
      await accion();
    } catch (error) {
      console.warn('Limpieza de cursos.integracion:', error instanceof Error ? error.message : error);
    }
  }

  beforeAll(async () => {
    dotenv.config({ path: '../../.env' });
    dotenv.config({ path: '.env', override: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    const config = { get: (k: string) => (k === 'TIME_ZONE' ? 'America/Guayaquil' : undefined) } as unknown as ConfigService;
    const auditoria = new AuditoriaService(prisma);
    cursos = new CursosService(prisma, auditoria);
    convocatorias = new ConvocatoriasService(prisma, auditoria, config, {} as unknown as MatriculasService);

    const admin = await prisma.usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } });
    actor = { id: admin.id, direccionIp: '::1' };
    const facultad = await prisma.facultad.create({ data: { codigo: `ZC${sufijo}`, nombre: 'Facultad de integración (cursos)' }, select: { id: true } });
    base.facultadId = facultad.id;
    const programa = await prisma.programa.create({
      data: { codigo: `ZC${sufijo}`, nombre: 'Programa de integración (cursos)', facultadId: facultad.id, modalidad: 'virtual' },
      select: { id: true },
    });
    base.programaId = programa.id;
    const periodo = await prisma.periodoAcademico.create({
      data: { codigo: `ZC${sufijo}`, nombre: 'Período de integración (cursos)', fechaInicio: new Date('2026-09-01T00:00:00Z'), fechaFin: new Date('2027-08-01T00:00:00Z') },
      select: { id: true },
    });
    base.periodoId = periodo.id;
    await prisma.programaPeriodo.create({ data: { programaId: programa.id, periodoId: periodo.id } });
  });

  afterAll(async () => {
    if (!prisma) return;
    try {
      // Todo lo que cuelga del programa de esta prueba, de las hojas hacia la raíz.
      const convocatoriasIds = base.programaId
        ? (await prisma.convocatoria.findMany({ where: { programaId: base.programaId }, select: { id: true } })).map((c) => c.id)
        : [];
      const cursosIds = (await prisma.curso.findMany({ where: { convocatoriaId: { in: convocatoriasIds } }, select: { id: true } })).map((c) => c.id);
      await paso(() => prisma.asignatura.deleteMany({ where: { cursoId: { in: cursosIds } } }));
      await paso(() => prisma.moduloCurso.deleteMany({ where: { cursoId: { in: cursosIds } } }));
      // Los cursos duplicados apuntan a su origen (FK RESTRICT): primero las copias.
      await paso(() => prisma.curso.deleteMany({ where: { id: { in: cursosIds }, origenId: { not: null } } }));
      await paso(() => prisma.curso.deleteMany({ where: { id: { in: cursosIds } } }));
      await paso(() => prisma.convocatoria.updateMany({ where: { id: { in: convocatoriasIds } }, data: { origenId: null } }));
      await paso(() => prisma.convocatoria.deleteMany({ where: { id: { in: convocatoriasIds } } }));
      if (base.programaId) await paso(() => prisma.programaPeriodo.deleteMany({ where: { programaId: base.programaId } }));
      if (base.periodoId) await paso(() => prisma.periodoAcademico.deleteMany({ where: { id: base.periodoId } }));
      if (base.programaId) await paso(() => prisma.programa.deleteMany({ where: { id: base.programaId } }));
      if (base.facultadId) await paso(() => prisma.facultad.deleteMany({ where: { id: base.facultadId } }));
    } finally {
      await prisma.$disconnect();
    }
  });

  it('crear una convocatoria crea su curso, con su nombre y descripción (D-076, D-078)', async () => {
    const { convocatoriaId, curso } = await nuevaConvocatoria();
    expect(curso).toMatchObject({ convocatoriaId, nombre: `Cursos ${sufijo} ${contador}`, descripcion: 'Descripción de integración', origenId: null });
    expect(await prisma.curso.count({ where: { convocatoriaId } })).toBe(1);
  });

  it('PostgreSQL rechaza un segundo curso para la misma convocatoria', async () => {
    const { convocatoriaId } = await nuevaConvocatoria();
    await expect(prisma.curso.create({ data: { convocatoriaId, nombre: 'Otro curso' } })).rejects.toMatchObject({ code: 'P2002' });
    expect(await prisma.curso.count({ where: { convocatoriaId } })).toBe(1);
  });

  it('tras la migración cada convocatoria tiene exactamente un curso', async () => {
    const [migracion] = await prisma.$queryRaw<{ terminada: Date }[]>(
      Prisma.sql`SELECT finished_at AS terminada FROM _prisma_migrations WHERE migration_name LIKE '%cursos_modulos_asignaturas' AND finished_at IS NOT NULL`,
    );
    expect(migracion).toBeDefined();
    // Las convocatorias anteriores a la migración (las de otras pruebas se crean después y sin curso).
    const sinCurso = await prisma.convocatoria.count({ where: { creadoEn: { lt: migracion!.terminada }, curso: null } });
    expect(sinCurso).toBe(0);
    const repetidos = await prisma.$queryRaw<{ convocatoria_id: string }[]>(
      Prisma.sql`SELECT convocatoria_id FROM cursos GROUP BY convocatoria_id HAVING count(*) <> 1`,
    );
    expect(repetidos).toEqual([]);
  });

  it('una asignatura con el módulo de otro curso falla por la clave foránea compuesta (§19.6)', async () => {
    const a = await nuevaConvocatoria();
    const b = await nuevaConvocatoria();
    const moduloDeB = await prisma.moduloCurso.create({ data: { cursoId: b.curso.id, nombre: 'Módulo de B' }, select: { id: true } });
    await expect(prisma.asignatura.create({ data: { cursoId: a.curso.id, moduloId: moduloDeB.id, nombre: 'Intrusa' } })).rejects.toMatchObject({ code: 'P2003' });
    // También al mover una existente.
    const propia = await prisma.asignatura.create({ data: { cursoId: a.curso.id, nombre: 'Propia' }, select: { id: true } });
    await expect(prisma.asignatura.update({ where: { id: propia.id }, data: { moduloId: moduloDeB.id } })).rejects.toMatchObject({ code: 'P2003' });
    // Sin módulo (asignatura directa del curso) sí es válido.
    expect((await prisma.asignatura.findUniqueOrThrow({ where: { id: propia.id } })).moduloId).toBeNull();
    // Y el servicio lo rechaza antes con un 400 legible.
    await expect(cursos.editarAsignatura(actor, propia.id, { nombre: 'Propia', moduloId: moduloDeB.id })).rejects.toMatchObject({ response: { error: 'modulo-invalido' } });
  });

  it('un módulo con asignaturas no se borra: ni en la base (RESTRICT) ni con el servicio (409)', async () => {
    const { curso } = await nuevaConvocatoria();
    const modulo = await prisma.moduloCurso.create({ data: { cursoId: curso.id, nombre: 'Fundamentos' }, select: { id: true } });
    await prisma.asignatura.create({ data: { cursoId: curso.id, moduloId: modulo.id, nombre: 'Redacción' } });
    await expect(prisma.moduloCurso.delete({ where: { id: modulo.id } })).rejects.toMatchObject({ code: 'P2003' });
    await expect(cursos.quitarModulo(actor, modulo.id)).rejects.toBeInstanceOf(ConflictException);
    expect(await prisma.moduloCurso.count({ where: { id: modulo.id } })).toBe(1);
    expect(await prisma.asignatura.count({ where: { moduloId: modulo.id } })).toBe(1);
  });

  it('los nombres son únicos por curso, también entre asignaturas de módulos distintos (D-081)', async () => {
    const { curso } = await nuevaConvocatoria();
    const otro = await nuevaConvocatoria();
    const m1 = await prisma.moduloCurso.create({ data: { cursoId: curso.id, nombre: 'M1' }, select: { id: true } });
    const m2 = await prisma.moduloCurso.create({ data: { cursoId: curso.id, nombre: 'M2' }, select: { id: true } });
    await expect(prisma.moduloCurso.create({ data: { cursoId: curso.id, nombre: 'M1' } })).rejects.toMatchObject({ code: 'P2002' });
    await prisma.asignatura.create({ data: { cursoId: curso.id, moduloId: m1.id, nombre: 'Estadística' } });
    await expect(prisma.asignatura.create({ data: { cursoId: curso.id, moduloId: m2.id, nombre: 'Estadística' } })).rejects.toMatchObject({ code: 'P2002' });
    // En otro curso el mismo nombre es válido.
    await expect(prisma.asignatura.create({ data: { cursoId: otro.curso.id, nombre: 'Estadística' } })).resolves.toBeDefined();
    // El nombre en blanco lo rechaza el CHECK.
    await expect(prisma.moduloCurso.create({ data: { cursoId: curso.id, nombre: '   ' } })).rejects.toThrow(/modulos_curso_nombre_no_vacio/);
  });

  it('el servicio crea, mueve, edita y quita con auditoría; En curso no deja quitar ni mover', async () => {
    const { curso, convocatoriaId } = await nuevaConvocatoria();
    const { moduloId } = await cursos.crearModulo(actor, curso.id, { nombre: 'Fundamentos' });
    const { asignaturaId } = await cursos.crearAsignatura(actor, curso.id, { nombre: 'Redacción', moduloId });
    const vista = await cursos.buscar(curso.id);
    expect(vista.modulos).toHaveLength(1);
    expect(vista.modulos[0]!.asignaturas.map((a) => a.nombre)).toEqual(['Redacción']);
    expect(vista.estado).toBe('en_preparacion');
    expect(vista.edicion).toBe('libre');

    await prisma.convocatoria.update({ where: { id: convocatoriaId }, data: { estado: 'en_curso', ...FECHAS } });
    expect((await cursos.buscar(curso.id)).estado).toBe('en_curso');
    await expect(cursos.editarAsignatura(actor, asignaturaId, { nombre: 'Redacción Académica', moduloId })).resolves.toBeDefined();
    await expect(cursos.editarAsignatura(actor, asignaturaId, { nombre: 'Redacción Académica', moduloId: null })).rejects.toMatchObject({ response: { error: 'estructura-bloqueada' } });
    await expect(cursos.quitarAsignatura(actor, asignaturaId)).rejects.toMatchObject({ response: { error: 'estructura-bloqueada' } });

    await prisma.convocatoria.update({ where: { id: convocatoriaId }, data: { estado: 'borrador' } });
    await cursos.editarAsignatura(actor, asignaturaId, { nombre: 'Redacción Académica', moduloId: null });
    await cursos.quitarAsignatura(actor, asignaturaId);
    await cursos.quitarModulo(actor, moduloId);
    expect(await prisma.asignatura.count({ where: { cursoId: curso.id } })).toBe(0);
    expect(await prisma.moduloCurso.count({ where: { cursoId: curso.id } })).toBe(0);

    const acciones = (await prisma.auditoria.findMany({ where: { recursoId: { in: [curso.id, moduloId, asignaturaId] } }, select: { accion: true }, orderBy: { creadoEn: 'asc' } })).map((a) => a.accion);
    expect(acciones).toEqual(expect.arrayContaining(['modulo.creado', 'asignatura.creada', 'asignatura.editada', 'asignatura.quitada', 'modulo.quitado']));
  });

  it('duplicar copia el árbol con ids nuevos, el mismo orden y origenId; sin matrículas (D-079)', async () => {
    const { curso, convocatoriaId } = await nuevaConvocatoria();
    const m1 = await prisma.moduloCurso.create({ data: { cursoId: curso.id, nombre: 'Fundamentos', orden: 1 }, select: { id: true } });
    const m2 = await prisma.moduloCurso.create({ data: { cursoId: curso.id, nombre: 'Avanzado', orden: 2 }, select: { id: true } });
    await prisma.asignatura.createMany({
      data: [
        { cursoId: curso.id, moduloId: m1.id, nombre: 'Redacción Académica', orden: 1 },
        { cursoId: curso.id, moduloId: m1.id, nombre: 'Metodología de la Investigación', orden: 2 },
        { cursoId: curso.id, moduloId: m2.id, nombre: 'Seminario', orden: 1 },
        { cursoId: curso.id, moduloId: null, nombre: 'Estadística Básica', orden: 1 },
      ],
    });

    const copia = await convocatorias.duplicar(actor, convocatoriaId);
    expect(copia.estado).toBe('borrador');
    const cursoCopia = await prisma.curso.findUniqueOrThrow({
      where: { convocatoriaId: copia.id },
      include: { modulos: { orderBy: { orden: 'asc' } }, asignaturas: { orderBy: [{ orden: 'asc' }, { nombre: 'asc' }] } },
    });
    expect(cursoCopia.id).not.toBe(curso.id);
    expect(cursoCopia.origenId).toBe(curso.id);
    expect(cursoCopia.nombre).toBe(`Cursos ${sufijo} ${contador} (copia)`);

    expect(cursoCopia.modulos.map((m) => [m.nombre, m.orden])).toEqual([['Fundamentos', 1], ['Avanzado', 2]]);
    expect([m1.id, m2.id]).not.toContain(cursoCopia.modulos[0]!.id);
    expect(cursoCopia.modulos.every((m) => m.cursoId === cursoCopia.id)).toBe(true);
    const nombreModulo = new Map(cursoCopia.modulos.map((m) => [m.id, m.nombre]));
    expect(cursoCopia.asignaturas.map((a) => [a.nombre, a.moduloId ? nombreModulo.get(a.moduloId) : null, a.orden]).sort()).toEqual(
      [
        ['Estadística Básica', null, 1],
        ['Metodología de la Investigación', 'Fundamentos', 2],
        ['Redacción Académica', 'Fundamentos', 1],
        ['Seminario', 'Avanzado', 1],
      ].sort(),
    );
    // El original queda intacto.
    expect(await prisma.asignatura.count({ where: { cursoId: curso.id } })).toBe(4);
    expect(await prisma.matricula.count({ where: { convocatoriaId: copia.id } })).toBe(0);
    const auditoria = await prisma.auditoria.findFirstOrThrow({ where: { accion: 'curso.creado', recursoId: cursoCopia.id } });
    expect(auditoria.valorNuevo).toMatchObject({ origenId: curso.id, modulos: 2, asignaturas: 4 });
  });

  it('el nombre es único por curso sin distinguir mayúsculas: «Estadística» y «estadística» es 409 (D-081)', async () => {
    const { curso } = await nuevaConvocatoria();
    await cursos.crearAsignatura(actor, curso.id, { nombre: 'Estadística' });
    await expect(cursos.crearAsignatura(actor, curso.id, { nombre: 'estadística' })).rejects.toMatchObject({ response: { error: 'nombre-duplicado' } });
    await cursos.crearModulo(actor, curso.id, { nombre: 'Fundamentos' });
    await expect(cursos.crearModulo(actor, curso.id, { nombre: 'FUNDAMENTOS' })).rejects.toMatchObject({ response: { error: 'nombre-duplicado' } });
    // Editarse a sí misma con otra capitalización sí se puede.
    const propia = await prisma.asignatura.findFirstOrThrow({ where: { cursoId: curso.id }, select: { id: true } });
    await expect(cursos.editarAsignatura(actor, propia.id, { nombre: 'ESTADÍSTICA' })).resolves.toBeDefined();
  });

  it('un nombre de solo espacios es 400 y no deja nada escrito', async () => {
    const { curso } = await nuevaConvocatoria();
    await expect(cursos.crearModulo(actor, curso.id, { nombre: '    ' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(cursos.crearAsignatura(actor, curso.id, { nombre: ' \t ' })).rejects.toBeInstanceOf(BadRequestException);
    expect(await prisma.moduloCurso.count({ where: { cursoId: curso.id } })).toBe(0);
  });

  it('con el bloqueo compartido de la convocatoria, un cambio de estado espera a que termine la escritura de estructura', async () => {
    const { convocatoriaId } = await nuevaConvocatoria();
    let cambio: Promise<unknown> | undefined;
    let terminoCambio = false;
    await prisma.$transaction(async (tx) => {
      expect(await leerEstadoBloqueando(tx, convocatoriaId)).toBe('borrador');
      cambio = prisma.convocatoria.update({ where: { id: convocatoriaId }, data: { estado: 'cancelada' } }).then(() => {
        terminoCambio = true;
      });
      await new Promise((r) => setTimeout(r, 400));
      expect(terminoCambio).toBe(false); // sigue esperando el FOR SHARE
    });
    await cambio;
    expect(terminoCambio).toBe(true);
  });
});

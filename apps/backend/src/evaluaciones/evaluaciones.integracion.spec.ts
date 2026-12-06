import { randomBytes } from 'node:crypto';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import dotenv from 'dotenv';
import { ArchivosService } from '../archivos/archivos.service.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { localEnZona } from '../comun/zona-horaria.js';
import { ConvocatoriasService } from '../convocatorias/convocatorias.service.js';
import { CursosService } from '../cursos/cursos.service.js';
import { TutoresService } from '../cursos/tutores.service.js';
import { MatriculasService } from '../matriculas/matriculas.service.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { BancoService } from './banco.service.js';
import type { EvaluacionDto, PreguntaDto } from './dto.js';
import { EvaluacionesService } from './evaluaciones.service.js';
import { RendicionService } from './rendicion.service.js';
import { MARGEN_BARRIDO_MS } from './reglas.js';

/**
 * Evaluaciones en línea (§11, fase A) contra la base de datos local. Solo con PRUEBAS_BD=true:
 *   PRUEBAS_BD=true pnpm test -- evaluaciones.integracion
 * Crea sus propios datos ficticios (facultad, programa, período, cursos, tutores, estudiantes con matrícula) y los borra al terminar,
 * aunque una prueba falle. La auditoría es inalterable y referencia a quien actuó: por eso el tutor y los estudiantes que ACTÚAN son
 * usuarios de prueba fijos y reutilizables de esta suite (…pruebas-evaluaciones…, upsert por correo) que no se borran y se dejan
 * inactivos. Lo enviado está protegido contra borrado: la limpieza fija `app.limpieza_pruebas` en su transacción. Para probar el
 * límite de tiempo no se espera: se pasa el instante de recepción (`recibidoEn`) y el reloj del barrido.
 */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

type ErrorHttp = BadRequestException | ConflictException | NotFoundException;
const esHttp = (e: unknown): e is ErrorHttp => e instanceof BadRequestException || e instanceof ConflictException || e instanceof NotFoundException;

async function codigo(promesa: Promise<unknown>): Promise<string> {
  try {
    await promesa;
  } catch (e) {
    if (esHttp(e)) return (e.getResponse() as { error: string }).error;
    throw e;
  }
  throw new Error('Se esperaba un error');
}

describeBd('Evaluaciones en línea — PostgreSQL, servicios y concurrencia (base local)', () => {
  let prisma: PrismaService;
  let convocatorias: ConvocatoriasService;
  let cursos: CursosService;
  let tutores: TutoresService;
  let matriculas: MatriculasService;
  let banco: BancoService;
  let evaluaciones: EvaluacionesService;
  let rendicion: RendicionService;
  let admin: { id: string; direccionIp: string };
  const base: { facultadId?: string; programaId?: string; periodoId?: string } = {};
  const sufijo = randomBytes(4).toString('hex');
  const fijos: string[] = [];
  const postulacionesCreadas: string[] = [];
  let contador = 0;

  const FECHAS = {
    aperturaPostulaciones: new Date('2026-09-14T00:00:00Z'),
    cierrePostulaciones: new Date('2026-10-16T00:00:00Z'),
    fechaInicio: new Date('2026-11-02T00:00:00Z'),
    fechaFin: new Date('2027-01-29T00:00:00Z'),
  };
  const MIN = 60_000;
  const HORA = 60 * MIN;
  const DIA = 24 * HORA;
  const en = (ms: number) => localEnZona(new Date(Date.now() + ms));

  async function paso(accion: () => Promise<unknown>): Promise<void> {
    try {
      await accion();
    } catch (error) {
      console.warn('Limpieza de evaluaciones.integracion:', error instanceof Error ? error.message : error);
    }
  }

  const usuarioFijo = async (rol: 'tutor' | 'postulante', correo: string, nombres: string, numero: number) => {
    const u = await prisma.usuario.upsert({
      where: { correo },
      create: {
        tipoIdentificacion: 'cedula',
        numeroIdentificacion: `99000040${String(numero).padStart(2, '0')}`,
        nombres,
        apellidos: 'Pruebas de evaluaciones',
        correo,
        telefono: '+593990000096',
        roles: { create: [{ rol }] },
      },
      update: { estado: 'activo' },
      select: { id: true },
    });
    fijos.push(u.id);
    return u.id;
  };

  const nuevoEstudiante = async (convocatoriaId: string, indice: number) => {
    const estudianteId = await usuarioFijo('postulante', `estudiante.pruebas-evaluaciones.${indice + 1}@correo.example`, `Estudiante${indice + 1}`, indice + 1);
    const p = await prisma.postulacion.create({
      data: { convocatoriaId, postulanteId: estudianteId, estado: 'admitida', datosEnviados: {}, enviadaEn: new Date(), validadaEn: new Date() },
      select: { id: true },
    });
    postulacionesCreadas.push(p.id);
    const cupo = await prisma.asignacionCupo.create({ data: { convocatoriaId, postulacionId: p.id, asignadoPorId: admin.id }, select: { id: true } });
    const archivo = await prisma.archivo.create({
      data: { claveAlmacenamiento: `evaluaciones-${sufijo}-${randomBytes(6).toString('hex')}`, nombreOriginal: 'c.pdf', tamano: 1, formato: 'pdf', tipoMime: 'application/pdf', checksum: 'a'.repeat(64), subidoPorId: admin.id },
      select: { id: true },
    });
    const m = await prisma.matricula.create({
      data: { codigo: randomBytes(8).toString('hex').toUpperCase(), postulacionId: p.id, convocatoriaId, estudianteId, asignacionCupoId: cupo.id, responsableId: admin.id, comprobanteId: archivo.id },
      select: { id: true },
    });
    await prisma.historialMatricula.create({ data: { matriculaId: m.id, estadoAnterior: null, estadoNuevo: 'vigente', actorId: admin.id } });
    return { estudianteId, matriculaId: m.id, actor: { id: estudianteId, direccionIp: '::1' } };
  };

  /** Curso En curso con dos asignaturas, un tutor asignado al curso completo y `n` estudiantes con matrícula Vigente. */
  const escenario = async (n = 0, desde = 0) => {
    contador += 1;
    const vista = await convocatorias.crear(admin, { nombre: `Evaluaciones ${sufijo} ${contador}`, descripcion: 'Descripción de integración', programaId: base.programaId!, periodoId: base.periodoId!, cupos: 50 });
    await prisma.convocatoria.update({ where: { id: vista.id }, data: { estado: 'en_curso', ...FECHAS } });
    const curso = await prisma.curso.findUniqueOrThrow({ where: { convocatoriaId: vista.id } });
    const asignatura = await prisma.asignatura.create({ data: { cursoId: curso.id, nombre: 'Redacción' }, select: { id: true } });
    const otraAsignatura = await prisma.asignatura.create({ data: { cursoId: curso.id, nombre: 'Metodología' }, select: { id: true } });
    const tutorId = await usuarioFijo('tutor', 'tutor.pruebas-evaluaciones@posgrado.example', 'Tutor', 50);
    await tutores.asignar(admin, curso.id, { tutorId });
    const otroId = await usuarioFijo('tutor', 'tutor2.pruebas-evaluaciones@posgrado.example', 'TutorAjeno', 51);
    const estudiantes: Awaited<ReturnType<typeof nuevoEstudiante>>[] = [];
    for (let i = 0; i < n; i += 1) estudiantes.push(await nuevoEstudiante(vista.id, desde + i));
    return { convocatoriaId: vista.id, cursoId: curso.id, asignaturaId: asignatura.id, otraAsignaturaId: otraAsignatura.id, tutor: { id: tutorId, direccionIp: '::1' }, otroTutor: { id: otroId, direccionIp: '::1' }, estudiantes };
  };
  type Escenario = Awaited<ReturnType<typeof escenario>>;

  /** Cambia el estado de la convocatoria respetando sus CHECK (estado anterior de la suspendida, fecha de cierre de la cerrada). */
  const poner = (e: Escenario, estado: 'preparacion' | 'en_curso' | 'suspendida' | 'cerrada' | 'cancelada') =>
    prisma.convocatoria.update({
      where: { id: e.convocatoriaId },
      data: { estado, estadoAnterior: estado === 'suspendida' ? 'en_curso' : null, cerradaEn: estado === 'cerrada' ? new Date() : null },
    });

  const unica = (extra: Partial<PreguntaDto> = {}): PreguntaDto => ({
    tipo: 'seleccion_unica',
    enunciado: `¿Cuál es la capital de Ecuador? (${++contador})`,
    opciones: [{ texto: 'Quito', correcta: true }, { texto: 'Guayaquil', correcta: false }, { texto: 'Cuenca', correcta: false }],
    ...extra,
  });
  const multiple = (): PreguntaDto => ({
    tipo: 'seleccion_multiple',
    enunciado: `¿Cuáles son provincias de la Sierra? (${++contador})`,
    opciones: [{ texto: 'Pichincha', correcta: true }, { texto: 'Azuay', correcta: true }, { texto: 'Guayas', correcta: false }, { texto: 'Manabí', correcta: false }],
  });
  const vf = (verdadera = true): PreguntaDto => ({ tipo: 'verdadero_falso', enunciado: `Quito está en la Sierra (${++contador})`, verdadera });

  const dtoEv = (extra: Partial<EvaluacionDto> = {}): EvaluacionDto => ({
    titulo: `Examen ${++contador}`,
    instrucciones: 'Instrucciones',
    fechaPublicacion: en(-2 * HORA),
    fechaApertura: en(-HORA),
    fechaCierre: en(DIA),
    duracionMinutos: 30,
    intentosMaximos: 2,
    navegacion: 'libre',
    ...extra,
  });

  /** Evaluación publicada y abierta con tres preguntas: única (2 puntos), múltiple (3) y verdadero/falso (1). */
  const publicada = async (e: Escenario, extra: Partial<EvaluacionDto> = {}, obligatorias: boolean[] = [false, false, false]) => {
    const p1 = await banco.crear(e.tutor, e.asignaturaId, unica());
    const p2 = await banco.crear(e.tutor, e.asignaturaId, multiple());
    const p3 = await banco.crear(e.tutor, e.asignaturaId, vf());
    const ev = await evaluaciones.crear(e.tutor, e.asignaturaId, dtoEv(extra));
    await evaluaciones.definirPreguntas(e.tutor, ev.id, {
      elementos: [
        { tipo: 'pregunta' as const, preguntaId: p1.id, puntos: 2, obligatoria: obligatorias[0] },
        { tipo: 'pregunta' as const, preguntaId: p2.id, puntos: 3, obligatoria: obligatorias[1] },
        { tipo: 'pregunta' as const, preguntaId: p3.id, puntos: 1, obligatoria: obligatorias[2] },
      ],
    });
    const pub = await evaluaciones.publicar(e.tutor, ev.id);
    return { evaluacionId: ev.id, preguntas: [p1, p2, p3], vista: pub };
  };

  /** Ids de las opciones correctas de una pregunta del intento (para responder bien). */
  const correctasDe = async (preguntaIntentoId: string) => {
    const p = await prisma.preguntaIntento.findUniqueOrThrow({ where: { id: preguntaIntentoId }, select: { versionPregunta: { select: { opciones: { where: { correcta: true }, select: { id: true } } } } } });
    return p.versionPregunta.opciones.map((o) => o.id);
  };
  const incorrectasDe = async (preguntaIntentoId: string) => {
    const p = await prisma.preguntaIntento.findUniqueOrThrow({ where: { id: preguntaIntentoId }, select: { versionPregunta: { select: { opciones: { where: { correcta: false }, select: { id: true } } } } } });
    return p.versionPregunta.opciones.map((o) => o.id);
  };

  const auditorias = (accion: string, recursoId?: string) => prisma.auditoria.count({ where: { accion, ...(recursoId ? { recursoId } : {}) } });
  const filasIntento = (intentoId: string) =>
    prisma.preguntaIntento.findMany({ where: { intentoId }, orderBy: { ordenMostrado: 'asc' }, select: { id: true, ordenMostrado: true, puntos: true, versionPregunta: { select: { tipo: true } } } });

  beforeAll(async () => {
    dotenv.config({ path: '../../.env' });
    dotenv.config({ path: '.env', override: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    const config = { get: (k: string) => (k === 'TIME_ZONE' ? 'America/Guayaquil' : k === 'ALMACENAMIENTO_DIR' ? 'storage' : undefined) } as unknown as ConfigService;
    const raiz = await prisma.usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } });
    admin = { id: raiz.id, direccionIp: '::1' };
    const auditoria = new AuditoriaService(prisma);
    cursos = new CursosService(prisma, auditoria);
    tutores = new TutoresService(prisma, auditoria);
    const archivosSrv = new ArchivosService(config, auditoria);
    matriculas = new MatriculasService(prisma, auditoria, archivosSrv, new NotificacionesService(prisma), config);
    convocatorias = new ConvocatoriasService(prisma, auditoria, config, matriculas);
    banco = new BancoService(prisma, auditoria);
    evaluaciones = new EvaluacionesService(prisma, auditoria);
    rendicion = new RendicionService(prisma, auditoria, archivosSrv);
    void cursos;

    const facultad = await prisma.facultad.create({ data: { codigo: `ZE${sufijo}`, nombre: 'Facultad de integración (evaluaciones)' }, select: { id: true } });
    base.facultadId = facultad.id;
    const programa = await prisma.programa.create({ data: { codigo: `ZE${sufijo}`, nombre: 'Programa de integración (evaluaciones)', facultadId: facultad.id, modalidad: 'virtual' }, select: { id: true } });
    base.programaId = programa.id;
    const periodo = await prisma.periodoAcademico.create({
      data: { codigo: `ZE${sufijo}`, nombre: 'Período de integración (evaluaciones)', fechaInicio: new Date('2026-09-01T00:00:00Z'), fechaFin: new Date('2027-08-01T00:00:00Z') },
      select: { id: true },
    });
    base.periodoId = periodo.id;
    await prisma.programaPeriodo.create({ data: { programaId: programa.id, periodoId: periodo.id } });
  });

  afterAll(async () => {
    if (!prisma) return;
    try {
      const convocatoriasIds = base.programaId ? (await prisma.convocatoria.findMany({ where: { programaId: base.programaId }, select: { id: true } })).map((c) => c.id) : [];
      const cursosIds = (await prisma.curso.findMany({ where: { convocatoriaId: { in: convocatoriasIds } }, select: { id: true } })).map((c) => c.id);
      const asignaturasIds = (await prisma.asignatura.findMany({ where: { cursoId: { in: cursosIds } }, select: { id: true } })).map((a) => a.id);
      const evaluacionesIds = (await prisma.evaluacion.findMany({ where: { asignaturaId: { in: asignaturasIds } }, select: { id: true } })).map((a) => a.id);
      const intentosIds = (await prisma.intentoEvaluacion.findMany({ where: { evaluacionId: { in: evaluacionesIds } }, select: { id: true } })).map((x) => x.id);
      const preguntasIds = (await prisma.pregunta.findMany({ where: { asignaturaId: { in: asignaturasIds } }, select: { id: true } })).map((x) => x.id);
      const versionesIds = (await prisma.versionPregunta.findMany({ where: { preguntaId: { in: preguntasIds } }, select: { id: true } })).map((x) => x.id);
      const mats = await prisma.matricula.findMany({ where: { convocatoriaId: { in: convocatoriasIds } }, select: { id: true, comprobanteId: true } });
      // Lo enviado y las versiones están protegidos contra borrado: solo la limpieza de las pruebas lo permite, dentro de su transacción.
      await paso(() =>
        prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT set_config('app.limpieza_pruebas', 'si', true)`;
          await tx.respuestaIntento.deleteMany({ where: { preguntaIntento: { intentoId: { in: intentosIds } } } });
          await tx.preguntaIntento.deleteMany({ where: { intentoId: { in: intentosIds } } });
          await tx.intentoEvaluacion.deleteMany({ where: { id: { in: intentosIds } } });
          await tx.cambioDisponibilidadEvaluacion.deleteMany({ where: { evaluacionId: { in: evaluacionesIds } } });
          await tx.versionEvaluacion.deleteMany({ where: { evaluacionId: { in: evaluacionesIds } } });
          await tx.preguntaEvaluacion.deleteMany({ where: { evaluacionId: { in: evaluacionesIds } } });
          await tx.evaluacion.deleteMany({ where: { id: { in: evaluacionesIds } } });
          await tx.opcionVersionPregunta.deleteMany({ where: { versionId: { in: versionesIds } } });
          await tx.versionPregunta.deleteMany({ where: { id: { in: versionesIds } } });
          await tx.pregunta.deleteMany({ where: { id: { in: preguntasIds } } });
          await tx.temaPregunta.deleteMany({ where: { asignaturaId: { in: asignaturasIds } } });
        }),
      );
      await paso(() => prisma.asignacionTutor.deleteMany({ where: { cursoId: { in: cursosIds } } }));
      await paso(() => prisma.historialMatricula.deleteMany({ where: { matriculaId: { in: mats.map((m) => m.id) } } }));
      await paso(() => prisma.matricula.deleteMany({ where: { id: { in: mats.map((m) => m.id) } } }));
      await paso(() => prisma.archivo.deleteMany({ where: { OR: [{ id: { in: mats.map((m) => m.comprobanteId) } }, { subidoPorId: { in: fijos } }] } }));
      await paso(() => prisma.asignacionCupo.deleteMany({ where: { convocatoriaId: { in: convocatoriasIds } } }));
      await paso(() => prisma.decisionAdmision.deleteMany({ where: { postulacionId: { in: postulacionesCreadas } } }));
      await paso(() => prisma.postulacion.updateMany({ where: { id: { in: postulacionesCreadas } }, data: { estado: 'borrador' } }));
      await paso(() => prisma.postulacion.deleteMany({ where: { id: { in: postulacionesCreadas } } }));
      await paso(() => prisma.asignatura.deleteMany({ where: { id: { in: asignaturasIds } } }));
      await paso(() => prisma.curso.deleteMany({ where: { id: { in: cursosIds } } }));
      await paso(() => prisma.convocatoria.deleteMany({ where: { id: { in: convocatoriasIds } } }));
      await paso(() => prisma.usuario.updateMany({ where: { id: { in: fijos } }, data: { estado: 'inactivo' } }));
      if (base.programaId) await paso(() => prisma.programaPeriodo.deleteMany({ where: { programaId: base.programaId } }));
      if (base.periodoId) await paso(() => prisma.periodoAcademico.deleteMany({ where: { id: base.periodoId } }));
      if (base.programaId) await paso(() => prisma.programa.deleteMany({ where: { id: base.programaId } }));
      if (base.facultadId) await paso(() => prisma.facultad.deleteMany({ where: { id: base.facultadId } }));
    } finally {
      await prisma.$disconnect();
    }
  });

  // ------------------------------------------------------------------------------- restricciones de la base

  it('los CHECK y disparadores de las opciones rechazan lo incoherente aunque el INSERT sea directo', async () => {
    const e = await escenario();
    const p = await banco.crear(e.tutor, e.asignaturaId, unica());
    const nueva = (numero: number, tipo: 'seleccion_unica' | 'seleccion_multiple' | 'verdadero_falso', opciones: { orden: number; texto: string; correcta: boolean }[]) =>
      prisma.$transaction((tx) =>
        tx.versionPregunta.create({
          data: { preguntaId: p.id, numero, enunciado: 'X', tipo: 'seleccion_unica', autorId: e.tutor.id, opciones: { create: opciones } },
        }).then(() => void tipo),
      );
    const o = (orden: number, texto: string, correcta: boolean) => ({ orden, texto, correcta });
    // Única: exactamente 1 correcta y al menos 2 opciones.
    await expect(nueva(90, 'seleccion_unica', [o(1, 'A', true), o(2, 'B', true)])).rejects.toThrow();
    await expect(nueva(91, 'seleccion_unica', [o(1, 'A', false), o(2, 'B', false)])).rejects.toThrow();
    await expect(nueva(92, 'seleccion_unica', [o(1, 'A', true)])).rejects.toThrow();
    await expect(nueva(93, 'seleccion_unica', [])).rejects.toThrow(); // versión sin opciones
    await expect(nueva(94, 'seleccion_unica', [o(1, 'A', true), o(2, 'B', false)])).resolves.toBeUndefined();
    // Múltiple: ≥ 1 correcta (la pregunta es de selección múltiple en su propia fila).
    const m = await banco.crear(e.tutor, e.asignaturaId, multiple());
    const nuevaMultiple = (numero: number, opciones: { orden: number; texto: string; correcta: boolean }[]) =>
      prisma.$transaction(async (tx) => {
        await tx.versionPregunta.create({ data: { preguntaId: m.id, numero, enunciado: 'X', tipo: 'seleccion_multiple', autorId: e.tutor.id, opciones: { create: opciones } } });
      });
    await expect(nuevaMultiple(90, [o(1, 'A', false), o(2, 'B', false)])).rejects.toThrow();
    await expect(nuevaMultiple(91, [o(1, 'A', true), o(2, 'B', true), o(3, 'C', false)])).resolves.toBeUndefined();
    // Verdadero/falso: dos opciones fijas y una correcta.
    const v = await banco.crear(e.tutor, e.asignaturaId, vf());
    const nuevaVf = (numero: number, opciones: { orden: number; texto: string; correcta: boolean }[]) =>
      prisma.$transaction(async (tx) => {
        await tx.versionPregunta.create({ data: { preguntaId: v.id, numero, enunciado: 'X', tipo: 'verdadero_falso', autorId: e.tutor.id, opciones: { create: opciones } } });
      });
    await expect(nuevaVf(90, [o(1, 'Sí', true), o(2, 'No', false)])).rejects.toThrow();
    await expect(nuevaVf(91, [o(1, 'Verdadero', true), o(2, 'Falso', true)])).rejects.toThrow();
    await expect(nuevaVf(92, [o(1, 'Verdadero', true), o(2, 'Falso', false), o(3, 'Quizá', false)])).rejects.toThrow();
    await expect(nuevaVf(93, [o(1, 'Verdadero', false), o(2, 'Falso', true)])).resolves.toBeUndefined();
  });

  it('las versiones y las opciones son inmutables; la pregunta no cambia de tipo', async () => {
    const e = await escenario();
    const p = await banco.crear(e.tutor, e.asignaturaId, unica());
    await expect(prisma.versionPregunta.updateMany({ where: { preguntaId: p.id }, data: { enunciado: 'otro' } })).rejects.toThrow();
    await expect(prisma.opcionVersionPregunta.updateMany({ where: { version: { preguntaId: p.id } }, data: { correcta: true } })).rejects.toThrow();
    await expect(prisma.versionPregunta.deleteMany({ where: { preguntaId: p.id } })).rejects.toThrow();
    await expect(prisma.pregunta.update({ where: { id: p.id }, data: { tipo: 'seleccion_multiple' } })).rejects.toThrow();
  });

  it('los CHECK de la evaluación rechazan fechas, duración e intentos incoherentes', async () => {
    const e = await escenario();
    const ahora = Date.now();
    const crear = (data: object) =>
      prisma.evaluacion.create({
        data: {
          asignaturaId: e.asignaturaId,
          titulo: 'X',
          fechaPublicacion: new Date(ahora),
          fechaApertura: new Date(ahora + HORA),
          fechaCierre: new Date(ahora + DIA),
          cierreVigente: new Date(ahora + DIA),
          duracionMinutos: 30,
          intentosMaximos: 1,
          creadoPorId: e.tutor.id,
          ...data,
        } as never,
      });
    await expect(crear({ duracionMinutos: 0 })).rejects.toThrow();
    await expect(crear({ duracionMinutos: 481 })).rejects.toThrow();
    await expect(crear({ intentosMaximos: 0 })).rejects.toThrow();
    await expect(crear({ intentosMaximos: 11 })).rejects.toThrow();
    await expect(crear({ fechaCierre: new Date(ahora + HORA), cierreVigente: new Date(ahora + HORA) })).rejects.toThrow(); // cierre = apertura
    await expect(crear({ fechaApertura: new Date(ahora - HORA) })).rejects.toThrow(); // apertura < publicación
    await expect(crear({ cierreVigente: new Date(ahora + DIA - 1) })).rejects.toThrow(); // cierre vigente < original
    await expect(crear({ titulo: 'x'.repeat(201) })).rejects.toThrow();
    await expect(crear({ calificacionesPublicadasEn: new Date() })).rejects.toThrow(); // sin responsable
    await expect(crear({})).resolves.toBeDefined();
  });

  // ------------------------------------------------------------------------------- banco

  it('banco: crea preguntas de los tres tipos, valida y versiona sin alterar la anterior', async () => {
    const e = await escenario();
    const u = await banco.crear(e.tutor, e.asignaturaId, unica());
    expect(u).toMatchObject({ tipo: 'seleccion_unica', versionActual: 1, archivada: false });
    expect(u.opciones.map((o) => o.correcta)).toEqual([true, false, false]);
    const f = await banco.crear(e.tutor, e.asignaturaId, vf(false));
    expect(f.opciones.map((o) => [o.texto, o.correcta])).toEqual([['Verdadero', false], ['Falso', true]]);
    expect(await codigo(banco.crear(e.tutor, e.asignaturaId, unica({ opciones: [{ texto: 'A', correcta: true }] })))).toBe('opciones-insuficientes');
    expect(await codigo(banco.crear(e.tutor, e.asignaturaId, unica({ opciones: [{ texto: 'A', correcta: true }, { texto: 'B', correcta: true }] })))).toBe('correcta-unica');
    expect(await codigo(banco.crear(e.tutor, e.asignaturaId, { ...multiple(), opciones: [{ texto: 'A', correcta: false }, { texto: 'B', correcta: false }] }))).toBe('correctas-requeridas');
    expect(await codigo(banco.crear(e.tutor, e.asignaturaId, { ...vf(), opciones: [{ texto: 'A', correcta: true }] }))).toBe('opciones-no-admitidas');
    expect(await codigo(banco.crear(e.tutor, e.asignaturaId, { tipo: 'verdadero_falso', enunciado: 'x' }))).toBe('respuesta-requerida');
    expect(await codigo(banco.crear(e.tutor, e.asignaturaId, unica({ opciones: [{ texto: 'A', correcta: true }, { texto: 'a', correcta: false }] })))).toBe('opciones-repetidas');

    const editada = await banco.editar(e.tutor, u.id, { ...unica(), enunciado: 'Nuevo enunciado', motivo: 'Corrección' });
    expect(editada).toMatchObject({ versionActual: 2, enunciado: 'Nuevo enunciado' });
    expect(editada.versiones!.map((v) => v.numero)).toEqual([2, 1]);
    expect(editada.versiones![1]!.enunciado).toBe(u.enunciado);
    // Sin cambios de contenido no se crea otra versión.
    expect((await banco.editar(e.tutor, u.id, { ...unica(), enunciado: 'Nuevo enunciado', opciones: unica().opciones })).versionActual).toBe(2);
    expect(await codigo(banco.editar(e.tutor, u.id, { ...multiple() }))).toBe('tipo-no-editable');

    const archivada = await banco.archivar(e.tutor, u.id);
    expect(archivada.archivada).toBe(true);
    expect(await codigo(banco.archivar(e.tutor, u.id))).toBe('pregunta-archivada');
    expect(await codigo(banco.editar(e.tutor, u.id, unica()))).toBe('pregunta-archivada');
    expect((await banco.deAsignatura(e.tutor.id, e.asignaturaId)).preguntas.some((p) => p.id === u.id)).toBe(false);
    expect((await banco.deAsignatura(e.tutor.id, e.asignaturaId, { archivadas: true })).preguntas.some((p) => p.id === u.id)).toBe(true);
    expect(await auditorias('pregunta.version_creada', u.id)).toBe(1);
    expect(await auditorias('pregunta.archivada', u.id)).toBe(1);
  });

  it('banco: temas únicos sin distinguir mayúsculas, del banco de la asignatura', async () => {
    const e = await escenario();
    const t = await banco.crearTema(e.tutor, e.asignaturaId, { nombre: 'Gramática' });
    expect(await codigo(banco.crearTema(e.tutor, e.asignaturaId, { nombre: 'gramática' }))).toBe('tema-duplicado');
    await expect(banco.crearTema(e.tutor, e.otraAsignaturaId, { nombre: 'Gramática' })).resolves.toBeDefined(); // otra asignatura: permitido
    const otro = await banco.crearTema(e.tutor, e.asignaturaId, { nombre: 'Ortografía' });
    expect(await codigo(banco.editarTema(e.tutor, otro.id, { nombre: 'GRAMÁTICA' }))).toBe('tema-duplicado');
    expect((await banco.editarTema(e.tutor, otro.id, { nombre: 'Ortografía básica' })).nombre).toBe('Ortografía básica');
    const p = await banco.crear(e.tutor, e.asignaturaId, { ...unica(), temaId: t.id });
    expect(p.tema).toEqual({ id: t.id, nombre: 'Gramática' });
    const ajeno = await banco.crearTema(e.tutor, e.otraAsignaturaId, { nombre: 'Del otro banco' });
    expect(await codigo(banco.crear(e.tutor, e.asignaturaId, { ...unica(), temaId: ajeno.id }))).toBe('tema-invalido');
  });

  it('banco: el tutor sin alcance no ve nada (404) y copiar solo desde asignaturas que alcanza', async () => {
    const e = await escenario();
    const otro = await escenario();
    const p = await banco.crear(e.tutor, e.asignaturaId, unica());
    // Otro tutor sin asignación en el curso.
    expect(await codigo(banco.deAsignatura(e.otroTutor.id, e.asignaturaId))).toBe('no-encontrado');
    expect(await codigo(banco.detalle(e.otroTutor.id, p.id))).toBe('no-encontrado');
    expect(await codigo(banco.crear(e.otroTutor, e.asignaturaId, unica()))).toBe('no-encontrado');
    expect(await codigo(banco.crearTema(e.otroTutor, e.asignaturaId, { nombre: 'X' }))).toBe('no-encontrado');

    // Copia con tema: el tema se crea en el destino con el mismo nombre, y se reutiliza si ya existe.
    const tema = await banco.crearTema(e.tutor, e.asignaturaId, { nombre: 'Estilo' });
    const conTema = await banco.crear(e.tutor, e.asignaturaId, { ...multiple(), temaId: tema.id });
    await banco.editar(e.tutor, p.id, { ...unica(), enunciado: 'Versión 2 del enunciado' });
    const { copiadas } = await banco.copiar(e.tutor, e.otraAsignaturaId, [p.id, conTema.id]);
    expect(copiadas).toHaveLength(2);
    expect(copiadas[0]).toMatchObject({ versionActual: 1, enunciado: 'Versión 2 del enunciado', asignaturaId: e.otraAsignaturaId });
    expect(copiadas[1]!.tema?.nombre).toBe('Estilo');
    expect(copiadas[1]!.tema?.id).not.toBe(tema.id);
    const { copiadas: otra } = await banco.copiar(e.tutor, e.otraAsignaturaId, [conTema.id]);
    expect(otra[0]!.tema?.id).toBe(copiadas[1]!.tema?.id);
    expect(await codigo(banco.copiar(e.tutor, e.asignaturaId, [p.id]))).toBe('misma-asignatura');
    // Lo de un curso que el tutor no alcanza «no existe».
    const ajena = await banco.crear(otro.tutor, otro.asignaturaId, unica());
    expect(await codigo(banco.copiar(e.otroTutor, e.otraAsignaturaId, [p.id]))).toBe('no-encontrado');
    // El tutor del escenario `otro` es el mismo usuario fijo: solo alcanza lo asignado a él; la pregunta ajena sí está a su alcance.
    expect(ajena.asignaturaId).toBe(otro.asignaturaId);
    expect(await auditorias('pregunta.copiada')).toBeGreaterThanOrEqual(3);
  });

  // ------------------------------------------------------------------------------- evaluación del tutor

  it('crea, edita, versiona y publica una evaluación; las reglas de D-142/D-156/D-157 se aplican', async () => {
    const e = await escenario();
    expect(await codigo(evaluaciones.crear(e.tutor, e.asignaturaId, dtoEv({ fechaApertura: en(DIA), fechaCierre: en(HORA) })))).toBe('fechas-incoherentes');
    expect(await codigo(evaluaciones.crear(e.tutor, e.asignaturaId, dtoEv({ fechaPublicacion: en(2 * HORA), fechaApertura: en(HORA), fechaCierre: en(DIA) })))).toBe('fechas-incoherentes');
    expect(await codigo(evaluaciones.crear(e.otroTutor, e.asignaturaId, dtoEv()))).toBe('no-encontrado');

    const ev = await evaluaciones.crear(e.tutor, e.asignaturaId, dtoEv({ fechaPublicacion: en(2 * HORA), fechaApertura: en(3 * HORA), fechaCierre: en(DIA) }));
    expect(ev).toMatchObject({ estado: 'borrador', disponibilidad: 'borrador', verRespuestas: 'al_publicar', verAciertos: 'al_publicar', verCorrectas: 'al_publicar', version: 1 });
    expect(ev.cierreVigente.iso).toBe(ev.fechaCierre.iso);
    expect(await codigo(evaluaciones.publicar(e.tutor, ev.id))).toBe('sin-preguntas');

    const p1 = await banco.crear(e.tutor, e.asignaturaId, unica());
    const p2 = await banco.crear(e.tutor, e.asignaturaId, vf());
    expect(await codigo(evaluaciones.definirPreguntas(e.tutor, ev.id, { elementos: [{ tipo: 'pregunta' as const, preguntaId: p1.id, puntos: 1 }, { tipo: 'pregunta' as const, preguntaId: p1.id, puntos: 1 }] }))).toBe('pregunta-repetida');
    const otraAsig = await banco.crear(e.tutor, e.otraAsignaturaId, unica());
    expect(await codigo(evaluaciones.definirPreguntas(e.tutor, ev.id, { elementos: [{ tipo: 'pregunta' as const, preguntaId: otraAsig.id, puntos: 1 }] }))).toBe('pregunta-invalida');
    const conPreguntas = await evaluaciones.definirPreguntas(e.tutor, ev.id, { elementos: [{ tipo: 'pregunta' as const, preguntaId: p2.id, puntos: 1.5, obligatoria: true }, { tipo: 'pregunta' as const, preguntaId: p1.id, puntos: 2 }] });
    expect(conPreguntas.preguntas.map((p) => [p.orden, p.preguntaId, p.puntos, p.obligatoria])).toEqual([[1, p2.id, 1.5, true], [2, p1.id, 2, false]]);
    expect(conPreguntas.puntosTotales).toBe(3.5);

    // Borrador: se edita sin motivo; la publicación futura se puede retirar con motivo, y de borrador no.
    const editada = await evaluaciones.editar(e.tutor, ev.id, { ...dtoEv({ fechaPublicacion: en(2 * HORA), fechaApertura: en(3 * HORA), fechaCierre: en(DIA) }), titulo: 'Título nuevo', duracionMinutos: 45 });
    expect(editada).toMatchObject({ titulo: 'Título nuevo', duracionMinutos: 45, version: conPreguntas.version + 1 });
    const publicadaV = await evaluaciones.publicar(e.tutor, ev.id);
    expect(publicadaV).toMatchObject({ estado: 'publicada', disponibilidad: 'programada' });
    expect(await codigo(evaluaciones.publicar(e.tutor, ev.id))).toBe('ya-publicada');
    expect(await codigo(evaluaciones.editar(e.tutor, ev.id, { ...dtoEv({ fechaPublicacion: en(2 * HORA), fechaApertura: en(3 * HORA), fechaCierre: en(DIA) }), titulo: 'Otro' }))).toBe('motivo-obligatorio');
    await expect(evaluaciones.editar(e.tutor, ev.id, { ...dtoEv({ fechaPublicacion: en(2 * HORA), fechaApertura: en(3 * HORA), fechaCierre: en(DIA) }), titulo: 'Otro', motivo: 'Corrección' })).resolves.toBeDefined();
    expect(await codigo(evaluaciones.retirarPublicacion(e.tutor, ev.id, 'x'))).toBe('motivo-obligatorio');
    const retirada = await evaluaciones.retirarPublicacion(e.tutor, ev.id, 'Falta revisar las preguntas');
    expect(retirada.estado).toBe('borrador');
    expect(retirada.registroDisponibilidad.map((c) => c.tipo)).toEqual(['publicada', 'publicacion_retirada']);
    expect(await codigo(evaluaciones.borrar(e.tutor, ev.id))).toBe('evaluacion-con-historial');

    // Un borrador que nunca se publicó sí se borra.
    const efimera = await evaluaciones.crear(e.tutor, e.asignaturaId, dtoEv());
    const restantes = await evaluaciones.borrar(e.tutor, efimera.id);
    expect(restantes.evaluaciones.some((x) => x.id === efimera.id)).toBe(false);
    expect(await codigo(evaluaciones.detalle({ tipo: 'tutor', usuarioId: e.tutor.id }, efimera.id))).toBe('no-encontrado');

    // Visible: ni se retira ni se cambian las fechas; el cierre pasado no se publica.
    const visible = await publicada(e);
    expect(await codigo(evaluaciones.retirarPublicacion(e.tutor, visible.evaluacionId, 'Ya no la quiero'))).toBe('ya-visible');
    expect(await codigo(evaluaciones.editar(e.tutor, visible.evaluacionId, { ...dtoEv({ fechaCierre: en(2 * DIA) }), motivo: 'Cambio de fechas' }))).toBe('fechas-no-editables');
    const vencida = await evaluaciones.crear(e.tutor, e.asignaturaId, dtoEv({ fechaPublicacion: en(-3 * DIA), fechaApertura: en(-2 * DIA), fechaCierre: en(-DIA) }));
    await evaluaciones.definirPreguntas(e.tutor, vencida.id, { elementos: [{ tipo: 'pregunta' as const, preguntaId: p1.id, puntos: 1 }] });
    expect(await codigo(evaluaciones.publicar(e.tutor, vencida.id))).toBe('cierre-pasado');

    expect(await auditorias('evaluacion.creada', ev.id)).toBe(1);
    expect(await auditorias('evaluacion.publicada', ev.id)).toBe(1);
    expect(await auditorias('evaluacion.publicacion_retirada', ev.id)).toBe(1);
    expect(await auditorias('evaluacion.borrada', efimera.id)).toBe(1);
    expect(await auditorias('evaluacion.preguntas_actualizadas', ev.id)).toBe(1);
  });

  it('D-187: la evaluación queda fijada a la versión; actualizar a la última solo sin intentos', async () => {
    const e = await escenario(1);
    const { evaluacionId, preguntas } = await publicada(e);
    await banco.editar(e.tutor, preguntas[0]!.id, { ...unica(), enunciado: 'Enunciado reescrito', motivo: 'Mejora' });
    const antes = await evaluaciones.detalle({ tipo: 'tutor', usuarioId: e.tutor.id }, evaluacionId);
    const fila = antes.preguntas.find((p) => p.preguntaId === preguntas[0]!.id)!;
    expect(fila).toMatchObject({ version: 1, versionActualDelBanco: 2, desactualizada: true });
    expect(fila.enunciado).toBe(preguntas[0]!.enunciado);
    expect(await codigo(evaluaciones.actualizarVersion(e.tutor, evaluacionId, fila.id))).toBe('motivo-obligatorio'); // publicada: exige motivo
    const despues = await evaluaciones.actualizarVersion(e.tutor, evaluacionId, fila.id, 'Usar la última versión');
    expect(despues.preguntas.find((p) => p.id === fila.id)).toMatchObject({ version: 2, desactualizada: false, enunciado: 'Enunciado reescrito' });
    expect(await codigo(evaluaciones.actualizarVersion(e.tutor, evaluacionId, fila.id, 'Otra vez'))).toBe('ya-actualizada');

    // Con un intento ya no se cambia nada: ni versión, ni lista, ni puntos, ni duración, ni bajar intentos.
    await rendicion.iniciar(e.estudiantes[0]!.actor, evaluacionId, new Date());
    await banco.editar(e.tutor, preguntas[1]!.id, { ...multiple(), enunciado: 'Múltiple reescrita' });
    const f2 = (await evaluaciones.detalle({ tipo: 'tutor', usuarioId: e.tutor.id }, evaluacionId)).preguntas.find((p) => p.preguntaId === preguntas[1]!.id)!;
    expect(await codigo(evaluaciones.actualizarVersion(e.tutor, evaluacionId, f2.id, 'Tarde'))).toBe('evaluacion-con-intentos');
    expect(await codigo(evaluaciones.definirPreguntas(e.tutor, evaluacionId, { elementos: [{ tipo: 'pregunta' as const, preguntaId: preguntas[0]!.id, puntos: 5 }], motivo: 'Cambio' }))).toBe('evaluacion-con-intentos');
    const base = dtoEv();
    const actual = await evaluaciones.detalle({ tipo: 'tutor', usuarioId: e.tutor.id }, evaluacionId);
    const mismo = { ...base, titulo: actual.titulo, fechaPublicacion: actual.fechaPublicacion.local, fechaApertura: actual.fechaApertura.local, fechaCierre: actual.fechaCierre.local, duracionMinutos: actual.duracionMinutos, intentosMaximos: actual.intentosMaximos, instrucciones: actual.instrucciones, motivo: 'Cambio' };
    expect(await codigo(evaluaciones.editar(e.tutor, evaluacionId, { ...mismo, duracionMinutos: 60 }))).toBe('estructura-no-editable');
    expect(await codigo(evaluaciones.editar(e.tutor, evaluacionId, { ...mismo, navegacion: 'secuencial' }))).toBe('estructura-no-editable');
    expect(await codigo(evaluaciones.editar(e.tutor, evaluacionId, { ...mismo, intentosMaximos: 1 }))).toBe('intentos-no-reducibles');
    await expect(evaluaciones.editar(e.tutor, evaluacionId, { ...mismo, intentosMaximos: 3, titulo: 'Retitulada' })).resolves.toMatchObject({ intentosMaximos: 3, titulo: 'Retitulada' });
    expect(await codigo(evaluaciones.retirarPublicacion(e.tutor, evaluacionId, 'Quiero retirarla'))).toBe('evaluacion-con-intentos');
    expect(await codigo(evaluaciones.borrar(e.tutor, evaluacionId))).toBe('solo-borrador');
    expect(await codigo(evaluaciones.actualizarVersion(e.tutor, evaluacionId, 'inexistente'))).toBe('evaluacion-con-intentos');
  });

  it('el estado del curso gobierna la gestión (D-184, D-159)', async () => {
    const e = await escenario(1);
    const { evaluacionId } = await publicada(e);
    const gestion = { tipo: 'gestion' as const };
    for (const estado of ['suspendida', 'cerrada'] as const) {
      await poner(e, estado);
      expect(await codigo(evaluaciones.crear(e.tutor, e.asignaturaId, dtoEv()))).toBe('evaluaciones-solo-lectura');
      expect(await codigo(banco.crear(e.tutor, e.asignaturaId, unica()))).toBe('evaluaciones-solo-lectura');
      expect(await codigo(evaluaciones.publicar(e.tutor, evaluacionId))).toBe('evaluaciones-solo-lectura');
      const v = await evaluaciones.detalle({ tipo: 'tutor', usuarioId: e.tutor.id }, evaluacionId);
      expect(v.soloLectura).toBe(true);
      expect(v.permisos.gestion).toBe(false);
      await expect(banco.deAsignatura(e.tutor.id, e.asignaturaId)).resolves.toMatchObject({ soloLectura: true });
      await expect(evaluaciones.detalle(gestion, evaluacionId)).resolves.toBeDefined();
    }
    // Cancelado: el tutor no ve nada; administración sí, en solo lectura.
    await poner(e, 'cancelada');
    expect(await codigo(evaluaciones.detalle({ tipo: 'tutor', usuarioId: e.tutor.id }, evaluacionId))).toBe('no-encontrado');
    expect(await codigo(evaluaciones.deAsignaturaParaTutor(e.tutor.id, e.asignaturaId))).toBe('no-encontrado');
    expect(await codigo(banco.deAsignatura(e.tutor.id, e.asignaturaId))).toBe('no-encontrado');
    expect(await codigo(evaluaciones.crear(e.tutor, e.asignaturaId, dtoEv()))).toBe('no-encontrado');
    const g = await evaluaciones.detalle(gestion, evaluacionId);
    expect(g.soloLectura).toBe(true);
    await expect(evaluaciones.deCursoParaGestion(e.cursoId, undefined)).resolves.toBeDefined();
    expect(await codigo(evaluaciones.deCursoParaGestion(e.cursoId, []))).toBe('no-encontrado'); // coordinador de otro programa
    expect(await codigo(evaluaciones.detalle({ tipo: 'gestion', programas: [] }, evaluacionId))).toBe('no-encontrado');
    expect(await codigo(rendicion.detalle(e.estudiantes[0]!.estudianteId, evaluacionId))).toBe('no-encontrado');
  });

  // ------------------------------------------------------------------------------- rendición

  it('no se inicia antes de la apertura ni fuera de En curso; el borrador no existe para el estudiante', async () => {
    const e = await escenario(1);
    const est = e.estudiantes[0]!;
    const futura = await publicada(e, { fechaPublicacion: en(-HORA), fechaApertura: en(HORA), fechaCierre: en(DIA) });
    // Visible por su fecha de publicación (D-189), pero no se rinde hasta abrir.
    const detalle = await rendicion.detalle(est.estudianteId, futura.evaluacionId);
    expect(detalle).toMatchObject({ disponibilidad: 'programada', puedeIniciar: false, motivoSinInicio: 'programada' });
    expect(await codigo(rendicion.iniciar(est.actor, futura.evaluacionId, new Date()))).toBe('evaluacion-no-abierta');
    // Con la apertura en el pasado (el instante de recepción) sí abre.
    await expect(rendicion.iniciar(est.actor, futura.evaluacionId, new Date(Date.now() + 2 * HORA))).resolves.toBeDefined();

    // Sin publicar o con la publicación en el futuro, el estudiante no la ve.
    const borrador = await evaluaciones.crear(e.tutor, e.asignaturaId, dtoEv());
    expect(await codigo(rendicion.detalle(est.estudianteId, borrador.id))).toBe('no-encontrado');
    expect(await codigo(rendicion.iniciar(est.actor, borrador.id, new Date()))).toBe('no-encontrado');
    const oculta = await publicada(e, { fechaPublicacion: en(2 * HORA), fechaApertura: en(3 * HORA), fechaCierre: en(DIA) });
    expect(await codigo(rendicion.detalle(est.estudianteId, oculta.evaluacionId))).toBe('no-encontrado');
    const lista = await rendicion.mias(est.estudianteId);
    const curso = lista.cursos.find((c) => c.id === e.cursoId)!;
    expect(curso.evaluaciones.map((x) => x.id)).toContain(futura.evaluacionId);
    expect(curso.evaluaciones.map((x) => x.id)).not.toContain(oculta.evaluacionId);

    const abierta = await publicada(e);
    await poner(e, 'preparacion');
    expect(await codigo(rendicion.iniciar(est.actor, abierta.evaluacionId, new Date()))).toBe('curso-no-iniciado');
    for (const estado of ['suspendida', 'cerrada'] as const) {
      await poner(e, estado);
      // Con el curso Finalizado las matrículas pasan a Finalizada (D-094): la persona sigue viendo su curso, en solo lectura.
      if (estado === 'cerrada') await prisma.matricula.updateMany({ where: { convocatoriaId: e.convocatoriaId }, data: { estado: 'finalizada', finalizadaEn: new Date() } });
      expect(await codigo(rendicion.iniciar(est.actor, abierta.evaluacionId, new Date()))).toBe('evaluaciones-solo-lectura');
    }
    await poner(e, 'cancelada');
    expect(await codigo(rendicion.iniciar(est.actor, abierta.evaluacionId, new Date()))).toBe('no-encontrado');
    expect(await codigo(rendicion.detalle(est.estudianteId, abierta.evaluacionId))).toBe('no-encontrado');
  });

  it('un estudiante sin matrícula en el curso no la ve; tras el cierre general no se inicia', async () => {
    const e = await escenario(1);
    const fuera = await escenario(1, 5);
    const { evaluacionId } = await publicada(e);
    expect(await codigo(rendicion.detalle(fuera.estudiantes[0]!.estudianteId, evaluacionId))).toBe('no-encontrado');
    expect(await codigo(rendicion.iniciar(fuera.estudiantes[0]!.actor, evaluacionId, new Date()))).toBe('no-encontrado');
    expect(await codigo(rendicion.iniciar(e.estudiantes[0]!.actor, evaluacionId, new Date(Date.now() + 2 * DIA)))).toBe('evaluacion-cerrada');
  });

  it('el doble inicio concurrente deja un solo intento; retomar devuelve el mismo; respeta el máximo de intentos', async () => {
    const e = await escenario(1);
    const est = e.estudiantes[0]!;
    const { evaluacionId } = await publicada(e, { intentosMaximos: 1 });
    const resultados = await Promise.allSettled([rendicion.iniciar(est.actor, evaluacionId, new Date()), rendicion.iniciar(est.actor, evaluacionId, new Date()), rendicion.iniciar(est.actor, evaluacionId, new Date())]);
    expect(resultados.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled', 'fulfilled']);
    const ids = new Set(resultados.map((r) => (r as PromiseFulfilledResult<Awaited<ReturnType<typeof rendicion.iniciar>>>).value.intento.id));
    expect(ids.size).toBe(1);
    expect(await prisma.intentoEvaluacion.count({ where: { evaluacionId, matriculaId: est.matriculaId } })).toBe(1);
    const retomado = await rendicion.iniciar(est.actor, evaluacionId, new Date());
    expect(retomado.retomado).toBe(true);
    expect(retomado.intento.id).toBe([...ids][0]);

    // Se envía y, con 1 intento, no hay otro.
    await rendicion.enviar(est.actor, retomado.intento.id, new Date());
    expect(await codigo(rendicion.iniciar(est.actor, evaluacionId, new Date()))).toBe('intentos-agotados');
    const d = await rendicion.detalle(est.estudianteId, evaluacionId);
    expect(d).toMatchObject({ intentosUsados: 1, puedeIniciar: false, motivoSinInicio: 'intentos-agotados', intentoEnCursoId: null });
    expect(await auditorias('evaluacion.intento_iniciado', retomado.intento.id)).toBe(1);
    expect(await auditorias('evaluacion.intento_enviado', retomado.intento.id)).toBe(1);
  });

  it('ninguna respuesta al estudiante lleva `correcta` mientras D-196 no lo permita', async () => {
    const e = await escenario(1);
    const est = e.estudiantes[0]!;
    const { evaluacionId } = await publicada(e); // revisión por defecto: al publicar (oculto en la fase A)
    const iniciado = await rendicion.iniciar(est.actor, evaluacionId, new Date());
    const contiene = (x: unknown) => /"(correcta|acerto)"/.test(JSON.stringify(x));
    expect(contiene(iniciado)).toBe(false);
    expect(contiene(await rendicion.mias(est.estudianteId))).toBe(false);
    expect(contiene(await rendicion.detalle(est.estudianteId, evaluacionId))).toBe(false);
    const preguntas = await filasIntento(iniciado.intento.id);
    const resp = await rendicion.responder(est.actor, iniciado.intento.id, preguntas[0]!.id, { opcionIds: await correctasDe(preguntas[0]!.id) }, new Date());
    expect(contiene(resp)).toBe(false);
    expect(contiene(await rendicion.intento(est.estudianteId, iniciado.intento.id))).toBe(false);
    const enviado = await rendicion.enviar(est.actor, iniciado.intento.id, new Date());
    expect(contiene(enviado)).toBe(false);
    // Finalizado con revisión «al publicar» (aún sin fase B): nada de preguntas, respuestas ni aciertos.
    const final = await rendicion.intento(est.estudianteId, iniciado.intento.id);
    expect(final.intento).toMatchObject({ estado: 'finalizado', revision: { respuestas: false, aciertos: false, correctas: false }, preguntas: [] });
    expect(contiene(final)).toBe(false);
    // Tampoco la nota automática ni los puntos: son un borrador del tutor.
    expect(JSON.stringify(final)).not.toMatch(/nota|puntosObtenidos|puntosPosibles/i);
  });

  it('D-196: «al enviar» muestra respuestas, aciertos y correctas solo con el intento finalizado; «al cierre» espera al cierre general', async () => {
    const e = await escenario(2);
    const [a, b] = e.estudiantes as [(typeof e.estudiantes)[0], (typeof e.estudiantes)[0]];
    const { evaluacionId } = await publicada(e, { verRespuestas: 'al_enviar', verAciertos: 'al_enviar', verCorrectas: 'al_enviar' });
    const i = await rendicion.iniciar(a.actor, evaluacionId, new Date());
    const filas = await filasIntento(i.intento.id);
    await rendicion.responder(a.actor, i.intento.id, filas[0]!.id, { opcionIds: await correctasDe(filas[0]!.id) }, new Date());
    await rendicion.responder(a.actor, i.intento.id, filas[2]!.id, { opcionIds: await incorrectasDe(filas[2]!.id) }, new Date());
    const durante = await rendicion.intento(a.estudianteId, i.intento.id);
    expect(JSON.stringify(durante)).not.toContain('"correcta"');
    expect(JSON.stringify(durante)).not.toContain('acerto');
    await rendicion.enviar(a.actor, i.intento.id, new Date());
    // D-205: respuestas y aciertos tras cada envío; las correctas, solo cuando ya no queden intentos (1 de 2 usado: todavía no).
    const revisado = await rendicion.intento(a.estudianteId, i.intento.id);
    expect(revisado.intento.revision).toEqual({ respuestas: true, aciertos: true, correctas: false });
    expect(revisado.intento.preguntas.map((p) => p.acerto)).toEqual([true, false, false]);
    expect(JSON.stringify(revisado.intento.preguntas)).not.toContain('"correcta"');
    expect(revisado.intento.preguntas[0]!.respuesta?.opcionIds).toHaveLength(1);
    expect(revisado.intento.preguntas[1]!.respondida).toBe(false);
    // Con el segundo intento EN CURSO (agotaría los intentos) el primero sigue sin mostrar las correctas.
    const segundo = await rendicion.iniciar(a.actor, evaluacionId, new Date());
    expect((await rendicion.intento(a.estudianteId, i.intento.id)).intento.revision.correctas).toBe(false);
    await rendicion.enviar(a.actor, segundo.intento.id, new Date());
    // Intentos agotados y ninguno en curso: ya se ven las correctas, en ambos intentos.
    const agotado = await rendicion.intento(a.estudianteId, i.intento.id);
    expect(agotado.intento.revision).toEqual({ respuestas: true, aciertos: true, correctas: true });
    expect(agotado.intento.preguntas[0]!.opciones.filter((o) => o.correcta).length).toBe(1);

    // «Al cierre»: aunque ya envió, hasta que cierre la evaluación no ve nada.
    const cierre = await publicada(e, { verRespuestas: 'al_cierre', verAciertos: 'al_cierre', verCorrectas: 'al_cierre' });
    const j = await rendicion.iniciar(b.actor, cierre.evaluacionId, new Date());
    await rendicion.enviar(b.actor, j.intento.id, new Date());
    const antes = await rendicion.intento(b.estudianteId, j.intento.id, new Date());
    expect(antes.intento.revision).toEqual({ respuestas: false, aciertos: false, correctas: false });
    expect(antes.intento.preguntas).toEqual([]);
    const despues = await rendicion.intento(b.estudianteId, j.intento.id, new Date(Date.now() + 2 * DIA));
    expect(despues.intento.revision.correctas).toBe(true);
    // Otro estudiante no ve el intento ajeno (404) aunque conozca el id.
    expect(await codigo(rendicion.intento(a.estudianteId, j.intento.id))).toBe('no-encontrado');
    // D-205: con «al enviar» y la evaluación ya cerrada se ven las correctas aunque queden intentos sin usar.
    const alEnviar = await publicada(e, { verCorrectas: 'al_enviar' });
    const k = await rendicion.iniciar(b.actor, alEnviar.evaluacionId, new Date());
    await rendicion.enviar(b.actor, k.intento.id, new Date());
    expect((await rendicion.intento(b.estudianteId, k.intento.id, new Date())).intento.revision.correctas).toBe(false);
    expect((await rendicion.intento(b.estudianteId, k.intento.id, new Date(Date.now() + 2 * DIA))).intento.revision.correctas).toBe(true);
  });

  it('respuestas: validación, guardado y rechazo tras el límite (D-192) con cierre por tiempo en el límite exacto', async () => {
    const e = await escenario(2);
    const [a, ajeno] = e.estudiantes as [(typeof e.estudiantes)[0], (typeof e.estudiantes)[0]];
    const { evaluacionId } = await publicada(e, { duracionMinutos: 1 });
    const i = await rendicion.iniciar(a.actor, evaluacionId, new Date());
    const intento = await prisma.intentoEvaluacion.findUniqueOrThrow({ where: { id: i.intento.id } });
    expect(intento.limiteEn.getTime() - intento.iniciadoEn.getTime()).toBe(MIN);
    const filas = await filasIntento(i.intento.id);
    const buenas = await correctasDe(filas[0]!.id);
    const mal = await incorrectasDe(filas[0]!.id);
    expect(await codigo(rendicion.responder(a.actor, i.intento.id, filas[0]!.id, { opcionIds: ['inventada'] }, new Date()))).toBe('opciones-invalidas');
    expect(await codigo(rendicion.responder(a.actor, i.intento.id, filas[0]!.id, { opcionIds: [...buenas, mal[0]!] }, new Date()))).toBe('opciones-invalidas'); // única: una sola
    expect(await codigo(rendicion.responder(a.actor, i.intento.id, 'no-existe', { opcionIds: [] }, new Date()))).toBe('no-encontrado');
    // Un intento ajeno es un 404 aunque se conozcan los ids.
    expect(await codigo(rendicion.responder(ajeno.actor, i.intento.id, filas[0]!.id, { opcionIds: buenas }, new Date()))).toBe('no-encontrado');
    expect(await codigo(rendicion.enviar(ajeno.actor, i.intento.id, new Date()))).toBe('no-encontrado');
    expect(await codigo(rendicion.avanzar(ajeno.actor, i.intento.id, new Date()))).toBe('no-encontrado');

    const guardada = await rendicion.responder(a.actor, i.intento.id, filas[0]!.id, { opcionIds: mal.slice(0, 1) }, new Date());
    expect(guardada.respondida).toBe(true);
    await rendicion.responder(a.actor, i.intento.id, filas[0]!.id, { opcionIds: buenas }, new Date()); // reemplaza
    await rendicion.responder(a.actor, i.intento.id, filas[1]!.id, { opcionIds: await correctasDe(filas[1]!.id) }, new Date(intento.limiteEn.getTime() - 1)); // justo antes
    // En el instante del límite: 409 y el intento se cierra con lo guardado; finalizadoEn = limiteEn.
    expect(await codigo(rendicion.responder(a.actor, i.intento.id, filas[2]!.id, { opcionIds: await correctasDe(filas[2]!.id) }, intento.limiteEn))).toBe('tiempo-agotado');
    const cerrado = await prisma.intentoEvaluacion.findUniqueOrThrow({ where: { id: i.intento.id } });
    expect(cerrado).toMatchObject({ estado: 'finalizado', origenFin: 'tiempo' });
    expect(cerrado.finalizadoEn!.getTime()).toBe(intento.limiteEn.getTime());
    // 2 + 3 de 6 puntos = 83,33; la tercera, rechazada, vale 0.
    expect(Number(cerrado.puntosObtenidos)).toBe(5);
    expect(Number(cerrado.notaAutomatica)).toBe(83.33);
    expect(await codigo(rendicion.responder(a.actor, i.intento.id, filas[2]!.id, { opcionIds: [] }, new Date()))).toBe('intento-finalizado');
    expect(await auditorias('evaluacion.intento_cerrado_automaticamente', i.intento.id)).toBe(1);
    // La base tampoco admite escribir respuestas ni tocar un intento finalizado.
    await expect(prisma.respuestaIntento.updateMany({ where: { preguntaIntentoId: filas[0]!.id }, data: { opcionesElegidas: [] } })).rejects.toThrow();
    await expect(prisma.intentoEvaluacion.update({ where: { id: i.intento.id }, data: { pendienteRevision: true } })).rejects.toThrow();
    await expect(prisma.preguntaIntento.updateMany({ where: { intentoId: i.intento.id }, data: { puntos: 99 } })).rejects.toThrow();
  });

  it('el barrido cierra los intentos vencidos con finalizadoEn = límite, respeta el envío manual y no bloquea por obligatorias', async () => {
    const e = await escenario(3);
    const [a, b, c] = e.estudiantes as [(typeof e.estudiantes)[0], (typeof e.estudiantes)[0], (typeof e.estudiantes)[0]];
    const { evaluacionId } = await publicada(e, { duracionMinutos: 5 }, [true, false, false]);
    const ia = await rendicion.iniciar(a.actor, evaluacionId, new Date());
    const ib = await rendicion.iniciar(b.actor, evaluacionId, new Date());
    const ic = await rendicion.iniciar(c.actor, evaluacionId, new Date());
    const fb = await filasIntento(ib.intento.id);
    await rendicion.responder(b.actor, ib.intento.id, fb[0]!.id, { opcionIds: await correctasDe(fb[0]!.id) }, new Date());
    const enviadoB = await rendicion.enviar(b.actor, ib.intento.id, new Date()); // envío manual antes del barrido
    expect(enviadoB.resumen).toEqual({ total: 3, respondidas: 1, sinResponder: 2 });
    const fa = await filasIntento(ia.intento.id);
    await rendicion.responder(a.actor, ia.intento.id, fa[1]!.id, { opcionIds: await correctasDe(fa[1]!.id) }, new Date());
    // El intento de `a` tiene una obligatoria sin responder: el envío manual se bloquea…
    try {
      await rendicion.enviar(a.actor, ia.intento.id, new Date());
      throw new Error('Se esperaba un error');
    } catch (error) {
      expect(error).toBeInstanceOf(ConflictException);
      expect((error as ConflictException).getResponse()).toMatchObject({ error: 'obligatorias-sin-responder', faltantes: [fa[0]!.ordenMostrado] });
    }
    expect(await prisma.intentoEvaluacion.count({ where: { id: ia.intento.id, estado: 'en_curso' } })).toBe(1);

    // …pero el barrido (cierre automático) finaliza igual, sin tocar el intento ya enviado.
    // Se barren solo los intentos de esta prueba (con el mismo margen del barrido): `cerrarVencidos` cerraría los de otras suites.
    const barrer = async (ahora: Date, ids: string[]) => {
      let n = 0;
      for (const id of ids) if (await rendicion.cerrarSiVencido(id, ahora, MARGEN_BARRIDO_MS)) n += 1;
      return n;
    };
    const propios = [ia, ib, ic].map((x) => x.intento.id);
    expect(await barrer(new Date(), propios)).toBe(0);
    const reloj = new Date(Date.now() + 6 * MIN);
    const cerrados = await barrer(reloj, propios);
    expect(cerrados).toBe(2);
    const [da, db, dc] = await Promise.all([ia, ib, ic].map((x) => prisma.intentoEvaluacion.findUniqueOrThrow({ where: { id: x.intento.id } })));
    expect(da).toMatchObject({ estado: 'finalizado', origenFin: 'tiempo' });
    expect(da!.finalizadoEn!.getTime()).toBe(da!.limiteEn.getTime());
    expect(db).toMatchObject({ estado: 'finalizado', origenFin: 'estudiante' });
    expect(db!.finalizadoEn!.getTime()).toBeLessThan(db!.limiteEn.getTime());
    expect(dc).toMatchObject({ estado: 'finalizado', origenFin: 'tiempo', puntosObtenidos: expect.anything() });
    expect(Number(dc!.notaAutomatica)).toBe(0);
    expect(await barrer(reloj, propios)).toBe(0); // idempotente

    // Lo no respondido vale 0 y queda marcado: respuesta vacía con 0 puntos.
    const respuestas = await prisma.respuestaIntento.findMany({ where: { preguntaIntento: { intentoId: ic.intento.id } }, select: { opcionesElegidas: true, puntosObtenidos: true, correcta: true } });
    expect(respuestas).toHaveLength(3);
    expect(respuestas.every((r) => r.opcionesElegidas.length === 0 && Number(r.puntosObtenidos) === 0 && r.correcta === false)).toBe(true);
    // El intento de `a` conserva lo guardado antes del límite (3 de 6 puntos: la múltiple).
    expect(Number(da!.puntosObtenidos)).toBe(3);
    expect(Number(da!.notaAutomatica)).toBe(50);
    // El cierre general: con el límite recortado por el cierre, el origen es `cierre_general`.
    const corta = await publicada(e, { duracionMinutos: 480, fechaCierre: en(2 * HORA) });
    const id = await rendicion.iniciar(a.actor, corta.evaluacionId, new Date());
    const limite = (await prisma.intentoEvaluacion.findUniqueOrThrow({ where: { id: id.intento.id } })).limiteEn;
    const ev = await prisma.evaluacion.findUniqueOrThrow({ where: { id: corta.evaluacionId } });
    expect(limite.getTime()).toBe(ev.cierreVigente.getTime());
    await barrer(new Date(limite.getTime() + 1), [id.intento.id]);
    // El barrido espera 35 s tras el límite (una escritura recibida antes del límite alcanza a confirmarse, ClamAV incluido): aún sin cerrar.
    expect(await prisma.intentoEvaluacion.findUniqueOrThrow({ where: { id: id.intento.id } })).toMatchObject({ estado: 'en_curso' });
    await barrer(new Date(limite.getTime() + MARGEN_BARRIDO_MS), [id.intento.id]);
    expect(await prisma.intentoEvaluacion.findUniqueOrThrow({ where: { id: id.intento.id } })).toMatchObject({ estado: 'finalizado', origenFin: 'cierre_general' });
  });

  it('una lectura de un intento vencido lo cierra antes de mostrarlo', async () => {
    const e = await escenario(1);
    const est = e.estudiantes[0]!;
    const { evaluacionId } = await publicada(e, { duracionMinutos: 2 });
    const i = await rendicion.iniciar(est.actor, evaluacionId, new Date());
    const vista = await rendicion.intento(est.estudianteId, i.intento.id, new Date(Date.now() + 3 * MIN));
    expect(vista.intento).toMatchObject({ estado: 'finalizado', origenFin: 'tiempo' });
    // Iniciar de nuevo tras vencer: el vencido se cierra y empieza el intento 2.
    const otra = await publicada(e, { duracionMinutos: 1, intentosMaximos: 2 });
    const x = await rendicion.iniciar(est.actor, otra.evaluacionId, new Date());
    const siguiente = await rendicion.iniciar(est.actor, otra.evaluacionId, new Date(Date.now() + 2 * MIN));
    expect(siguiente.retomado).toBe(false);
    expect(siguiente.intento.numero).toBe(2);
    expect((await prisma.intentoEvaluacion.findUniqueOrThrow({ where: { id: x.intento.id } })).estado).toBe('finalizado');
  });

  it('navegación secuencial: solo la pregunta actual, sin volver atrás; una obligatoria sin responder impide avanzar', async () => {
    const e = await escenario(1);
    const est = e.estudiantes[0]!;
    const { evaluacionId } = await publicada(e, { navegacion: 'secuencial' }, [true, false, false]);
    const i = await rendicion.iniciar(est.actor, evaluacionId, new Date());
    expect(i.intento).toMatchObject({ navegacion: 'secuencial', preguntaActual: 1, totalPreguntas: 3 });
    expect(i.intento.preguntas).toHaveLength(1);
    expect(i.intento.preguntas[0]!.orden).toBe(1);
    const filas = await filasIntento(i.intento.id);
    // Otra pregunta que no es la actual no se responde.
    expect(await codigo(rendicion.responder(est.actor, i.intento.id, filas[1]!.id, { opcionIds: await correctasDe(filas[1]!.id) }, new Date()))).toBe('pregunta-no-disponible');
    // La obligatoria sin responder impide avanzar.
    expect(await codigo(rendicion.avanzar(est.actor, i.intento.id, new Date()))).toBe('obligatoria-sin-responder');
    await rendicion.responder(est.actor, i.intento.id, filas[0]!.id, { opcionIds: await correctasDe(filas[0]!.id) }, new Date());
    const dos = await rendicion.avanzar(est.actor, i.intento.id, new Date());
    expect(dos.intento).toMatchObject({ preguntaActual: 2 });
    expect(dos.intento.preguntas.map((p) => p.orden)).toEqual([2]);
    // No se vuelve a la anterior.
    expect(await codigo(rendicion.responder(est.actor, i.intento.id, filas[0]!.id, { opcionIds: [] }, new Date()))).toBe('pregunta-no-disponible');
    const tres = await rendicion.avanzar(est.actor, i.intento.id, new Date());
    expect(tres.intento.preguntaActual).toBe(3);
    expect(await codigo(rendicion.avanzar(est.actor, i.intento.id, new Date()))).toBe('ultima-pregunta');
    const fin = await rendicion.enviar(est.actor, i.intento.id, new Date());
    expect(fin.resumen).toEqual({ total: 3, respondidas: 1, sinResponder: 2 });
    // En la navegación libre, avanzar no aplica.
    const libre = await publicada(e, { navegacion: 'libre' });
    const l = await rendicion.iniciar(est.actor, libre.evaluacionId, new Date());
    expect(l.intento.preguntas).toHaveLength(3);
    expect(await codigo(rendicion.avanzar(est.actor, l.intento.id, new Date()))).toBe('navegacion-libre');
  });

  it('D-208: en secuencial se envía en cualquier momento; solo bloquean las obligatorias ya vistas', async () => {
    const e = await escenario(1);
    const est = e.estudiantes[0]!;
    // Obligatorias: 1 y 3. En la pregunta 1 (vista, sin responder) el envío se bloquea.
    const { evaluacionId } = await publicada(e, { navegacion: 'secuencial' }, [true, false, true]);
    const i = await rendicion.iniciar(est.actor, evaluacionId, new Date());
    const filas = await filasIntento(i.intento.id);
    try {
      await rendicion.enviar(est.actor, i.intento.id, new Date());
      throw new Error('Se esperaba un error');
    } catch (error) {
      expect(error).toBeInstanceOf(ConflictException);
      expect((error as ConflictException).getResponse()).toMatchObject({ error: 'obligatorias-sin-responder', faltantes: [filas[0]!.ordenMostrado] });
    }
    // Respondida la 1, la 3 (obligatoria, aún no vista) no bloquea y vale 0.
    await rendicion.responder(est.actor, i.intento.id, filas[0]!.id, { opcionIds: await correctasDe(filas[0]!.id) }, new Date());
    const fin = await rendicion.enviar(est.actor, i.intento.id, new Date());
    expect(fin.resumen).toEqual({ total: 3, respondidas: 1, sinResponder: 2 });
  });

  it('puntuación: única exacta, múltiple todo o nada, verdadero/falso; la nota es sobre 100 con centésimas', async () => {
    const e = await escenario(3);
    const [a, b, c] = e.estudiantes as [(typeof e.estudiantes)[0], (typeof e.estudiantes)[0], (typeof e.estudiantes)[0]];
    const { evaluacionId } = await publicada(e);
    const rendir = async (est: typeof a, plan: ('bien' | 'mal' | 'parcial' | 'nada')[]) => {
      const i = await rendicion.iniciar(est.actor, evaluacionId, new Date());
      const filas = await filasIntento(i.intento.id);
      for (const [idx, f] of filas.entries()) {
        const buenas = await correctasDe(f.id);
        const malas = await incorrectasDe(f.id);
        const opcionIds = { bien: buenas, mal: malas.slice(0, 1), parcial: buenas.slice(0, 1), nada: [] as string[] }[plan[idx]!];
        if (plan[idx] !== 'nada') await rendicion.responder(est.actor, i.intento.id, f.id, { opcionIds }, new Date());
      }
      await rendicion.enviar(est.actor, i.intento.id, new Date());
      return prisma.intentoEvaluacion.findUniqueOrThrow({ where: { id: i.intento.id } });
    };
    // El orden mostrado puede ser aleatorio solo si está configurado: aquí es el de la lista (única 2, múltiple 3, V/F 1).
    const perfecto = await rendir(a, ['bien', 'bien', 'bien']);
    expect([Number(perfecto.puntosObtenidos), Number(perfecto.puntosPosibles), Number(perfecto.notaAutomatica)]).toEqual([6, 6, 100]);
    const parcial = await rendir(b, ['bien', 'parcial', 'mal']); // la múltiple a medias vale 0
    expect([Number(parcial.puntosObtenidos), Number(parcial.notaAutomatica)]).toEqual([2, 33.33]);
    const nada = await rendir(c, ['nada', 'mal', 'bien']);
    expect([Number(nada.puntosObtenidos), Number(nada.notaAutomatica)]).toEqual([1, 16.67]);
    const lista = await evaluaciones.intentos({ tipo: 'tutor', usuarioId: e.tutor.id }, evaluacionId);
    expect(lista.intentos).toHaveLength(3);
    expect(lista.intentos.every((x) => x.estado === 'finalizado' && x.notaAutomatica !== null && !x.pendienteRevision)).toBe(true);
    const detalle = await evaluaciones.detalleDeIntento({ tipo: 'tutor', usuarioId: e.tutor.id }, perfecto.id);
    expect(detalle.notaAutomatica).toBe(100);
    expect(detalle.preguntas.every((p) => p.correcta === true && p.opciones.some((o) => o.correcta))).toBe(true);
    // El tutor sin alcance y el coordinador de otro programa no ven los intentos.
    expect(await codigo(evaluaciones.intentos({ tipo: 'tutor', usuarioId: e.otroTutor.id }, evaluacionId))).toBe('no-encontrado');
    expect(await codigo(evaluaciones.detalleDeIntento({ tipo: 'tutor', usuarioId: e.otroTutor.id }, perfecto.id))).toBe('no-encontrado');
    expect(await codigo(evaluaciones.detalleDeIntento({ tipo: 'gestion', programas: [] }, perfecto.id))).toBe('no-encontrado');
    await expect(evaluaciones.detalleDeIntento({ tipo: 'gestion', programas: undefined }, perfecto.id)).resolves.toBeDefined();
  });

  it('editar una pregunta del banco no cambia un intento ya hecho; el orden de preguntas y opciones queda fijado por intento', async () => {
    const e = await escenario(2);
    const [a, b] = e.estudiantes as [(typeof e.estudiantes)[0], (typeof e.estudiantes)[0]];
    const { evaluacionId, preguntas } = await publicada(e, { ordenAleatorioPreguntas: true, ordenAleatorioOpciones: true });
    const i = await rendicion.iniciar(a.actor, evaluacionId, new Date());
    const antes = JSON.stringify(i.intento.preguntas);
    await banco.editar(e.tutor, preguntas[0]!.id, { ...unica(), enunciado: 'Enunciado cambiado después', motivo: 'Cambio' });
    await banco.archivar(e.tutor, preguntas[1]!.id);
    const despues = await rendicion.intento(a.estudianteId, i.intento.id);
    expect(JSON.stringify(despues.intento.preguntas)).toBe(antes);
    expect(despues.intento.preguntas.some((p) => p.enunciado === 'Enunciado cambiado después')).toBe(false);
    // Un intento nuevo de la misma evaluación sigue usando la versión fijada (D-187), también con una pregunta archivada.
    const j = await rendicion.iniciar(b.actor, evaluacionId, new Date());
    expect(j.intento.preguntas.some((p) => p.enunciado === 'Enunciado cambiado después')).toBe(false);
    expect(j.intento.totalPreguntas).toBe(3);
    // Las opciones de V/F no se barajan.
    const vfp = j.intento.preguntas.find((p) => p.tipo === 'verdadero_falso')!;
    expect(vfp.opciones.map((o) => o.texto)).toEqual(['Verdadero', 'Falso']);
    // El intento guarda su orden: leerlo de nuevo da el mismo.
    const otraVez = await rendicion.intento(b.estudianteId, j.intento.id);
    expect(otraVez.intento.preguntas.map((p) => p.id)).toEqual(j.intento.preguntas.map((p) => p.id));
  });

  it('el estado del curso gobierna también el envío manual: con el curso Suspendido no se envía', async () => {
    const e = await escenario(1);
    const est = e.estudiantes[0]!;
    const { evaluacionId } = await publicada(e);
    const i = await rendicion.iniciar(est.actor, evaluacionId, new Date());
    await poner(e, 'suspendida');
    expect(await codigo(rendicion.enviar(est.actor, i.intento.id, new Date()))).toBe('evaluaciones-solo-lectura');
    expect(await prisma.intentoEvaluacion.count({ where: { id: i.intento.id, estado: 'en_curso' } })).toBe(1);
  });

  it('D-207: al suspender, finalizar o cancelar el curso se cierran los intentos en curso con lo guardado, auditados', async () => {
    for (const transicion of ['suspender', 'cerrar', 'cancelar'] as const) {
      const e = await escenario(2);
      const [a, b] = e.estudiantes as [(typeof e.estudiantes)[0], (typeof e.estudiantes)[0]];
      const { evaluacionId } = await publicada(e);
      const ia = await rendicion.iniciar(a.actor, evaluacionId, new Date());
      const ib = await rendicion.iniciar(b.actor, evaluacionId, new Date());
      const enviado = await rendicion.enviar(b.actor, ib.intento.id, new Date()); // ya enviado: no se toca
      const fa = await filasIntento(ia.intento.id);
      await rendicion.responder(a.actor, ia.intento.id, fa[0]!.id, { opcionIds: await correctasDe(fa[0]!.id) }, new Date());
      const antes = Date.now();
      await convocatorias.cambiarEstado(admin, e.convocatoriaId, transicion, 'Motivo de prueba D-207');
      const da = await prisma.intentoEvaluacion.findUniqueOrThrow({ where: { id: ia.intento.id } });
      expect(da).toMatchObject({ estado: 'finalizado', origenFin: 'sistema' });
      expect(da.finalizadoEn!.getTime()).toBeGreaterThanOrEqual(antes - 1000);
      expect(da.finalizadoEn!.getTime()).toBeLessThanOrEqual(Math.min(Date.now(), da.limiteEn.getTime()));
      expect(Number(da.puntosObtenidos)).toBe(2); // la única de 2 puntos, guardada antes del cambio
      expect(Number(da.notaAutomatica)).toBeCloseTo(33.33, 2);
      const db = await prisma.intentoEvaluacion.findUniqueOrThrow({ where: { id: ib.intento.id } });
      expect(db.origenFin).toBe('estudiante');
      expect(enviado.intento.origenFin).toBe('estudiante');
      const aud = await prisma.auditoria.findFirst({ where: { accion: 'evaluacion.intento_cerrado_automaticamente', recursoId: ia.intento.id } });
      expect(aud).toMatchObject({ actorId: admin.id });
      expect(await auditorias('evaluacion.intento_cerrado_automaticamente', ib.intento.id)).toBe(0);
    }
  });

  it('el límite exacto: con el límite ya pasado en el cambio de estado, finalizadoEn es el límite', async () => {
    const e = await escenario(1);
    const est = e.estudiantes[0]!;
    const { evaluacionId } = await publicada(e, { duracionMinutos: 5 });
    const i = await rendicion.iniciar(est.actor, evaluacionId, new Date(Date.now() - 10 * MIN)); // inició hace 10 min con 5 de duración
    await convocatorias.cambiarEstado(admin, e.convocatoriaId, 'suspender', 'Motivo de prueba D-207');
    const d = await prisma.intentoEvaluacion.findUniqueOrThrow({ where: { id: i.intento.id } });
    expect(d).toMatchObject({ estado: 'finalizado', origenFin: 'sistema' });
    expect(d.finalizadoEn!.getTime()).toBe(d.limiteEn.getTime());
  });

  it('definirPreguntas sin cambios no reescribe filas; la vista de tutor marca el intento vencido sin cerrarlo', async () => {
    const e = await escenario(1);
    const est = e.estudiantes[0]!;
    const ev = await evaluaciones.crear(e.tutor, e.asignaturaId, dtoEv({ duracionMinutos: 5 }));
    const p1 = await banco.crear(e.tutor, e.asignaturaId, unica());
    const dto = { elementos: [{ tipo: 'pregunta' as const, preguntaId: p1.id, puntos: 2, obligatoria: true }] };
    await evaluaciones.definirPreguntas(e.tutor, ev.id, dto);
    const filas = await prisma.preguntaEvaluacion.findMany({ where: { evaluacionId: ev.id }, select: { id: true } });
    const version = (await prisma.evaluacion.findUniqueOrThrow({ where: { id: ev.id } })).version;
    await evaluaciones.definirPreguntas(e.tutor, ev.id, dto);
    expect((await prisma.preguntaEvaluacion.findMany({ where: { evaluacionId: ev.id }, select: { id: true } })).map((f) => f.id)).toEqual(filas.map((f) => f.id));
    expect((await prisma.evaluacion.findUniqueOrThrow({ where: { id: ev.id } })).version).toBe(version);
    await evaluaciones.publicar(e.tutor, ev.id);
    const i = await rendicion.iniciar(est.actor, ev.id, new Date());
    const quien = { tipo: 'tutor' as const, usuarioId: e.tutor.id };
    expect((await evaluaciones.intentos(quien, ev.id)).intentos[0]).toMatchObject({ estado: 'en_curso', vencido: false });
    const tarde = new Date(Date.now() + 10 * MIN);
    expect((await evaluaciones.intentos(quien, ev.id, tarde)).intentos[0]).toMatchObject({ estado: 'en_curso', vencido: true });
    expect((await evaluaciones.detalleDeIntento(quien, i.intento.id, tarde)).vencido).toBe(true);
  });

  it('mias carga en lote y coincide con el detalle; avanzar y el tema creado al copiar se auditan con su actor', async () => {
    const e = await escenario(1);
    const est = e.estudiantes[0]!;
    const a = await publicada(e, { navegacion: 'secuencial' });
    const b = await publicada(e);
    const i = await rendicion.iniciar(est.actor, a.evaluacionId, new Date());
    const lista = (await rendicion.mias(est.estudianteId)).cursos.find((c) => c.id === e.cursoId)!;
    expect(lista.evaluaciones.map((x) => x.id).sort()).toEqual([a.evaluacionId, b.evaluacionId].sort());
    expect(lista.evaluaciones.find((x) => x.id === a.evaluacionId)).toMatchObject({ intentosUsados: 1, intentoEnCursoId: i.intento.id });
    expect(lista.evaluaciones.find((x) => x.id === b.evaluacionId)).toMatchObject({ intentosUsados: 0, intentoEnCursoId: null });
    const detalle = await rendicion.detalle(est.estudianteId, a.evaluacionId);
    const { intentos: _i, instrucciones: _n, curso: _c, calificacion: _k, ...resumen } = detalle;
    expect(resumen).toEqual(lista.evaluaciones.find((x) => x.id === a.evaluacionId));
    // Avanzar queda auditado con el estudiante.
    await rendicion.avanzar(est.actor, i.intento.id, new Date());
    expect(await prisma.auditoria.count({ where: { accion: 'evaluacion.intento_avanzado', recursoId: i.intento.id, actorId: est.estudianteId } })).toBe(1);
    // El tema creado al copiar lleva al tutor como actor.
    const tema = await banco.crearTema(e.tutor, e.asignaturaId, { nombre: `Tema copia ${contador}` });
    const origen = await banco.crear(e.tutor, e.asignaturaId, { ...unica(), temaId: tema.id });
    const { copiadas } = await banco.copiar(e.tutor, e.otraAsignaturaId, [origen.id]);
    const creado = await prisma.auditoria.findFirst({ where: { accion: 'tema_pregunta.creado', recursoId: copiadas[0]!.tema!.id } });
    expect(creado).toMatchObject({ actorId: e.tutor.id });
  });

  it('registrarDisponibilidad: registra abierta y cerrada de forma idempotente (publicada, abierta y cerrada)', async () => {
    const e = await escenario(0);
    const cerrada = await publicada(e, { fechaPublicacion: en(-3 * HORA), fechaApertura: en(-2 * HORA), fechaCierre: en(HORA) });
    const programada = await publicada(e, { fechaPublicacion: en(-HORA), fechaApertura: en(2 * HORA), fechaCierre: en(DIA) });
    const abierta = await publicada(e);
    const tipos = async (id: string) => (await prisma.cambioDisponibilidadEvaluacion.findMany({ where: { evaluacionId: id }, select: { tipo: true } })).map((c) => c.tipo).sort();
    // Publicada y abierta ya al publicar: «publicada» y «abierta» (esta la registra la propia publicación).
    expect(await tipos(abierta.evaluacionId)).toEqual(['abierta', 'publicada']);
    expect(await tipos(programada.evaluacionId)).toEqual(['publicada']);
    const reloj = new Date(Date.now() + 2 * HORA + MIN); // la programada ya abrió; la `cerrada` ya cerró
    const primera = await evaluaciones.registrarDisponibilidad(reloj);
    expect(primera.cerradas).toBeGreaterThanOrEqual(1);
    expect(primera.abiertas).toBeGreaterThanOrEqual(1);
    expect(await tipos(programada.evaluacionId)).toEqual(['abierta', 'publicada']);
    expect(await tipos(cerrada.evaluacionId)).toEqual(['abierta', 'cerrada', 'publicada']);
    expect(await tipos(abierta.evaluacionId)).toEqual(['abierta', 'publicada']);
    // Idempotente: nada nuevo para estas evaluaciones, ni duplicados.
    await evaluaciones.registrarDisponibilidad(reloj);
    expect(await tipos(programada.evaluacionId)).toEqual(['abierta', 'publicada']);
    expect(await tipos(cerrada.evaluacionId)).toEqual(['abierta', 'cerrada', 'publicada']);
    const registro = await prisma.cambioDisponibilidadEvaluacion.findFirstOrThrow({ where: { evaluacionId: programada.evaluacionId, tipo: 'abierta' } });
    expect(registro.origen).toBe('sistema');
    expect(registro.efectivoEn.getTime()).toBe((await prisma.evaluacion.findUniqueOrThrow({ where: { id: programada.evaluacionId } })).fechaApertura.getTime());
  });

  it('los ids de las opciones no revelan el orden de creación (UUID aleatorio)', async () => {
    const e = await escenario();
    const p = await banco.crear(e.tutor, e.asignaturaId, unica());
    const filas = await prisma.opcionVersionPregunta.findMany({ where: { version: { preguntaId: p.id } }, orderBy: { orden: 'asc' }, select: { id: true } });
    expect(filas.every((f) => /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(f.id))).toBe(true);
  });
});

import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { jest } from '@jest/globals';
import dotenv from 'dotenv';
import { ArchivosService } from '../archivos/archivos.service.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { localEnZona } from '../comun/zona-horaria.js';
import { ConvocatoriasService } from '../convocatorias/convocatorias.service.js';
import { TutoresService } from '../cursos/tutores.service.js';
import { MatriculasService } from '../matriculas/matriculas.service.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { BancoService } from './banco.service.js';
import { CalificacionesEvaluacionService } from './calificaciones.service.js';
import type { EvaluacionDto, PreguntaDto } from './dto.js';
import { EstadisticasEvaluacionService } from './estadisticas.service.js';
import { EvaluacionesService } from './evaluaciones.service.js';
import { RendicionService } from './rendicion.service.js';

/**
 * Evaluaciones en línea, FASE C (§11.13 y §11.14: preguntas al azar por grupos y estadísticas) contra la base de datos local. Solo con
 * PRUEBAS_BD=true:
 *   PRUEBAS_BD=true pnpm test -- evaluaciones-fase-c
 * Como las suites de las fases A y B: crea sus propios datos ficticios y los borra al terminar. Los usuarios que ACTÚAN son fijos y
 * reutilizables (…pruebas-azar-eval…, upsert por correo) y se dejan inactivos. Para el cierre de la evaluación no se espera: se mueve el
 * cierre. El sorteo usa el azar real (`randomInt`): las pruebas no dependen de qué preguntas salen, sino de que cumplan las reglas.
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

describeBd('Evaluaciones en línea, fase C — preguntas al azar y estadísticas (base local)', () => {
  let prisma: PrismaService;
  let convocatorias: ConvocatoriasService;
  let tutores: TutoresService;
  let matriculas: MatriculasService;
  let banco: BancoService;
  let evaluaciones: EvaluacionesService;
  let rendicion: RendicionService;
  let calificaciones: CalificacionesEvaluacionService;
  let estadisticasSrv: EstadisticasEvaluacionService;
  let archivosSrv: ArchivosService;
  let admin: { id: string; direccionIp: string };
  let carpeta: string;
  const base: { facultadId?: string; programaId?: string; periodoId?: string } = {};
  const sufijo = randomBytes(4).toString('hex');
  const fijos: string[] = [];
  const postulacionesCreadas: string[] = [];
  /** Archivos de prueba que no llegaron a usarse (la fila se creó y el uso se rechazó): se borran al terminar. */
  const archivosSueltos: string[] = [];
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
      console.warn('Limpieza de evaluaciones-fase-c.integracion:', error instanceof Error ? error.message : error);
    }
  }

  const usuarioFijo = async (rol: 'tutor' | 'postulante', correo: string, nombres: string, numero: number) => {
    const u = await prisma.usuario.upsert({
      where: { correo },
      create: {
        tipoIdentificacion: 'cedula',
        numeroIdentificacion: `99000060${String(numero).padStart(2, '0')}`,
        nombres,
        apellidos: 'Pruebas de preguntas al azar',
        correo,
        telefono: '+593990000097',
        roles: { create: [{ rol }] },
      },
      update: { estado: 'activo' },
      select: { id: true },
    });
    fijos.push(u.id);
    return u.id;
  };

  const nuevoEstudiante = async (convocatoriaId: string, indice: number) => {
    const estudianteId = await usuarioFijo('postulante', `estudiante.pruebas-azar-eval.${indice + 1}@correo.example`, `Estudiante${indice + 1}`, indice + 1);
    const p = await prisma.postulacion.create({
      data: { convocatoriaId, postulanteId: estudianteId, estado: 'admitida', datosEnviados: {}, enviadaEn: new Date(), validadaEn: new Date() },
      select: { id: true },
    });
    postulacionesCreadas.push(p.id);
    const cupo = await prisma.asignacionCupo.create({ data: { convocatoriaId, postulacionId: p.id, asignadoPorId: admin.id }, select: { id: true } });
    const archivo = await prisma.archivo.create({
      data: { claveAlmacenamiento: `azar-eval-${sufijo}-${randomBytes(6).toString('hex')}`, nombreOriginal: 'c.pdf', tamano: 1, formato: 'pdf', tipoMime: 'application/pdf', checksum: 'a'.repeat(64), subidoPorId: admin.id },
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
  const escenario = async (n = 0) => {
    contador += 1;
    const vista = await convocatorias.crear(admin, { nombre: `Azar ${sufijo} ${contador}`, descripcion: 'Descripción de integración', programaId: base.programaId!, periodoId: base.periodoId!, cupos: 50 });
    await prisma.convocatoria.update({ where: { id: vista.id }, data: { estado: 'en_curso', ...FECHAS } });
    const curso = await prisma.curso.findUniqueOrThrow({ where: { convocatoriaId: vista.id } });
    const asignatura = await prisma.asignatura.create({ data: { cursoId: curso.id, nombre: 'Redacción' }, select: { id: true } });
    const otraAsignatura = await prisma.asignatura.create({ data: { cursoId: curso.id, nombre: 'Metodología' }, select: { id: true } });
    const tutorId = await usuarioFijo('tutor', 'tutor.pruebas-azar-eval@posgrado.example', 'Tutor', 50);
    await tutores.asignar(admin, curso.id, { tutorId });
    const otroId = await usuarioFijo('tutor', 'tutor2.pruebas-azar-eval@posgrado.example', 'TutorAjeno', 51);
    const estudiantes: Awaited<ReturnType<typeof nuevoEstudiante>>[] = [];
    for (let i = 0; i < n; i += 1) estudiantes.push(await nuevoEstudiante(vista.id, i));
    return { convocatoriaId: vista.id, cursoId: curso.id, asignaturaId: asignatura.id, otraAsignaturaId: otraAsignatura.id, tutor: { id: tutorId, direccionIp: '::1' }, otroTutor: { id: otroId, direccionIp: '::1' }, estudiantes };
  };
  type Escenario = Awaited<ReturnType<typeof escenario>>;
  type Estudiante = Escenario['estudiantes'][number];

  const poner = (e: Escenario, estado: 'preparacion' | 'en_curso' | 'suspendida' | 'cerrada' | 'cancelada') =>
    prisma.convocatoria.update({
      where: { id: e.convocatoriaId },
      data: { estado, estadoAnterior: estado === 'suspendida' ? 'en_curso' : null, cerradaEn: estado === 'cerrada' ? new Date() : null },
    });

  const MODELO = `Modelo-secreto-${sufijo}`;
  const unica = (): PreguntaDto => ({
    tipo: 'seleccion_unica',
    enunciado: `¿Cuál es la capital de Ecuador? (${++contador})`,
    opciones: [{ texto: 'Quito', correcta: true }, { texto: 'Guayaquil', correcta: false }, { texto: 'Cuenca', correcta: false }],
  });
  const corta = (extra: Partial<PreguntaDto> = {}): PreguntaDto => ({
    tipo: 'respuesta_corta',
    enunciado: `Nombra la capital de Ecuador (${++contador})`,
    adjuntos: { formatos: ['pdf'], tamanoMaximoMb: 1, maxArchivos: 2 },
    respuestaModelo: MODELO,
    ...extra,
  });

  const dtoEv = (extra: Partial<EvaluacionDto> = {}): EvaluacionDto => ({
    titulo: `Examen ${++contador}`,
    instrucciones: 'Instrucciones',
    fechaPublicacion: en(-3 * HORA),
    fechaApertura: en(-2 * HORA),
    fechaCierre: en(DIA),
    duracionMinutos: 30,
    intentosMaximos: 2,
    navegacion: 'libre',
    ...extra,
  });

  const correctaDe = async (preguntaIntentoId: string) => {
    const p = await prisma.preguntaIntento.findUniqueOrThrow({ where: { id: preguntaIntentoId }, select: { versionPregunta: { select: { opciones: { where: { correcta: true }, select: { id: true } } } } } });
    return p.versionPregunta.opciones.map((o) => o.id);
  };
  const incorrectaDe = async (preguntaIntentoId: string) => {
    const p = await prisma.preguntaIntento.findUniqueOrThrow({ where: { id: preguntaIntentoId }, select: { versionPregunta: { select: { opciones: { where: { correcta: false }, select: { id: true } } } } } });
    return p.versionPregunta.opciones.map((o) => o.id);
  };

  const vf = (temaId?: string): PreguntaDto => ({ tipo: 'verdadero_falso', enunciado: `La capital de Ecuador es Quito (${++contador})`, verdadera: true, temaId });
  const delTema = (temaId: string): PreguntaDto => ({ ...unica(), temaId });
  const crearPreguntas = async (e: Escenario, n: number, dto: () => PreguntaDto = unica) => {
    const ids: string[] = [];
    for (let i = 0; i < n; i += 1) ids.push((await banco.crear(e.tutor, e.asignaturaId, dto())).id);
    return ids;
  };
  const nuevaEvaluacion = (e: Escenario, extra: Partial<EvaluacionDto> = {}) => evaluaciones.crear(e.tutor, e.asignaturaId, dtoEv(extra));
  const fija = (preguntaId: string, puntos: number, obligatoria = false) => ({ tipo: 'pregunta' as const, preguntaId, puntos, obligatoria });
  const grupo = (g: { preguntaIds?: string[]; temaId?: string; cantidad: number; puntos: number; nombre?: string; obligatoria?: boolean }) => ({ tipo: 'grupo' as const, ...g });

  /** La fotografía de un intento: de cada pregunta, su grupo, sus puntos y si es obligatoria, en el orden mostrado. */
  const fotoDeIntento = async (intentoId: string) =>
    (await prisma.preguntaIntento.findMany({ where: { intentoId }, orderBy: { ordenMostrado: 'asc' }, select: { ordenMostrado: true, grupoAzarId: true, puntos: true, obligatoria: true, versionPregunta: { select: { preguntaId: true } } } })).map((p) => ({
      orden: p.ordenMostrado,
      preguntaId: p.versionPregunta.preguntaId,
      grupoAzarId: p.grupoAzarId,
      puntos: Number(p.puntos),
      obligatoria: p.obligatoria,
    }));

  const iniciar = async (est: Estudiante, evaluacionId: string) => {
    const r = await rendicion.iniciar(est.actor, evaluacionId, new Date());
    return { intentoId: r.intento.id, preguntas: r.intento.preguntas };
  };

  /** Responde una pregunta cerrada del intento (por su pregunta del banco): bien, mal o, con un texto, una abierta. */
  const responder = async (est: Estudiante, intentoId: string, preguntaId: string, respuesta: 'bien' | 'mal' | { texto: string }) => {
    const pi = await prisma.preguntaIntento.findFirstOrThrow({ where: { intentoId, versionPregunta: { preguntaId } }, select: { id: true } });
    const dto = typeof respuesta === 'string' ? { opcionIds: respuesta === 'bien' ? await correctaDe(pi.id) : (await incorrectaDe(pi.id)).slice(0, 1) } : respuesta;
    await rendicion.responder(est.actor, intentoId, pi.id, dto, new Date());
    return pi.id;
  };

  /** Inicia, responde `respuestas` (preguntaId → respuesta; lo que falta queda sin responder) y envía. */
  const rendirCon = async (est: Estudiante, evaluacionId: string, respuestas: Record<string, 'bien' | 'mal' | { texto: string }>) => {
    const { intentoId } = await iniciar(est, evaluacionId);
    for (const [preguntaId, r] of Object.entries(respuestas)) await responder(est, intentoId, preguntaId, r);
    await rendicion.enviar(est.actor, intentoId, new Date());
    return intentoId;
  };

  /** El mensaje con el que la base rechaza lo que hace `accion` (el esquema es la última defensa, más allá del servicio). */
  const rechazoDeBd = async (accion: () => Promise<unknown>): Promise<string> => {
    try {
      await accion();
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
    throw new Error('Se esperaba que la base rechazara la operación');
  };

  /** Cierra la evaluación (cierre vigente ya pasado) sin tocar los intentos. */
  const cerrar = (evaluacionId: string) =>
    prisma.$executeRaw`UPDATE evaluaciones SET fecha_cierre = now() - interval '1 minute', cierre_vigente = now() - interval '1 minute' WHERE id = ${evaluacionId}`;

  const tutorVe = (e: Escenario) => ({ tipo: 'tutor' as const, usuarioId: e.tutor.id });
  const auditorias = (accion: string, recursoId?: string) => prisma.auditoria.count({ where: { accion, ...(recursoId ? { recursoId } : {}) } });

  beforeAll(async () => {
    dotenv.config({ path: '../../.env' });
    dotenv.config({ path: '.env', override: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    carpeta = await mkdtemp(join(tmpdir(), 'evaluaciones-fase-c-'));
    const config = {
      get: (k: string) => (k === 'TIME_ZONE' ? 'America/Guayaquil' : k === 'ALMACENAMIENTO_DIR' ? carpeta : k === 'CLAMAV_HOST' ? process.env.CLAMAV_HOST : k === 'CLAMAV_PORT' ? process.env.CLAMAV_PORT : undefined),
    } as unknown as ConfigService;
    const raiz = await prisma.usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } });
    admin = { id: raiz.id, direccionIp: '::1' };
    const auditoria = new AuditoriaService(prisma);
    tutores = new TutoresService(prisma, auditoria);
    archivosSrv = new ArchivosService(config, auditoria);
    matriculas = new MatriculasService(prisma, auditoria, archivosSrv, new NotificacionesService(prisma), config);
    convocatorias = new ConvocatoriasService(prisma, auditoria, config, matriculas);
    banco = new BancoService(prisma, auditoria);
    evaluaciones = new EvaluacionesService(prisma, auditoria);
    rendicion = new RendicionService(prisma, auditoria, archivosSrv);
    calificaciones = new CalificacionesEvaluacionService(prisma, auditoria, archivosSrv, evaluaciones);
    estadisticasSrv = new EstadisticasEvaluacionService(prisma, evaluaciones);

    const facultad = await prisma.facultad.create({ data: { codigo: `ZF${sufijo}`, nombre: 'Facultad de integración (preguntas al azar)' }, select: { id: true } });
    base.facultadId = facultad.id;
    const programa = await prisma.programa.create({ data: { codigo: `ZF${sufijo}`, nombre: 'Programa de integración (preguntas al azar)', facultadId: facultad.id, modalidad: 'virtual' }, select: { id: true } });
    base.programaId = programa.id;
    const periodo = await prisma.periodoAcademico.create({
      data: { codigo: `ZF${sufijo}`, nombre: 'Período de integración (preguntas al azar)', fechaInicio: new Date('2026-09-01T00:00:00Z'), fechaFin: new Date('2027-08-01T00:00:00Z') },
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
      const preguntasIntentoIds = (await prisma.preguntaIntento.findMany({ where: { intentoId: { in: intentosIds } }, select: { id: true } })).map((x) => x.id);
      const preguntasIds = (await prisma.pregunta.findMany({ where: { asignaturaId: { in: asignaturasIds } }, select: { id: true } })).map((x) => x.id);
      const versionesIds = (await prisma.versionPregunta.findMany({ where: { preguntaId: { in: preguntasIds } }, select: { id: true } })).map((x) => x.id);
      const calificacionesIds = (await prisma.calificacionEvaluacion.findMany({ where: { evaluacionId: { in: evaluacionesIds } }, select: { id: true } })).map((x) => x.id);
      const puntuacionesIds = (await prisma.puntuacionPregunta.findMany({ where: { preguntaIntentoId: { in: preguntasIntentoIds } }, select: { id: true } })).map((x) => x.id);
      const archivosDeRespuesta = (await prisma.archivoRespuesta.findMany({ where: { respuesta: { preguntaIntentoId: { in: preguntasIntentoIds } } }, select: { archivoId: true } })).map((x) => x.archivoId);
      const archivosDeRetro = (await prisma.archivoRetroalimentacionEvaluacion.findMany({ where: { calificacionId: { in: calificacionesIds } }, select: { archivoId: true } })).map((x) => x.archivoId);
      const mats = await prisma.matricula.findMany({ where: { convocatoriaId: { in: convocatoriasIds } }, select: { id: true, comprobanteId: true } });
      await paso(() =>
        prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT set_config('app.limpieza_pruebas', 'si', true)`;
          await tx.archivoRespuesta.deleteMany({ where: { respuesta: { preguntaIntentoId: { in: preguntasIntentoIds } } } });
          await tx.archivoRetroalimentacionEvaluacion.deleteMany({ where: { calificacionId: { in: calificacionesIds } } });
          await tx.versionCalificacionEvaluacion.deleteMany({ where: { calificacionId: { in: calificacionesIds } } });
          await tx.calificacionEvaluacion.deleteMany({ where: { id: { in: calificacionesIds } } });
          await tx.versionPuntuacionPregunta.deleteMany({ where: { puntuacionId: { in: puntuacionesIds } } });
          await tx.puntuacionPregunta.deleteMany({ where: { id: { in: puntuacionesIds } } });
          await tx.respuestaIntento.deleteMany({ where: { preguntaIntentoId: { in: preguntasIntentoIds } } });
          await tx.preguntaIntento.deleteMany({ where: { intentoId: { in: intentosIds } } });
          await tx.intentoEvaluacion.deleteMany({ where: { id: { in: intentosIds } } });
          await tx.cambioDisponibilidadEvaluacion.deleteMany({ where: { evaluacionId: { in: evaluacionesIds } } });
          await tx.versionEvaluacion.deleteMany({ where: { evaluacionId: { in: evaluacionesIds } } });
          await tx.preguntaEvaluacion.deleteMany({ where: { evaluacionId: { in: evaluacionesIds } } });
          await tx.grupoAzarEvaluacion.deleteMany({ where: { evaluacionId: { in: evaluacionesIds } } });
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
      await paso(() => prisma.archivo.deleteMany({ where: { id: { in: [...mats.map((m) => m.comprobanteId), ...archivosDeRespuesta, ...archivosDeRetro, ...archivosSueltos] } } }));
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
      if (carpeta) await rm(carpeta, { recursive: true, force: true });
      await prisma.$disconnect();
    }
  });

  // ------------------------------------------------------------------------------- grupos: definición (D-233…D-238)

  it('grupo por tema: se fija como lista sin las archivadas, conserva el cuerpo anterior y no cambia al cambiar el tema (D-234)', async () => {
    const e = await escenario();
    const tema = await banco.crearTema(e.tutor, e.asignaturaId, { nombre: 'Historia' });
    const [p1, p2, p3] = await crearPreguntas(e, 3, () => delTema(tema.id));
    const archivada = (await banco.crear(e.tutor, e.asignaturaId, delTema(tema.id))).id;
    await banco.archivar(e.tutor, archivada);
    const [f1] = await crearPreguntas(e, 1);
    const ev = await nuevaEvaluacion(e);

    const v1 = await evaluaciones.definirPreguntas(e.tutor, ev.id, { elementos: [fija(f1!, 2, true), grupo({ temaId: tema.id, cantidad: 2, puntos: 3, nombre: '  Preguntas de Historia  ' })] });
    expect(v1.preguntas.map((p) => [p.orden, p.preguntaId, p.puntos, p.obligatoria])).toEqual([[1, f1, 2, true]]);
    expect(v1.grupos).toHaveLength(1);
    expect(v1.grupos[0]).toMatchObject({ orden: 2, nombre: 'Preguntas de Historia', tema: { id: tema.id, nombre: 'Historia' }, cantidad: 2, puntos: 3, obligatoria: false });
    expect(v1.grupos[0]!.preguntas.map((p) => p.preguntaId).sort()).toEqual([p1, p2, p3].sort());
    expect(v1.grupos[0]!.preguntas.every((p) => p.version === 1 && !p.desactualizada && p.opciones.length > 0)).toBe(true);
    // Lo que ve el estudiante: la fija más 2 de las 3 del grupo, con los puntos de cada una (D-236).
    expect(v1).toMatchObject({ totalPreguntas: 3, puntosTotales: 8 });
    expect(await auditorias('evaluacion.preguntas_actualizadas', ev.id)).toBe(1);

    // Un tema que cambia después (pregunta nueva) no altera el grupo; redefinirlo con el tema lo refleja (D-234).
    const [p4] = await crearPreguntas(e, 1, () => delTema(tema.id));
    expect((await evaluaciones.detalle(tutorVe(e), ev.id)).grupos[0]!.preguntas).toHaveLength(3);
    const listaActual = v1.grupos[0]!.preguntas.map((p) => p.preguntaId);
    const igual = await evaluaciones.definirPreguntas(e.tutor, ev.id, { elementos: [fija(f1!, 2, true), grupo({ temaId: tema.id, preguntaIds: listaActual, cantidad: 2, puntos: 3, nombre: 'Preguntas de Historia' })] });
    expect(igual.version).toBe(v1.version); // sin cambios: no se reescribe nada
    const redefinido = await evaluaciones.definirPreguntas(e.tutor, ev.id, { elementos: [fija(f1!, 2, true), grupo({ temaId: tema.id, cantidad: 2, puntos: 3, nombre: 'Preguntas de Historia' })] });
    expect(redefinido.grupos[0]!.preguntas.map((p) => p.preguntaId).sort()).toEqual([p1, p2, p3, p4].sort());
    expect(redefinido.version).toBe(v1.version + 1);
    expect(redefinido.historial[0]!.campos).toContain('grupos');

    // El cuerpo anterior (`preguntas`) sigue valiendo y deja solo preguntas fijas.
    const antiguo = await evaluaciones.definirPreguntas(e.tutor, ev.id, { elementos: [{ tipo: 'pregunta' as const, preguntaId: f1!, puntos: 1 }, { tipo: 'pregunta' as const, preguntaId: p1!, puntos: 1 }] });
    expect(antiguo.grupos).toEqual([]);
    expect(antiguo.preguntas.map((p) => [p.orden, p.preguntaId])).toEqual([[1, f1], [2, p1]]);
    expect(antiguo).toMatchObject({ totalPreguntas: 2, puntosTotales: 2 });
    expect(await prisma.grupoAzarEvaluacion.count({ where: { evaluacionId: ev.id } })).toBe(0);
  });

  it('definir elementos: las preguntas de un grupo y las fijas comparten posiciones y los errores tienen su código', async () => {
    const e = await escenario();
    const otra = await escenario();
    const tema = await banco.crearTema(e.tutor, e.asignaturaId, { nombre: 'Tema A' });
    const temaVacio = await banco.crearTema(e.tutor, e.asignaturaId, { nombre: 'Tema vacío' });
    const temaAjeno = await banco.crearTema(otra.tutor, otra.asignaturaId, { nombre: 'Tema ajeno' });
    const [a, b, c, d] = await crearPreguntas(e, 4, () => delTema(tema.id));
    const ajena = (await banco.crear(otra.tutor, otra.asignaturaId, unica())).id;
    const archivada = (await banco.crear(e.tutor, e.asignaturaId, unica())).id;
    await banco.archivar(e.tutor, archivada);
    const ev = await nuevaEvaluacion(e);
    const poner_ = (elementos: object[]) => evaluaciones.definirPreguntas(e.tutor, ev.id, { elementos } as never);

    expect(await codigo(poner_([grupo({ preguntaIds: [a!, b!], cantidad: 3, puntos: 1 })]))).toBe('grupo-insuficiente');
    expect(await codigo(poner_([grupo({ temaId: temaVacio.id, cantidad: 1, puntos: 1 })]))).toBe('grupo-insuficiente');
    expect(await codigo(poner_([grupo({ preguntaIds: [], cantidad: 1, puntos: 1 })]))).toBe('grupo-insuficiente');
    expect(await codigo(poner_([grupo({ preguntaIds: [a!], cantidad: 0, puntos: 1 })]))).toBe('grupo-cantidad-invalida');
    expect(await codigo(poner_([{ tipo: 'grupo', preguntaIds: [a!], puntos: 1 }]))).toBe('grupo-cantidad-invalida');
    expect(await codigo(poner_([{ tipo: 'grupo', cantidad: 1, puntos: 1 }]))).toBe('grupo-sin-origen');
    expect(await codigo(poner_([{ tipo: 'grupo', preguntaId: a, preguntaIds: [a!], cantidad: 1, puntos: 1 }]))).toBe('elemento-invalido');
    expect(await codigo(poner_([{ tipo: 'pregunta', puntos: 1 }]))).toBe('elemento-invalido');
    expect(await codigo(poner_([{ tipo: 'pregunta', preguntaId: a, puntos: 1, cantidad: 2 }]))).toBe('elemento-invalido');
    expect(await codigo(poner_([fija(a!, 1), grupo({ preguntaIds: [a!, b!], cantidad: 1, puntos: 1 })]))).toBe('pregunta-repetida');
    expect(await codigo(poner_([grupo({ preguntaIds: [a!, b!], cantidad: 1, puntos: 1 }), grupo({ preguntaIds: [b!, c!], cantidad: 1, puntos: 1 })]))).toBe('pregunta-repetida');
    expect(await codigo(poner_([grupo({ preguntaIds: [a!, ajena], cantidad: 1, puntos: 1 })]))).toBe('pregunta-invalida');
    expect(await codigo(poner_([grupo({ temaId: temaAjeno.id, cantidad: 1, puntos: 1 })]))).toBe('tema-invalido');
    // El tema informativo de un grupo con lista también se valida (de otra asignatura o inexistente: 400, no 500).
    expect(await codigo(poner_([grupo({ preguntaIds: [a!, b!], temaId: temaAjeno.id, cantidad: 1, puntos: 1 })]))).toBe('tema-invalido');
    expect(await codigo(poner_([grupo({ preguntaIds: [a!, b!], temaId: 'tema-que-no-existe', cantidad: 1, puntos: 1 })]))).toBe('tema-invalido');
    expect(await codigo(poner_([grupo({ preguntaIds: [a!, archivada], cantidad: 1, puntos: 1 })]))).toBe('pregunta-archivada');
    expect(await codigo(evaluaciones.definirPreguntas(e.tutor, ev.id, {}))).toBe('elementos-requeridos');
    expect(await prisma.grupoAzarEvaluacion.count({ where: { evaluacionId: ev.id } })).toBe(0);

    // Dos grupos y una fija intercalados: la posición es la de la lista y se comparte (1 grupo, 2 fija, 3 grupo).
    const ok = await poner_([grupo({ preguntaIds: [a!, b!], cantidad: 1, puntos: 2, obligatoria: true }), fija(c!, 1), grupo({ preguntaIds: [d!], cantidad: 1, puntos: 0.5, nombre: 'Un solo' })]);
    expect(ok.grupos.map((g) => [g.orden, g.cantidad, g.puntos, g.obligatoria, g.nombre])).toEqual([[1, 1, 2, true, null], [3, 1, 0.5, false, 'Un solo']]);
    expect(ok.preguntas.map((p) => [p.orden, p.preguntaId])).toEqual([[2, c]]);
    expect(ok).toMatchObject({ totalPreguntas: 3, puntosTotales: 3.5 });
    expect((await evaluaciones.detalle({ tipo: 'gestion' }, ev.id)).grupos).toHaveLength(2);

    // Publicada: necesita motivo y al menos un elemento.
    await evaluaciones.publicar(e.tutor, ev.id);
    expect(await codigo(evaluaciones.definirPreguntas(e.tutor, ev.id, { elementos: [], motivo: 'Vaciar' }))).toBe('sin-preguntas');
    expect(await codigo(poner_([fija(c!, 1)]))).toBe('motivo-obligatorio');
  });

  it('topes: lo que ve el estudiante no pasa de 100 (fijas + cantidades) y la base lo vuelve a comprobar (D-190, D-236)', async () => {
    const e = await escenario();
    const ids = await crearPreguntas(e, 101, () => vf());
    const ev = await nuevaEvaluacion(e);
    const poner_ = (elementos: object[]) => evaluaciones.definirPreguntas(e.tutor, ev.id, { elementos } as never);
    expect(await codigo(poner_([fija(ids[0]!, 1), grupo({ preguntaIds: ids.slice(1), cantidad: 100, puntos: 1 })]))).toBe('demasiadas-preguntas');
    // 100 exactos sí: una fija y un grupo de 99 con todas.
    const ok = await poner_([fija(ids[0]!, 1), grupo({ preguntaIds: ids.slice(1, 100), cantidad: 99, puntos: 1 })]);
    expect(ok).toMatchObject({ totalPreguntas: 100, puntosTotales: 100 });
    expect(ok.grupos[0]!.preguntas).toHaveLength(99);

    // La base (disparador diferido): 101 vistas se rechazan aunque se escriba sin pasar por el servicio.
    const ev2 = await nuevaEvaluacion(e);
    const version = async (id: string) => (await prisma.pregunta.findUniqueOrThrow({ where: { id }, select: { versiones: { select: { id: true } } } })).versiones[0]!.id;
    const mensaje = await rechazoDeBd(async () =>
      prisma.$transaction(async (tx) => {
        await tx.preguntaEvaluacion.create({ data: { evaluacionId: ev2.id, preguntaId: ids[0]!, versionPreguntaId: await version(ids[0]!), orden: 1, puntos: 1 } });
        const g = await tx.grupoAzarEvaluacion.create({ data: { evaluacionId: ev2.id, orden: 2, cantidad: 100, puntos: 1 } });
        for (const id of ids.slice(1)) await tx.preguntaEvaluacion.create({ data: { evaluacionId: ev2.id, preguntaId: id, versionPreguntaId: await version(id), grupoId: g.id } });
      }, { timeout: 30_000 }),
    );
    expect(mensaje).toMatch(/estructura de la evaluación no es válida/);
  }, 120_000);

  it('la base rechaza las inserciones incoherentes: grupo corto, posiciones repetidas, pregunta de grupo con posición, tema ajeno y grupo ajeno', async () => {
    const e = await escenario();
    const tema = await banco.crearTema(e.tutor, e.asignaturaId, { nombre: 'Base' });
    const temaOtraAsignatura = await prisma.temaPregunta.create({ data: { asignaturaId: e.otraAsignaturaId, nombre: 'De otra asignatura' }, select: { id: true } });
    const [a, b, c, d] = await crearPreguntas(e, 4);
    const ev = await nuevaEvaluacion(e);
    const otra = await nuevaEvaluacion(e);
    const version = async (id: string) => (await prisma.pregunta.findUniqueOrThrow({ where: { id }, select: { versiones: { select: { id: true } } } })).versiones[0]!.id;
    const fila = async (evaluacionId: string, preguntaId: string, extra: { orden?: number | null; puntos?: number | null; grupoId?: string | null; obligatoria?: boolean }) => ({
      evaluacionId,
      preguntaId,
      versionPreguntaId: await version(preguntaId),
      ...extra,
    });
    const tx = <T>(f: (t: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]) => Promise<T>) => prisma.$transaction(f);

    // Un grupo con menos preguntas que las que sortea.
    expect(await rechazoDeBd(() => tx(async (t) => {
      const g = await t.grupoAzarEvaluacion.create({ data: { evaluacionId: ev.id, orden: 1, cantidad: 3, puntos: 1 } });
      await t.preguntaEvaluacion.createMany({ data: [await fila(ev.id, a!, { grupoId: g.id }), await fila(ev.id, b!, { grupoId: g.id })] });
    }))).toMatch(/estructura de la evaluación no es válida/);
    // Un grupo y una fija en la misma posición.
    expect(await rechazoDeBd(() => tx(async (t) => {
      const g = await t.grupoAzarEvaluacion.create({ data: { evaluacionId: ev.id, orden: 1, cantidad: 1, puntos: 1 } });
      await t.preguntaEvaluacion.createMany({ data: [await fila(ev.id, a!, { grupoId: g.id }), await fila(ev.id, b!, { orden: 1, puntos: 1 })] });
    }))).toMatch(/estructura de la evaluación no es válida/);
    // Dos grupos en la misma posición (índice único) y cantidad, puntos o nombre fuera de rango (CHECK).
    expect(await rechazoDeBd(() => tx(async (t) => {
      await t.grupoAzarEvaluacion.create({ data: { evaluacionId: ev.id, orden: 5, cantidad: 1, puntos: 1 } });
      await t.grupoAzarEvaluacion.create({ data: { evaluacionId: ev.id, orden: 5, cantidad: 1, puntos: 1 } });
    }))).toMatch(/Unique|unique|orden/);
    expect(await rechazoDeBd(() => prisma.grupoAzarEvaluacion.create({ data: { evaluacionId: ev.id, orden: 1, cantidad: 101, puntos: 1 } }))).toMatch(/grupos_azar_evaluacion_cantidad|check/i);
    expect(await rechazoDeBd(() => prisma.grupoAzarEvaluacion.create({ data: { evaluacionId: ev.id, orden: 1, cantidad: 1, puntos: 0 } }))).toMatch(/grupos_azar_evaluacion_puntos|check/i);
    expect(await rechazoDeBd(() => prisma.grupoAzarEvaluacion.create({ data: { evaluacionId: ev.id, orden: 1, cantidad: 1, puntos: 1, nombre: 'x'.repeat(101) } }))).toMatch(/grupos_azar_evaluacion_nombre|check/i);
    // El tema de otra asignatura.
    expect(await rechazoDeBd(() => prisma.grupoAzarEvaluacion.create({ data: { evaluacionId: ev.id, orden: 1, cantidad: 1, puntos: 1, temaId: temaOtraAsignatura.id } }))).toMatch(/tema no es de la asignatura/);

    // Una pregunta de grupo con posición o puntos propios, una fija sin ellos, o una de grupo obligatoria (se rechazan al escribir la fila).
    const enGrupo = (extra: Parameters<typeof fila>[2]) => () =>
      tx(async (t) => {
        const g = await t.grupoAzarEvaluacion.create({ data: { evaluacionId: ev.id, orden: 1, cantidad: 1, puntos: 1, temaId: tema.id } });
        await t.preguntaEvaluacion.create({ data: await fila(ev.id, c!, { ...extra, grupoId: extra.grupoId === undefined ? g.id : extra.grupoId }) });
      });
    expect(await rechazoDeBd(enGrupo({ orden: 2 }))).toMatch(/preguntas_evaluacion_posicion|check/i);
    expect(await rechazoDeBd(enGrupo({ puntos: 1 }))).toMatch(/preguntas_evaluacion_posicion|check/i);
    expect(await rechazoDeBd(enGrupo({ grupoId: null, orden: 2 }))).toMatch(/preguntas_evaluacion_posicion|check/i);
    expect(await rechazoDeBd(enGrupo({ obligatoria: true }))).toMatch(/preguntas_evaluacion_grupo_no_obligatoria|check/i);
    // Una pregunta de grupo con un grupo de OTRA evaluación (clave compuesta).
    const gAjeno = await tx(async (t) => {
      const g = await t.grupoAzarEvaluacion.create({ data: { evaluacionId: otra.id, orden: 1, cantidad: 1, puntos: 1 } });
      await t.preguntaEvaluacion.create({ data: await fila(otra.id, d!, { grupoId: g.id }) });
      return g;
    });
    expect(await rechazoDeBd(async () => prisma.preguntaEvaluacion.create({ data: await fila(ev.id, c!, { grupoId: gAjeno.id }) }))).toMatch(/foreign key|grupo_id/i);

    // Un intento no admite una pregunta de un grupo de otra evaluación.
    const e2 = await escenario(1);
    const [x, y] = await crearPreguntas(e2, 2);
    const ev3 = await nuevaEvaluacion(e2);
    await evaluaciones.definirPreguntas(e2.tutor, ev3.id, { elementos: [fija(x!, 1)] });
    await evaluaciones.publicar(e2.tutor, ev3.id);
    const { intentoId } = await iniciar(e2.estudiantes[0]!, ev3.id);
    expect(await rechazoDeBd(async () => prisma.preguntaIntento.create({ data: { intentoId, versionPreguntaId: await version(y!), ordenMostrado: 2, puntos: 1, obligatoria: false, grupoAzarId: gAjeno.id } }))).toMatch(/grupo no es de la evaluación del intento/);
  }, 60_000);

  // ------------------------------------------------------------------------------- sorteo al iniciar (D-235, D-238)

  it('iniciar: sortea la cantidad de cada grupo con los puntos del grupo, en su posición y de forma independiente por intento (D-235, D-238)', async () => {
    const e = await escenario(2);
    const tema = await banco.crearTema(e.tutor, e.asignaturaId, { nombre: 'Sorteo' });
    const delGrupoA = await crearPreguntas(e, 5, () => delTema(tema.id));
    const delGrupoB = await crearPreguntas(e, 3);
    const [f] = await crearPreguntas(e, 1);
    const ev = await nuevaEvaluacion(e, { intentosMaximos: 10 });
    // Posiciones: 1 fija (2 pts, obligatoria), 2 grupo A (2 de 5, 3 pts, por tema), 3 grupo B (las 3 de 3, 1 pt, obligatorio).
    const definida = await evaluaciones.definirPreguntas(e.tutor, ev.id, { elementos: [fija(f!, 2, true), grupo({ temaId: tema.id, cantidad: 2, puntos: 3, nombre: 'A' }), grupo({ preguntaIds: delGrupoB, cantidad: 3, puntos: 1, obligatoria: true, nombre: 'B' })] });
    expect(definida).toMatchObject({ totalPreguntas: 6, puntosTotales: 11 });
    const [gA, gB] = definida.grupos as [(typeof definida.grupos)[number], (typeof definida.grupos)[number]];
    await evaluaciones.publicar(e.tutor, ev.id);
    const [est, otro] = e.estudiantes as [Estudiante, Estudiante];
    // Lo que el estudiante ve del total, antes de rendir: fijas + cantidades (el servicio y la vista usan la misma regla).
    expect((await rendicion.detalle(est.estudianteId, ev.id)).totalPreguntas).toBe(6);
    expect((await rendicion.mias(est.estudianteId)).cursos[0]!.evaluaciones[0]!.totalPreguntas).toBe(6);

    const selecciones = new Set<string>();
    const intentos: { id: string; foto: Awaited<ReturnType<typeof fotoDeIntento>> }[] = [];
    for (let i = 0; i < 6; i += 1) {
      const { intentoId, preguntas } = await iniciar(est, ev.id);
      expect(preguntas).toHaveLength(6); // el estudiante solo ve las que le salieron
      const foto = await fotoDeIntento(intentoId);
      expect(foto.map((p) => p.orden)).toEqual([1, 2, 3, 4, 5, 6]);
      expect(foto[0]).toMatchObject({ preguntaId: f, grupoAzarId: null, puntos: 2, obligatoria: true });
      // Posición 2–3: dos distintas del grupo A (3 puntos, no obligatorias); 4–6: las tres del B (1 punto, obligatorias).
      expect(foto.slice(1, 3).every((p) => p.grupoAzarId === gA.id && p.puntos === 3 && !p.obligatoria)).toBe(true);
      expect(new Set(foto.slice(1, 3).map((p) => p.preguntaId)).size).toBe(2);
      expect(foto.slice(1, 3).every((p) => gA.preguntas.some((q) => q.preguntaId === p.preguntaId))).toBe(true);
      expect(foto.slice(3).every((p) => p.grupoAzarId === gB.id && p.puntos === 1 && p.obligatoria)).toBe(true);
      expect(foto.slice(3).map((p) => p.preguntaId).sort()).toEqual([...delGrupoB].sort());
      expect(Number((await prisma.intentoEvaluacion.findUniqueOrThrow({ where: { id: intentoId }, select: { puntosPosibles: true } })).puntosPosibles)).toBe(11);
      // La fija y las del grupo B son obligatorias: se responden todas para poder enviar.
      for (const p of foto) await responder(est, intentoId, p.preguntaId, 'bien');
      // La auditoría guarda la selección sorteada de cada grupo.
      const registro = await prisma.auditoria.findFirstOrThrow({ where: { accion: 'evaluacion.intento_iniciado', recursoId: intentoId }, select: { valorNuevo: true } });
      expect(registro.valorNuevo).toMatchObject({ preguntas: 6, seleccion: { [gA.id]: foto.slice(1, 3).map((p) => p.preguntaId), [gB.id]: foto.slice(3).map((p) => p.preguntaId) } });
      selecciones.add(foto.slice(1, 3).map((p) => p.preguntaId).sort().join());
      intentos.push({ id: intentoId, foto });
      await rendicion.enviar(est.actor, intentoId, new Date());
    }
    // Sorteo independiente: seis intentos de 2 entre 5 no pueden repetir siempre la misma pareja (probabilidad (1/10)^5).
    expect(selecciones.size).toBeGreaterThan(1);
    // Las fotografías ya hechas no cambian con los intentos siguientes.
    for (const i of intentos) expect(await fotoDeIntento(i.id)).toEqual(i.foto);

    // Otro estudiante sortea por su cuenta y con orden aleatorio de preguntas se conservan las mismas 6 con sus puntos.
    const ev2 = await nuevaEvaluacion(e, { ordenAleatorioPreguntas: true });
    await evaluaciones.definirPreguntas(e.tutor, ev2.id, { elementos: [fija(f!, 2), grupo({ preguntaIds: delGrupoA, cantidad: 2, puntos: 3 }), grupo({ preguntaIds: delGrupoB, cantidad: 3, puntos: 1 })] });
    await evaluaciones.publicar(e.tutor, ev2.id);
    const { intentoId } = await iniciar(otro, ev2.id);
    const foto = await fotoDeIntento(intentoId);
    expect(foto.map((p) => p.orden)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(foto.map((p) => p.puntos).sort()).toEqual([1, 1, 1, 2, 3, 3]);
    expect(foto.filter((p) => p.grupoAzarId === null).map((p) => p.preguntaId)).toEqual([f]);
  }, 60_000);

  it('con intentos no se cambia nada (409) y «actualizar versión» sirve para las preguntas de un grupo', async () => {
    const e = await escenario(1);
    const [a, b, c] = await crearPreguntas(e, 3);
    const ev = await nuevaEvaluacion(e);
    const v = await evaluaciones.definirPreguntas(e.tutor, ev.id, { elementos: [grupo({ preguntaIds: [a!, b!, c!], cantidad: 2, puntos: 2 })] });
    // Editar la pregunta en el banco crea la versión 2; la evaluación sigue con la 1 hasta actualizarla.
    await banco.editar(e.tutor, a!, { ...unica(), enunciado: 'Versión nueva de la pregunta' });
    const antes = (await evaluaciones.detalle(tutorVe(e), ev.id)).grupos[0]!.preguntas.find((p) => p.preguntaId === a)!;
    expect(antes).toMatchObject({ version: 1, versionActualDelBanco: 2, desactualizada: true });
    const actualizada = await evaluaciones.actualizarVersion(e.tutor, ev.id, antes.id);
    expect(actualizada.grupos[0]!.preguntas.find((p) => p.preguntaId === a)).toMatchObject({ version: 2, desactualizada: false, enunciado: 'Versión nueva de la pregunta' });
    expect(actualizada.grupos[0]!.preguntas).toHaveLength(3);
    // Redefinir el mismo grupo conserva la versión fijada de las que ya estaban.
    const igual = await evaluaciones.definirPreguntas(e.tutor, ev.id, { elementos: [grupo({ preguntaIds: [a!, b!, c!], cantidad: 2, puntos: 2 })] });
    expect(igual.version).toBe(actualizada.version);

    await evaluaciones.publicar(e.tutor, ev.id);
    const est = e.estudiantes[0]!;
    await iniciar(est, ev.id);
    expect(await codigo(evaluaciones.definirPreguntas(e.tutor, ev.id, { elementos: [grupo({ preguntaIds: [a!, b!, c!], cantidad: 3, puntos: 2 })], motivo: 'Cambio' }))).toBe('evaluacion-con-intentos');
    expect(await codigo(evaluaciones.definirPreguntas(e.tutor, ev.id, { elementos: [], motivo: 'Cambio' }))).toBe('evaluacion-con-intentos');
    expect(await codigo(evaluaciones.actualizarVersion(e.tutor, ev.id, v.grupos[0]!.preguntas[1]!.id, 'Cambio'))).toBe('evaluacion-con-intentos');
    expect(await prisma.grupoAzarEvaluacion.count({ where: { evaluacionId: ev.id } })).toBe(1);
  });

  it('la vista del estudiante no revela las preguntas del grupo que no le salieron', async () => {
    const e = await escenario(1);
    const delGrupo = await crearPreguntas(e, 6);
    const ev = await nuevaEvaluacion(e);
    await evaluaciones.definirPreguntas(e.tutor, ev.id, { elementos: [grupo({ preguntaIds: delGrupo, cantidad: 2, puntos: 5 })] });
    await evaluaciones.publicar(e.tutor, ev.id);
    const est = e.estudiantes[0]!;
    const detalle = await rendicion.detalle(est.estudianteId, ev.id);
    expect(detalle).toMatchObject({ totalPreguntas: 2 });
    const enunciadosDelGrupo = (await prisma.versionPregunta.findMany({ where: { preguntaId: { in: delGrupo } }, select: { enunciado: true } })).map((v) => v.enunciado);
    expect(enunciadosDelGrupo).toHaveLength(6);
    const antesDeIniciar = JSON.stringify(detalle);
    for (const id of delGrupo) expect(antesDeIniciar).not.toContain(id);
    for (const enunciado of enunciadosDelGrupo) expect(antesDeIniciar).not.toContain(enunciado);
    const { intentoId, preguntas } = await iniciar(est, ev.id);
    expect(preguntas).toHaveLength(2);
    const salieron = (await fotoDeIntento(intentoId)).map((p) => p.preguntaId);
    const enunciadosDeLasQueNoSalieron = (await prisma.versionPregunta.findMany({ where: { preguntaId: { in: delGrupo.filter((id) => !salieron.includes(id)) } }, select: { enunciado: true } })).map((v) => v.enunciado);
    expect(enunciadosDeLasQueNoSalieron).toHaveLength(4);
    const visto = JSON.stringify(await rendicion.intento(est.estudianteId, intentoId));
    for (const enunciado of enunciadosDeLasQueNoSalieron) expect(visto).not.toContain(enunciado);
    // Tampoco con el intento enviado y con puntos: el estudiante solo conoce su fotografía.
    await rendicion.enviar(est.actor, intentoId, new Date());
    const enviado = await rendicion.intento(est.estudianteId, intentoId);
    expect(enviado.intento.totalPreguntas).toBe(2);
  });

  it('el detalle del intento para el tutor indica de qué grupo salió cada pregunta', async () => {
    const e = await escenario(1);
    const [f, a, b] = await crearPreguntas(e, 3);
    const ev = await nuevaEvaluacion(e);
    const def = await evaluaciones.definirPreguntas(e.tutor, ev.id, { elementos: [fija(f!, 1), grupo({ preguntaIds: [a!, b!], cantidad: 1, puntos: 1, nombre: 'Elige una' })] });
    await evaluaciones.publicar(e.tutor, ev.id);
    const { intentoId } = await iniciar(e.estudiantes[0]!, ev.id);
    await rendicion.enviar(e.estudiantes[0]!.actor, intentoId, new Date());
    const d = await evaluaciones.detalleDeIntento(tutorVe(e), intentoId);
    expect(d.preguntas.map((p) => p.grupo)).toEqual([null, { id: def.grupos[0]!.id, nombre: 'Elige una', orden: 2 }]);
    expect(d.totalPreguntas).toBe(2);
  });

  // ------------------------------------------------------------------------------- estadísticas (§11.14, D-239…D-244)

  /**
   * Evaluación con una fija de selección única (2 puntos), una abierta corta (4) y un grupo que sortea sus DOS preguntas (2 puntos
   * cada una): el sorteo es completo, así que todos los estudiantes ven las mismas cuatro y las cifras son exactas. Total 10.
   */
  const conGrupo = async (e: Escenario) => {
    const [u1, g1, g2] = await crearPreguntas(e, 3);
    const c = (await banco.crear(e.tutor, e.asignaturaId, corta())).id;
    const ev = await nuevaEvaluacion(e, { intentosMaximos: 1 });
    await evaluaciones.definirPreguntas(e.tutor, ev.id, { elementos: [fija(u1!, 2), fija(c, 4), grupo({ preguntaIds: [g1!, g2!], cantidad: 2, puntos: 2, nombre: 'Grupo de dos' })] });
    await evaluaciones.publicar(e.tutor, ev.id);
    return { evaluacionId: ev.id, u1: u1!, c, g1: g1!, g2: g2! };
  };
  const estadisticas = (e: Escenario, evaluacionId: string) => estadisticasSrv.deEvaluacion(tutorVe(e), evaluacionId);

  it('estadísticas: cifras exactas con aprobado, no aprobado, No rendida, retirado excluido, ajuste (D-199) y abierta sin revisar', async () => {
    const e = await escenario(5);
    const { evaluacionId, u1, c, g1, g2 } = await conGrupo(e);
    const [a, b, noRinde, retirado, sinRevisar] = e.estudiantes as [Estudiante, Estudiante, Estudiante, Estudiante, Estudiante];

    // Sin intentos todavía: cero en todo, las cuatro preguntas ya listadas y sin tasas.
    const vacia = await estadisticas(e, evaluacionId);
    expect(vacia.resumen).toMatchObject({ promedio: null, notaMaxima: null, notaMinima: null, aprobados: 0, noAprobados: 0, noRendidas: 0, calificadas: 0, sinCalificacion: 5, provisional: true, esperados: 5, notaMinimaAprobacion: 70 });
    expect(vacia.preguntas).toHaveLength(4);
    expect(vacia.preguntas.every((p) => p.presentada === 0 && p.tasaAcierto === null && p.puntosMedios === null)).toBe(true);
    expect(vacia.masErrores).toEqual([]);
    expect(vacia.masAciertos).toEqual([]);

    const iA = await rendirCon(a, evaluacionId, { [u1]: 'bien', [c]: { texto: 'Quito' }, [g1]: 'bien', [g2]: 'bien' });
    const iB = await rendirCon(b, evaluacionId, { [u1]: 'mal', [c]: { texto: 'Guayaquil' }, [g1]: 'bien', [g2]: 'mal' });
    await rendirCon(retirado, evaluacionId, { [u1]: 'mal', [c]: { texto: 'x' }, [g1]: 'mal', [g2]: 'mal' });
    await rendirCon(sinRevisar, evaluacionId, { [u1]: 'bien', [c]: { texto: 'Quito' }, [g1]: 'mal' });
    await prisma.matricula.update({ where: { id: retirado.matriculaId }, data: { estado: 'retirada', retiradaEn: new Date(), motivoRetiro: 'Prueba', retiradaPorId: e.tutor.id } });
    await cerrar(evaluacionId);

    const pi = async (intentoId: string, preguntaId: string) => (await prisma.preguntaIntento.findFirstOrThrow({ where: { intentoId, versionPregunta: { preguntaId } }, select: { id: true } })).id;
    // A: la abierta vale 4. B: la abierta vale 1 y la selección única se AJUSTA de 0 a 1 (D-199, con motivo): queda parcial.
    await calificaciones.puntuar(e.tutor, iA, await pi(iA, c), { puntos: 4, motivo: 'Revisión' });
    await calificaciones.puntuar(e.tutor, iB, await pi(iB, c), { puntos: 1, motivo: 'Revisión' });
    await calificaciones.puntuar(e.tutor, iB, await pi(iB, u1), { puntos: 1, motivo: 'Ajuste de prueba' });
    await calificaciones.calificar(e.tutor, evaluacionId, a.matriculaId, { intentoId: iA });
    await calificaciones.calificar(e.tutor, evaluacionId, b.matriculaId, { intentoId: iB });
    expect(await calificaciones.registrarNoRendida(e.tutor, evaluacionId, { matriculaId: noRinde.matriculaId })).toEqual({ registradas: 1, omitidas: 0 });

    const x = await estadisticas(e, evaluacionId);
    // A = 10/10 → 100; B = (1 + 1 + 2 + 0)/10 → 40; No rendida → 0 (cuenta como 0 y se informa aparte). El retirado y quien tiene su
    // abierta sin revisar (sin calificación) no entran: 4 esperados (el retirado ya no cuenta), 3 calificados, 1 sin calificación.
    expect(x.resumen).toEqual({ promedio: 46.67, notaMaxima: 100, notaMinima: 0, aprobados: 1, noAprobados: 2, noRendidas: 1, calificadas: 3, sinCalificacion: 1, provisional: true, esperados: 4, notaMinimaAprobacion: 70 });
    expect(x.evaluacion).toMatchObject({ id: evaluacionId, disponibilidad: 'cerrada', calificacionesPublicadas: false });

    // Por pregunta: intentos finalizados de A, B y «sin revisar» (el retirado queda fuera, D-240), por posición.
    const por = Object.fromEntries(x.preguntas.map((p) => [p.preguntaId, p]));
    expect(x.preguntas.map((p) => p.preguntaId).slice(0, 2)).toEqual([u1, c]);
    expect(x.preguntas.map((p) => p.origen)).toEqual(['fija', 'fija', 'grupo', 'grupo']);
    expect(x.preguntas[2]!.grupo).toEqual({ nombre: 'Grupo de dos', orden: 3 });
    expect(por[u1]).toMatchObject({ presentada: 3, correctas: 2, parciales: 1, incorrectas: 0, sinResponder: 0, porRevisar: 0, tasaAcierto: 0.6667, tasaError: 0, puntosMedios: 1.67, puntosPosibles: 2, origen: 'fija', version: 1, tipo: 'seleccion_unica' });
    // La abierta: A 4 (correcta), B 1 (parcial) y la del que no se revisó queda «por revisar» y no cuenta en las tasas.
    expect(por[c]).toMatchObject({ presentada: 3, correctas: 1, parciales: 1, incorrectas: 0, porRevisar: 1, tasaAcierto: 0.5, tasaError: 0, puntosMedios: 2.5, puntosPosibles: 4, tipo: 'respuesta_corta' });
    expect(por[g1]).toMatchObject({ presentada: 3, correctas: 2, incorrectas: 1, tasaAcierto: 0.6667, tasaError: 0.3333, puntosMedios: 1.33, puntosPosibles: 2, origen: 'grupo' });
    expect(por[g2]).toMatchObject({ presentada: 3, correctas: 1, incorrectas: 1, sinResponder: 1, tasaAcierto: 0.3333, tasaError: 0.6667, puntosMedios: 0.67 });
    // «Más errores» y «más aciertos» por tasa (D-241); el empate del 0,6667 lo resuelve el orden de las posiciones.
    expect(x.masErrores.map((p) => p.preguntaId)).toEqual([g2, g1]);
    expect(x.masAciertos.map((p) => p.preguntaId)).toEqual([u1, g1, c, g2]);

    // Es de solo lectura y no deja rastro de auditoría.
    expect(await auditorias('evaluacion.estadisticas_consultadas')).toBe(0);
  }, 60_000);

  it('estadísticas: provisional hasta publicar, con la evaluación abierta y quien no tiene calificación (D-242)', async () => {
    const e = await escenario(2);
    const { evaluacionId, u1, c, g1, g2 } = await conGrupo(e);
    const [a, b] = e.estudiantes as [Estudiante, Estudiante];
    const iA = await rendirCon(a, evaluacionId, { [u1]: 'bien', [c]: { texto: 'Quito' }, [g1]: 'bien', [g2]: 'bien' });
    await rendicion.iniciar(b.actor, evaluacionId, new Date()); // en curso: no es un intento finalizado, no cuenta
    const abierta = await estadisticas(e, evaluacionId);
    expect(abierta.evaluacion.disponibilidad).toBe('abierta');
    expect(abierta.resumen).toMatchObject({ calificadas: 0, sinCalificacion: 2, provisional: true });
    // Las cifras por pregunta ya existen, con la abierta por revisar.
    expect(abierta.preguntas.find((p) => p.preguntaId === c)).toMatchObject({ presentada: 1, porRevisar: 1, tasaAcierto: null });
    expect(abierta.preguntas.find((p) => p.preguntaId === u1)).toMatchObject({ presentada: 1, correctas: 1, tasaAcierto: 1 });
    expect(abierta.masAciertos.map((p) => p.preguntaId)).toEqual([u1, g1, g2]);
    expect(abierta.masErrores).toEqual([]);

    await calificaciones.puntuar(e.tutor, iA, (await prisma.preguntaIntento.findFirstOrThrow({ where: { intentoId: iA, versionPregunta: { preguntaId: c } }, select: { id: true } })).id, { puntos: 4, motivo: 'Revisión' });
    await calificaciones.calificar(e.tutor, evaluacionId, a.matriculaId, { intentoId: iA });
    // Tras el cierre, el intento en curso de B se cierra solo (todo sin responder) y se califica; con todos calificados se publican.
    await cerrar(evaluacionId);
    expect(await rendicion.cerrarVencidos(new Date(Date.now() + 60 * 60_000))).toBeGreaterThanOrEqual(1);
    const iB = (await prisma.intentoEvaluacion.findFirstOrThrow({ where: { evaluacionId, matriculaId: b.matriculaId }, select: { id: true } })).id;
    for (const pregunta of [c]) await calificaciones.puntuar(e.tutor, iB, (await prisma.preguntaIntento.findFirstOrThrow({ where: { intentoId: iB, versionPregunta: { preguntaId: pregunta } }, select: { id: true } })).id, { puntos: 0, motivo: 'Sin respuesta' });
    await calificaciones.calificar(e.tutor, evaluacionId, b.matriculaId, { intentoId: iB });
    expect((await estadisticas(e, evaluacionId)).resumen).toMatchObject({ calificadas: 2, aprobados: 1, noAprobados: 1, promedio: 50, provisional: true });
    await calificaciones.publicar(e.tutor, evaluacionId);
    const publicada = await estadisticas(e, evaluacionId);
    expect(publicada.resumen).toMatchObject({ provisional: false, calificadas: 2, sinCalificacion: 0, notaMaxima: 100, notaMinima: 0 });
    expect(publicada.evaluacion.calificacionesPublicadas).toBe(true);
    // B no respondió nada: las cuatro preguntas cuentan como «sin responder» para él.
    expect(publicada.preguntas.find((p) => p.preguntaId === g1)).toMatchObject({ presentada: 2, correctas: 1, sinResponder: 1, tasaError: 0.5 });
  }, 60_000);

  it('estadísticas: dos intentos finalizados de un estudiante suman 2 en «presentada» (D-240) y una abierta de solo espacios cuenta sin responder', async () => {
    const e = await escenario(2);
    const u1 = (await crearPreguntas(e, 1))[0]!;
    const c = (await banco.crear(e.tutor, e.asignaturaId, corta())).id;
    const ev = await nuevaEvaluacion(e, { intentosMaximos: 2 });
    await evaluaciones.definirPreguntas(e.tutor, ev.id, { elementos: [fija(u1, 2), fija(c, 4)] });
    await evaluaciones.publicar(e.tutor, ev.id);
    const [a, b] = e.estudiantes as [Estudiante, Estudiante];
    await rendirCon(a, ev.id, { [u1]: 'mal', [c]: { texto: 'Quito' } });
    await rendirCon(a, ev.id, { [u1]: 'bien', [c]: { texto: 'Quito' } });
    // Solo espacios, incluidos los Unicode que recorta String.prototype.trim (NBSP, espacio largo, BOM): no es una respuesta.
    await rendirCon(b, ev.id, { [u1]: 'bien', [c]: { texto: ' \t\u00a0\u2003\ufeff  ' } });
    const x = await estadisticas(e, ev.id);
    const por = Object.fromEntries(x.preguntas.map((p) => [p.preguntaId, p]));
    expect(por[u1]).toMatchObject({ presentada: 3, correctas: 2, incorrectas: 1, sinResponder: 0 });
    expect(por[c]).toMatchObject({ presentada: 3, porRevisar: 2, sinResponder: 1 });
  }, 60_000);

  // ------------------------------------------------------------------------------- estadísticas: permisos

  it('estadísticas: tutor ajeno, curso Cancelado y coordinador de otro programa son 404; el administrador y el coordinador del programa leen; Suspendido se consulta', async () => {
    const e = await escenario(1);
    const { evaluacionId } = await conGrupo(e);
    expect(await estadisticasSrv.deEvaluacion(tutorVe(e), evaluacionId)).toMatchObject({ evaluacion: { id: evaluacionId } });
    // Tutor sin asignación en el curso.
    expect(await codigo(estadisticasSrv.deEvaluacion({ tipo: 'tutor', usuarioId: e.otroTutor.id }, evaluacionId))).toBe('no-encontrado');
    // Una evaluación que no existe.
    expect(await codigo(estadisticasSrv.deEvaluacion(tutorVe(e), 'no-existe'))).toBe('no-encontrado');
    // Administración: el administrador global (sin lista de programas) y el coordinador de este programa leen; el de otro, 404.
    expect(await estadisticasSrv.deEvaluacion({ tipo: 'gestion' }, evaluacionId)).toMatchObject({ evaluacion: { id: evaluacionId } });
    expect(await estadisticasSrv.deEvaluacion({ tipo: 'gestion', programas: [base.programaId!] }, evaluacionId)).toMatchObject({ evaluacion: { id: evaluacionId } });
    expect(await codigo(estadisticasSrv.deEvaluacion({ tipo: 'gestion', programas: ['otro-programa'] }, evaluacionId))).toBe('no-encontrado');
    expect(await codigo(estadisticasSrv.deEvaluacion({ tipo: 'gestion', programas: [] }, evaluacionId))).toBe('no-encontrado');
    // Suspendido: se consulta. Cancelado: el tutor ya no la ve (D-159), la administración sí.
    await poner(e, 'suspendida');
    expect(await estadisticasSrv.deEvaluacion(tutorVe(e), evaluacionId)).toMatchObject({ evaluacion: { id: evaluacionId } });
    await poner(e, 'cancelada');
    expect(await codigo(estadisticasSrv.deEvaluacion(tutorVe(e), evaluacionId))).toBe('no-encontrado');
    expect(await estadisticasSrv.deEvaluacion({ tipo: 'gestion' }, evaluacionId)).toMatchObject({ evaluacion: { id: evaluacionId } });
  });
});

import { randomBytes } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BadRequestException, ConflictException, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { jest } from '@jest/globals';
import dotenv from 'dotenv';
import { ArchivosService, type ArchivoRecibido } from '../archivos/archivos.service.js';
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
import { EvaluacionesService } from './evaluaciones.service.js';
import { RendicionService } from './rendicion.service.js';

/**
 * Evaluaciones en línea, FASE B (§11: preguntas abiertas, adjuntos, revisión manual, calificación, «No rendida», publicación y bandeja
 * «Por revisar») contra la base de datos local. Solo con PRUEBAS_BD=true:
 *   PRUEBAS_BD=true pnpm test -- evaluaciones-fase-b
 * Como la suite de la fase A: crea sus propios datos ficticios y los borra al terminar. Los usuarios que ACTÚAN son fijos y
 * reutilizables (…pruebas-calificacion-eval…, upsert por correo) y se dejan inactivos. Los archivos se borran por id (los de esta
 * ejecución), no por autor, para no pisar a otra ejecución en paralelo. El antivirus es el ClamAV real, salvo la prueba del archivo
 * infectado. Para el límite de tiempo y el cierre de la evaluación no se espera: se pasa el instante de recepción y se mueve el cierre.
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

async function cuerpoDeError(promesa: Promise<unknown>): Promise<Record<string, unknown>> {
  try {
    await promesa;
  } catch (e) {
    if (esHttp(e)) return e.getResponse() as Record<string, unknown>;
    throw e;
  }
  throw new Error('Se esperaba un error');
}

describeBd('Evaluaciones en línea, fase B — revisión, calificación y publicación (base local)', () => {
  let prisma: PrismaService;
  let convocatorias: ConvocatoriasService;
  let tutores: TutoresService;
  let matriculas: MatriculasService;
  let banco: BancoService;
  let evaluaciones: EvaluacionesService;
  let rendicion: RendicionService;
  let calificaciones: CalificacionesEvaluacionService;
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
      console.warn('Limpieza de evaluaciones-fase-b.integracion:', error instanceof Error ? error.message : error);
    }
  }

  const usuarioFijo = async (rol: 'tutor' | 'postulante', correo: string, nombres: string, numero: number) => {
    const u = await prisma.usuario.upsert({
      where: { correo },
      create: {
        tipoIdentificacion: 'cedula',
        numeroIdentificacion: `99000050${String(numero).padStart(2, '0')}`,
        nombres,
        apellidos: 'Pruebas de calificación',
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
    const estudianteId = await usuarioFijo('postulante', `estudiante.pruebas-calificacion-eval.${indice + 1}@correo.example`, `Estudiante${indice + 1}`, indice + 1);
    const p = await prisma.postulacion.create({
      data: { convocatoriaId, postulanteId: estudianteId, estado: 'admitida', datosEnviados: {}, enviadaEn: new Date(), validadaEn: new Date() },
      select: { id: true },
    });
    postulacionesCreadas.push(p.id);
    const cupo = await prisma.asignacionCupo.create({ data: { convocatoriaId, postulacionId: p.id, asignadoPorId: admin.id }, select: { id: true } });
    const archivo = await prisma.archivo.create({
      data: { claveAlmacenamiento: `calificacion-eval-${sufijo}-${randomBytes(6).toString('hex')}`, nombreOriginal: 'c.pdf', tamano: 1, formato: 'pdf', tipoMime: 'application/pdf', checksum: 'a'.repeat(64), subidoPorId: admin.id },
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
    const vista = await convocatorias.crear(admin, { nombre: `Calificación ${sufijo} ${contador}`, descripcion: 'Descripción de integración', programaId: base.programaId!, periodoId: base.periodoId!, cupos: 50 });
    await prisma.convocatoria.update({ where: { id: vista.id }, data: { estado: 'en_curso', ...FECHAS } });
    const curso = await prisma.curso.findUniqueOrThrow({ where: { convocatoriaId: vista.id } });
    const asignatura = await prisma.asignatura.create({ data: { cursoId: curso.id, nombre: 'Redacción' }, select: { id: true } });
    const otraAsignatura = await prisma.asignatura.create({ data: { cursoId: curso.id, nombre: 'Metodología' }, select: { id: true } });
    const tutorId = await usuarioFijo('tutor', 'tutor.pruebas-calificacion-eval@posgrado.example', 'Tutor', 50);
    await tutores.asignar(admin, curso.id, { tutorId });
    const otroId = await usuarioFijo('tutor', 'tutor2.pruebas-calificacion-eval@posgrado.example', 'TutorAjeno', 51);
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
  const larga = (extra: Partial<PreguntaDto> = {}): PreguntaDto => ({ tipo: 'respuesta_larga', enunciado: `Explica la historia de Quito (${++contador})`, ...extra });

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

  /** Evaluación publicada y abierta con tres preguntas: única (2 puntos), corta con adjuntos (4) y larga (4). Total 10. */
  const mixta = async (e: Escenario, extra: Partial<EvaluacionDto> = {}, obligatorias: boolean[] = [false, false, false]) => {
    const p1 = await banco.crear(e.tutor, e.asignaturaId, unica());
    const pA = await banco.crear(e.tutor, e.asignaturaId, corta());
    const pB = await banco.crear(e.tutor, e.asignaturaId, larga());
    const ev = await evaluaciones.crear(e.tutor, e.asignaturaId, dtoEv(extra));
    await evaluaciones.definirPreguntas(e.tutor, ev.id, {
      elementos: [
        { tipo: 'pregunta' as const, preguntaId: p1.id, puntos: 2, obligatoria: obligatorias[0] },
        { tipo: 'pregunta' as const, preguntaId: pA.id, puntos: 4, obligatoria: obligatorias[1] },
        { tipo: 'pregunta' as const, preguntaId: pB.id, puntos: 4, obligatoria: obligatorias[2] },
      ],
    });
    await evaluaciones.publicar(e.tutor, ev.id);
    return { evaluacionId: ev.id, preguntas: [p1, pA, pB] };
  };

  const correctaDe = async (preguntaIntentoId: string) => {
    const p = await prisma.preguntaIntento.findUniqueOrThrow({ where: { id: preguntaIntentoId }, select: { versionPregunta: { select: { opciones: { where: { correcta: true }, select: { id: true } } } } } });
    return p.versionPregunta.opciones.map((o) => o.id);
  };
  const incorrectaDe = async (preguntaIntentoId: string) => {
    const p = await prisma.preguntaIntento.findUniqueOrThrow({ where: { id: preguntaIntentoId }, select: { versionPregunta: { select: { opciones: { where: { correcta: false }, select: { id: true } } } } } });
    return p.versionPregunta.opciones.map((o) => o.id);
  };

  /** Inicia un intento y devuelve las preguntas en el orden mostrado: [única, corta, larga]. */
  const iniciar = async (est: Estudiante, evaluacionId: string) => {
    const r = await rendicion.iniciar(est.actor, evaluacionId, new Date());
    return { intentoId: r.intento.id, preguntas: r.intento.preguntas };
  };

  /** Inicia, responde y (por defecto) envía. `null` = sin responder. */
  const rendir = async (est: Estudiante, evaluacionId: string, r: { unica?: 'bien' | 'mal' | null; corta?: string | null; larga?: string | null; enviar?: boolean } = {}) => {
    const { intentoId, preguntas } = await iniciar(est, evaluacionId);
    const [pu, pc, pl] = preguntas;
    const ahora = () => new Date();
    if (r.unica) await rendicion.responder(est.actor, intentoId, pu!.id, { opcionIds: r.unica === 'bien' ? await correctaDe(pu!.id) : (await incorrectaDe(pu!.id)).slice(0, 1) }, ahora());
    if (r.corta) await rendicion.responder(est.actor, intentoId, pc!.id, { texto: r.corta }, ahora());
    if (r.larga) await rendicion.responder(est.actor, intentoId, pl!.id, { texto: r.larga }, ahora());
    if (r.enviar !== false) await rendicion.enviar(est.actor, intentoId, ahora());
    return { intentoId, pu: pu!.id, pc: pc!.id, pl: pl!.id };
  };

  /** Cierra la evaluación (cierre vigente ya pasado) sin tocar los intentos. */
  const cerrar = (evaluacionId: string) =>
    prisma.$executeRaw`UPDATE evaluaciones SET fecha_cierre = now() - interval '1 minute', cierre_vigente = now() - interval '1 minute' WHERE id = ${evaluacionId}`;

  const tutorVe = (e: Escenario) => ({ tipo: 'tutor' as const, usuarioId: e.tutor.id });
  const detalleIntento = (e: Escenario, intentoId: string) => evaluaciones.detalleDeIntento(tutorVe(e), intentoId);
  const auditorias = (accion: string, recursoId?: string) => prisma.auditoria.count({ where: { accion, ...(recursoId ? { recursoId } : {}) } });

  const pdf = (nombre = 'respuesta.pdf', extra = ''): ArchivoRecibido => {
    const buffer = Buffer.from(`%PDF-1.4\n% ${randomBytes(8).toString('hex')} ${extra}\n%%EOF`);
    return { originalname: nombre, mimetype: 'application/pdf', size: buffer.length, buffer };
  };
  const png = (): ArchivoRecibido => {
    const buffer = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(24)]);
    return { originalname: 'imagen.png', mimetype: 'image/png', size: buffer.length, buffer };
  };

  const archivosEnDisco = async (): Promise<number> => {
    let total = 0;
    const recorrer = async (dir: string): Promise<void> => {
      for (const ent of await readdir(dir, { withFileTypes: true })) {
        if (ent.isDirectory()) await recorrer(join(dir, ent.name));
        else total += 1;
      }
    };
    await recorrer(carpeta);
    return total;
  };

  /** Revisa las dos abiertas de un intento con los puntos dados y confirma el intento: deja al estudiante calificado. */
  const calificarIntento = async (e: Escenario, est: Estudiante, r: { intentoId: string; pc: string; pl: string }, puntos: [number, number] = [4, 4], retroalimentacion?: string) => {
    // Con motivo: alguna abierta puede haber quedado sin responder (D-223).
    await calificaciones.puntuar(e.tutor, r.intentoId, r.pc, { puntos: puntos[0], motivo: 'Revisión de prueba' });
    await calificaciones.puntuar(e.tutor, r.intentoId, r.pl, { puntos: puntos[1], motivo: 'Revisión de prueba' });
    return calificaciones.calificar(e.tutor, (await prisma.intentoEvaluacion.findUniqueOrThrow({ where: { id: r.intentoId }, select: { evaluacionId: true } })).evaluacionId, est.matriculaId, { intentoId: r.intentoId, retroalimentacion });
  };

  beforeAll(async () => {
    dotenv.config({ path: '../../.env' });
    dotenv.config({ path: '.env', override: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    carpeta = await mkdtemp(join(tmpdir(), 'evaluaciones-fase-b-'));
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

    const facultad = await prisma.facultad.create({ data: { codigo: `ZF${sufijo}`, nombre: 'Facultad de integración (calificación de evaluaciones)' }, select: { id: true } });
    base.facultadId = facultad.id;
    const programa = await prisma.programa.create({ data: { codigo: `ZF${sufijo}`, nombre: 'Programa de integración (calificación de evaluaciones)', facultadId: facultad.id, modalidad: 'virtual' }, select: { id: true } });
    base.programaId = programa.id;
    const periodo = await prisma.periodoAcademico.create({
      data: { codigo: `ZF${sufijo}`, nombre: 'Período de integración (calificación de evaluaciones)', fechaInicio: new Date('2026-09-01T00:00:00Z'), fechaFin: new Date('2027-08-01T00:00:00Z') },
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

  // ------------------------------------------------------------------------------- banco: abiertas, adjuntos y respuesta modelo

  it('banco: las abiertas llevan adjuntos y respuesta modelo opcionales; las reglas y las versiones (D-209, D-214)', async () => {
    const e = await escenario();
    const c = await banco.crear(e.tutor, e.asignaturaId, corta());
    expect(c).toMatchObject({ tipo: 'respuesta_corta', versionActual: 1, opciones: [], adjuntos: { formatos: ['pdf'], tamanoMaximoMb: 1, maxArchivos: 2 }, respuestaModelo: MODELO });
    const l = await banco.crear(e.tutor, e.asignaturaId, larga());
    expect(l).toMatchObject({ tipo: 'respuesta_larga', opciones: [], adjuntos: null, respuestaModelo: null });
    expect(await codigo(banco.crear(e.tutor, e.asignaturaId, corta({ opciones: [{ texto: 'A', correcta: true }] })))).toBe('opciones-no-admitidas');
    expect(await codigo(banco.crear(e.tutor, e.asignaturaId, corta({ verdadera: true })))).toBe('opciones-no-admitidas');
    expect(await codigo(banco.crear(e.tutor, e.asignaturaId, { ...unica(), adjuntos: { formatos: ['pdf'], tamanoMaximoMb: 1, maxArchivos: 1 } }))).toBe('adjuntos-no-admitidos');
    expect(await codigo(banco.crear(e.tutor, e.asignaturaId, { ...unica(), respuestaModelo: 'x' }))).toBe('respuesta-modelo-no-admitida');
    expect(await codigo(banco.crear(e.tutor, e.asignaturaId, corta({ adjuntos: { formatos: ['zip'], tamanoMaximoMb: 1, maxArchivos: 1 } })))).toBe('formato-invalido');
    expect(await codigo(banco.crear(e.tutor, e.asignaturaId, corta({ adjuntos: { formatos: [], tamanoMaximoMb: 1, maxArchivos: 1 } })))).toBe('formatos-requeridos');
    // Los formatos se normalizan: minúsculas, sin repetir y en el orden de D-137.
    const n = await banco.crear(e.tutor, e.asignaturaId, corta({ adjuntos: { formatos: ['PNG', 'pdf', 'PDF', 'docx'], tamanoMaximoMb: 20, maxArchivos: 5 } }));
    expect(n.adjuntos).toEqual({ formatos: ['pdf', 'docx', 'png'], tamanoMaximoMb: 20, maxArchivos: 5 });
    // Editar los adjuntos crea una versión nueva y la anterior no cambia; sin cambios no se crea otra.
    expect((await banco.editar(e.tutor, c.id, { ...corta({ enunciado: c.enunciado }) })).versionActual).toBe(1);
    const v2 = await banco.editar(e.tutor, c.id, corta({ enunciado: c.enunciado, adjuntos: { formatos: ['pdf', 'png'], tamanoMaximoMb: 2, maxArchivos: 3 }, motivo: 'Más archivos' }));
    expect(v2.versionActual).toBe(2);
    expect(v2.versiones!.map((v) => v.adjuntos?.maxArchivos)).toEqual([3, 2]);
    // Copiar a otra asignatura conserva adjuntos y respuesta modelo.
    const { copiadas } = await banco.copiar(e.tutor, e.otraAsignaturaId, [c.id]);
    expect(copiadas[0]).toMatchObject({ tipo: 'respuesta_corta', adjuntos: { formatos: ['pdf', 'png'], tamanoMaximoMb: 2, maxArchivos: 3 }, respuestaModelo: MODELO });
  });

  // ------------------------------------------------------------------------------- restricciones de la base

  it('la base rechaza lo incoherente aunque el INSERT sea directo: versiones, respuestas, adjuntos, puntuaciones y calificaciones', async () => {
    const e = await escenario(2);
    const [a, b] = e.estudiantes as [Estudiante, Estudiante];
    const { evaluacionId, preguntas } = await mixta(e);
    const [, pAbierta] = preguntas;
    // --- versiones de pregunta
    const version = (data: object, tipo: 'respuesta_corta' | 'seleccion_unica' = 'respuesta_corta', numero = 90) =>
      prisma.$transaction((tx) =>
        tx.versionPregunta.create({
          data: { preguntaId: tipo === 'respuesta_corta' ? pAbierta!.id : preguntas[0]!.id, numero, enunciado: 'X', tipo, autorId: e.tutor.id, ...data } as never,
        }),
      );
    const ok = { permiteAdjuntos: true, formatosAdjuntos: ['pdf'], tamanoMaximoMb: 5, maxAdjuntos: 2 };
    await expect(version({ ...ok, formatosAdjuntos: ['zip'] })).rejects.toThrow();
    await expect(version({ ...ok, tamanoMaximoMb: 21 })).rejects.toThrow();
    await expect(version({ ...ok, tamanoMaximoMb: 0 })).rejects.toThrow();
    await expect(version({ ...ok, maxAdjuntos: 6 })).rejects.toThrow();
    await expect(version({ ...ok, maxAdjuntos: null })).rejects.toThrow();
    await expect(version({ ...ok, formatosAdjuntos: [] })).rejects.toThrow();
    await expect(version({ permiteAdjuntos: false, formatosAdjuntos: ['pdf'] })).rejects.toThrow();
    await expect(version({ permiteAdjuntos: false, tamanoMaximoMb: 5 })).rejects.toThrow();
    await expect(version({ respuestaModelo: 'x' }, 'seleccion_unica')).rejects.toThrow(); // modelo solo en abiertas
    await expect(version({ ...ok }, 'seleccion_unica')).rejects.toThrow(); // adjuntos solo en abiertas
    await expect(version({ opciones: { create: [{ orden: 1, texto: 'A', correcta: true }] } })).rejects.toThrow(); // abierta con opciones
    await expect(version({ respuestaModelo: '' })).rejects.toThrow();
    await expect(version({ ...ok, respuestaModelo: 'Modelo' })).resolves.toBeDefined();
    await expect(version({}, 'respuesta_corta', 91)).resolves.toBeDefined();

    // --- respuestas
    const { intentoId, preguntas: filas } = await iniciar(a, evaluacionId);
    const [pu, pc, pl] = filas as [(typeof filas)[number], (typeof filas)[number], (typeof filas)[number]];
    const respuesta = (preguntaIntentoId: string, data: object) => prisma.respuestaIntento.create({ data: { preguntaIntentoId, guardadoEn: new Date(), ...data } as never });
    await expect(respuesta(pc.id, { opcionesElegidas: ['x'] })).rejects.toThrow(); // abierta con opciones elegidas
    await expect(respuesta(pu.id, { texto: 'hola' })).rejects.toThrow(); // cerrada con texto
    await expect(respuesta(pc.id, { texto: 'x'.repeat(501) })).rejects.toThrow(); // corta > 500
    await expect(respuesta(pl.id, { texto: 'x'.repeat(20_001) })).rejects.toThrow(); // larga > 20 000
    await expect(respuesta(pl.id, { texto: '' })).rejects.toThrow();
    const larga20k = await respuesta(pl.id, { texto: 'x'.repeat(20_000) });
    expect(larga20k.texto).toHaveLength(20_000);
    await expect(respuesta(pc.id, { texto: 'x'.repeat(500) })).resolves.toBeDefined();

    // --- adjuntos: máximo de vigentes y solo en preguntas que los permiten
    const archivoFila = async () => {
      const id = await archivoNuevo();
      archivosSueltos.push(id);
      return id;
    };
    const archivoNuevo = async () => (await prisma.archivo.create({ data: { claveAlmacenamiento: `fb-${sufijo}-${randomBytes(6).toString('hex')}`, nombreOriginal: 'a.pdf', tamano: 1, formato: 'pdf', tipoMime: 'application/pdf', checksum: 'b'.repeat(64), subidoPorId: a.estudianteId }, select: { id: true } })).id;
    const respCorta = await prisma.respuestaIntento.findUniqueOrThrow({ where: { preguntaIntentoId: pc.id }, select: { id: true } });
    const respLarga = await prisma.respuestaIntento.findUniqueOrThrow({ where: { preguntaIntentoId: pl.id }, select: { id: true } });
    await expect(prisma.archivoRespuesta.create({ data: { respuestaIntentoId: respLarga.id, archivoId: await archivoFila() } })).rejects.toThrow(); // la larga no admite adjuntos
    await prisma.archivoRespuesta.create({ data: { respuestaIntentoId: respCorta.id, archivoId: await archivoFila() } });
    await prisma.archivoRespuesta.create({ data: { respuestaIntentoId: respCorta.id, archivoId: await archivoFila() } });
    await expect(prisma.archivoRespuesta.create({ data: { respuestaIntentoId: respCorta.id, archivoId: await archivoFila() } })).rejects.toThrow(); // máx. 2
    await expect(prisma.archivoRespuesta.deleteMany({ where: { respuestaIntentoId: respCorta.id } })).rejects.toThrow(); // nada se borra
    // Retirar solo cambia vigente/retirado_en; nada más.
    const ar = await prisma.archivoRespuesta.findFirstOrThrow({ where: { respuestaIntentoId: respCorta.id } });
    await expect(prisma.archivoRespuesta.update({ where: { id: ar.id }, data: { respuestaIntentoId: respLarga.id } })).rejects.toThrow();
    await expect(prisma.archivoRespuesta.update({ where: { id: ar.id }, data: { vigente: false } })).rejects.toThrow(); // retirado_en obligatorio (CHECK)
    await expect(prisma.archivoRespuesta.update({ where: { id: ar.id }, data: { vigente: false, retiradoEn: new Date() } })).resolves.toBeDefined();
    await expect(prisma.archivoRespuesta.update({ where: { id: ar.id }, data: { vigente: true, retiradoEn: null } })).rejects.toThrow(); // no se reactiva

    // --- puntuaciones: solo con el intento finalizado, en rango y del tipo que corresponde
    const puntuacion = (preguntaIntentoId: string, data: object) => prisma.puntuacionPregunta.create({ data: { preguntaIntentoId, puntos: 1, tipo: 'revision', revisadoPorId: e.tutor.id, ...data } as never });
    await expect(puntuacion(pc.id, {})).rejects.toThrow(); // intento en curso
    await rendicion.enviar(a.actor, intentoId, new Date());
    await expect(puntuacion(pc.id, { puntos: 4.01 })).rejects.toThrow(); // más que la pregunta
    await expect(puntuacion(pc.id, { puntos: -1 })).rejects.toThrow();
    await expect(puntuacion(pc.id, { tipo: 'ajuste' })).rejects.toThrow(); // una abierta se revisa
    await expect(puntuacion(pu.id, { tipo: 'revision' })).rejects.toThrow(); // una cerrada se ajusta
    await expect(puntuacion(pc.id, { comentario: 'x'.repeat(2001) })).rejects.toThrow();
    const pz = await puntuacion(pc.id, {});
    await expect(prisma.puntuacionPregunta.update({ where: { id: pz.id }, data: { puntos: 4.5 } })).rejects.toThrow();
    await expect(prisma.puntuacionPregunta.update({ where: { id: pz.id }, data: { preguntaIntentoId: pl.id } })).rejects.toThrow();
    await expect(prisma.puntuacionPregunta.deleteMany({ where: { id: pz.id } })).rejects.toThrow();
    const hist = (data: object) => prisma.versionPuntuacionPregunta.create({ data: { puntuacionId: pz.id, version: 1, tipo: 'ajuste', cambiadoPorId: e.tutor.id, despues: {}, ...data } as never });
    await expect(hist({})).rejects.toThrow(); // un ajuste sin motivo
    await expect(hist({ motivo: 'ab' })).rejects.toThrow();
    const h = await hist({ motivo: 'Corrección' });
    await expect(prisma.versionPuntuacionPregunta.update({ where: { id: h.id }, data: { motivo: 'otro' } })).rejects.toThrow();

    // --- lo enviado no cambia: ni la fotografía ni la respuesta
    await expect(prisma.preguntaIntento.updateMany({ where: { intentoId }, data: { puntos: 99 } })).rejects.toThrow();
    await expect(prisma.respuestaIntento.updateMany({ where: { id: respCorta.id }, data: { texto: 'cambiado' } })).rejects.toThrow();
    await expect(prisma.intentoEvaluacion.update({ where: { id: intentoId }, data: { notaAutomatica: 100 } })).rejects.toThrow();

    // --- calificaciones: nota 0–100, intento de la misma evaluación y matrícula, finalizado; «No rendida» sin intentos
    const calificacion = (data: object) => prisma.calificacionEvaluacion.create({ data: { evaluacionId, matriculaId: a.matriculaId, intentoId, nota: 50, calificadoPorId: e.tutor.id, ...data } as never });
    await expect(calificacion({ nota: 101 })).rejects.toThrow();
    await expect(calificacion({ nota: -1 })).rejects.toThrow();
    await expect(calificacion({ intentoId: null })).rejects.toThrow(); // sin intento debe ser «No rendida»
    await expect(calificacion({ noRendida: true, nota: 0 })).rejects.toThrow(); // «No rendida» con intento
    await expect(calificacion({ matriculaId: b.matriculaId })).rejects.toThrow(); // intento de otro estudiante (clave compuesta)
    await expect(calificacion({ retroalimentacion: 'x'.repeat(5001) })).rejects.toThrow();
    await expect(prisma.calificacionEvaluacion.create({ data: { evaluacionId, matriculaId: a.matriculaId, noRendida: true, nota: 0, calificadoPorId: e.tutor.id } })).rejects.toThrow(); // a tiene intentos
    const { intentoId: enCurso } = await iniciar(b, evaluacionId);
    await expect(calificacion({ matriculaId: b.matriculaId, intentoId: enCurso })).rejects.toThrow(); // intento en curso
    const c = await calificacion({});
    await expect(prisma.calificacionEvaluacion.create({ data: { evaluacionId, matriculaId: a.matriculaId, intentoId, nota: 10, calificadoPorId: e.tutor.id } })).rejects.toThrow(); // una por estudiante
    await expect(prisma.calificacionEvaluacion.update({ where: { id: c.id }, data: { matriculaId: b.matriculaId } })).rejects.toThrow();
    await expect(prisma.calificacionEvaluacion.deleteMany({ where: { id: c.id } })).rejects.toThrow();
    await expect(prisma.versionCalificacionEvaluacion.create({ data: { calificacionId: c.id, version: 0, tipo: 'calificada', cambiadoPorId: e.tutor.id, despues: {} } })).rejects.toThrow();
  });

  // ------------------------------------------------------------------------------- rendición con abiertas

  it('rendición: la abierta se responde con texto (D-210), cuenta como respondida con texto o adjunto y no filtra la respuesta modelo', async () => {
    const e = await escenario(2);
    const { evaluacionId } = await mixta(e, {}, [false, true, false]); // la corta es obligatoria
    const [a, b] = e.estudiantes as [Estudiante, Estudiante];
    const ini = await rendicion.iniciar(a.actor, evaluacionId, new Date());
    const intentoId = ini.intento.id;
    const [pu, pc, pl] = ini.intento.preguntas as [(typeof ini.intento.preguntas)[number], (typeof ini.intento.preguntas)[number], (typeof ini.intento.preguntas)[number]];
    expect([pu.tipo, pc.tipo, pl.tipo]).toEqual(['seleccion_unica', 'respuesta_corta', 'respuesta_larga']);
    expect(pc).toMatchObject({ opciones: [], adjuntosPermitidos: { formatos: ['pdf'], tamanoMaximoMb: 1, maxArchivos: 2 } });
    expect(pl.adjuntosPermitidos).toBeNull();
    // La respuesta modelo y lo que se configuró «al publicar» no salen durante el intento.
    expect(JSON.stringify(ini)).not.toContain(MODELO);
    expect(pc).not.toHaveProperty('respuestaModelo');
    const r = (pid: string, dto: object) => rendicion.responder(a.actor, intentoId, pid, dto, new Date());
    expect(await codigo(r(pu.id, { texto: 'hola' }))).toBe('texto-no-admitido');
    expect(await codigo(r(pu.id, {}))).toBe('opciones-requeridas');
    expect(await codigo(r(pc.id, { opcionIds: ['x'] }))).toBe('opciones-no-admitidas');
    expect(await codigo(r(pc.id, {}))).toBe('texto-requerido');
    expect(await codigo(r(pc.id, { texto: 'x'.repeat(501) }))).toBe('texto-demasiado-largo');
    expect(await codigo(r(pl.id, { texto: 'x'.repeat(20_001) }))).toBe('texto-demasiado-largo');
    expect(await r(pl.id, { texto: 'x'.repeat(5000) })).toMatchObject({ respondida: true });
    expect(await r(pc.id, { texto: '   ' })).toMatchObject({ respondida: false });
    // La obligatoria sin responder impide enviar; con texto, no.
    const falta = await cuerpoDeError(rendicion.enviar(a.actor, intentoId, new Date()));
    expect(falta).toMatchObject({ error: 'obligatorias-sin-responder', faltantes: [2] });
    expect(await r(pc.id, { texto: 'Quito' })).toMatchObject({ respondida: true });
    const vista = (await rendicion.intento(a.estudianteId, intentoId)).intento;
    expect(vista.preguntas.find((p) => p.id === pc.id)?.respuesta).toMatchObject({ texto: 'Quito', opcionIds: [], adjuntos: [] });
    const envio = await rendicion.enviar(a.actor, intentoId, new Date());
    expect(envio.resumen).toEqual({ total: 3, respondidas: 2, sinResponder: 1 });
    // D-210: una abierta con solo un adjunto vigente cuenta como respondida (también para la obligatoria).
    const ini2 = await iniciar(b, evaluacionId);
    const pc2 = ini2.preguntas[1]!;
    expect(await codigo(rendicion.enviar(b.actor, ini2.intentoId, new Date()))).toBe('obligatorias-sin-responder');
    await rendicion.agregarAdjunto(b.actor, ini2.intentoId, pc2.id, pdf(), new Date());
    const envio2 = await rendicion.enviar(b.actor, ini2.intentoId, new Date());
    expect(envio2.resumen).toEqual({ total: 3, respondidas: 1, sinResponder: 2 });
    // En el intento finalizado nada de «al publicar» sale al estudiante.
    expect(envio.intento.preguntas).toEqual([]);
  });

  // ------------------------------------------------------------------------------- adjuntos del estudiante

  it('adjuntos: formato, tamaño, tope, quitar, intento ajeno, tiempo, intento finalizado, navegación, antivirus y descargas (D-200, D-217, D-218)', async () => {
    const e = await escenario(2);
    const { evaluacionId } = await mixta(e, { verRespuestas: 'nunca' });
    const [a, b] = e.estudiantes as [Estudiante, Estudiante];
    const { intentoId, preguntas } = await iniciar(a, evaluacionId);
    const [pu, pc, pl] = preguntas as [(typeof preguntas)[number], (typeof preguntas)[number], (typeof preguntas)[number]];
    const subir = (est: Estudiante, pid: string, archivo: ArchivoRecibido | undefined, ahora = new Date()) => rendicion.agregarAdjunto(est.actor, intentoId, pid, archivo, ahora);
    const inicio = await archivosEnDisco();

    expect(await subir(a, pc.id, png()).catch((x: unknown) => (x instanceof BadRequestException ? 'rechazado' : x))).toBe('rechazado'); // formato fuera de la pregunta
    expect(await codigo(subir(a, pl.id, pdf()))).toBe('adjuntos-no-permitidos'); // la larga no los admite
    expect(await codigo(subir(a, pu.id, pdf()))).toBe('adjuntos-no-permitidos'); // ni la cerrada
    await expect(subir(a, pc.id, { ...pdf(), size: 1024 * 1024 + 1 })).rejects.toBeInstanceOf(PayloadTooLargeException); // más que el máximo de la pregunta
    await expect(subir(a, pc.id, undefined)).rejects.toBeInstanceOf(BadRequestException);
    expect(await archivosEnDisco()).toBe(inicio);

    const r1 = await subir(a, pc.id, pdf('uno.pdf'));
    expect(r1).toMatchObject({ respondida: true, adjuntos: [{ nombre: 'uno.pdf', formato: 'pdf' }] });
    const r2 = await subir(a, pc.id, pdf('dos.pdf'));
    expect(r2.adjuntos.map((x) => x.nombre)).toEqual(['uno.pdf', 'dos.pdf']);
    expect(await codigo(subir(a, pc.id, pdf('tres.pdf')))).toBe('demasiados-adjuntos');
    expect(await archivosEnDisco()).toBe(inicio + 2); // el tercero se descartó

    // Quitar (D-217): queda marcado como retirado y se conserva; libera un lugar.
    const [uno, dos] = r2.adjuntos as [(typeof r2.adjuntos)[number], (typeof r2.adjuntos)[number]];
    const q = await rendicion.quitarAdjunto(a.actor, intentoId, pc.id, uno.archivoId, new Date());
    expect(q.adjuntos.map((x) => x.nombre)).toEqual(['dos.pdf']);
    const filaQuitada = await prisma.archivoRespuesta.findUniqueOrThrow({ where: { archivoId: uno.archivoId }, select: { vigente: true, retiradoEn: true, archivo: { select: { id: true } } } });
    expect(filaQuitada).toMatchObject({ vigente: false });
    expect(filaQuitada.retiradoEn).not.toBeNull();
    expect(await archivosEnDisco()).toBe(inicio + 2);
    expect(await codigo(rendicion.quitarAdjunto(a.actor, intentoId, pc.id, uno.archivoId, new Date()))).toBe('no-encontrado');
    expect((await subir(a, pc.id, pdf('tres.pdf'))).adjuntos).toHaveLength(2);

    // Intento ajeno: 404 uniforme, también en la guardia previa a multer.
    expect(await codigo(rendicion.comprobarSubidaPrevia(b.estudianteId, intentoId, pc.id, new Date()))).toBe('no-encontrado');
    expect(await codigo(subir(b, pc.id, pdf()))).toBe('no-encontrado');
    expect(await codigo(rendicion.quitarAdjunto(b.actor, intentoId, pc.id, dos.archivoId, new Date()))).toBe('no-encontrado');
    expect(await codigo(rendicion.comprobarSubidaPrevia(a.estudianteId, intentoId, 'no-existe', new Date()))).toBe('no-encontrado');

    // Antivirus: un archivo infectado se rechaza y no queda en disco.
    const antes = await archivosEnDisco();
    await quitarUno(a, intentoId, pc.id);
    const espia = jest.spyOn(archivosSrv, 'analizar').mockResolvedValueOnce({ limpio: false, amenaza: 'Eicar-Test-Signature' });
    expect(await subir(a, pc.id, pdf('virus.pdf')).catch((x: unknown) => (x instanceof BadRequestException ? (x.getResponse() as { error: string }).error : x))).toBe('archivo-malicioso');
    espia.mockRestore();
    expect(await archivosEnDisco()).toBe(antes);

    // Descargas: el estudiante, solo lo suyo y vigente; el tutor con alcance, también lo retirado; los demás, 404. Quedan auditadas.
    const vigente = (await rendicion.intento(a.estudianteId, intentoId)).intento.preguntas.find((p) => p.id === pc.id)!.respuesta!.adjuntos[0]!;
    const propio = await calificaciones.adjuntoParaDescargar(a.estudianteId, intentoId, vigente.archivoId, { tipo: 'estudiante' });
    expect(propio.nombreOriginal).toBe(vigente.nombre);
    propio.contenido.destroy();
    expect(await codigo(calificaciones.adjuntoParaDescargar(b.estudianteId, intentoId, vigente.archivoId, { tipo: 'estudiante' }))).toBe('no-encontrado');
    expect(await codigo(calificaciones.adjuntoParaDescargar(a.estudianteId, intentoId, uno.archivoId, { tipo: 'estudiante' }))).toBe('no-encontrado'); // retirado
    const delTutor = await calificaciones.adjuntoParaDescargar(e.tutor.id, intentoId, uno.archivoId, { tipo: 'tutor' });
    delTutor.contenido.destroy();
    expect(await codigo(calificaciones.adjuntoParaDescargar(e.otroTutor.id, intentoId, vigente.archivoId, { tipo: 'tutor' }))).toBe('no-encontrado');
    expect(await codigo(calificaciones.adjuntoParaDescargar(e.tutor.id, 'no-existe', vigente.archivoId, { tipo: 'tutor' }))).toBe('no-encontrado');
    expect(await codigo(calificaciones.adjuntoParaDescargar(admin.id, intentoId, vigente.archivoId, { tipo: 'gestion', programas: ['otro-programa'] }))).toBe('no-encontrado');
    const gestion = await calificaciones.adjuntoParaDescargar(admin.id, intentoId, vigente.archivoId, { tipo: 'gestion', programas: [base.programaId!] });
    gestion.contenido.destroy();
    expect(await prisma.auditoria.count({ where: { accion: 'archivo.descargado', recursoId: vigente.archivoId, actorId: admin.id } })).toBe(1);
    // D-313: la persona dueña no audita; en cuarentena, 404 para todos.
    expect(await prisma.auditoria.count({ where: { accion: 'archivo.descargado', recursoId: vigente.archivoId, actorId: a.estudianteId } })).toBe(0);
    await prisma.archivo.update({ where: { id: vigente.archivoId }, data: { estado: 'en_cuarentena' } });
    expect(await codigo(calificaciones.adjuntoParaDescargar(a.estudianteId, intentoId, vigente.archivoId, { tipo: 'estudiante' }))).toBe('no-encontrado');
    expect(await codigo(calificaciones.adjuntoParaDescargar(admin.id, intentoId, vigente.archivoId, { tipo: 'gestion', programas: undefined }))).toBe('no-encontrado');
    await prisma.archivo.update({ where: { id: vigente.archivoId }, data: { estado: 'activo' } });
    expect(await auditorias('evaluacion.adjunto_agregado', intentoId)).toBe(3);
    expect(await auditorias('evaluacion.adjunto_retirado', intentoId)).toBe(2);

    // Intento finalizado: ni subir ni quitar; con «ver respuestas: nunca» el estudiante tampoco descarga lo suyo (D-218).
    await rendicion.enviar(a.actor, intentoId, new Date());
    expect(await codigo(subir(a, pc.id, pdf()))).toBe('intento-finalizado');
    expect(await codigo(rendicion.quitarAdjunto(a.actor, intentoId, pc.id, vigente.archivoId, new Date()))).toBe('intento-finalizado');
    expect(await codigo(calificaciones.adjuntoParaDescargar(a.estudianteId, intentoId, vigente.archivoId, { tipo: 'estudiante' }))).toBe('no-encontrado');
  });

  /** Quita el primer adjunto vigente de la pregunta (auxiliar de la prueba de adjuntos). */
  async function quitarUno(est: Estudiante, intentoId: string, preguntaIntentoId: string) {
    const v = (await rendicion.intento(est.estudianteId, intentoId)).intento.preguntas.find((p) => p.id === preguntaIntentoId)!.respuesta!.adjuntos[0]!;
    await rendicion.quitarAdjunto(est.actor, intentoId, preguntaIntentoId, v.archivoId, new Date());
  }

  it('adjuntos: pasado el límite (D-192) el intento se cierra y el archivo no se conserva; en secuencial solo la pregunta actual', async () => {
    const e = await escenario(2);
    const [a, b] = e.estudiantes as [Estudiante, Estudiante];
    const { evaluacionId } = await mixta(e);
    const { intentoId, preguntas } = await iniciar(a, evaluacionId);
    const pc = preguntas[1]!;
    const inicio = await archivosEnDisco();
    const tarde = new Date(Date.now() + 31 * MIN);
    expect(await codigo(rendicion.agregarAdjunto(a.actor, intentoId, pc.id, pdf(), tarde))).toBe('tiempo-agotado');
    expect(await prisma.intentoEvaluacion.findUniqueOrThrow({ where: { id: intentoId }, select: { estado: true, origenFin: true } })).toEqual({ estado: 'finalizado', origenFin: 'tiempo' });
    expect(await archivosEnDisco()).toBe(inicio);
    expect(await prisma.archivoRespuesta.count({ where: { respuesta: { preguntaIntentoId: pc.id } } })).toBe(0);

    const sec = await mixta(e, { navegacion: 'secuencial' });
    const s = await iniciar(b, sec.evaluacionId);
    // En secuencial solo viaja la pregunta actual (la única); subir a otra es un 409.
    expect(s.preguntas).toHaveLength(1);
    const filas = await prisma.preguntaIntento.findMany({ where: { intentoId: s.intentoId }, orderBy: { ordenMostrado: 'asc' }, select: { id: true } });
    expect(await codigo(rendicion.agregarAdjunto(b.actor, s.intentoId, filas[1]!.id, pdf(), new Date()))).toBe('pregunta-no-disponible');
    expect(await codigo(rendicion.comprobarSubidaPrevia(b.estudianteId, s.intentoId, filas[1]!.id, new Date()))).toBe('pregunta-no-disponible');
    expect(await archivosEnDisco()).toBe(inicio);
  });

  // ------------------------------------------------------------------------------- cierre con abiertas

  it('cierre: la abierta respondida queda por revisar (nota parcial); la sin responder vale 0 y no queda pendiente (D-194)', async () => {
    const e = await escenario(2);
    const { evaluacionId } = await mixta(e);
    const [a, b] = e.estudiantes as [Estudiante, Estudiante];
    const r = await rendir(a, evaluacionId, { unica: 'bien', corta: 'Quito', larga: null });
    const d = await detalleIntento(e, r.intentoId);
    expect(d).toMatchObject({ estado: 'finalizado', puntosObtenidos: 2, puntosPosibles: 10, notaAutomatica: 20, pendienteRevision: true, pendientes: 1, notaFinal: null, puntosEfectivos: 2, cuenta: false });
    expect(d.preguntas[0]).toMatchObject({ tipo: 'seleccion_unica', correcta: true, puntosObtenidos: 2, puntosEfectivos: 2, pendiente: false });
    expect(d.preguntas[1]).toMatchObject({ tipo: 'respuesta_corta', respondida: true, texto: 'Quito', correcta: null, puntosObtenidos: null, puntosEfectivos: null, pendiente: true, respuestaModelo: MODELO });
    expect(d.preguntas[2]).toMatchObject({ tipo: 'respuesta_larga', respondida: false, correcta: false, puntosObtenidos: 0, puntosEfectivos: 0, pendiente: false });
    // El cierre automático hace lo mismo (barrido): sin respuestas, nada queda por revisar.
    const { intentoId } = await iniciar(b, evaluacionId);
    expect(await rendicion.cerrarSiVencido(intentoId, new Date(Date.now() + 31 * MIN))).toBe(true);
    expect(await detalleIntento(e, intentoId)).toMatchObject({ estado: 'finalizado', origenFin: 'tiempo', pendienteRevision: false, pendientes: 0, notaFinal: 0, notaAutomatica: 0 });
    // El estudiante no ve nada de esto sin publicar (D-213).
    expect((await rendicion.intento(a.estudianteId, r.intentoId)).intento.resultado).toBeNull();
  });

  // ------------------------------------------------------------------------------- puntuación manual

  it('puntuación: rango y decimales, abierta libre con historial, ajuste de cerrada con motivo, fotografía intacta (D-194, D-199, D-215)', async () => {
    const e = await escenario(2);
    const { evaluacionId } = await mixta(e);
    const [a, b] = e.estudiantes as [Estudiante, Estudiante];
    const r = await rendir(a, evaluacionId, { unica: 'bien', corta: 'Quito', larga: 'Una historia larga' });
    const p = (pid: string, dto: { puntos: number; comentario?: string; motivo?: string }, actor = e.tutor) => calificaciones.puntuar(actor, r.intentoId, pid, dto);
    expect(await codigo(p(r.pc, { puntos: 4.01 }))).toBe('puntos-invalidos');
    expect(await codigo(p(r.pc, { puntos: -1 }))).toBe('puntos-invalidos');
    expect(await codigo(p(r.pc, { puntos: 1.234 }))).toBe('puntos-invalidos');
    expect(await codigo(p('no-existe', { puntos: 1 }))).toBe('no-encontrado');
    expect(await codigo(p(r.pc, { puntos: 1 }, e.otroTutor))).toBe('no-encontrado');
    expect(await codigo(calificaciones.puntuar(e.tutor, 'no-existe', r.pc, { puntos: 1 }))).toBe('no-encontrado');

    const d1 = await p(r.pc, { puntos: 3, comentario: 'Bien' });
    expect(d1.preguntas[1]).toMatchObject({ puntuacion: { puntos: 3, tipo: 'revision', comentario: 'Bien', version: 1 }, puntosEfectivos: 3, pendiente: false, puntosObtenidos: null });
    expect(d1).toMatchObject({ pendientes: 1, notaFinal: null });
    const d2 = await p(r.pc, { puntos: 3.5, comentario: 'Bien' });
    expect(d2.preguntas[1]!.puntuacion).toMatchObject({ puntos: 3.5, version: 2 });
    expect(d2.preguntas[1]!.historial.map((h) => [h.version, h.puntosAntes, h.puntosDespues])).toEqual([[2, 3, 3.5], [1, null, 3]]);
    // Sin cambios no se crea otra versión.
    expect((await p(r.pc, { puntos: 3.5, comentario: 'Bien' })).preguntas[1]!.puntuacion!.version).toBe(2);
    // Un ajuste de una cerrada lleva motivo siempre.
    expect(await codigo(p(r.pu, { puntos: 1 }))).toBe('motivo-obligatorio');
    const d3 = await p(r.pu, { puntos: 1, motivo: 'La opción era discutible' });
    expect(d3.preguntas[0]).toMatchObject({ puntuacion: { tipo: 'ajuste', puntos: 1 }, puntosObtenidos: 2, puntosEfectivos: 1, correcta: true });
    expect(d3.preguntas[0]!.historial[0]).toMatchObject({ tipo: 'ajuste', motivo: 'La opción era discutible' });
    const d4 = await p(r.pl, { puntos: 4 });
    expect(d4).toMatchObject({ pendientes: 0, puntosEfectivos: 8.5, notaFinal: 85, notaAutomatica: 20 });
    // La fotografía y la respuesta del intento no cambian con la revisión.
    expect(Number((await prisma.preguntaIntento.findUniqueOrThrow({ where: { id: r.pu }, select: { puntos: true } })).puntos)).toBe(2);
    expect(Number((await prisma.respuestaIntento.findUniqueOrThrow({ where: { preguntaIntentoId: r.pu } })).puntosObtenidos)).toBe(2);
    expect((await prisma.respuestaIntento.findUniqueOrThrow({ where: { preguntaIntentoId: r.pc } })).puntosObtenidos).toBeNull();
    expect(await auditorias('evaluacion.pregunta_revisada', r.pc)).toBe(2);
    expect(await auditorias('evaluacion.pregunta_ajustada', r.pu)).toBe(1);
    // Un intento en curso no se revisa.
    const enCurso = await iniciar(b, evaluacionId);
    expect(await codigo(calificaciones.puntuar(e.tutor, enCurso.intentoId, enCurso.preguntas[1]!.id, { puntos: 1 }))).toBe('intento-en-curso');
    // Concurrencia: dos revisiones de la misma pregunta dejan versiones consecutivas, sin huecos ni repetidas.
    await Promise.all([p(r.pl, { puntos: 1 }), p(r.pl, { puntos: 2 })]);
    const versiones = await prisma.versionPuntuacionPregunta.findMany({ where: { puntuacion: { preguntaIntentoId: r.pl } }, orderBy: { version: 'asc' }, select: { version: true } });
    expect(versiones.map((v) => v.version)).toEqual([1, 2, 3]);
  });

  // ------------------------------------------------------------------------------- calificación del estudiante

  it('calificación: el intento que cuenta se confirma con las abiertas revisadas, cambiarlo exige motivo y la nota se recalcula (D-195, D-198, D-211)', async () => {
    const e = await escenario(2);
    const { evaluacionId } = await mixta(e);
    const [a, b] = e.estudiantes as [Estudiante, Estudiante];
    const i1 = await rendir(a, evaluacionId, { unica: 'mal', corta: 'x', larga: 'y' });
    const i2 = await rendir(a, evaluacionId, { unica: 'bien', corta: 'Quito', larga: 'Texto' });
    const ajeno = await rendir(b, evaluacionId, { unica: 'bien', corta: 'Quito', larga: 'Texto' });
    const calificar = (intentoId: string, extra: { retroalimentacion?: string; motivo?: string } = {}) => calificaciones.calificar(e.tutor, evaluacionId, a.matriculaId, { intentoId, ...extra });
    expect(await codigo(calificar(i1.intentoId))).toBe('abiertas-sin-revisar');
    expect(await codigo(calificar(ajeno.intentoId))).toBe('intento-invalido');
    expect(await codigo(calificar('no-existe'))).toBe('intento-invalido');
    expect(await codigo(calificaciones.calificar(e.tutor, evaluacionId, 'no-existe', { intentoId: i1.intentoId }))).toBe('no-encontrado');
    expect(await codigo(calificaciones.calificar(e.otroTutor, evaluacionId, a.matriculaId, { intentoId: i1.intentoId }))).toBe('no-encontrado');

    await calificaciones.puntuar(e.tutor, i1.intentoId, i1.pc, { puntos: 4 });
    await calificaciones.puntuar(e.tutor, i1.intentoId, i1.pl, { puntos: 4 }); // 0 + 4 + 4 = 80
    await calificaciones.puntuar(e.tutor, i2.intentoId, i2.pc, { puntos: 2 });
    await calificaciones.puntuar(e.tutor, i2.intentoId, i2.pl, { puntos: 2 }); // 2 + 2 + 2 = 60
    const c = await calificar(i2.intentoId, { retroalimentacion: 'Buen trabajo' });
    expect(c).toMatchObject({ nota: 60, noRendida: false, intentoNumero: 2, retroalimentacion: 'Buen trabajo', version: 1 });
    expect(c.historial.map((h) => h.tipo)).toEqual(['calificada']);
    // Cambiar el intento que cuenta lleva motivo (D-198).
    expect(await codigo(calificar(i1.intentoId, { retroalimentacion: 'Buen trabajo' }))).toBe('motivo-obligatorio');
    const c2 = await calificar(i1.intentoId, { retroalimentacion: 'Buen trabajo', motivo: 'El primer intento fue mejor' });
    expect(c2).toMatchObject({ nota: 80, intentoNumero: 1, version: 2 });
    expect(c2.historial[0]).toMatchObject({ tipo: 'intento_cambiado', motivo: 'El primer intento fue mejor', detalle: expect.stringContaining('Intento 2 → 1') });
    // Sin cambios no se reescribe nada.
    expect((await calificar(i1.intentoId, { retroalimentacion: 'Buen trabajo' })).version).toBe(2);
    // Revisar el intento que cuenta recalcula la nota en la misma transacción; revisar otro intento, no.
    await calificaciones.puntuar(e.tutor, i1.intentoId, i1.pc, { puntos: 3 }); // 0 + 3 + 4 = 70
    let lista = await calificaciones.deEvaluacion(tutorVe(e), evaluacionId);
    let fila = lista.estudiantes.find((x) => x.matriculaId === a.matriculaId)!;
    expect(fila.calificacion).toMatchObject({ nota: 70, version: 3 });
    expect(fila).toMatchObject({ estado: 'calificada', hayIntentoPosterior: true, intentoPreseleccionadoId: i2.intentoId });
    expect(fila.intentos.map((i) => [i.numero, i.cuenta, i.notaFinal])).toEqual([[1, true, 70], [2, false, 60]]);
    await calificaciones.puntuar(e.tutor, i2.intentoId, i2.pc, { puntos: 1 });
    lista = await calificaciones.deEvaluacion(tutorVe(e), evaluacionId);
    fila = lista.estudiantes.find((x) => x.matriculaId === a.matriculaId)!;
    expect(fila.calificacion).toMatchObject({ nota: 70, version: 3 });
    const hist = (await calificaciones.detalleDeCalificacion(tutorVe(e), evaluacionId, a.matriculaId)).historial;
    expect(hist.map((h) => h.tipo)).toEqual(['nota_recalculada', 'intento_cambiado', 'calificada']);
    expect(hist[0]!.detalle).toBe('Nota 80 → 70');
    expect(await auditorias('evaluacion_calificacion.nota_recalculada', c.id)).toBe(1);
    // El estudiante b, con el intento pendiente de confirmar, aparece listo para calificar (sus abiertas ya revisadas) o por revisar.
    expect(lista.estudiantes.find((x) => x.matriculaId === b.matriculaId)).toMatchObject({ estado: 'por_revisar', calificacion: null });
    expect(lista.resumen).toMatchObject({ total: 2, calificada: 1, por_revisar: 1 });
  });

  it('calificación: la retroalimentación omitida no se borra, un cambio doble queda en una versión y la matrícula retirada es un 404 (D-198, D-215, D-219)', async () => {
    const e = await escenario(3);
    const { evaluacionId } = await mixta(e, { intentosMaximos: 2 });
    const [a, b, c] = e.estudiantes as [Estudiante, Estudiante, Estudiante];
    const i1 = await rendir(a, evaluacionId, { unica: 'bien', corta: 'Quito', larga: 'Texto' });
    const i2 = await rendir(a, evaluacionId, { unica: 'mal', corta: 'x', larga: 'y' });
    await calificaciones.puntuar(e.tutor, i1.intentoId, i1.pc, { puntos: 4 });
    await calificaciones.puntuar(e.tutor, i1.intentoId, i1.pl, { puntos: 4 });
    await calificaciones.puntuar(e.tutor, i2.intentoId, i2.pc, { puntos: 1 });
    await calificaciones.puntuar(e.tutor, i2.intentoId, i2.pl, { puntos: 1 });
    const calificar = (intentoId: string, extra: { retroalimentacion?: string | null; motivo?: string } = {}) => calificaciones.calificar(e.tutor, evaluacionId, a.matriculaId, { intentoId, ...extra });
    expect(await calificar(i1.intentoId, { retroalimentacion: 'Buen trabajo' })).toMatchObject({ retroalimentacion: 'Buen trabajo', version: 1 });
    // Omitida (undefined) = sin cambio; solo null o vacío la borran.
    expect(await calificar(i1.intentoId)).toMatchObject({ retroalimentacion: 'Buen trabajo', version: 1 });
    expect(await calificar(i1.intentoId, { retroalimentacion: '' })).toMatchObject({ retroalimentacion: null, version: 2 });
    await calificar(i1.intentoId, { retroalimentacion: 'Otra vez' });
    expect(await calificar(i1.intentoId, { retroalimentacion: null })).toMatchObject({ retroalimentacion: null, version: 4 });
    // Intento y retroalimentación a la vez: una versión del tipo principal con el detalle de ambos.
    const doble = await calificar(i2.intentoId, { retroalimentacion: 'Segundo intento', motivo: 'Prefiero el segundo' });
    expect(doble).toMatchObject({ retroalimentacion: 'Segundo intento', intentoNumero: 2, version: 5 });
    expect(doble.historial[0]).toMatchObject({ tipo: 'intento_cambiado', detalle: expect.stringContaining('retroalimentación editada') });

    // D-219: una matrícula retirada no se califica (404); lo ya escrito se conserva.
    const rb = await rendir(b, evaluacionId, { unica: 'bien', corta: 'Quito', larga: 'Texto' });
    await prisma.matricula.update({ where: { id: b.matriculaId }, data: { estado: 'retirada', retiradaEn: new Date(), motivoRetiro: 'Prueba', retiradaPorId: e.tutor.id } });
    expect(await codigo(calificaciones.puntuar(e.tutor, rb.intentoId, rb.pc, { puntos: 1 }))).toBe('no-encontrado');
    expect(await codigo(calificaciones.calificar(e.tutor, evaluacionId, b.matriculaId, { intentoId: rb.intentoId }))).toBe('no-encontrado');
    await cerrar(evaluacionId);
    expect(await codigo(calificaciones.registrarNoRendida(e.tutor, evaluacionId, { matriculaId: b.matriculaId }))).toBe('no-encontrado');
    expect(await prisma.intentoEvaluacion.count({ where: { id: rb.intentoId } })).toBe(1);
    expect(await calificaciones.registrarNoRendida(e.tutor, evaluacionId, { todos: true })).toEqual({ registradas: 1, omitidas: 1 }); // registra a c; omite a a (ya calificada); b ni aparece
    expect(await prisma.calificacionEvaluacion.count({ where: { evaluacionId, matriculaId: { in: [b.matriculaId, c.matriculaId] } } })).toBe(1);

    // «Por revisar» no incluye los cursos Suspendidos.
    const enBandeja = async () => (await calificaciones.porRevisar(e.tutor.id)).filter((x) => x.evaluacionId === evaluacionId).length;
    await poner(e, 'suspendida');
    expect(await enBandeja()).toBe(0);
  });

  // ------------------------------------------------------------------------------- No rendida

  it('No rendida: solo tras el cierre, a quien no tiene intentos; «todos» omite a quien ya rindió o ya tiene calificación (D-216)', async () => {
    const e = await escenario(3);
    const { evaluacionId } = await mixta(e);
    const [a, b, c] = e.estudiantes as [Estudiante, Estudiante, Estudiante];
    await rendir(a, evaluacionId, { unica: 'bien' });
    expect(await codigo(calificaciones.registrarNoRendida(e.tutor, evaluacionId, { todos: true }))).toBe('evaluacion-no-cerrada');
    await cerrar(evaluacionId);
    expect(await codigo(calificaciones.registrarNoRendida(e.tutor, evaluacionId, {}))).toBe('sujeto-invalido');
    expect(await codigo(calificaciones.registrarNoRendida(e.tutor, evaluacionId, { todos: true, matriculaId: b.matriculaId }))).toBe('sujeto-invalido');
    expect(await codigo(calificaciones.registrarNoRendida(e.tutor, evaluacionId, { matriculaId: a.matriculaId }))).toBe('ya-rindio');
    expect(await codigo(calificaciones.registrarNoRendida(e.tutor, evaluacionId, { matriculaId: 'no-existe' }))).toBe('no-encontrado');
    expect(await codigo(calificaciones.registrarNoRendida(e.otroTutor, evaluacionId, { todos: true }))).toBe('no-encontrado');
    expect(await calificaciones.registrarNoRendida(e.tutor, evaluacionId, { matriculaId: b.matriculaId })).toEqual({ registradas: 1, omitidas: 0 });
    expect(await calificaciones.registrarNoRendida(e.tutor, evaluacionId, { todos: true })).toEqual({ registradas: 1, omitidas: 2 }); // c; a rindió, b ya está
    expect(await codigo(calificaciones.registrarNoRendida(e.tutor, evaluacionId, { matriculaId: b.matriculaId }))).toBe('ya-calificada');
    const cb = await calificaciones.detalleDeCalificacion(tutorVe(e), evaluacionId, b.matriculaId);
    expect(cb).toMatchObject({ nota: 0, noRendida: true, intentoId: null, retroalimentacion: null });
    expect(cb.historial.map((h) => h.tipo)).toEqual(['no_rendida']);
    // Sin archivos de retroalimentación para quien no rindió.
    expect(await codigo(calificaciones.agregarArchivo(e.tutor, cb.id, pdf(), null))).toBe('no-rendida');
    const lista = await calificaciones.deEvaluacion(tutorVe(e), evaluacionId);
    expect(lista.resumen).toMatchObject({ total: 3, no_rendida: 2, sin_calificar: 1, calificada: 0 });
    expect(lista.estudiantes.find((x) => x.matriculaId === c.matriculaId)?.estado).toBe('no_rendida');
    expect(await auditorias('evaluacion.no_rendida_registrada', evaluacionId)).toBe(2);
    // El sistema no la registra solo: antes de pedirlo, nadie la tenía.
    const otra = await mixta(e);
    await cerrar(otra.evaluacionId);
    expect((await calificaciones.deEvaluacion(tutorVe(e), otra.evaluacionId)).resumen).toMatchObject({ sin_rendir: 3, no_rendida: 0 });
  });

  // ------------------------------------------------------------------------------- publicación

  it('publicación: bloqueos (D-211, D-212), una sola vez, cambios posteriores con motivo y visibles al momento (D-197)', async () => {
    const e = await escenario(4);
    const { evaluacionId } = await mixta(e);
    const [a, b, c, d] = e.estudiantes as [Estudiante, Estudiante, Estudiante, Estudiante];
    const ra = await rendir(a, evaluacionId, { unica: 'bien', corta: 'Quito', larga: 'Texto' });
    const rb = await rendir(b, evaluacionId, { unica: 'mal', corta: 'x', larga: 'y' });
    const rc = await iniciar(c, evaluacionId); // intento en curso
    expect(d.matriculaId).toBeDefined();
    expect(await codigo(calificaciones.publicar(e.tutor, evaluacionId))).toBe('evaluacion-no-cerrada');
    expect(await codigo(calificaciones.publicar(e.otroTutor, evaluacionId))).toBe('no-encontrado');
    await cerrar(evaluacionId);
    const enCurso = await cuerpoDeError(calificaciones.publicar(e.tutor, evaluacionId));
    expect(enCurso).toMatchObject({ error: 'intentos-en-curso', intentosEnCurso: 1 });
    expect(await rendicion.cerrarSiVencido(rc.intentoId, new Date(Date.now() + 31 * MIN))).toBe(true);
    const sin = await cuerpoDeError(calificaciones.publicar(e.tutor, evaluacionId));
    expect(sin).toMatchObject({ error: 'estudiantes-sin-calificar', sinCalificar: 3 });
    expect((await calificaciones.deEvaluacion(tutorVe(e), evaluacionId)).permisos).toMatchObject({ publicar: false, bloqueoPublicacion: 'estudiantes-sin-calificar', registrarNoRendida: true });
    await calificarIntento(e, a, ra, [3, 4], 'Muy bien'); // 2 + 3 + 4 = 90
    await calificarIntento(e, b, rb, [1, 1]); // 0 + 1 + 1 = 20
    await calificaciones.calificar(e.tutor, evaluacionId, c.matriculaId, { intentoId: rc.intentoId }); // sin responder: 0, sin pendientes
    // Quien no tiene intentos (d) no bloquea: con todos los que rindieron calificados, se publica.
    await calificaciones.publicar(e.tutor, evaluacionId);
    const lista = await calificaciones.deEvaluacion(tutorVe(e), evaluacionId);
    expect(lista.publicadasEn).not.toBeNull();
    expect(lista.permisos).toMatchObject({ publicar: false, bloqueoPublicacion: 'ya-publicadas' });
    expect(lista.resumen).toMatchObject({ calificada: 3, sin_rendir: 1 });
  });

  it('publicación: con todos calificados se publica una sola vez; después los cambios llevan motivo y el estudiante los ve al momento', async () => {
    const e = await escenario(4);
    const { evaluacionId } = await mixta(e);
    const [a, b, , d] = e.estudiantes as [Estudiante, Estudiante, Estudiante, Estudiante];
    const ra = await rendir(a, evaluacionId, { unica: 'bien', corta: 'Quito', larga: 'Texto' });
    await rendir(b, evaluacionId, { unica: 'mal', corta: 'x', larga: 'y' });
    await cerrar(evaluacionId);
    // Nadie calificado todavía y sin ninguna calificación: no hay nada que publicar.
    expect(await codigo(calificaciones.publicar(e.tutor, evaluacionId))).toBe('estudiantes-sin-calificar');
    const sinNada = await mixta(e);
    await cerrar(sinNada.evaluacionId);
    expect(await codigo(calificaciones.publicar(e.tutor, sinNada.evaluacionId))).toBe('sin-calificaciones');
    await calificarIntento(e, a, ra, [3, 4], 'Muy bien'); // 2 + 3 + 4 = 90
    const rb = await prisma.intentoEvaluacion.findFirstOrThrow({ where: { evaluacionId, matriculaId: b.matriculaId }, select: { id: true, preguntas: { orderBy: { ordenMostrado: 'asc' }, select: { id: true } } } });
    await calificarIntento(e, b, { intentoId: rb.id, pc: rb.preguntas[1]!.id, pl: rb.preguntas[2]!.id }, [1, 1]);
    expect((await calificaciones.deEvaluacion(tutorVe(e), evaluacionId)).permisos).toMatchObject({ publicar: true, bloqueoPublicacion: null });
    // Antes de publicar el estudiante no ve ninguna nota (D-213).
    expect((await rendicion.detalle(a.estudianteId, evaluacionId)).calificacion).toBeNull();
    expect((await rendicion.mias(a.estudianteId)).cursos.flatMap((c) => c.evaluaciones).find((x) => x.id === evaluacionId)?.nota).toBeNull();

    // Publicar y revisar a la vez se serializan: o la revisión entra antes (sin motivo) o espera la publicación y exige motivo.
    const [pub, rev] = await Promise.allSettled([calificaciones.publicar(e.tutor, evaluacionId), calificaciones.puntuar(e.tutor, ra.intentoId, ra.pc, { puntos: 2 })]);
    expect(pub.status).toBe('fulfilled');
    const publicadasEn = (await prisma.evaluacion.findUniqueOrThrow({ where: { id: evaluacionId }, select: { calificacionesPublicadasEn: true } })).calificacionesPublicadasEn!;
    if (rev.status === 'fulfilled') {
      const { actualizadoEn } = await prisma.puntuacionPregunta.findFirstOrThrow({ where: { preguntaIntentoId: ra.pc }, select: { actualizadoEn: true } });
      expect(actualizadoEn.getTime()).toBeLessThanOrEqual(publicadasEn.getTime());
      // Entró antes de publicar (la publicación esperó su bloqueo y fija su instante después): sin motivo.
      expect((await prisma.versionPuntuacionPregunta.findFirstOrThrow({ where: { puntuacion: { preguntaIntentoId: ra.pc } }, orderBy: { version: 'desc' }, select: { motivo: true } })).motivo).toBeNull();
    } else {
      expect((((rev.reason as ErrorHttp).getResponse()) as { error: string }).error).toBe('motivo-obligatorio');
      await calificaciones.puntuar(e.tutor, ra.intentoId, ra.pc, { puntos: 3, motivo: 'Revisión previa' });
    }
    // Una vez: la segunda publicación es un 409 y la fecha no cambia.
    expect(await codigo(calificaciones.publicar(e.tutor, evaluacionId))).toBe('calificaciones-ya-publicadas');
    expect((await prisma.evaluacion.findUniqueOrThrow({ where: { id: evaluacionId }, select: { calificacionesPublicadasEn: true } })).calificacionesPublicadasEn).toEqual(publicadasEn);
    expect(await auditorias('evaluacion.calificaciones_publicadas', evaluacionId)).toBe(1);

    // Después, todo cambio lleva motivo y el estudiante lo ve al momento.
    const antes = (await rendicion.detalle(a.estudianteId, evaluacionId)).calificacion!;
    expect(antes).toMatchObject({ noRendida: false, intentoNumero: 1, retroalimentacion: 'Muy bien' });
    expect(await codigo(calificaciones.puntuar(e.tutor, ra.intentoId, ra.pl, { puntos: 1 }))).toBe('motivo-obligatorio');
    await calificaciones.puntuar(e.tutor, ra.intentoId, ra.pl, { puntos: 1, motivo: 'Error de suma' });
    const despues = (await rendicion.detalle(a.estudianteId, evaluacionId)).calificacion!;
    expect(despues.nota).toBeLessThan(antes.nota);
    expect((await calificaciones.detalleDeCalificacion(tutorVe(e), evaluacionId, a.matriculaId)).historial[0]).toMatchObject({ tipo: 'nota_recalculada', motivo: 'Error de suma' });
    expect(await codigo(calificaciones.calificar(e.tutor, evaluacionId, a.matriculaId, { intentoId: ra.intentoId, retroalimentacion: 'Otra cosa' }))).toBe('motivo-obligatorio');
    expect((await calificaciones.calificar(e.tutor, evaluacionId, a.matriculaId, { intentoId: ra.intentoId, retroalimentacion: 'Otra cosa', motivo: 'Corrección del comentario' })).retroalimentacion).toBe('Otra cosa');
    // «No rendida» después de publicar también lleva motivo.
    expect(await codigo(calificaciones.registrarNoRendida(e.tutor, evaluacionId, { matriculaId: d.matriculaId }))).toBe('motivo-obligatorio');
    expect(await calificaciones.registrarNoRendida(e.tutor, evaluacionId, { matriculaId: d.matriculaId, motivo: 'No se presentó' })).toEqual({ registradas: 1, omitidas: 0 });
    expect((await rendicion.detalle(d.estudianteId, evaluacionId)).calificacion).toMatchObject({ nota: 0, noRendida: true });
    // Dos publicaciones a la vez: solo una prospera (en otra evaluación).
    const otra = await mixta(e);
    const r = await rendir(a, otra.evaluacionId, { unica: 'bien', corta: 'Quito', larga: 'Texto' });
    await cerrar(otra.evaluacionId);
    await calificarIntento(e, a, r);
    const dos = await Promise.allSettled([calificaciones.publicar(e.tutor, otra.evaluacionId), calificaciones.publicar(e.tutor, otra.evaluacionId)]);
    expect(dos.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  // ------------------------------------------------------------------------------- lo que ve el estudiante

  it('estudiante: antes de publicar no recibe nota, puntos, comentarios, respuesta modelo ni lo configurado «al publicar»; después, sí (D-196, D-213, D-214, D-215, D-218)', async () => {
    const e = await escenario(2);
    // Respuestas y aciertos al enviar; correctas y adjuntos de respuestas, al publicar.
    const { evaluacionId } = await mixta(e, { verRespuestas: 'al_enviar', verAciertos: 'al_enviar', verCorrectas: 'al_publicar' });
    const [a, b] = e.estudiantes as [Estudiante, Estudiante];
    const r = await rendir(a, evaluacionId, { unica: 'bien', corta: 'Quito', larga: 'Texto' });
    await calificaciones.puntuar(e.tutor, r.intentoId, r.pc, { puntos: 3, comentario: 'Comentario-secreto' });
    await calificaciones.puntuar(e.tutor, r.intentoId, r.pl, { puntos: 4 });
    await calificaciones.puntuar(e.tutor, r.intentoId, r.pu, { puntos: 1, motivo: 'Ajuste de prueba' });
    const cal = await calificaciones.calificar(e.tutor, evaluacionId, a.matriculaId, { intentoId: r.intentoId, retroalimentacion: 'Retroalimentación-secreta' });
    const conArchivo = await calificaciones.agregarArchivo(e.tutor, cal.id, pdf('retro.pdf'), null);
    const archivoRetro = conArchivo.archivos[0]!;

    const antes = { intento: (await rendicion.intento(a.estudianteId, r.intentoId)).intento, detalle: await rendicion.detalle(a.estudianteId, evaluacionId), mias: await rendicion.mias(a.estudianteId) };
    const texto = JSON.stringify(antes);
    for (const secreto of ['Comentario-secreto', 'Retroalimentación-secreta', MODELO, 'retro.pdf', '"correcta"', 'puntosObtenidos', 'respuestaModelo', 'notaAutomatica']) expect(texto).not.toContain(secreto);
    expect(antes.intento.resultado).toBeNull();
    expect(antes.intento.revision).toEqual({ respuestas: true, aciertos: true, correctas: false });
    expect(antes.detalle.calificacion).toBeNull();
    expect(antes.intento.preguntas.find((p) => p.id === r.pc)).toMatchObject({ respondida: true, respuesta: { texto: 'Quito' } });
    expect(antes.intento.preguntas.find((p) => p.id === r.pc)).not.toHaveProperty('acerto'); // el acierto de una abierta espera a la publicación
    expect(antes.intento.preguntas.find((p) => p.id === r.pu)).toMatchObject({ acerto: true }); // el ajuste manual de una cerrada tampoco se adelanta
    // Su archivo de retroalimentación tampoco se descarga todavía, ni por otro estudiante.
    expect(await codigo(calificaciones.archivoDeRetroalimentacion(a.estudianteId, cal.id, archivoRetro.archivoId, { tipo: 'estudiante' }))).toBe('no-encontrado');
    expect(await codigo(calificaciones.archivoDeRetroalimentacion(b.estudianteId, cal.id, archivoRetro.archivoId, { tipo: 'estudiante' }))).toBe('no-encontrado');

    await cerrar(evaluacionId);
    await calificaciones.publicar(e.tutor, evaluacionId);
    const d = await rendicion.intento(a.estudianteId, r.intentoId);
    expect(d.intento.revision).toEqual({ respuestas: true, aciertos: true, correctas: true });
    expect(d.intento.resultado).toMatchObject({ puntosObtenidos: 8, puntosPosibles: 10, pendientes: 0, nota: 80 });
    const pc = d.intento.preguntas.find((p) => p.id === r.pc)!;
    expect(pc).toMatchObject({ respuestaModelo: MODELO, puntosObtenidos: 3, comentario: 'Comentario-secreto', acerto: false });
    expect(d.intento.preguntas.find((p) => p.id === r.pu)).toMatchObject({ puntosObtenidos: 1, acerto: false });
    const calificacion = (await rendicion.detalle(a.estudianteId, evaluacionId)).calificacion!;
    expect(calificacion).toMatchObject({ nota: 80, retroalimentacion: 'Retroalimentación-secreta', intentoNumero: 1, archivos: [{ nombre: 'retro.pdf' }] });
    expect((await rendicion.mias(a.estudianteId)).cursos.flatMap((c) => c.evaluaciones).find((x) => x.id === evaluacionId)?.nota).toBe(80);
    // El archivo de la retroalimentación: solo la persona a la que corresponde, vigente y publicada. Lo demás, 404 (auditadas las de otros).
    const propio = await calificaciones.archivoDeRetroalimentacion(a.estudianteId, cal.id, archivoRetro.archivoId, { tipo: 'estudiante' });
    propio.contenido.destroy();
    expect(await codigo(calificaciones.archivoDeRetroalimentacion(b.estudianteId, cal.id, archivoRetro.archivoId, { tipo: 'estudiante' }))).toBe('no-encontrado');
    expect(await codigo(calificaciones.archivoDeRetroalimentacion(e.otroTutor.id, cal.id, archivoRetro.archivoId, { tipo: 'tutor' }))).toBe('no-encontrado');
    expect(await codigo(calificaciones.archivoDeRetroalimentacion(admin.id, cal.id, archivoRetro.archivoId, { tipo: 'gestion', programas: ['otro'] }))).toBe('no-encontrado');
    (await calificaciones.archivoDeRetroalimentacion(admin.id, cal.id, archivoRetro.archivoId, { tipo: 'gestion', programas: [base.programaId!] })).contenido.destroy();
    expect(await prisma.auditoria.count({ where: { accion: 'archivo.descargado', recursoId: archivoRetro.archivoId, actorId: admin.id } })).toBe(1);
    // D-313: la persona dueña no audita; en cuarentena, 404 para todos.
    expect(await prisma.auditoria.count({ where: { accion: 'archivo.descargado', recursoId: archivoRetro.archivoId, actorId: a.estudianteId } })).toBe(0);
    await prisma.archivo.update({ where: { id: archivoRetro.archivoId }, data: { estado: 'en_cuarentena' } });
    expect(await codigo(calificaciones.archivoDeRetroalimentacion(a.estudianteId, cal.id, archivoRetro.archivoId, { tipo: 'estudiante' }))).toBe('no-encontrado');
    expect(await codigo(calificaciones.archivoDeRetroalimentacion(admin.id, cal.id, archivoRetro.archivoId, { tipo: 'gestion', programas: undefined }))).toBe('no-encontrado');
    await prisma.archivo.update({ where: { id: archivoRetro.archivoId }, data: { estado: 'activo' } });
    // Quitar el archivo tras publicar exige motivo y el estudiante deja de verlo.
    expect(await codigo(calificaciones.quitarArchivo(e.tutor, cal.id, archivoRetro.archivoId, null))).toBe('motivo-obligatorio');
    await calificaciones.quitarArchivo(e.tutor, cal.id, archivoRetro.archivoId, 'Archivo equivocado');
    expect((await rendicion.detalle(a.estudianteId, evaluacionId)).calificacion!.archivos).toEqual([]);
    expect(await codigo(calificaciones.archivoDeRetroalimentacion(a.estudianteId, cal.id, archivoRetro.archivoId, { tipo: 'estudiante' }))).toBe('no-encontrado');
  });

  it('con todo en «nunca»: al publicar, el estudiante ve la nota y los comentarios por pregunta, pero no los puntos por pregunta; dar puntos a una abierta sin responder exige motivo (D-221, D-222, D-223)', async () => {
    const e = await escenario(1);
    const { evaluacionId } = await mixta(e, { verRespuestas: 'nunca', verAciertos: 'nunca', verCorrectas: 'nunca' });
    const [a] = e.estudiantes as [Estudiante];
    const r = await rendir(a, evaluacionId, { unica: 'bien', corta: 'Quito', larga: null });
    await calificaciones.puntuar(e.tutor, r.intentoId, r.pc, { puntos: 3, comentario: 'Comentario-visible' });
    // La larga quedó sin responder (vale 0 sin revisión): darle puntos es un ajuste y exige motivo (D-223).
    expect(await codigo(calificaciones.puntuar(e.tutor, r.intentoId, r.pl, { puntos: 1 }))).toBe('motivo-obligatorio');
    const d = await calificaciones.puntuar(e.tutor, r.intentoId, r.pl, { puntos: 1, motivo: 'Respondió en la hoja de apoyo' });
    expect(d.preguntas[2]).toMatchObject({ respondida: false, puntuacion: { puntos: 1 }, puntosEfectivos: 1 });
    expect(d.preguntas[2]!.historial[0]).toMatchObject({ motivo: 'Respondió en la hoja de apoyo', puntosDespues: 1 });
    await calificaciones.calificar(e.tutor, evaluacionId, a.matriculaId, { intentoId: r.intentoId });
    await cerrar(evaluacionId);
    await calificaciones.publicar(e.tutor, evaluacionId);

    const v = (await rendicion.intento(a.estudianteId, r.intentoId)).intento;
    expect(v.revision).toEqual({ respuestas: false, aciertos: false, correctas: false });
    expect(v.resultado).toMatchObject({ puntosObtenidos: 6, puntosPosibles: 10, nota: 60 });
    // Solo la pregunta comentada, con su comentario: sin respuesta, acierto, puntos ni respuesta modelo (D-221, D-222).
    expect(v.preguntas.map((p) => p.id)).toEqual([r.pc]);
    const pc = v.preguntas[0]!;
    expect(pc.comentario).toBe('Comentario-visible');
    for (const campo of ['puntosObtenidos', 'acerto', 'respuesta', 'respuestaModelo']) expect(pc).not.toHaveProperty(campo);
  });

  it('estudiante: sus adjuntos se descargan durante el intento y, después, solo si la configuración deja ver sus respuestas (D-218)', async () => {
    const e = await escenario(1);
    const [a] = e.estudiantes as [Estudiante];
    const subirYEnviar = async (extra: Partial<EvaluacionDto>) => {
      const { evaluacionId } = await mixta(e, extra);
      const { intentoId, preguntas } = await iniciar(a, evaluacionId);
      const res = await rendicion.agregarAdjunto(a.actor, intentoId, preguntas[1]!.id, pdf(), new Date());
      const archivoId = res.adjuntos[0]!.archivoId;
      (await calificaciones.adjuntoParaDescargar(a.estudianteId, intentoId, archivoId, { tipo: 'estudiante' })).contenido.destroy(); // durante el intento
      await rendicion.enviar(a.actor, intentoId, new Date());
      return { evaluacionId, intentoId, archivoId };
    };
    const descargar = (x: { intentoId: string; archivoId: string }) => calificaciones.adjuntoParaDescargar(a.estudianteId, x.intentoId, x.archivoId, { tipo: 'estudiante' });
    const alEnviar = await subirYEnviar({ verRespuestas: 'al_enviar' });
    (await descargar(alEnviar)).contenido.destroy();
    const nunca = await subirYEnviar({ verRespuestas: 'nunca' });
    expect(await codigo(descargar(nunca))).toBe('no-encontrado');
    const alPublicar = await subirYEnviar({ verRespuestas: 'al_publicar' });
    expect(await codigo(descargar(alPublicar))).toBe('no-encontrado');
    // Publicadas las calificaciones, el estudiante ya puede descargar lo suyo.
    await cerrar(alPublicar.evaluacionId);
    const fila = await prisma.intentoEvaluacion.findUniqueOrThrow({ where: { id: alPublicar.intentoId }, select: { preguntas: { orderBy: { ordenMostrado: 'asc' }, select: { id: true } } } });
    await calificarIntento(e, a, { intentoId: alPublicar.intentoId, pc: fila.preguntas[1]!.id, pl: fila.preguntas[2]!.id });
    await calificaciones.publicar(e.tutor, alPublicar.evaluacionId);
    (await descargar(alPublicar)).contenido.destroy();
  });

  // ------------------------------------------------------------------------------- archivos de la retroalimentación

  it('retroalimentación: hasta 5 archivos vigentes, el archivo que falla no queda en disco y quitar conserva la fila (D-215)', async () => {
    const e = await escenario(1);
    const { evaluacionId } = await mixta(e);
    const [a] = e.estudiantes as [Estudiante];
    const r = await rendir(a, evaluacionId, { unica: 'bien', corta: 'Quito', larga: 'Texto' });
    const cal = await calificarIntento(e, a, r);
    const inicio = await archivosEnDisco();
    let ultimo = cal;
    for (let i = 1; i <= 5; i += 1) ultimo = await calificaciones.agregarArchivo(e.tutor, cal.id, pdf(`r${i}.pdf`), null);
    expect(ultimo.archivos.filter((x) => x.vigente)).toHaveLength(5);
    expect(await codigo(calificaciones.agregarArchivo(e.tutor, cal.id, pdf('r6.pdf'), null))).toBe('demasiados-archivos');
    expect(await archivosEnDisco()).toBe(inicio + 5);
    expect(await codigo(calificaciones.agregarArchivo(e.otroTutor, cal.id, pdf(), null))).toBe('no-encontrado');
    expect(await codigo(calificaciones.comprobarCalificacionPrevia(e.otroTutor.id, cal.id))).toBe('no-encontrado');
    const quitado = await calificaciones.quitarArchivo(e.tutor, cal.id, ultimo.archivos[0]!.archivoId, null);
    expect(quitado.archivos.map((x) => x.vigente)).toEqual([false, true, true, true, true]);
    expect(await codigo(calificaciones.quitarArchivo(e.tutor, cal.id, ultimo.archivos[0]!.archivoId, null))).toBe('no-encontrado');
    expect(quitado.historial.map((h) => h.tipo).slice(0, 2)).toEqual(['archivo_retirado', 'archivo_agregado']);
    // La base no deja volver a poner vigente un archivo retirado.
    await expect(prisma.$executeRaw`UPDATE archivos_retroalimentacion_evaluacion SET vigente = true, retirado_en = NULL WHERE calificacion_id = ${cal.id} AND archivo_id = ${ultimo.archivos[0]!.archivoId}`).rejects.toThrow();
    // Solo se aceptan los formatos de D-137.
    await expect(calificaciones.agregarArchivo(e.tutor, cal.id, { originalname: 'a.zip', mimetype: 'application/zip', size: 4, buffer: Buffer.from([0x50, 0x4b, 0x05, 0x06]) }, null)).rejects.toBeInstanceOf(BadRequestException);
  });

  // ------------------------------------------------------------------------------- bandeja «Por revisar»

  it('«Por revisar»: abiertas sin revisar, sin calificar tras el cierre, sin rendir e intento posterior (D-216)', async () => {
    const e = await escenario(4);
    const { evaluacionId } = await mixta(e, { intentosMaximos: 2 });
    const [a, b, c, d] = e.estudiantes as [Estudiante, Estudiante, Estudiante, Estudiante];
    const i1 = await rendir(a, evaluacionId, { unica: 'bien', corta: 'Quito', larga: 'Texto' });
    const rb = await rendir(b, evaluacionId, { unica: 'bien', corta: 'Quito', larga: 'Texto' });
    await rendir(c, evaluacionId, { unica: 'bien', corta: null, larga: null }); // sin abiertas respondidas: nada que revisar
    expect(d.matriculaId).toBeDefined();
    const motivos = async () => new Map((await calificaciones.porRevisar(e.tutor.id)).filter((x) => x.evaluacionId === evaluacionId).map((x) => [x.matriculaId, x.motivo]));
    let m = await motivos();
    expect(m.get(a.matriculaId)).toBe('abiertas-sin-revisar');
    expect(m.get(b.matriculaId)).toBe('abiertas-sin-revisar');
    expect(m.has(c.matriculaId)).toBe(false); // aún puede volver a rendir
    expect(m.has(d.matriculaId)).toBe(false); // aún puede rendir
    await calificarIntento(e, a, i1, [4, 4]);
    await calificaciones.puntuar(e.tutor, rb.intentoId, rb.pc, { puntos: 1 });
    await calificaciones.puntuar(e.tutor, rb.intentoId, rb.pl, { puntos: 1 });
    await cerrar(evaluacionId);
    m = await motivos();
    expect(m.has(a.matriculaId)).toBe(false);
    expect(m.get(b.matriculaId)).toBe('sin-calificar');
    expect(m.get(c.matriculaId)).toBe('sin-calificar');
    expect(m.get(d.matriculaId)).toBe('sin-rendir');
    // La bandeja enlaza al último intento finalizado; quien no rindió no tiene intento.
    const filas = (await calificaciones.porRevisar(e.tutor.id)).filter((x) => x.evaluacionId === evaluacionId);
    expect(filas.find((x) => x.matriculaId === b.matriculaId)?.intentoId).toBe(rb.intentoId);
    expect(filas.find((x) => x.matriculaId === d.matriculaId)?.intentoId).toBeNull();
    // Un intento posterior al que cuenta vuelve a poner al estudiante en la bandeja.
    const e2 = await mixta(e, { intentosMaximos: 2 });
    const j1 = await rendir(a, e2.evaluacionId, { unica: 'bien', corta: 'Quito', larga: 'Texto' });
    await calificaciones.puntuar(e.tutor, j1.intentoId, j1.pc, { puntos: 4 });
    await calificaciones.puntuar(e.tutor, j1.intentoId, j1.pl, { puntos: 4 });
    await calificaciones.calificar(e.tutor, e2.evaluacionId, a.matriculaId, { intentoId: j1.intentoId });
    await rendir(a, e2.evaluacionId, { unica: 'mal', corta: 'x', larga: 'y', enviar: true });
    const m2 = new Map((await calificaciones.porRevisar(e.tutor.id)).filter((x) => x.evaluacionId === e2.evaluacionId).map((x) => [x.matriculaId, x]));
    expect(m2.get(a.matriculaId)).toMatchObject({ motivo: 'intento-posterior', intentos: 2 });
    // Un tutor sin asignación no ve nada de esto.
    expect((await calificaciones.porRevisar(e.otroTutor.id)).filter((x) => x.evaluacionId === evaluacionId)).toEqual([]);
  });

  // ------------------------------------------------------------------------------- estado del curso y alcance

  it('estado del curso y alcance: Suspendido es solo lectura (409), Finalizado se califica, Cancelado y lo ajeno son 404; la administración consulta (D-204)', async () => {
    const e = await escenario(2);
    const { evaluacionId } = await mixta(e);
    const [a, b] = e.estudiantes as [Estudiante, Estudiante];
    const r = await rendir(a, evaluacionId, { unica: 'bien', corta: 'Quito', larga: 'Texto' });
    await cerrar(evaluacionId);
    const quien = tutorVe(e);
    // Alcance: un tutor sin asignación y una administración de otro programa no ven nada.
    expect(await codigo(calificaciones.deEvaluacion({ tipo: 'tutor', usuarioId: e.otroTutor.id }, evaluacionId))).toBe('no-encontrado');
    expect(await codigo(calificaciones.deEvaluacion({ tipo: 'gestion', programas: ['otro'] }, evaluacionId))).toBe('no-encontrado');
    expect(await codigo(calificaciones.detalleDeCalificacion({ tipo: 'tutor', usuarioId: e.otroTutor.id }, evaluacionId, a.matriculaId))).toBe('no-encontrado');
    expect(await codigo(evaluaciones.detalleDeIntento({ tipo: 'tutor', usuarioId: e.otroTutor.id }, r.intentoId))).toBe('no-encontrado');
    const gestion = await calificaciones.deEvaluacion({ tipo: 'gestion', programas: [base.programaId!] }, evaluacionId);
    expect(gestion.permisos).toMatchObject({ calificar: false, registrarNoRendida: false, publicar: false });
    expect((await evaluaciones.detalleDeIntento({ tipo: 'gestion', programas: [base.programaId!] }, r.intentoId)).permisos.revisar).toBe(false);
    expect((await calificaciones.deEvaluacion(quien, evaluacionId)).permisos.calificar).toBe(true);

    await poner(e, 'suspendida');
    expect(await codigo(calificaciones.puntuar(e.tutor, r.intentoId, r.pc, { puntos: 1 }))).toBe('calificaciones-solo-lectura');
    expect(await codigo(calificaciones.calificar(e.tutor, evaluacionId, a.matriculaId, { intentoId: r.intentoId }))).toBe('calificaciones-solo-lectura');
    expect(await codigo(calificaciones.registrarNoRendida(e.tutor, evaluacionId, { matriculaId: b.matriculaId }))).toBe('calificaciones-solo-lectura');
    expect(await codigo(calificaciones.publicar(e.tutor, evaluacionId))).toBe('calificaciones-solo-lectura');
    expect(await codigo(calificaciones.comprobarCalificacionPrevia(e.tutor.id, 'no-existe'))).toBe('no-encontrado');
    const susp = await calificaciones.deEvaluacion(quien, evaluacionId);
    expect(susp.permisos).toMatchObject({ calificar: false, publicar: false });
    expect(susp.permisos.avisoSoloLectura).toContain('Suspendido');
    expect((await evaluaciones.detalleDeIntento(quien, r.intentoId)).permisos.revisar).toBe(false);

    await poner(e, 'cancelada');
    expect(await codigo(calificaciones.puntuar(e.tutor, r.intentoId, r.pc, { puntos: 1 }))).toBe('no-encontrado');
    expect(await codigo(calificaciones.deEvaluacion(quien, evaluacionId))).toBe('no-encontrado');
    expect(await codigo(calificaciones.calificar(e.tutor, evaluacionId, a.matriculaId, { intentoId: r.intentoId }))).toBe('no-encontrado');
    expect((await calificaciones.deEvaluacion({ tipo: 'gestion', programas: [base.programaId!] }, evaluacionId)).estudiantes).toHaveLength(2);
    // El estudiante, con el curso Cancelado, no ve su intento ni sube nada.
    expect(await codigo(rendicion.comprobarSubidaPrevia(a.estudianteId, r.intentoId, r.pc, new Date()))).toBe('no-encontrado');
    // Finalizado: las matrículas visibles son las Finalizadas (D-094, D-100), que es lo que deja el cierre real del curso.
    await prisma.matricula.updateMany({ where: { convocatoriaId: e.convocatoriaId }, data: { estado: 'finalizada', finalizadaEn: new Date() } });
    await poner(e, 'cerrada');
    expect((await calificaciones.puntuar(e.tutor, r.intentoId, r.pc, { puntos: 2 })).preguntas[1]!.puntuacion?.puntos).toBe(2);
    expect((await calificaciones.deEvaluacion(quien, evaluacionId)).permisos.calificar).toBe(true);
  });

  it('lista de calificaciones: un curso con varios estudiantes responde completo, con sus conteos y estados', async () => {
    const e = await escenario(3);
    const { evaluacionId } = await mixta(e);
    for (const est of e.estudiantes) await rendir(est, evaluacionId, { unica: 'bien', corta: 'Quito', larga: 'Texto' });
    const lista = await calificaciones.deEvaluacion(tutorVe(e), evaluacionId);
    expect(lista.estudiantes).toHaveLength(3);
    expect(lista.resumen).toMatchObject({ total: 3, por_revisar: 3 });
    expect(lista.publicacion).toEqual({ calificaciones: 0, sinCalificar: 3, intentosEnCurso: 0 });
    expect(lista.evaluacion.disponibilidad).toBe('abierta');
    expect(lista.estudiantes.every((x) => x.intentos[0]!.pendientes === 2 && x.intentos[0]!.notaFinal === null)).toBe(true);
  });
});

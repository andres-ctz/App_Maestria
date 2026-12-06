import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { jest } from '@jest/globals';
import dotenv from 'dotenv';
import { PlazosService } from '../actividades/plazos.service.js';
import { ArchivosService } from '../archivos/archivos.service.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { fechaHoraVista, localEnZona } from '../comun/zona-horaria.js';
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
import { PlazosEvaluacionService } from './plazos-evaluacion.service.js';
import { RendicionService } from './rendicion.service.js';

/**
 * Evaluaciones en línea, FASE D, plazos (§11.16: reaperturas, extensiones y «más tiempo», D-245…D-248, D-254, D-257, D-258) contra la base
 * de datos local. Solo con PRUEBAS_BD=true:
 *   PRUEBAS_BD=true pnpm test -- evaluaciones-fase-d
 * Como las suites de las fases A a C: crea sus propios datos ficticios y los borra al terminar. Los usuarios que ACTÚAN son fijos y
 * reutilizables (…pruebas-plazo-eval…, upsert por correo) y se dejan inactivos. Para el cierre de la evaluación no se espera: se mueve el
 * cierre. Aprobar, rechazar, cancelar y listar pasan por `PlazosService` (rutas comunes con las actividades); pedir, conceder y consultar,
 * por `PlazosEvaluacionService`.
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

describeBd('Evaluaciones en línea, fase D — plazos (base local)', () => {
  let prisma: PrismaService;
  let convocatorias: ConvocatoriasService;
  let tutores: TutoresService;
  let matriculas: MatriculasService;
  let banco: BancoService;
  let evaluaciones: EvaluacionesService;
  let rendicion: RendicionService;
  let calificaciones: CalificacionesEvaluacionService;
  let archivosSrv: ArchivosService;
  let plazosEv: PlazosEvaluacionService;
  let plazos: PlazosService;
  let estadisticas: EstadisticasEvaluacionService;
  let otroProgramaId: string;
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
      console.warn('Limpieza de evaluaciones-fase-d.integracion:', error instanceof Error ? error.message : error);
    }
  }

  const usuarioFijo = async (rol: 'tutor' | 'postulante', correo: string, nombres: string, numero: number) => {
    const u = await prisma.usuario.upsert({
      where: { correo },
      create: {
        tipoIdentificacion: 'cedula',
        numeroIdentificacion: `99000070${String(numero).padStart(2, '0')}`,
        nombres,
        apellidos: 'Pruebas de plazos de evaluaciones',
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
    const estudianteId = await usuarioFijo('postulante', `estudiante.pruebas-plazo-eval.${indice + 1}@correo.example`, `Estudiante${indice + 1}`, indice + 1);
    const p = await prisma.postulacion.create({
      data: { convocatoriaId, postulanteId: estudianteId, estado: 'admitida', datosEnviados: {}, enviadaEn: new Date(), validadaEn: new Date() },
      select: { id: true },
    });
    postulacionesCreadas.push(p.id);
    const cupo = await prisma.asignacionCupo.create({ data: { convocatoriaId, postulacionId: p.id, asignadoPorId: admin.id }, select: { id: true } });
    const archivo = await prisma.archivo.create({
      data: { claveAlmacenamiento: `plazo-eval-${sufijo}-${randomBytes(6).toString('hex')}`, nombreOriginal: 'c.pdf', tamano: 1, formato: 'pdf', tipoMime: 'application/pdf', checksum: 'a'.repeat(64), subidoPorId: admin.id },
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
    const vista = await convocatorias.crear(admin, { nombre: `Plazos ${sufijo} ${contador}`, descripcion: 'Descripción de integración', programaId: base.programaId!, periodoId: base.periodoId!, cupos: 50 });
    await prisma.convocatoria.update({ where: { id: vista.id }, data: { estado: 'en_curso', ...FECHAS } });
    const curso = await prisma.curso.findUniqueOrThrow({ where: { convocatoriaId: vista.id } });
    const asignatura = await prisma.asignatura.create({ data: { cursoId: curso.id, nombre: 'Redacción' }, select: { id: true } });
    const otraAsignatura = await prisma.asignatura.create({ data: { cursoId: curso.id, nombre: 'Metodología' }, select: { id: true } });
    const tutorId = await usuarioFijo('tutor', 'tutor.pruebas-plazo-eval@posgrado.example', 'Tutor', 50);
    await tutores.asignar(admin, curso.id, { tutorId });
    const otroId = await usuarioFijo('tutor', 'tutor2.pruebas-plazo-eval@posgrado.example', 'TutorAjeno', 51);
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

  const unica = (): PreguntaDto => ({
    tipo: 'seleccion_unica',
    enunciado: `¿Cuál es la capital de Ecuador? (${++contador})`,
    opciones: [{ texto: 'Quito', correcta: true }, { texto: 'Guayaquil', correcta: false }, { texto: 'Cuenca', correcta: false }],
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

  const crearPreguntas = async (e: Escenario, n: number, dto: () => PreguntaDto = unica) => {
    const ids: string[] = [];
    for (let i = 0; i < n; i += 1) ids.push((await banco.crear(e.tutor, e.asignaturaId, dto())).id);
    return ids;
  };
  const nuevaEvaluacion = (e: Escenario, extra: Partial<EvaluacionDto> = {}) => evaluaciones.crear(e.tutor, e.asignaturaId, dtoEv(extra));
  const fija = (preguntaId: string, puntos: number, obligatoria = false) => ({ tipo: 'pregunta' as const, preguntaId, puntos, obligatoria });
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
    carpeta = await mkdtemp(join(tmpdir(), 'evaluaciones-fase-d-'));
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
    plazosEv = new PlazosEvaluacionService(prisma, auditoria);
    plazos = new PlazosService(prisma, auditoria, plazosEv);
    estadisticas = new EstadisticasEvaluacionService(prisma, evaluaciones);

    const facultad = await prisma.facultad.create({ data: { codigo: `ZF${sufijo}`, nombre: 'Facultad de integración (plazos de evaluaciones)' }, select: { id: true } });
    base.facultadId = facultad.id;
    const programa = await prisma.programa.create({ data: { codigo: `ZF${sufijo}`, nombre: 'Programa de integración (plazos de evaluaciones)', facultadId: facultad.id, modalidad: 'virtual' }, select: { id: true } });
    base.programaId = programa.id;
    const otro = await prisma.programa.create({ data: { codigo: `ZG${sufijo}`, nombre: 'Otro programa de integración (plazos de evaluaciones)', facultadId: facultad.id, modalidad: 'virtual' }, select: { id: true } });
    otroProgramaId = otro.id;
    const periodo = await prisma.periodoAcademico.create({
      data: { codigo: `ZF${sufijo}`, nombre: 'Período de integración (plazos de evaluaciones)', fechaInicio: new Date('2026-09-01T00:00:00Z'), fechaFin: new Date('2027-08-01T00:00:00Z') },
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
          await tx.destinatarioPlazo.deleteMany({ where: { evaluacionId: { in: evaluacionesIds } } });
          await tx.solicitudPlazo.deleteMany({ where: { evaluacionId: { in: evaluacionesIds } } });
          await tx.cambioDisponibilidadEvaluacion.deleteMany({ where: { evaluacionId: { in: evaluacionesIds } } });
          await tx.versionEvaluacion.deleteMany({ where: { evaluacionId: { in: evaluacionesIds } } });
          await tx.preguntaEvaluacion.deleteMany({ where: { evaluacionId: { in: evaluacionesIds } } });
          await tx.grupoAzarEvaluacion.deleteMany({ where: { evaluacionId: { in: evaluacionesIds } } });
          await tx.evaluacion.updateMany({ where: { id: { in: evaluacionesIds } }, data: { sustituyeAId: null } });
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
      if (otroProgramaId) await paso(() => prisma.programa.deleteMany({ where: { id: otroProgramaId } }));
      if (base.facultadId) await paso(() => prisma.facultad.deleteMany({ where: { id: base.facultadId } }));
    } finally {
      if (carpeta) await rm(carpeta, { recursive: true, force: true });
      await prisma.$disconnect();
    }
  });

  // ------------------------------------------------------------------------------- ayudantes de plazos

  const MOTIVO = `Motivo-reservado-${sufijo}`;

  /** Evaluación publicada con una pregunta fija (10 puntos), lista para rendir. */
  const publicada = async (e: Escenario, extra: Partial<EvaluacionDto> = {}) => {
    const [p] = await crearPreguntas(e, 1);
    const ev = await nuevaEvaluacion(e, extra);
    await evaluaciones.definirPreguntas(e.tutor, ev.id, { elementos: [fija(p!, 10)] });
    await evaluaciones.publicar(e.tutor, ev.id);
    return { id: ev.id, preguntaId: p! };
  };

  type Pedido = { tipo?: 'extension' | 'reapertura' | 'tiempo'; alcance?: 'todos' | 'seleccionados'; matriculaIds?: string[]; nuevaFecha?: string; minutosAdicionales?: number; motivo?: string };
  /** Por omisión, una extensión para los estudiantes indicados hasta dentro de 2 días (supera el cierre de una evaluación recién publicada). */
  const pedir = (extra: Pedido = {}) => ({ tipo: 'extension' as const, alcance: 'seleccionados' as const, nuevaFecha: en(2 * DIA), motivo: MOTIVO, ...extra });
  const pedirTiempo = (matriculaIds: string[], minutosAdicionales: number) => ({ tipo: 'tiempo' as const, alcance: 'seleccionados' as const, matriculaIds, minutosAdicionales, motivo: MOTIVO });

  const evaluacionDe = (id: string) => prisma.evaluacion.findUniqueOrThrow({ where: { id } });
  const intentoDe = (id: string) => prisma.intentoEvaluacion.findUniqueOrThrow({ where: { id } });
  const vistaDe = (est: Estudiante, evaluacionId: string) => rendicion.detalle(est.estudianteId, evaluacionId);

  // ------------------------------------------------------------------------------- pedir → aprobar → rendir

  it('reapertura para todos: el tutor pide, otra persona aprueba y el estudiante rinde hasta la nueva fecha (versión y disponibilidad registradas)', async () => {
    const e = await escenario(2);
    const [a, b] = e.estudiantes;
    const ev = await publicada(e);
    await cerrar(ev.id);
    expect(await codigo(rendicion.iniciar(a!.actor, ev.id, new Date()))).toBe('evaluacion-cerrada');
    const antes = await evaluacionDe(ev.id);

    const nueva = en(2 * HORA);
    const pedida = await plazosEv.solicitar(e.tutor, ev.id, pedir({ tipo: 'reapertura', alcance: 'todos', nuevaFecha: nueva }));
    expect(pedida.solicitud).toMatchObject({ tipo: 'reapertura', alcance: 'todos', estado: 'pendiente', actividad: null, evaluacion: { id: ev.id }, minutosAdicionales: null, propia: true, puedeCancelar: true, puedeAprobar: false });
    expect((await evaluacionDe(ev.id)).cierreVigente).toEqual(antes.cierreVigente); // pedir no cambia nada
    // D-173: nadie resuelve lo suyo.
    expect(await codigo(plazos.aprobar(e.tutor, undefined, pedida.solicitud.id, {}))).toBe('autoaprobacion');
    expect(await codigo(plazos.rechazar(e.tutor, undefined, pedida.solicitud.id, { motivo: 'No lo quiero' }))).toBe('autoaprobacion');

    const aprobada = await plazos.aprobar(admin, undefined, pedida.solicitud.id, {});
    expect(aprobada.solicitud).toMatchObject({ estado: 'aprobada', directa: false, vencimientoAnterior: expect.anything() });
    const despues = await evaluacionDe(ev.id);
    expect(despues.cierreVigente.getTime()).toBeGreaterThan(antes.cierreVigente.getTime());
    expect(despues.fechaCierre).toEqual(antes.fechaCierre); // el cierre original no se toca
    expect(despues.version).toBe(antes.version + 1);
    const version = await prisma.versionEvaluacion.findFirstOrThrow({ where: { evaluacionId: ev.id, version: despues.version } });
    expect(version).toMatchObject({ motivo: MOTIVO, cambiadoPorId: admin.id });
    const cambios = await prisma.cambioDisponibilidadEvaluacion.findMany({ where: { evaluacionId: ev.id }, orderBy: [{ ciclo: 'asc' }, { efectivoEn: 'asc' }] });
    expect(cambios.filter((c) => c.tipo === 'reabierta')).toHaveLength(1);
    expect(cambios.find((c) => c.tipo === 'reabierta')).toMatchObject({ ciclo: 2, origen: 'usuario', actorId: admin.id });
    expect(cambios.some((c) => c.tipo === 'cerrada' && c.ciclo === 1)).toBe(true);
    expect(await auditorias('plazo.aprobado', pedida.solicitud.id)).toBe(1);
    expect(await auditorias('plazo.solicitado', pedida.solicitud.id)).toBe(1);
    // Ya resuelta: no se vuelve a resolver ni a cancelar.
    expect(await codigo(plazos.aprobar(admin, undefined, pedida.solicitud.id, {}))).toBe('solicitud-resuelta');
    expect(await codigo(plazos.cancelar(e.tutor, pedida.solicitud.id))).toBe('solicitud-resuelta');

    // Todos rinden hasta la nueva fecha; el estudiante recibe cierre efectivo y cierre original, sin motivo (D-178).
    const vista = await vistaDe(a!, ev.id);
    expect(vista).toMatchObject({ disponibilidad: 'abierta', plazoExtendido: true, tiempoAdicional: 0, duracionMinutos: 30, puedeIniciar: true });
    expect(vista.cierreOriginal).toEqual(fechaOriginal(antes.fechaCierre));
    expect(vista.fechaCierre.iso).toBe(despues.cierreVigente.toISOString());
    expect(JSON.stringify(vista)).not.toContain(MOTIVO);
    const r = await rendirCon(a!, ev.id, {});
    expect((await intentoDe(r)).limiteEn.getTime() - (await intentoDe(r)).iniciadoEn.getTime()).toBe(30 * MIN);
    expect((await vistaDe(b!, ev.id)).disponibilidad).toBe('abierta');
    // Al llegar la nueva fecha, vuelve a cerrar.
    await cerrar(ev.id);
    expect(await codigo(rendicion.iniciar(b!.actor, ev.id, new Date()))).toBe('evaluacion-cerrada');
  });

  it('extensión para seleccionados: solo ellos rinden tras el cierre; el límite y el origen del cierre automático salen de su cierre efectivo', async () => {
    const e = await escenario(3);
    const [a, b, c] = e.estudiantes;
    const ev = await publicada(e);
    await cerrar(ev.id);
    await plazosEv.conceder(admin, undefined, ev.id, pedir({ matriculaIds: [a!.matriculaId] })); // hasta +2 h
    const corta = await plazosEv.conceder(admin, undefined, ev.id, pedir({ matriculaIds: [c!.matriculaId], nuevaFecha: en(10 * MIN) })); // hasta +10 min
    expect(corta.solicitud).toMatchObject({ directa: true, estado: 'aprobada', alcance: 'seleccionados' });
    expect(corta.solicitud.destinatarios.map((d) => d.matriculaId)).toEqual([c!.matriculaId]);
    expect((await evaluacionDe(ev.id)).cierreVigente.getTime()).toBeLessThan(Date.now()); // el general sigue cerrado

    expect(await codigo(rendicion.iniciar(b!.actor, ev.id, new Date()))).toBe('evaluacion-cerrada');
    expect(await vistaDe(b!, ev.id)).toMatchObject({ disponibilidad: 'cerrada', plazoExtendido: false, cierreOriginal: null, puedeIniciar: false });
    const vistaA = await vistaDe(a!, ev.id);
    expect(vistaA).toMatchObject({ disponibilidad: 'abierta', plazoExtendido: true, puedeIniciar: true });
    expect(JSON.stringify(vistaA)).not.toContain(MOTIVO);

    // A: límite = inicio + 30 min (menor que su cierre, 2 h) → se cierra por tiempo.
    const ia = await iniciar(a!, ev.id);
    const ra = await intentoDe(ia.intentoId);
    expect(ra.limiteEn.getTime() - ra.iniciadoEn.getTime()).toBe(30 * MIN);
    expect(await rendicion.cerrarSiVencido(ia.intentoId, new Date(ra.limiteEn.getTime() + MIN))).toBe(true);
    expect(await intentoDe(ia.intentoId)).toMatchObject({ estado: 'finalizado', origenFin: 'tiempo' });
    // C: su cierre (10 min) corta el intento → cierre general.
    const ic = await iniciar(c!, ev.id);
    const rc = await intentoDe(ic.intentoId);
    expect(rc.limiteEn.getTime() - rc.iniciadoEn.getTime()).toBeLessThanOrEqual(10 * MIN);
    expect(await rendicion.cerrarSiVencido(ic.intentoId, new Date(rc.limiteEn.getTime() + MIN))).toBe(true);
    expect(await intentoDe(ic.intentoId)).toMatchObject({ estado: 'finalizado', origenFin: 'cierre_general' });
    // Pasado su cierre, ya no inicia otro.
    expect(await codigo(rendicion.iniciar(c!.actor, ev.id, new Date(Date.now() + 11 * MIN)))).toBe('evaluacion-cerrada');
  });

  it('«más tiempo»: sube la duración del estudiante, amplía el intento en curso (D-247, con auditoría) y vale la mayor concesión', async () => {
    const e = await escenario(2);
    const [a, b] = e.estudiantes;
    const ev = await publicada(e);
    const i1 = await iniciar(a!, ev.id);
    const base = await intentoDe(i1.intentoId);
    expect(base.limiteEn.getTime() - base.iniciadoEn.getTime()).toBe(30 * MIN);

    const pedida = await plazosEv.solicitar(e.tutor, ev.id, pedirTiempo([a!.matriculaId], 15));
    expect(pedida.solicitud).toMatchObject({ tipo: 'tiempo', nuevaFecha: null, minutosAdicionales: 15, vencimientoAnterior: null });
    expect((await intentoDe(i1.intentoId)).limiteEn).toEqual(base.limiteEn); // pedir no amplía nada
    await plazos.aprobar(admin, undefined, pedida.solicitud.id, {});
    expect((await intentoDe(i1.intentoId)).limiteEn.getTime() - base.iniciadoEn.getTime()).toBe(45 * MIN);
    expect(await auditorias('evaluacion.intento_limite_ampliado', i1.intentoId)).toBe(1);
    expect((await evaluacionDe(ev.id)).cierreVigente).toEqual((await evaluacionDe(ev.id)).fechaCierre); // «más tiempo» no mueve el cierre

    expect(await vistaDe(a!, ev.id)).toMatchObject({ tiempoAdicional: 15, duracionMinutos: 45, plazoExtendido: false });
    expect(await vistaDe(b!, ev.id)).toMatchObject({ tiempoAdicional: 0, duracionMinutos: 30 });
    // Monotonía (D-174, D-246): más minutos que la concesión vigente.
    expect(await codigo(plazosEv.solicitar(e.tutor, ev.id, pedirTiempo([a!.matriculaId], 15)))).toBe('minutos-no-superiores');
    expect(await codigo(plazosEv.solicitar(e.tutor, ev.id, pedirTiempo([a!.matriculaId], 10)))).toBe('minutos-no-superiores');
    const mayor = await plazosEv.conceder(admin, undefined, ev.id, pedirTiempo([a!.matriculaId], 30)); // no se suma: vale la mayor
    expect(mayor.solicitud).toMatchObject({ directa: true, minutosAdicionales: 30 });
    expect((await intentoDe(i1.intentoId)).limiteEn.getTime() - base.iniciadoEn.getTime()).toBe(60 * MIN);
    expect(await auditorias('evaluacion.intento_limite_ampliado', i1.intentoId)).toBe(2);
    expect(await vistaDe(a!, ev.id)).toMatchObject({ tiempoAdicional: 30, duracionMinutos: 60 });

    // El intento siguiente nace con la duración efectiva.
    await rendicion.enviar(a!.actor, i1.intentoId, new Date());
    const i2 = await iniciar(a!, ev.id);
    const r2 = await intentoDe(i2.intentoId);
    expect(r2.limiteEn.getTime() - r2.iniciadoEn.getTime()).toBe(60 * MIN);
    // Quien no lo tiene, 30 minutos.
    const ib = await iniciar(b!, ev.id);
    expect((await intentoDe(ib.intentoId)).limiteEn.getTime() - (await intentoDe(ib.intentoId)).iniciadoEn.getTime()).toBe(30 * MIN);
  });

  it('una extensión amplía el intento en curso cuyo límite era el cierre; una reapertura para todos amplía los de todos (D-247)', async () => {
    const e = await escenario(2);
    const [a, b] = e.estudiantes;
    const ev = await publicada(e, { fechaCierre: en(20 * MIN) });
    const ia = await iniciar(a!, ev.id);
    const ib = await iniciar(b!, ev.id);
    const antes = await intentoDe(ia.intentoId);
    expect(antes.limiteEn).toEqual((await evaluacionDe(ev.id)).cierreVigente); // el cierre corta el intento (20 de 30 minutos)

    await plazosEv.conceder(admin, undefined, ev.id, pedir({ matriculaIds: [a!.matriculaId], nuevaFecha: en(3 * HORA) }));
    expect((await intentoDe(ia.intentoId)).limiteEn.getTime() - antes.iniciadoEn.getTime()).toBe(30 * MIN);
    expect((await intentoDe(ib.intentoId)).limiteEn).toEqual((await evaluacionDe(ev.id)).cierreVigente); // b no estaba entre los destinatarios
    expect(await auditorias('evaluacion.intento_limite_ampliado', ia.intentoId)).toBe(1);
    expect(await auditorias('evaluacion.intento_limite_ampliado', ib.intentoId)).toBe(0);

    await plazosEv.conceder(admin, undefined, ev.id, pedir({ tipo: 'reapertura', alcance: 'todos', nuevaFecha: en(4 * HORA) }));
    expect((await intentoDe(ib.intentoId)).limiteEn.getTime() - (await intentoDe(ib.intentoId)).iniciadoEn.getTime()).toBe(30 * MIN);
    expect((await evaluacionDe(ev.id)).cierreVigente.getTime()).toBeGreaterThan(Date.now() + 3 * HORA);
    // `extendida` (mismo ciclo): la evaluación seguía abierta.
    expect((await prisma.cambioDisponibilidadEvaluacion.findMany({ where: { evaluacionId: ev.id, tipo: 'extendida' } })).length).toBe(1);
  });

  it('D-247: un intento ya vencido y sin cerrar NO se amplía; la base rechaza «tiempo» con alcance «todos»', async () => {
    const e = await escenario(1);
    const [a] = e.estudiantes;
    const ev = await publicada(e);
    const i = await iniciar(a!, ev.id);
    const antes = await intentoDe(i.intentoId);
    // La base no deja bajar el límite: el reloj se adelanta 31 minutos (la duración es de 30) y el intento queda vencido sin cerrar.
    const r = await plazosEv.conceder(admin, undefined, ev.id, pedirTiempo([a!.matriculaId], 15), new Date(antes.iniciadoEn.getTime() + 31 * MIN));
    expect(r.solicitud.estado).toBe('aprobada');
    expect((await intentoDe(i.intentoId)).limiteEn).toEqual(antes.limiteEn);
    expect(await auditorias('evaluacion.intento_limite_ampliado', i.intentoId)).toBe(0);

    const datos = { evaluacionId: ev.id, tipo: 'tiempo' as const, minutosAdicionales: 10, motivo: MOTIVO, solicitadoPorId: admin.id };
    await expect(rechazoDeBd(() => prisma.solicitudPlazo.create({ data: { ...datos, alcance: 'todos' } }))).resolves.toMatch(/solicitudes_plazo_tiempo_en_evaluacion|violates check/);
  });

  it('avisos (no rechazos): «No rendida» en borrador (D-257), sin intentos restantes (D-258) y respuestas correctas ya vistas (D-248)', async () => {
    const e = await escenario(3);
    const [a, b] = e.estudiantes;
    const ev = await publicada(e, { verCorrectas: 'al_enviar', intentosMaximos: 2 });
    await rendirCon(a!, ev.id, {});
    await rendirCon(a!, ev.id, {});
    await cerrar(ev.id);
    await calificaciones.registrarNoRendida(e.tutor, ev.id, { matriculaId: b!.matriculaId });

    const r = await plazosEv.conceder(admin, undefined, ev.id, pedir({ matriculaIds: [a!.matriculaId, b!.matriculaId], nuevaFecha: en(DIA * 400) }));
    expect(r.solicitud.estado).toBe('aprobada'); // los avisos no impiden nada
    expect(r.avisos.some((x) => /No rendida/.test(x))).toBe(true);
    expect(r.avisos.some((x) => /todos sus intentos/.test(x))).toBe(true);
    expect(r.avisos.some((x) => /respuestas correctas/.test(x))).toBe(true);
    expect(r.avisos.some((x) => /fin del curso/.test(x))).toBe(true);
    // Quien no tiene nada de eso, sin avisos.
    const limpio = await plazosEv.conceder(admin, undefined, ev.id, pedir({ matriculaIds: [e.estudiantes[2]!.matriculaId], nuevaFecha: en(3 * HORA) }));
    expect(limpio.avisos).toEqual([]);
  });

  // ------------------------------------------------------------------------------- reglas y validaciones

  it('validaciones de la solicitud: tipo, alcance, fecha, minutos, destinatarios y momento (400/409 con su código)', async () => {
    const e = await escenario(1);
    const otro = await escenario(1);
    const [a] = e.estudiantes;
    const ev = await publicada(e);
    const borrador = await nuevaEvaluacion(e);
    const sol = (extra: Pedido) => plazosEv.solicitar(e.tutor, ev.id, { ...pedir({ matriculaIds: [a!.matriculaId] }), ...extra } as never);

    expect(await codigo(sol({ nuevaFecha: 'mañana' }))).toBe('fecha-invalida');
    expect(await codigo(sol({ nuevaFecha: undefined }))).toBe('fecha-invalida');
    expect(await codigo(sol({ nuevaFecha: en(-HORA) }))).toBe('fecha-pasada');
    expect(await codigo(sol({ nuevaFecha: en(HORA) }))).toBe('fecha-no-posterior'); // no supera el cierre vigente (+1 día)
    expect(await codigo(sol({ motivo: 'ab' }))).toBe('motivo-obligatorio');
    expect(await codigo(sol({ alcance: 'todos' }))).toBe('alcance-invalido'); // extensión solo para seleccionados
    expect(await codigo(sol({ tipo: 'reapertura', alcance: 'todos', matriculaIds: [a!.matriculaId], nuevaFecha: en(2 * DIA) }))).toBe('destinatarios-invalidos');
    expect(await codigo(sol({ tipo: 'reapertura', alcance: 'seleccionados', matriculaIds: [], nuevaFecha: en(2 * DIA) }))).toBe('destinatarios-invalidos');
    expect(await codigo(sol({ matriculaIds: [otro.estudiantes[0]!.matriculaId], nuevaFecha: en(2 * DIA) }))).toBe('destinatarios-invalidos'); // matrícula de otro curso
    expect(await codigo(sol({ matriculaIds: ['no-existe'], nuevaFecha: en(2 * DIA) }))).toBe('destinatarios-invalidos');
    // «Más tiempo»: seleccionados, sin fecha y de 1 a 480 minutos.
    expect(await codigo(plazosEv.solicitar(e.tutor, ev.id, { ...pedirTiempo([a!.matriculaId], 10), alcance: 'todos' }))).toBe('alcance-invalido');
    expect(await codigo(plazosEv.solicitar(e.tutor, ev.id, { ...pedirTiempo([a!.matriculaId], 10), nuevaFecha: en(DIA) }))).toBe('fecha-no-admitida');
    for (const m of [0, -5, 481, 1.5, undefined as unknown as number]) {
      expect(await codigo(plazosEv.solicitar(e.tutor, ev.id, pedirTiempo([a!.matriculaId], m)))).toBe('minutos-invalidos');
    }
    expect(await codigo(sol({ minutosAdicionales: 10 }))).toBe('minutos-no-admitidos');
    expect((await plazosEv.solicitar(e.tutor, ev.id, pedirTiempo([a!.matriculaId], 480))).solicitud.minutosAdicionales).toBe(480);
    // Una evaluación en borrador no tiene plazos (sus fechas se editan).
    expect(await codigo(plazosEv.solicitar(e.tutor, borrador.id, pedir({ matriculaIds: [a!.matriculaId], nuevaFecha: en(2 * DIA) })))).toBe('evaluacion-no-visible');
    expect(await codigo(plazosEv.conceder(admin, undefined, borrador.id, pedir({ matriculaIds: [a!.matriculaId], nuevaFecha: en(2 * DIA) })))).toBe('evaluacion-no-visible');
    expect(await codigo(plazosEv.solicitar(e.tutor, 'no-existe', pedir()))).toBe('no-encontrado');
  });

  it('monotonía (D-174): la nueva fecha supera el cierre efectivo de cada destinatario; al aprobar, si algo cambió, es un 409', async () => {
    const e = await escenario(2);
    const [a, b] = e.estudiantes;
    const ev = await publicada(e);
    const a1 = (await plazosEv.solicitar(e.tutor, ev.id, pedir({ matriculaIds: [a!.matriculaId], nuevaFecha: en(2 * DIA) }))).solicitud;
    const a2 = (await plazosEv.solicitar(e.tutor, ev.id, pedir({ matriculaIds: [a!.matriculaId, b!.matriculaId], nuevaFecha: en(2 * DIA - HORA) }))).solicitud;
    const todos = (await plazosEv.solicitar(e.tutor, ev.id, pedir({ tipo: 'reapertura', alcance: 'todos', nuevaFecha: en(3 * DIA) }))).solicitud;
    await plazos.aprobar(admin, undefined, a1.id, {});
    // a2 (para a y b) ya no supera el cierre efectivo de a.
    expect(await codigo(plazos.aprobar(admin, undefined, a2.id, {}))).toBe('fecha-no-posterior');
    expect((await prisma.solicitudPlazo.findUniqueOrThrow({ where: { id: a2.id } })).estado).toBe('pendiente');
    // Pedir ahora algo que no supera la concesión de a: 400. Para b sola, sí.
    expect(await codigo(plazosEv.solicitar(e.tutor, ev.id, pedir({ matriculaIds: [a!.matriculaId, b!.matriculaId], nuevaFecha: en(2 * DIA - HORA) })))).toBe('fecha-no-posterior');
    await plazosEv.solicitar(e.tutor, ev.id, pedir({ matriculaIds: [b!.matriculaId], nuevaFecha: en(2 * DIA - HORA) }));
    // La reapertura para todos (+3 días) supera el cierre general (+1 día) y se aprueba: pasa a ser el mayor también para a (+2 días).
    await plazos.aprobar(admin, undefined, todos.id, {});
    expect((await vistaDe(a!, ev.id)).fechaCierre.iso).toBe((await evaluacionDe(ev.id)).cierreVigente.toISOString());
    expect((await vistaDe(b!, ev.id)).fechaCierre.iso).toBe((await evaluacionDe(ev.id)).cierreVigente.toISOString());
    // Rechazar exige motivo y ya no se aprueba.
    expect(await codigo(plazos.rechazar(admin, undefined, a2.id, { motivo: '' }))).toBe('motivo-obligatorio');
    expect((await plazos.rechazar(admin, undefined, a2.id, { motivo: 'Ya no procede' })).solicitud).toMatchObject({ estado: 'rechazada', motivoResolucion: 'Ya no procede' });
    expect(await codigo(plazos.aprobar(admin, undefined, a2.id, {}))).toBe('solicitud-resuelta');
  });

  it('permisos: el tutor ajeno y el coordinador de otro programa reciben 404, también en GET /solicitudes-plazo; el listado muestra la evaluación', async () => {
    const e = await escenario(1);
    const [a] = e.estudiantes;
    const ev = await publicada(e);
    const s = (await plazosEv.solicitar(e.tutor, ev.id, pedir({ matriculaIds: [a!.matriculaId] }))).solicitud;

    // Tutor ajeno.
    expect(await codigo(plazosEv.solicitar(e.otroTutor, ev.id, pedir({ matriculaIds: [a!.matriculaId] })))).toBe('no-encontrado');
    expect(await codigo(plazosEv.deEvaluacion(ev.id, { tipo: 'tutor', usuarioId: e.otroTutor.id }))).toBe('no-encontrado');
    expect(await codigo(plazos.cancelar(e.otroTutor, s.id))).toBe('no-encontrado');
    // Coordinador de otro programa.
    const ajeno = { tipo: 'gestion' as const, usuarioId: admin.id, programas: [otroProgramaId] };
    expect(await codigo(plazosEv.deEvaluacion(ev.id, ajeno))).toBe('no-encontrado');
    expect(await codigo(plazos.aprobar(admin, [otroProgramaId], s.id, {}))).toBe('no-encontrado');
    expect(await codigo(plazos.rechazar(admin, [otroProgramaId], s.id, { motivo: 'No es mío' }))).toBe('no-encontrado');
    expect(await codigo(plazosEv.conceder(admin, [otroProgramaId], ev.id, pedir({ matriculaIds: [a!.matriculaId] })))).toBe('no-encontrado');
    expect((await plazos.listar([otroProgramaId], 'pendiente')).solicitudes.some((x) => x.id === s.id)).toBe(false);
    // El del programa y el administrador (sin filtro) la ven, con la evaluación y sin actividad.
    for (const programas of [[base.programaId!], undefined]) {
      const fila = (await plazos.listar(programas, 'pendiente', admin.id)).solicitudes.find((x) => x.id === s.id);
      expect(fila).toMatchObject({ actividad: null, evaluacion: { id: ev.id }, tipo: 'extension', puedeAprobar: true, puedeRechazar: true, puedeCancelar: false });
      expect(fila!.curso.id).toBe(e.cursoId);
    }
    const propio = (await plazosEv.deEvaluacion(ev.id, { tipo: 'gestion', usuarioId: admin.id, programas: [base.programaId!] }));
    expect(propio.solicitudes.map((x) => x.id)).toContain(s.id);
    expect(propio.permisos).toEqual({ solicitar: false, resolver: true, conceder: true });
    const delTutor = await plazosEv.deEvaluacion(ev.id, { tipo: 'tutor', usuarioId: e.tutor.id });
    expect(delTutor.permisos).toEqual({ solicitar: true, resolver: false, conceder: false });
    expect(delTutor.sujetos).toEqual([expect.objectContaining({ matriculaId: a!.matriculaId, extendido: false, abierto: true, minutosAdicionales: 0, duracionMinutos: 30 })]);
    // El tutor cancela la suya; el estado pendiente ya no está.
    expect((await plazos.cancelar(e.tutor, s.id)).solicitud).toMatchObject({ estado: 'cancelada', origenCancelacion: 'usuario' });
    expect((await plazos.listar([base.programaId!], 'pendiente')).solicitudes.some((x) => x.id === s.id)).toBe(false);
  });

  it('D-180: quien concede directamente cancela por el sistema sus propias pendientes en la evaluación, no las de otros', async () => {
    const e = await escenario(2);
    const [a, b] = e.estudiantes;
    const ev = await publicada(e);
    const propia = await prisma.solicitudPlazo.create({ data: { evaluacionId: ev.id, tipo: 'extension', alcance: 'seleccionados', nuevaFecha: new Date(Date.now() + 2 * DIA), motivo: MOTIVO, solicitadoPorId: admin.id }, select: { id: true } });
    await prisma.destinatarioPlazo.create({ data: { solicitudId: propia.id, evaluacionId: ev.id, matriculaId: a!.matriculaId } });
    const deTutor = (await plazosEv.solicitar(e.tutor, ev.id, pedir({ matriculaIds: [b!.matriculaId], nuevaFecha: en(2 * DIA) }))).solicitud;
    await plazosEv.conceder(admin, undefined, ev.id, pedir({ matriculaIds: [a!.matriculaId], nuevaFecha: en(3 * DIA) }));
    expect(await prisma.solicitudPlazo.findUniqueOrThrow({ where: { id: propia.id } })).toMatchObject({ estado: 'cancelada', origenCancelacion: 'sistema', canceladoPorId: null });
    expect(await auditorias('plazo.cancelado', propia.id)).toBe(1);
    expect((await prisma.solicitudPlazo.findUniqueOrThrow({ where: { id: deTutor.id } })).estado).toBe('pendiente');
  });

  // ------------------------------------------------------------------------------- publicación (D-254)

  it('D-254: no se publican las calificaciones con una solicitud pendiente ni con un cierre efectivo futuro; sí cuando ya llegó', async () => {
    const e = await escenario(2);
    const [a, b] = e.estudiantes;
    const ev = await publicada(e);
    const ra = await rendirCon(a!, ev.id, {});
    await calificaciones.calificar(e.tutor, ev.id, a!.matriculaId, { intentoId: ra });
    await cerrar(ev.id);
    const bloqueo = async () => (await calificaciones.deEvaluacion(tutorVe(e), ev.id)).permisos.bloqueoPublicacion;
    expect(await bloqueo()).toBeNull();

    const pendiente = (await plazosEv.solicitar(e.tutor, ev.id, pedir({ matriculaIds: [b!.matriculaId] }))).solicitud;
    expect(await bloqueo()).toBe('solicitudes-plazo-pendientes');
    await expect(codigo(calificaciones.publicar(e.tutor, ev.id))).resolves.toBe('solicitudes-plazo-pendientes');

    await plazos.aprobar(admin, undefined, pendiente.id, {}); // b queda con un cierre efectivo de +2 días
    expect(await bloqueo()).toBe('plazos-individuales-abiertos');
    await expect(codigo(calificaciones.publicar(e.tutor, ev.id))).resolves.toBe('plazos-individuales-abiertos');
    expect((await evaluacionDe(ev.id)).calificacionesPublicadasEn).toBeNull();

    // Llegada la fecha concedida, nada bloquea.
    await calificaciones.publicar(e.tutor, ev.id, new Date(Date.now() + 3 * DIA));
    expect((await evaluacionDe(ev.id)).calificacionesPublicadasEn).not.toBeNull();
    // Publicadas, no se piden ni conceden más plazos.
    expect(await codigo(plazosEv.solicitar(e.tutor, ev.id, pedir({ matriculaIds: [b!.matriculaId], nuevaFecha: en(5 * DIA) })))).toBe('calificaciones-publicadas');
    expect(await codigo(plazosEv.conceder(admin, undefined, ev.id, pedir({ matriculaIds: [b!.matriculaId], nuevaFecha: en(5 * DIA) })))).toBe('calificaciones-publicadas');
    expect((await plazosEv.deEvaluacion(ev.id, { tipo: 'tutor', usuarioId: e.tutor.id })).permisos.solicitar).toBe(false);
  });

  // ------------------------------------------------------------------------------- estado del curso (D-179)

  it('D-179: al finalizar el curso se cancelan por el sistema las pendientes de evaluaciones (y solo las de ese curso)', async () => {
    const e = await escenario(1);
    const otro = await escenario(1);
    const ev = await publicada(e);
    const evOtro = await publicada(otro);
    const pend = (await plazosEv.solicitar(e.tutor, ev.id, pedir({ matriculaIds: [e.estudiantes[0]!.matriculaId] }))).solicitud;
    const pendOtro = (await plazosEv.solicitar(otro.tutor, evOtro.id, pedir({ matriculaIds: [otro.estudiantes[0]!.matriculaId] }))).solicitud;
    await convocatorias.cambiarEstado(admin, e.convocatoriaId, 'cerrar');
    expect(await prisma.solicitudPlazo.findUniqueOrThrow({ where: { id: pend.id } })).toMatchObject({ estado: 'cancelada', origenCancelacion: 'sistema', canceladoPorId: null });
    expect(await auditorias('plazo.cancelado', pend.id)).toBe(1);
    expect((await prisma.solicitudPlazo.findUniqueOrThrow({ where: { id: pendOtro.id } })).estado).toBe('pendiente');
    // Curso Finalizado: solo consulta.
    expect(await codigo(plazosEv.solicitar(e.tutor, ev.id, pedir({ matriculaIds: [e.estudiantes[0]!.matriculaId] })))).toBe('plazos-solo-lectura');
  });

  it('D-179: con el curso Suspendido se rechaza (gestión) o se cancela (tutor, la propia) lo pendiente; no se aprueba, solicita ni concede', async () => {
    const e = await escenario(2);
    const [a, b] = e.estudiantes;
    const ev = await publicada(e);
    const p1 = (await plazosEv.solicitar(e.tutor, ev.id, pedir({ matriculaIds: [a!.matriculaId] }))).solicitud;
    const p2 = (await plazosEv.solicitar(e.tutor, ev.id, pedir({ matriculaIds: [b!.matriculaId] }))).solicitud;
    const p3 = (await plazosEv.solicitar(e.tutor, ev.id, pedir({ matriculaIds: [a!.matriculaId, b!.matriculaId], nuevaFecha: en(3 * DIA) }))).solicitud;
    await poner(e, 'suspendida');
    expect(await codigo(plazos.aprobar(admin, undefined, p1.id, {}))).toBe('plazos-solo-lectura');
    expect(await codigo(plazosEv.solicitar(e.tutor, ev.id, pedir({ matriculaIds: [a!.matriculaId] })))).toBe('plazos-solo-lectura');
    expect(await codigo(plazosEv.conceder(admin, undefined, ev.id, pedir({ matriculaIds: [a!.matriculaId] })))).toBe('plazos-solo-lectura');
    expect((await plazos.rechazar(admin, undefined, p1.id, { motivo: 'El curso está suspendido' })).solicitud.estado).toBe('rechazada');
    expect((await plazos.cancelar(e.tutor, p2.id)).solicitud).toMatchObject({ estado: 'cancelada', origenCancelacion: 'usuario' });
    expect(await codigo(plazos.aprobar(admin, undefined, p3.id, {}))).toBe('plazos-solo-lectura');
    expect((await prisma.solicitudPlazo.findUniqueOrThrow({ where: { id: p3.id } })).estado).toBe('pendiente');
    // Consulta: la vista informa por qué no se puede pedir.
    const vista = await plazosEv.deEvaluacion(ev.id, { tipo: 'tutor', usuarioId: e.tutor.id });
    expect(vista.permisos).toEqual({ solicitar: false, resolver: false, conceder: false });
    expect(vista.aviso).toMatch(/solo consulta/);
  });

  // ------------------------------------------------------------------------------- lo que ve el estudiante (D-178)

  it('el estudiante no ve el motivo ni las solicitudes: solo su cierre, la marca de plazo extendido, el cierre original y su tiempo adicional', async () => {
    const e = await escenario(2);
    const [a, b] = e.estudiantes;
    const ev = await publicada(e);
    await plazosEv.conceder(admin, undefined, ev.id, pedir({ matriculaIds: [a!.matriculaId], nuevaFecha: en(3 * DIA) }));
    await plazosEv.conceder(admin, undefined, ev.id, pedirTiempo([a!.matriculaId], 20));
    await plazosEv.solicitar(e.tutor, ev.id, pedirTiempo([b!.matriculaId], 25)); // pendiente: no cambia nada
    const original = (await evaluacionDe(ev.id)).fechaCierre;
    const mias = (await rendicion.mias(a!.estudianteId)).cursos.flatMap((c) => c.evaluaciones).find((x) => x.id === ev.id)!;
    const detalle = await vistaDe(a!, ev.id);
    for (const v of [mias, detalle]) {
      expect(v).toMatchObject({ plazoExtendido: true, tiempoAdicional: 20, duracionMinutos: 50, disponibilidad: 'abierta' });
      expect(v.cierreOriginal).toEqual(fechaOriginal(original));
      expect(v.fechaCierre.iso).not.toBe(v.cierreOriginal!.iso);
      expect(JSON.stringify(v)).not.toContain(MOTIVO);
      expect(Object.keys(v)).not.toContain('motivo');
      expect(Object.keys(v)).not.toContain('solicitudes');
    }
    const deB = await vistaDe(b!, ev.id);
    expect(deB).toMatchObject({ plazoExtendido: false, cierreOriginal: null, tiempoAdicional: 0, duracionMinutos: 30 });
  });


  // ------------------------------------------------------------------------------- invalidación y sustituta (D-250…D-256)

  const noEncontrada = (promesa: Promise<unknown>) => expect(promesa).rejects.toBeInstanceOf(NotFoundException);
  const MOTIVO_INV = `Pregunta mal formulada ${sufijo}`;

  it('invalidar: cierra intentos en curso (origen invalidacion), cancela pendientes por el sistema, audita y deja la evaluación de solo lectura', async () => {
    const e = await escenario(3);
    const [a, b, c] = e.estudiantes;
    const ev = await publicada(e);
    const rb = await rendirCon(b!, ev.id, {});
    const enCurso = await iniciar(a!, ev.id);
    const pendiente = (await plazosEv.solicitar(e.tutor, ev.id, pedir({ matriculaIds: [c!.matriculaId] }))).solicitud;

    // Solo el tutor que alcanza la asignatura (404 al ajeno), con motivo de 3 a 2000 caracteres.
    await noEncontrada(evaluaciones.invalidar(e.otroTutor, ev.id, MOTIVO_INV));
    expect(await codigo(evaluaciones.invalidar(e.tutor, ev.id, 'ab'))).toBe('motivo-obligatorio');
    expect(await codigo(evaluaciones.invalidar(e.tutor, ev.id, 'x'.repeat(2001)))).toBe('motivo-obligatorio');
    expect((await evaluacionDe(ev.id)).invalidadaEn).toBeNull();

    const vista = await evaluaciones.invalidar(e.tutor, ev.id, MOTIVO_INV);
    expect(vista.invalidada).toMatchObject({ motivo: MOTIVO_INV, por: expect.stringContaining('Tutor') });
    expect(vista).toMatchObject({ soloLectura: true, sustituyeA: null, sustituidaPor: null, permisos: { gestion: false, invalidar: false } });
    expect(await intentoDe(enCurso.intentoId)).toMatchObject({ estado: 'finalizado', origenFin: 'invalidacion' });
    expect((await intentoDe(rb)).origenFin).toBe('estudiante'); // lo ya enviado no se toca
    expect(await prisma.solicitudPlazo.findUniqueOrThrow({ where: { id: pendiente.id } })).toMatchObject({ estado: 'cancelada', origenCancelacion: 'sistema' });
    expect(await auditorias('evaluacion.invalidada', ev.id)).toBe(1);
    expect(await auditorias('plazo.cancelado', pendiente.id)).toBe(1);
    const fila = await evaluacionDe(ev.id);
    expect(fila).toMatchObject({ motivoInvalidacion: MOTIVO_INV, invalidadaPorId: e.tutor.id });
    expect(await prisma.versionEvaluacion.findFirstOrThrow({ where: { evaluacionId: ev.id, version: fila.version } })).toMatchObject({ motivo: MOTIVO_INV, cambiadoPorId: e.tutor.id });
    expect((await evaluaciones.detalle(tutorVe(e), ev.id)).historial[0]!.campos).toEqual(expect.arrayContaining(['invalidadaEn', 'motivoInvalidacion']));

    // Irreversible y de solo lectura: todo es 409 evaluacion-invalidada.
    expect(await codigo(evaluaciones.invalidar(e.tutor, ev.id, MOTIVO_INV))).toBe('evaluacion-invalidada');
    expect(await codigo(calificaciones.calificar(e.tutor, ev.id, b!.matriculaId, { intentoId: rb }))).toBe('evaluacion-invalidada');
    expect(await codigo(calificaciones.registrarNoRendida(e.tutor, ev.id, { todos: true }))).toBe('evaluacion-invalidada');
    expect(await codigo(calificaciones.publicar(e.tutor, ev.id))).toBe('evaluacion-invalidada');
    expect(await codigo(rendicion.iniciar(c!.actor, ev.id, new Date()))).toBe('evaluacion-invalidada');
    expect(await codigo(rendicion.enviar(a!.actor, enCurso.intentoId, new Date()))).toBe('evaluacion-invalidada');
    const pregunta = await prisma.preguntaIntento.findFirstOrThrow({ where: { intentoId: enCurso.intentoId }, select: { id: true } });
    expect(await codigo(rendicion.responder(a!.actor, enCurso.intentoId, pregunta.id, { opcionIds: [] }, new Date()))).toBe('evaluacion-invalidada');
    expect(await codigo(plazosEv.solicitar(e.tutor, ev.id, pedir({ matriculaIds: [c!.matriculaId] })))).toBe('evaluacion-invalidada');
    expect(await codigo(plazosEv.conceder(admin, undefined, ev.id, pedir({ matriculaIds: [c!.matriculaId] })))).toBe('evaluacion-invalidada');
    expect(await codigo(evaluaciones.publicar(e.tutor, ev.id))).toBe('evaluacion-invalidada');
    const plazosVista = await plazosEv.deEvaluacion(ev.id, tutorVe(e));
    expect(plazosVista.permisos).toMatchObject({ solicitar: false, conceder: false });
    // Las calificaciones se ven, sin permisos de escritura.
    const cal = await calificaciones.deEvaluacion(tutorVe(e), ev.id);
    expect(cal.evaluacion.invalidada).toMatchObject({ motivo: MOTIVO_INV });
    expect(cal.permisos).toMatchObject({ calificar: false, publicar: false, registrarNoRendida: false });
    // Estadísticas: marca de invalidada y ya no provisional.
    const est = await estadisticas.deEvaluacion(tutorVe(e), ev.id);
    expect(est.evaluacion.invalidada).toMatchObject({ motivo: MOTIVO_INV });
    expect(est.resumen.provisional).toBe(false);

    // El estudiante ve cuándo y el motivo (no quién), y no puede iniciar (todas las matrículas visibles).
    for (const x of [a!, b!, c!]) {
      const v = await vistaDe(x, ev.id);
      expect(v.invalidada).toMatchObject({ motivo: MOTIVO_INV, en: expect.objectContaining({ iso: expect.any(String) }) });
      expect(v).toMatchObject({ puedeIniciar: false, motivoSinInicio: 'invalidada' });
      expect(Object.keys(v.invalidada!).sort()).toEqual(['en', 'motivo']);
    }
    const lista = await rendicion.mias(a!.estudianteId);
    expect(lista.cursos.flatMap((c2) => c2.evaluaciones).find((x) => x.id === ev.id)!.invalidada).toMatchObject({ motivo: MOTIVO_INV });
  });

  it('no se invalida con calificaciones publicadas, borrador, ni con el curso Suspendido o Cancelado (sí Finalizado)', async () => {
    const e = await escenario(1);
    const [a] = e.estudiantes;
    const ev = await publicada(e);
    const ra = await rendirCon(a!, ev.id, {});
    await calificaciones.calificar(e.tutor, ev.id, a!.matriculaId, { intentoId: ra });
    await cerrar(ev.id);
    await poner(e, 'suspendida');
    expect(await codigo(evaluaciones.invalidar(e.tutor, ev.id, MOTIVO_INV))).toBe('evaluaciones-solo-lectura');
    await poner(e, 'cancelada');
    await noEncontrada(evaluaciones.invalidar(e.tutor, ev.id, MOTIVO_INV));
    await poner(e, 'en_curso');
    await calificaciones.publicar(e.tutor, ev.id);
    expect(await codigo(evaluaciones.invalidar(e.tutor, ev.id, MOTIVO_INV))).toBe('calificaciones-publicadas');
    expect((await evaluacionDe(ev.id)).invalidadaEn).toBeNull();
    // D-256: con calificaciones publicadas no se suben los intentos (el cierre se redondea al minuto para que el PUT no cambie fechas).
    await prisma.$executeRaw`UPDATE evaluaciones SET fecha_cierre = date_trunc('minute', fecha_cierre), cierre_vigente = date_trunc('minute', cierre_vigente) WHERE id = ${ev.id}`;
    const f = await evaluacionDe(ev.id);
    const dto: EvaluacionDto = {
      titulo: f.titulo,
      instrucciones: f.instrucciones,
      fechaPublicacion: localEnZona(f.fechaPublicacion),
      fechaApertura: localEnZona(f.fechaApertura),
      fechaCierre: localEnZona(f.fechaCierre),
      duracionMinutos: f.duracionMinutos,
      intentosMaximos: f.intentosMaximos + 1,
      navegacion: f.navegacion,
      motivo: 'Más intentos',
    };
    expect(await codigo(evaluaciones.editar(e.tutor, ev.id, dto))).toBe('calificaciones-publicadas');
    expect((await evaluacionDe(ev.id)).intentosMaximos).toBe(f.intentosMaximos);

    // Borrador: aún no es visible.
    const [p] = await crearPreguntas(e, 1);
    const borrador = await nuevaEvaluacion(e);
    await evaluaciones.definirPreguntas(e.tutor, borrador.id, { elementos: [fija(p!, 10)] });
    expect(await codigo(evaluaciones.invalidar(e.tutor, borrador.id, MOTIVO_INV))).toBe('evaluacion-no-visible');

    // Con el curso Finalizado sí se invalida.
    const otra = await publicada(e);
    await poner(e, 'cerrada');
    const vista = await evaluaciones.invalidar(e.tutor, otra.id, MOTIVO_INV);
    expect(vista.invalidada).not.toBeNull();
  });

  it('D-256 sin publicar: subir los intentos máximos sigue permitido', async () => {
    const e = await escenario(0);
    const ev = await publicada(e);
    const f = await evaluacionDe(ev.id);
    const vista = await evaluaciones.editar(e.tutor, ev.id, {
      titulo: f.titulo,
      instrucciones: f.instrucciones,
      fechaPublicacion: localEnZona(f.fechaPublicacion),
      fechaApertura: localEnZona(f.fechaApertura),
      fechaCierre: localEnZona(f.fechaCierre),
      duracionMinutos: f.duracionMinutos,
      intentosMaximos: f.intentosMaximos + 1,
      navegacion: f.navegacion,
      motivo: 'Más intentos',
    });
    expect(vista.intentosMaximos).toBe(f.intentosMaximos + 1);
  });

  it('sustituta (D-253): se crea enlazada a una invalidada de la misma asignatura y el enlace se ve en ambos sentidos', async () => {
    const e = await escenario(0);
    const ev = await publicada(e);
    const noInvalidada = await publicada(e);
    expect(await codigo(evaluaciones.crear(e.tutor, e.asignaturaId, dtoEv({ sustituyeAId: noInvalidada.id })))).toBe('evaluacion-no-invalidada');
    await evaluaciones.invalidar(e.tutor, ev.id, MOTIVO_INV);
    const otraAsignatura = await publicada({ ...e, asignaturaId: e.otraAsignaturaId }); // otra asignatura del mismo curso
    await evaluaciones.invalidar(e.tutor, otraAsignatura.id, MOTIVO_INV);
    expect(await codigo(evaluaciones.crear(e.tutor, e.asignaturaId, dtoEv({ sustituyeAId: otraAsignatura.id })))).toBe('sustituta-invalida');
    expect(await codigo(evaluaciones.crear(e.tutor, e.asignaturaId, dtoEv({ sustituyeAId: 'no-existe' })))).toBe('sustituta-invalida');

    const sustituta = await evaluaciones.crear(e.tutor, e.asignaturaId, dtoEv({ sustituyeAId: ev.id }));
    expect(sustituta.sustituyeA).toMatchObject({ id: ev.id });
    expect(sustituta.invalidada).toBeNull();
    const original = await evaluaciones.detalle(tutorVe(e), ev.id);
    expect(original.sustituidaPor).toMatchObject({ id: sustituta.id, titulo: sustituta.titulo });
    expect(original.sustituyeA).toBeNull();
    expect(await codigo(evaluaciones.crear(e.tutor, e.asignaturaId, dtoEv({ sustituyeAId: ev.id })))).toBe('ya-tiene-sustituta');
    // La nueva es una evaluación normal (editable).
    expect(sustituta.permisos.gestion).toBe(true);
  });

  it('CHECK y disparadores de la invalidación con inserciones directas: todo o nada, irreversible, sustituta solo hacia una invalidada de la misma asignatura', async () => {
    const e = await escenario(0);
    const ev = await publicada(e);
    const otra = await publicada({ ...e, asignaturaId: e.otraAsignaturaId });
    // Todo o nada y motivo de 3 a 2000.
    await expect(rechazoDeBd(() => prisma.evaluacion.update({ where: { id: ev.id }, data: { invalidadaEn: new Date() } }))).resolves.toMatch(/evaluaciones_invalidacion_completa|violates check/);
    await expect(rechazoDeBd(() => prisma.evaluacion.update({ where: { id: ev.id }, data: { invalidadaEn: new Date(), invalidadaPorId: e.tutor.id, motivoInvalidacion: 'ab' } }))).resolves.toMatch(/evaluaciones_invalidacion_completa|violates check/);
    await expect(rechazoDeBd(() => prisma.evaluacion.update({ where: { id: ev.id }, data: { invalidadaEn: new Date(), invalidadaPorId: e.tutor.id, motivoInvalidacion: 'x'.repeat(2001) } }))).resolves.toMatch(/evaluaciones_invalidacion_completa|violates check/);
    // Sustituta hacia una evaluación NO invalidada.
    const nueva = (extra: object) =>
      prisma.evaluacion.create({
        data: { asignaturaId: e.asignaturaId, titulo: `Directa ${++contador}`, fechaPublicacion: new Date(), fechaApertura: new Date(), fechaCierre: new Date(Date.now() + DIA), cierreVigente: new Date(Date.now() + DIA), duracionMinutos: 30, intentosMaximos: 1, creadoPorId: e.tutor.id, ...extra },
        select: { id: true },
      });
    await expect(rechazoDeBd(() => nueva({ sustituyeAId: ev.id }))).resolves.toMatch(/sustituta/);
    await evaluaciones.invalidar(e.tutor, ev.id, MOTIVO_INV);
    await evaluaciones.invalidar(e.tutor, otra.id, MOTIVO_INV);
    // Hacia una invalidada de OTRA asignatura.
    await expect(rechazoDeBd(() => nueva({ sustituyeAId: otra.id }))).resolves.toMatch(/sustituta/);
    // Hacia una inexistente.
    await expect(rechazoDeBd(() => nueva({ sustituyeAId: 'no-existe' }))).resolves.toBeTruthy();
    // Válida; la segunda sobre la misma invalidada choca con el índice único.
    const buena = await nueva({ sustituyeAId: ev.id });
    await expect(rechazoDeBd(() => nueva({ sustituyeAId: ev.id }))).resolves.toMatch(/sustituye_a_id|Unique|unique/);
    // Cambiar el enlace hacia algo no válido también se rechaza; quitarlo no.
    const suelta = await nueva({});
    await expect(rechazoDeBd(() => prisma.evaluacion.update({ where: { id: suelta.id }, data: { sustituyeAId: otra.id } }))).resolves.toMatch(/sustituta/);
    // La invalidación no se revierte ni se modifica.
    await expect(rechazoDeBd(() => prisma.$executeRaw`UPDATE evaluaciones SET invalidada_en = NULL, invalidada_por_id = NULL, motivo_invalidacion = NULL WHERE id = ${ev.id}`)).resolves.toMatch(/no se revierte/);
    await expect(rechazoDeBd(() => prisma.evaluacion.update({ where: { id: ev.id }, data: { motivoInvalidacion: 'Otro motivo' } }))).resolves.toMatch(/no se revierte/);
    await expect(rechazoDeBd(() => prisma.evaluacion.update({ where: { id: ev.id }, data: { invalidadaEn: new Date() } }))).resolves.toMatch(/no se revierte/);
    expect((await evaluacionDe(ev.id)).motivoInvalidacion).toBe(MOTIVO_INV);
    // Una invalidada con sustituta no se borra (RESTRICT).
    await expect(rechazoDeBd(() => prisma.evaluacion.delete({ where: { id: ev.id } }))).resolves.toBeTruthy();
    expect(buena.id).toBeTruthy();
  });

  // ------------------------------------------------------------------------------- «Por revisar», No rendida y visibilidad con el cierre efectivo

  it('invalidada (I1–I3): sin permiso de revisar, con permiso de sustituir hasta que exista sustituta, y sin plazo abierto', async () => {
    const e = await escenario(2);
    const [a, b] = e.estudiantes;
    const ev = await publicada(e);
    const ra = await rendirCon(a!, ev.id, {});
    expect((await evaluaciones.detalleDeIntento(tutorVe(e), ra)).permisos.revisar).toBe(true);
    expect((await evaluaciones.detalle(tutorVe(e), ev.id)).permisos.sustituir).toBe(false); // no invalidada
    await cerrar(ev.id);
    await plazosEv.conceder(admin, undefined, ev.id, pedir({ matriculaIds: [b!.matriculaId] }));
    const abierto = async () => (await plazosEv.deEvaluacion(ev.id, { tipo: 'tutor', usuarioId: e.tutor.id })).sujetos.find((x) => x.matriculaId === b!.matriculaId)!.abierto;
    expect(await abierto()).toBe(true);

    await evaluaciones.invalidar(e.tutor, ev.id, MOTIVO_INV);
    expect((await evaluaciones.detalleDeIntento(tutorVe(e), ra)).permisos.revisar).toBe(false);
    expect(await abierto()).toBe(false);
    expect((await calificaciones.deEvaluacion(tutorVe(e), ev.id)).estudiantes.find((x) => x.matriculaId === b!.matriculaId)).toMatchObject({ plazoAbierto: false });
    expect((await evaluaciones.detalle(tutorVe(e), ev.id)).permisos.sustituir).toBe(true);

    await poner(e, 'suspendida');
    expect((await evaluaciones.detalle(tutorVe(e), ev.id)).permisos.sustituir).toBe(false);
    await poner(e, 'en_curso');
    await evaluaciones.crear(e.tutor, e.asignaturaId, dtoEv({ sustituyeAId: ev.id }));
    expect((await evaluaciones.detalle(tutorVe(e), ev.id)).permisos.sustituir).toBe(false); // ya tiene sustituta
  });

  it('«Por revisar» excluye invalidadas y usa el cierre efectivo de cada estudiante; «No rendida» no se registra a quien aún puede rendir (I1)', async () => {
    const e = await escenario(3);
    const [a, b, c] = e.estudiantes;
    const ev = await publicada(e);
    const rc = await rendirCon(c!, ev.id, {});
    await cerrar(ev.id);
    const filas = async (evaluacionId: string) => (await calificaciones.porRevisar(e.tutor.id)).filter((x) => x.evaluacionId === evaluacionId);
    expect((await filas(ev.id)).map((x) => [x.matriculaId, x.motivo]).sort()).toEqual(
      [[a!.matriculaId, 'sin-rendir'], [b!.matriculaId, 'sin-rendir'], [c!.matriculaId, 'sin-calificar']].sort(),
    );
    // B tiene una extensión vigente: aún puede rendir, no es «sin rendir» ni se le registra «No rendida».
    await plazosEv.conceder(admin, undefined, ev.id, pedir({ matriculaIds: [b!.matriculaId] }));
    expect((await filas(ev.id)).map((x) => x.matriculaId).sort()).toEqual([a!.matriculaId, c!.matriculaId].sort());
    expect(await codigo(calificaciones.registrarNoRendida(e.tutor, ev.id, { matriculaId: b!.matriculaId }))).toBe('plazo-abierto');
    expect(await calificaciones.registrarNoRendida(e.tutor, ev.id, { todos: true })).toEqual({ registradas: 1, omitidas: 2 }); // solo A
    expect(await prisma.calificacionEvaluacion.count({ where: { evaluacionId: ev.id, matriculaId: b!.matriculaId } })).toBe(0);
    expect((await calificaciones.deEvaluacion(tutorVe(e), ev.id)).estudiantes.find((x) => x.matriculaId === b!.matriculaId)).toMatchObject({ plazoAbierto: true, cierreEfectivo: { iso: expect.any(String) } });
    expect((await calificaciones.deEvaluacion(tutorVe(e), ev.id)).estudiantes.find((x) => x.matriculaId === a!.matriculaId)).toMatchObject({ plazoAbierto: false });

    // Una invalidada desaparece de «Por revisar».
    expect((await filas(ev.id)).length).toBeGreaterThan(0);
    await evaluaciones.invalidar(e.tutor, ev.id, MOTIVO_INV);
    expect(await filas(ev.id)).toEqual([]);
    expect(rc).toBeTruthy();
  });

  it('D-260: «al cierre» se revela con el mayor cierre efectivo de todos; con B extendido, A no ve las correctas tras el cierre general', async () => {
    const e = await escenario(2);
    const [a, b] = e.estudiantes;
    const ev = await publicada(e, { verRespuestas: 'al_cierre', verAciertos: 'al_cierre', verCorrectas: 'al_cierre' });
    const ra = await rendirCon(a!, ev.id, { [(await prisma.preguntaEvaluacion.findFirstOrThrow({ where: { evaluacionId: ev.id }, select: { preguntaId: true } })).preguntaId]: 'bien' });
    const revision = async (ahora?: Date) => (await rendicion.intento(a!.estudianteId, ra, ahora)).intento.revision;
    expect(await revision()).toEqual({ respuestas: false, aciertos: false, correctas: false }); // aún abierta
    await cerrar(ev.id);
    expect(await revision()).toEqual({ respuestas: true, aciertos: true, correctas: true }); // sin extensiones, cierra para todos
    await plazosEv.conceder(admin, undefined, ev.id, pedir({ matriculaIds: [b!.matriculaId] })); // B hasta +2 días
    expect(await revision()).toEqual({ respuestas: false, aciertos: false, correctas: false });
    // Vencida la extensión de B, A ve todo.
    expect(await revision(new Date(Date.now() + 3 * DIA))).toEqual({ respuestas: true, aciertos: true, correctas: true });
    // La estadística de la evaluación sigue provisional mientras B pueda rendir.
    expect((await estadisticas.deEvaluacion(tutorVe(e), ev.id)).resumen.provisional).toBe(true);
  });

  // ------------------------------------------------------------------------------- restricciones de la base

  it('CHECK y disparadores con inserciones directas: objeto único, minutos según el tipo, destinatarios del mismo objeto y límite solo al alza', async () => {
    const e = await escenario(1);
    const otro = await escenario(1);
    const [a] = e.estudiantes;
    const ev = await publicada(e);
    const evOtro = await publicada(otro);
    const base_ = { alcance: 'seleccionados' as const, motivo: MOTIVO, solicitadoPorId: e.tutor.id };
    const crear = (data: object) => prisma.solicitudPlazo.create({ data: { evaluacionId: ev.id, tipo: 'extension', nuevaFecha: new Date(Date.now() + DIA), ...base_, ...data } as never, select: { id: true } });

    // Exactamente un objeto.
    await expect(rechazoDeBd(() => crear({ evaluacionId: null }))).resolves.toMatch(/solicitudes_plazo_objeto|violates check/);
    // Minutos según el tipo, de 1 a 480, solo en evaluaciones y para seleccionados.
    await expect(rechazoDeBd(() => crear({ tipo: 'tiempo', nuevaFecha: null }))).resolves.toMatch(/solicitudes_plazo_minutos_segun_tipo|violates check/);
    await expect(rechazoDeBd(() => crear({ tipo: 'tiempo', minutosAdicionales: 10 }))).resolves.toMatch(/solicitudes_plazo_fecha_segun_tipo|violates check/);
    await expect(rechazoDeBd(() => crear({ minutosAdicionales: 10 }))).resolves.toMatch(/solicitudes_plazo_minutos_segun_tipo|violates check/);
    await expect(rechazoDeBd(() => crear({ nuevaFecha: null }))).resolves.toMatch(/solicitudes_plazo_fecha_segun_tipo|violates check/);
    for (const m of [0, 481]) await expect(rechazoDeBd(() => crear({ tipo: 'tiempo', nuevaFecha: null, minutosAdicionales: m }))).resolves.toMatch(/solicitudes_plazo_minutos|violates check/);
    await expect(rechazoDeBd(() => crear({ tipo: 'tiempo', nuevaFecha: null, minutosAdicionales: 10, alcance: 'todos' }))).resolves.toMatch(/solicitudes_plazo_tiempo_en_evaluacion|violates check/);
    await expect(rechazoDeBd(() => crear({ tipo: 'extension', alcance: 'todos' }))).resolves.toMatch(/solicitudes_plazo_extension_seleccionados|violates check/);
    const valida = await crear({ tipo: 'tiempo', nuevaFecha: null, minutosAdicionales: 90 });
    const dest = (data: object) => prisma.destinatarioPlazo.create({ data: { solicitudId: valida.id, evaluacionId: ev.id, matriculaId: a!.matriculaId, ...data } as never });

    // Destinatarios: mismo objeto que la solicitud, matrícula del curso, solo «seleccionados» y sin cambios.
    await expect(rechazoDeBd(() => dest({ evaluacionId: evOtro.id }))).resolves.toMatch(/misma actividad o evaluación|violates/);
    await expect(rechazoDeBd(() => dest({ matriculaId: otro.estudiantes[0]!.matriculaId }))).resolves.toMatch(/no es del curso|violates/);
    await expect(rechazoDeBd(() => dest({ evaluacionId: null }))).resolves.toMatch(/destinatarios_plazo_objeto|destinatarios_plazo_sujeto|violates check/);
    await expect(rechazoDeBd(() => dest({ matriculaId: null }))).resolves.toMatch(/destinatarios_plazo_sujeto|violates check/);
    await expect(rechazoDeBd(() => dest({ grupoId: 'x', conjuntoId: 'y' }))).resolves.toMatch(/violates|destinatarios_plazo/);
    const todos = await crear({ tipo: 'reapertura', alcance: 'todos' });
    await expect(rechazoDeBd(() => dest({ solicitudId: todos.id }))).resolves.toMatch(/seleccionados/);
    const d = await dest({});
    await expect(rechazoDeBd(() => prisma.destinatarioPlazo.update({ where: { id: d.id }, data: { matriculaId: null } }))).resolves.toBeTruthy();
    await expect(rechazoDeBd(() => prisma.destinatarioPlazo.delete({ where: { id: d.id } }))).resolves.toBeTruthy();
    // Lo pedido no cambia (ahora, tampoco la evaluación ni los minutos); la resolución sí.
    await expect(rechazoDeBd(() => prisma.solicitudPlazo.update({ where: { id: valida.id }, data: { minutosAdicionales: 120 } }))).resolves.toMatch(/no se modifica/);
    await expect(rechazoDeBd(() => prisma.solicitudPlazo.update({ where: { id: valida.id }, data: { evaluacionId: evOtro.id } }))).resolves.toMatch(/no se modifica/);
    await prisma.solicitudPlazo.update({ where: { id: valida.id }, data: { estado: 'rechazada', resueltoPorId: admin.id, resueltoEn: new Date(), motivoResolucion: 'No procede' } });
    await expect(rechazoDeBd(() => prisma.solicitudPlazo.update({ where: { id: valida.id }, data: { motivoResolucion: 'Otro' } }))).resolves.toMatch(/no se modifica/);

    // Límite del intento: solo sube y solo en curso (D-247).
    const i = await iniciar(a!, ev.id);
    const fila = await intentoDe(i.intentoId);
    await expect(rechazoDeBd(() => prisma.intentoEvaluacion.update({ where: { id: i.intentoId }, data: { limiteEn: new Date(fila.limiteEn.getTime() - MIN) } }))).resolves.toMatch(/ampliarse/);
    await expect(rechazoDeBd(() => prisma.intentoEvaluacion.update({ where: { id: i.intentoId }, data: { iniciadoEn: new Date(fila.iniciadoEn.getTime() + MIN) } }))).resolves.toMatch(/no cambia/);
    await prisma.intentoEvaluacion.update({ where: { id: i.intentoId }, data: { limiteEn: new Date(fila.limiteEn.getTime() + MIN) } });
    expect((await intentoDe(i.intentoId)).limiteEn.getTime()).toBe(fila.limiteEn.getTime() + MIN);
    await rendicion.enviar(a!.actor, i.intentoId, new Date());
    await expect(rechazoDeBd(() => prisma.intentoEvaluacion.update({ where: { id: i.intentoId }, data: { limiteEn: new Date(fila.limiteEn.getTime() + 2 * MIN) } }))).resolves.toMatch(/finalizado/);
  });
});

/** El cierre original tal como lo ve quien consulta. */
function fechaOriginal(fecha: Date) {
  return fechaHoraVista(fecha);
}

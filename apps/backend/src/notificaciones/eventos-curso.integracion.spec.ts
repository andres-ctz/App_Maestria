import { randomBytes } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import { jest } from '@jest/globals';
import dotenv from 'dotenv';
import { ActividadesService } from '../actividades/actividades.service.js';
import { CalificacionesService } from '../actividades/calificaciones.service.js';
import type { ActividadDto } from '../actividades/dto.js';
import { EntregasService } from '../actividades/entregas.service.js';
import type { ArchivosService } from '../archivos/archivos.service.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { CierresCalificacionService } from '../calificaciones/cierres.service.js';
import { localEnZona } from '../comun/zona-horaria.js';
import { ConvocatoriasService } from '../convocatorias/convocatorias.service.js';
import { TutoresService } from '../cursos/tutores.service.js';
import { BancoService } from '../evaluaciones/banco.service.js';
import { CalificacionesEvaluacionService } from '../evaluaciones/calificaciones.service.js';
import type { EvaluacionDto, PreguntaDto } from '../evaluaciones/dto.js';
import { EvaluacionesService } from '../evaluaciones/evaluaciones.service.js';
import { RendicionService } from '../evaluaciones/rendicion.service.js';
import { GruposService } from '../grupos/grupos.service.js';
import { MatriculasService } from '../matriculas/matriculas.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificacionesService } from './notificaciones.service.js';

/**
 * Notificaciones, fase E2 (módulo 14; D-295, D-297, D-299): actividades, evaluaciones, entregas por revisar y calificaciones, contra la
 * base local. Solo con PRUEBAS_BD=true:
 *   PRUEBAS_BD=true pnpm test -- eventos-curso.integracion
 * Crea sus datos ficticios y los borra al terminar. Los usuarios que actúan son fijos (upsert por correo) y se dejan inactivos; la
 * auditoría es inalterable y se conserva. El antivirus se sustituye por un archivo ya «preparado»: aquí no se prueba el análisis.
 */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

describeBd('Notificaciones, fase E2: actividades, evaluaciones y calificaciones (base local)', () => {
  let prisma: PrismaService;
  let auditoria: AuditoriaService;
  let notificaciones: NotificacionesService;
  let tutores: TutoresService;
  let convocatorias: ConvocatoriasService;
  let grupos: GruposService;
  let actividades: ActividadesService;
  let entregas: EntregasService;
  let calificacionesAct: CalificacionesService;
  let banco: BancoService;
  let evaluaciones: EvaluacionesService;
  let rendicion: RendicionService;
  let calificacionesEv: CalificacionesEvaluacionService;
  let cierres: CierresCalificacionService;
  let admin: { id: string; direccionIp: string };
  const base: { facultadId?: string; programaId?: string; periodoId?: string } = {};
  const sufijo = randomBytes(4).toString('hex');
  const fijos: string[] = [];
  let contador = 0;
  /** Los estudiantes son usuarios fijos numerados (0…89): cada escenario toma los siguientes. */
  let proximoEstudiante = 0;

  const FECHAS = {
    aperturaPostulaciones: new Date('2026-09-14T00:00:00Z'),
    cierrePostulaciones: new Date('2026-10-16T00:00:00Z'),
    fechaInicio: new Date('2026-11-02T00:00:00Z'),
    fechaFin: new Date('2027-01-29T00:00:00Z'),
  };
  const HORA = 3_600_000;
  const DIA = 24 * HORA;
  const en = (ms: number) => localEnZona(new Date(Date.now() + ms));
  // Textos y notas que jamás deben aparecer en un aviso (D-297).
  const SECRETO = `secreto-${sufijo}`;
  const NOTA_SECRETA = 87.35;

  async function paso(accion: () => Promise<unknown>): Promise<void> {
    try {
      await accion();
    } catch (error) {
      console.warn('Limpieza de eventos-curso.integracion:', error instanceof Error ? error.message : error);
    }
  }

  const usuarioFijo = async (rol: 'tutor' | 'postulante', clave: string, numero: number) => {
    const correo = `${clave}.pruebas-e2@correo.example`;
    const u = await prisma.usuario.upsert({
      where: { correo },
      create: {
        tipoIdentificacion: 'cedula',
        numeroIdentificacion: `99000086${String(numero).padStart(2, '0')}`,
        nombres: clave,
        apellidos: 'Pruebas de notificaciones E2',
        correo,
        telefono: '+593990000095',
        roles: { create: [{ rol }] },
      },
      update: { estado: 'activo' },
      select: { id: true },
    });
    fijos.push(u.id);
    return u.id;
  };

  const nuevoEstudiante = async (convocatoriaId: string, indice: number) => {
    const estudianteId = await usuarioFijo('postulante', `estudiante${indice + 1}`, indice + 1);
    const p = await prisma.postulacion.create({ data: { convocatoriaId, postulanteId: estudianteId, estado: 'admitida', datosEnviados: {}, enviadaEn: new Date(), validadaEn: new Date() }, select: { id: true } });
    creados.postulaciones.push(p.id);
    const cupo = await prisma.asignacionCupo.create({ data: { convocatoriaId, postulacionId: p.id, asignadoPorId: admin.id }, select: { id: true } });
    const archivo = await prisma.archivo.create({
      data: { claveAlmacenamiento: `e2-${sufijo}-${randomBytes(6).toString('hex')}`, nombreOriginal: 'c.pdf', tamano: 1, formato: 'pdf', tipoMime: 'application/pdf', checksum: 'a'.repeat(64), subidoPorId: admin.id },
      select: { id: true },
    });
    const m = await prisma.matricula.create({
      data: { codigo: randomBytes(8).toString('hex').toUpperCase(), postulacionId: p.id, convocatoriaId, estudianteId, asignacionCupoId: cupo.id, responsableId: admin.id, comprobanteId: archivo.id },
      select: { id: true },
    });
    await prisma.historialMatricula.create({ data: { matriculaId: m.id, estadoAnterior: null, estadoNuevo: 'vigente', actorId: admin.id } });
    return { estudianteId, matriculaId: m.id, actor: { id: estudianteId, direccionIp: '::1' } };
  };
  type Estudiante = Awaited<ReturnType<typeof nuevoEstudiante>>;

  /** Curso En curso con dos asignaturas, un tutor del curso completo, uno solo de la segunda asignatura y `n` estudiantes Vigentes. */
  const escenario = async (n: number, tutorSufijo = 'a') => {
    contador += 1;
    const vista = await convocatorias.crear(admin, { nombre: `Notificaciones E2 ${sufijo} ${contador}`, descripcion: 'Descripción de integración', programaId: base.programaId!, periodoId: base.periodoId!, cupos: 50 });
    await prisma.convocatoria.update({ where: { id: vista.id }, data: { estado: 'en_curso', ...FECHAS } });
    const curso = await prisma.curso.findUniqueOrThrow({ where: { convocatoriaId: vista.id } });
    const asignatura = await prisma.asignatura.create({ data: { cursoId: curso.id, nombre: 'Redacción' }, select: { id: true } });
    const otraAsignatura = await prisma.asignatura.create({ data: { cursoId: curso.id, nombre: 'Metodología' }, select: { id: true } });
    const tutorId = await usuarioFijo('tutor', `tutor-${tutorSufijo}`, 90 + (tutorSufijo === 'a' ? 0 : 4));
    await tutores.asignar(admin, curso.id, { tutorId });
    const tutorDeOtraId = await usuarioFijo('tutor', `tutor-otra-asignatura-${tutorSufijo}`, 91 + (tutorSufijo === 'a' ? 0 : 4));
    await prisma.asignacionTutor.create({ data: { tutorId: tutorDeOtraId, cursoId: curso.id, asignaturaId: otraAsignatura.id, asignadoPorId: admin.id } });
    const estudiantes: Estudiante[] = [];
    for (let i = 0; i < n; i += 1) estudiantes.push(await nuevoEstudiante(vista.id, proximoEstudiante++));
    return {
      convocatoriaId: vista.id,
      cursoId: curso.id,
      asignaturaId: asignatura.id,
      otraAsignaturaId: otraAsignatura.id,
      tutor: { id: tutorId, direccionIp: '::1' },
      tutorDeOtra: { id: tutorDeOtraId, direccionIp: '::1' },
      estudiantes,
    };
  };
  type Escenario = Awaited<ReturnType<typeof escenario>>;

  const retirar = (m: Estudiante) => prisma.matricula.update({ where: { id: m.matriculaId }, data: { estado: 'retirada', retiradaEn: new Date(), motivoRetiro: 'Retiro de prueba', retiradaPorId: admin.id } });

  const dtoAct = (extra: Partial<ActividadDto> = {}): ActividadDto => ({
    titulo: `Ensayo ${++contador}`,
    descripcion: `Descripción ${SECRETO}`,
    instrucciones: 'Instrucciones',
    fechaPublicacion: en(-HORA),
    fechaVencimiento: en(DIA),
    intentosMaximos: 3,
    modalidad: 'individual',
    ...extra,
  });
  const actividadBorrador = (e: Escenario, extra: Partial<ActividadDto> = {}) => actividades.crear(e.tutor, e.asignaturaId, dtoAct(extra));
  const actividadPublicada = async (e: Escenario, extra: Partial<ActividadDto> = {}) => {
    const a = await actividadBorrador(e, extra);
    return actividades.publicar(e.tutor, a.id);
  };
  const enviar = (est: Estudiante, actividadId: string, vistos = 0, comentario = `Comentario ${SECRETO}`) =>
    entregas.enviarIntento(est.actor, actividadId, [{ originalname: 'tarea.pdf', mimetype: 'application/pdf', size: 10, buffer: Buffer.from('%PDF-1.4') }], { intentosVistos: vistos, comentario }, new Date());

  const unica = (): PreguntaDto => ({
    tipo: 'seleccion_unica',
    enunciado: `¿Cuál es la capital de Ecuador? (${++contador})`,
    opciones: [{ texto: 'Quito', correcta: true }, { texto: 'Guayaquil', correcta: false }, { texto: 'Cuenca', correcta: false }],
  });
  const corta = (): PreguntaDto => ({ tipo: 'respuesta_corta', enunciado: `Nombra la capital de Ecuador (${++contador})`, respuestaModelo: SECRETO });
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
  /** Evaluación con una pregunta cerrada y una abierta (10 puntos cada una), sin publicar. */
  const evaluacionBorrador = async (e: Escenario) => {
    const cerrada = (await banco.crear(e.tutor, e.asignaturaId, unica())).id;
    const abierta = (await banco.crear(e.tutor, e.asignaturaId, corta())).id;
    const ev = await evaluaciones.crear(e.tutor, e.asignaturaId, dtoEv());
    await evaluaciones.definirPreguntas(e.tutor, ev.id, {
      elementos: [
        { tipo: 'pregunta', preguntaId: cerrada, puntos: 10, obligatoria: false },
        { tipo: 'pregunta', preguntaId: abierta, puntos: 10, obligatoria: false },
      ],
    });
    return { id: ev.id, cerrada, abierta };
  };
  const evaluacionPublicada = async (e: Escenario) => {
    const ev = await evaluacionBorrador(e);
    await evaluaciones.publicar(e.tutor, ev.id);
    return ev;
  };

  /** Rinde: la cerrada bien y, si se indica, la abierta con texto. Devuelve el intento. */
  const rendir = async (est: Estudiante, ev: { id: string; cerrada: string; abierta: string }, conAbierta: boolean) => {
    const r = await rendicion.iniciar(est.actor, ev.id, new Date());
    const intentoId = r.intento.id;
    const pregunta = (preguntaId: string) => prisma.preguntaIntento.findFirstOrThrow({ where: { intentoId, versionPregunta: { preguntaId } }, select: { id: true, versionPregunta: { select: { opciones: { where: { correcta: true }, select: { id: true } } } } } });
    const c = await pregunta(ev.cerrada);
    await rendicion.responder(est.actor, intentoId, c.id, { opcionIds: c.versionPregunta.opciones.map((o) => o.id) }, new Date());
    if (conAbierta) {
      const a = await pregunta(ev.abierta);
      await rendicion.responder(est.actor, intentoId, a.id, { texto: `Quito ${SECRETO}` }, new Date());
    }
    await rendicion.enviar(est.actor, intentoId, new Date());
    return intentoId;
  };
  const cerrarEvaluacion = (evaluacionId: string) => prisma.$executeRaw`UPDATE evaluaciones SET fecha_cierre = now() - interval '1 minute', cierre_vigente = now() - interval '1 minute' WHERE id = ${evaluacionId}`;

  const eventoDe = (clave: string) => prisma.eventoNotificacion.findUnique({ where: { claveEvento: clave } });
  const eventosConPrefijo = (prefijo: string) => prisma.eventoNotificacion.findMany({ where: { claveEvento: { startsWith: prefijo } } });
  const deUsuario = (usuarioId: string, eventoId: string) => prisma.notificacion.findMany({ where: { usuarioId, eventoId } });
  const totalDe = (eventoId: string) => prisma.notificacion.count({ where: { eventoId } });
  const todasLasNotificaciones = (eventoIds: string[]) => prisma.notificacion.findMany({ where: { eventoId: { in: eventoIds } } });

  /** D-297: ni datos del evento ni textos de los avisos llevan notas, motivos, comentarios ni respuestas. */
  const sinDatosSensibles = async (eventoIds: string[]) => {
    const eventos = await prisma.eventoNotificacion.findMany({ where: { id: { in: eventoIds } } });
    const avisos = await todasLasNotificaciones(eventoIds);
    const todo = JSON.stringify([eventos.map((x) => x.datos), avisos.map((a) => [a.titulo, a.cuerpo, a.enlace])]);
    expect(todo).not.toContain(SECRETO);
    expect(todo).not.toContain(String(NOTA_SECRETA));
    expect(todo).not.toMatch(/\b\d{2,3}[.,]\d{2}\b/);
  };

  /** Hace que la siguiente emisión escriba el evento y luego falle: la transacción debe deshacerlo. */
  const fallarTrasEmitir = () => {
    const original = notificaciones.emitir.bind(notificaciones);
    return jest.spyOn(notificaciones, 'emitir').mockImplementationOnce(async (evento, cliente) => {
      await original(evento, cliente);
      throw new Error('falla a propósito');
    });
  };

  /**
   * Procesa todo lo pendiente. Otras suites emiten eventos (ahora que las actividades, evaluaciones y calificaciones los emiten) y no los
   * limpian: se repite hasta vaciar la bandeja, porque cada pasada toma como mucho un lote y los nuestros son los más recientes.
   */
  const procesar = async () => {
    for (let i = 0; i < 50; i += 1) if ((await notificaciones.procesarPendientes()).eventos === 0) return;
  };

  /** Procesa todo lo pendiente, vuelve a marcar el evento como pendiente y reprocesa: no puede haber duplicados. */
  const procesarDosVeces = async (eventoId: string) => {
    await procesar();
    const antes = await totalDe(eventoId);
    await prisma.eventoNotificacion.update({ where: { id: eventoId }, data: { procesadoEn: null } });
    await procesar();
    expect(await totalDe(eventoId)).toBe(antes);
    return antes;
  };

  const creados = { postulaciones: [] as string[] };

  beforeAll(async () => {
    dotenv.config({ path: '../../.env' });
    dotenv.config({ path: '.env', override: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    const config = { get: (k: string) => (k === 'TIME_ZONE' ? 'America/Guayaquil' : undefined) } as unknown as ConfigService;
    const raiz = await prisma.usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } });
    admin = { id: raiz.id, direccionIp: '::1' };
    auditoria = new AuditoriaService(prisma);
    notificaciones = new NotificacionesService(prisma);
    // Sin antivirus: el archivo llega ya «preparado» con una clave única.
    const archivos = {
      preparar: async () => ({ claveAlmacenamiento: `e2-${sufijo}-${randomBytes(8).toString('hex')}`, nombreOriginal: 'tarea.pdf', tamano: 10, formato: 'pdf', tipoMime: 'application/pdf', checksum: randomBytes(32).toString('hex') }),
      descartar: async () => undefined,
    } as unknown as ArchivosService;
    tutores = new TutoresService(prisma, auditoria);
    grupos = new GruposService(prisma, auditoria);
    const matriculas = new MatriculasService(prisma, auditoria, archivos, notificaciones, config);
    convocatorias = new ConvocatoriasService(prisma, auditoria, config, matriculas);
    actividades = new ActividadesService(prisma, auditoria, archivos, notificaciones);
    calificacionesAct = new CalificacionesService(prisma, auditoria, archivos, notificaciones);
    entregas = new EntregasService(prisma, auditoria, archivos, calificacionesAct, notificaciones);
    banco = new BancoService(prisma, auditoria);
    evaluaciones = new EvaluacionesService(prisma, auditoria, notificaciones);
    rendicion = new RendicionService(prisma, auditoria, archivos);
    calificacionesEv = new CalificacionesEvaluacionService(prisma, auditoria, archivos, evaluaciones, notificaciones);
    cierres = new CierresCalificacionService(prisma, auditoria, {} as never, notificaciones);

    const facultad = await prisma.facultad.create({ data: { codigo: `ZG${sufijo}`, nombre: 'Facultad de integración (notificaciones E2)' }, select: { id: true } });
    base.facultadId = facultad.id;
    const programa = await prisma.programa.create({ data: { codigo: `ZG${sufijo}`, nombre: 'Programa de integración (notificaciones E2)', facultadId: facultad.id, modalidad: 'virtual' }, select: { id: true } });
    base.programaId = programa.id;
    const periodo = await prisma.periodoAcademico.create({
      data: { codigo: `ZG${sufijo}`, nombre: 'Período de integración (notificaciones E2)', fechaInicio: new Date('2026-09-01T00:00:00Z'), fechaFin: new Date('2027-08-01T00:00:00Z') },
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
      const conjuntosIds = (await prisma.conjuntoGrupos.findMany({ where: { asignaturaId: { in: asignaturasIds } }, select: { id: true } })).map((c) => c.id);
      const actividadesIds = (await prisma.actividad.findMany({ where: { asignaturaId: { in: asignaturasIds } }, select: { id: true } })).map((a) => a.id);
      const intentosEntregaIds = (await prisma.intentoEntrega.findMany({ where: { entrega: { actividadId: { in: actividadesIds } } }, select: { id: true } })).map((x) => x.id);
      const archivosDeIntento = (await prisma.archivoIntento.findMany({ where: { intentoId: { in: intentosEntregaIds } }, select: { archivoId: true } })).map((x) => x.archivoId);
      const calificacionesActIds = (await prisma.calificacion.findMany({ where: { entrega: { actividadId: { in: actividadesIds } } }, select: { id: true } })).map((x) => x.id);
      const evaluacionesIds = (await prisma.evaluacion.findMany({ where: { asignaturaId: { in: asignaturasIds } }, select: { id: true } })).map((a) => a.id);
      const intentosIds = (await prisma.intentoEvaluacion.findMany({ where: { evaluacionId: { in: evaluacionesIds } }, select: { id: true } })).map((x) => x.id);
      const preguntasIntentoIds = (await prisma.preguntaIntento.findMany({ where: { intentoId: { in: intentosIds } }, select: { id: true } })).map((x) => x.id);
      const preguntasIds = (await prisma.pregunta.findMany({ where: { asignaturaId: { in: asignaturasIds } }, select: { id: true } })).map((x) => x.id);
      const versionesIds = (await prisma.versionPregunta.findMany({ where: { preguntaId: { in: preguntasIds } }, select: { id: true } })).map((x) => x.id);
      const calificacionesEvIds = (await prisma.calificacionEvaluacion.findMany({ where: { evaluacionId: { in: evaluacionesIds } }, select: { id: true } })).map((x) => x.id);
      const puntuacionesIds = (await prisma.puntuacionPregunta.findMany({ where: { preguntaIntentoId: { in: preguntasIntentoIds } }, select: { id: true } })).map((x) => x.id);
      const cierresIds = (await prisma.cierreCalificacion.findMany({ where: { asignaturaId: { in: asignaturasIds } }, select: { id: true } })).map((x) => x.id);
      const mats = await prisma.matricula.findMany({ where: { convocatoriaId: { in: convocatoriasIds } }, select: { id: true, comprobanteId: true } });

      // Avisos, envíos y eventos de lo creado aquí (todos llevan alguno de estos identificadores en sus datos).
      const ids = [...actividadesIds, ...evaluacionesIds, ...calificacionesActIds, ...calificacionesEvIds, ...cierresIds];
      const eventosIds = (await prisma.$queryRaw<{ id: string }[]>`SELECT id FROM eventos_notificacion WHERE datos->>'actividadId' = ANY(${ids}::text[]) OR datos->>'evaluacionId' = ANY(${ids}::text[]) OR datos->>'calificacionId' = ANY(${ids}::text[]) OR datos->>'calificacionEvaluacionId' = ANY(${ids}::text[]) OR datos->>'cierreId' = ANY(${ids}::text[]) OR datos->>'matriculaId' = ANY(${mats.map((m) => m.id)}::text[])`)
        .map((x) => x.id);
      await paso(() => prisma.envioNotificacion.deleteMany({ where: { notificacion: { eventoId: { in: eventosIds } } } }));
      await paso(() => prisma.notificacion.deleteMany({ where: { eventoId: { in: eventosIds } } }));
      await paso(() => prisma.eventoNotificacion.deleteMany({ where: { id: { in: eventosIds } } }));

      await paso(() =>
        prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT set_config('app.limpieza_pruebas', 'si', true)`;
          await tx.resultadoCierre.deleteMany({ where: { cierreId: { in: cierresIds } } });
          await tx.cierreCalificacion.deleteMany({ where: { id: { in: cierresIds } } });
          // Actividades.
          await tx.versionCalificacion.deleteMany({ where: { calificacionId: { in: calificacionesActIds } } });
          await tx.integranteCalificacion.deleteMany({ where: { calificacionId: { in: calificacionesActIds } } });
          await tx.calificacion.deleteMany({ where: { id: { in: calificacionesActIds } } });
          await tx.integranteIntento.deleteMany({ where: { intentoId: { in: intentosEntregaIds } } });
          await tx.archivoIntento.deleteMany({ where: { intentoId: { in: intentosEntregaIds } } });
          await tx.intentoEntrega.deleteMany({ where: { id: { in: intentosEntregaIds } } });
          await tx.entrega.deleteMany({ where: { actividadId: { in: actividadesIds } } });
          await tx.cambioDisponibilidadActividad.deleteMany({ where: { actividadId: { in: actividadesIds } } });
          await tx.versionActividad.deleteMany({ where: { actividadId: { in: actividadesIds } } });
          await tx.actividad.deleteMany({ where: { id: { in: actividadesIds } } });
          await tx.pertenenciaGrupo.deleteMany({ where: { conjuntoId: { in: conjuntosIds } } });
          await tx.grupo.deleteMany({ where: { conjuntoId: { in: conjuntosIds } } });
          await tx.conjuntoGrupos.deleteMany({ where: { id: { in: conjuntosIds } } });
          // Evaluaciones.
          await tx.versionCalificacionEvaluacion.deleteMany({ where: { calificacionId: { in: calificacionesEvIds } } });
          await tx.calificacionEvaluacion.deleteMany({ where: { id: { in: calificacionesEvIds } } });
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
      await paso(() => prisma.archivo.deleteMany({ where: { OR: [{ id: { in: archivosDeIntento } }, { subidoPorId: { in: fijos } }] } }));
      await paso(() => prisma.asignacionTutor.deleteMany({ where: { cursoId: { in: cursosIds } } }));
      await paso(() => prisma.historialMatricula.deleteMany({ where: { matriculaId: { in: mats.map((m) => m.id) } } }));
      await paso(() => prisma.matricula.deleteMany({ where: { id: { in: mats.map((m) => m.id) } } }));
      await paso(() => prisma.archivo.deleteMany({ where: { id: { in: mats.map((m) => m.comprobanteId) } } }));
      await paso(() => prisma.asignacionCupo.deleteMany({ where: { convocatoriaId: { in: convocatoriasIds } } }));
      await paso(() => prisma.decisionAdmision.deleteMany({ where: { postulacionId: { in: creados.postulaciones } } }));
      await paso(() => prisma.postulacion.updateMany({ where: { id: { in: creados.postulaciones } }, data: { estado: 'borrador' } }));
      await paso(() => prisma.postulacion.deleteMany({ where: { id: { in: creados.postulaciones } } }));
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

  afterEach(() => jest.restoreAllMocks());

  // ------------------------------------------------------------------------------- actividades y evaluaciones nuevas

  it('actividad individual publicada: una transacción fallida no deja evento; avisa a los estudiantes con matrícula visible y a nadie más', async () => {
    const e = await escenario(3);
    const otro = await escenario(1, 'b'); // otro curso: no recibe nada
    const [a, b, retirado] = e.estudiantes;
    await retirar(retirado!);
    const borrador = await actividadBorrador(e);

    fallarTrasEmitir();
    await expect(actividades.publicar(e.tutor, borrador.id)).rejects.toThrow('falla a propósito');
    expect(await eventosConPrefijo(`actividad.publicada:${borrador.id}`)).toHaveLength(0);
    expect((await prisma.actividad.findUniqueOrThrow({ where: { id: borrador.id } })).estado).toBe('borrador');

    await actividades.publicar(e.tutor, borrador.id);
    const [evento] = await eventosConPrefijo(`actividad.publicada:${borrador.id}`);
    expect(evento).toMatchObject({ tipo: 'actividad_publicada', recurso: 'actividad', recursoId: borrador.id, procesadoEn: null, datos: { actividadId: borrador.id } });

    expect(await procesarDosVeces(evento!.id)).toBe(2);
    for (const est of [a!, b!]) {
      const [n] = await deUsuario(est.estudianteId, evento!.id);
      expect(n).toMatchObject({ tipo: 'actividad_publicada', enlace: `/estudiante/actividades/${borrador.id}`, leidaEn: null });
    }
    expect(await deUsuario(retirado!.estudianteId, evento!.id)).toHaveLength(0);
    expect(await deUsuario(otro.estudiantes[0]!.estudianteId, evento!.id)).toHaveLength(0);
    expect(await deUsuario(e.tutor.id, evento!.id)).toHaveLength(0);
    expect(await deUsuario(admin.id, evento!.id)).toHaveLength(0);
    await sinDatosSensibles([evento!.id]);
  });

  it('actividad grupal: solo quienes están en un grupo del conjunto; una publicación retirada y vuelta a publicar es otro hecho (otra clave)', async () => {
    const e = await escenario(4);
    const [a, b, sinGrupo, retirado] = e.estudiantes;
    const { conjunto } = await grupos.crearConjunto(e.tutor, e.asignaturaId, { nombre: `Conjunto ${++contador}`, modo: 'manual', cantidadGrupos: 2, capacidadMaxima: 5, capacidadMinima: 1 });
    const [g1, g2] = conjunto.grupos.map((g) => g.id);
    await grupos.asignar(e.tutor, g1!, { matriculaId: a!.matriculaId });
    await grupos.asignar(e.tutor, g2!, { matriculaId: b!.matriculaId });
    await grupos.asignar(e.tutor, g2!, { matriculaId: retirado!.matriculaId });
    await retirar(retirado!);

    // Con la publicación futura todavía se puede retirar (D-142).
    const act = await actividadBorrador(e, { modalidad: 'grupal', conjuntoId: conjunto.id, fechaPublicacion: en(DIA / 2), fechaVencimiento: en(3 * DIA) });
    await actividades.publicar(e.tutor, act.id);
    await actividades.retirarPublicacion(e.tutor, act.id, 'Se corrige antes de mostrarla');
    await actividades.publicar(e.tutor, act.id);
    const eventos = await eventosConPrefijo(`actividad.publicada:${act.id}`);
    expect(eventos.map((x) => x.claveEvento).sort()).toEqual([`actividad.publicada:${act.id}:1`, `actividad.publicada:${act.id}:2`]);

    // El aviso se difiere hasta la fecha de publicación: se simula que ya llegó.
    await prisma.actividad.update({ where: { id: act.id }, data: { fechaPublicacion: new Date(Date.now() - 1000) } });
    await procesar();
    const ultimo = eventos.find((x) => x.claveEvento.endsWith(':2'))!;
    expect(await deUsuario(a!.estudianteId, ultimo.id)).toHaveLength(1);
    expect(await deUsuario(b!.estudianteId, ultimo.id)).toHaveLength(1);
    expect(await deUsuario(sinGrupo!.estudianteId, ultimo.id)).toHaveLength(0); // sin grupo no puede entregar
    expect(await deUsuario(retirado!.estudianteId, ultimo.id)).toHaveLength(0);
    expect(await totalDe(ultimo.id)).toBe(2);
  });

  it('evaluación publicada: avisa a los estudiantes del curso y a nadie más; sin fechas ni contenido', async () => {
    const e = await escenario(3);
    const otro = await escenario(1, 'b');
    const [a, b, retirado] = e.estudiantes;
    await retirar(retirado!);
    const ev = await evaluacionBorrador(e);

    fallarTrasEmitir();
    await expect(evaluaciones.publicar(e.tutor, ev.id)).rejects.toThrow('falla a propósito');
    expect(await eventosConPrefijo(`evaluacion.publicada:${ev.id}`)).toHaveLength(0);

    await evaluaciones.publicar(e.tutor, ev.id);
    const [evento] = await eventosConPrefijo(`evaluacion.publicada:${ev.id}`);
    expect(evento).toMatchObject({ tipo: 'evaluacion_publicada', recurso: 'evaluacion', recursoId: ev.id, datos: { evaluacionId: ev.id } });

    expect(await procesarDosVeces(evento!.id)).toBe(2);
    expect((await deUsuario(a!.estudianteId, evento!.id))[0]).toMatchObject({ enlace: `/estudiante/evaluaciones/${ev.id}`, leidaEn: null });
    expect(await deUsuario(b!.estudianteId, evento!.id)).toHaveLength(1);
    expect(await deUsuario(retirado!.estudianteId, evento!.id)).toHaveLength(0);
    expect(await deUsuario(otro.estudiantes[0]!.estudianteId, evento!.id)).toHaveLength(0);
    expect(await deUsuario(e.tutor.id, evento!.id)).toHaveLength(0);
    await sinDatosSensibles([evento!.id]);
  });

  // ------------------------------------------------------------------------------- entregas por revisar (D-295)

  it('cada intento nuevo de una actividad avisa a los tutores con alcance a la asignatura (asignación activa) y a nadie más', async () => {
    const e = await escenario(2);
    const ajeno = await escenario(1, 'b'); // el tutor de otro curso no recibe nada
    const [a, b] = e.estudiantes;
    const suspendido = await usuarioFijo('tutor', 'tutor-suspendido', 98);
    await prisma.asignacionTutor.create({ data: { tutorId: suspendido, cursoId: e.cursoId, asignaturaId: e.asignaturaId, estado: 'suspendida', asignadoPorId: admin.id } });
    const propio = await usuarioFijo('tutor', 'tutor-propio', 99);
    await prisma.asignacionTutor.create({ data: { tutorId: propio, cursoId: e.cursoId, asignaturaId: e.asignaturaId, asignadoPorId: admin.id } });
    const act = await actividadPublicada(e);

    fallarTrasEmitir();
    await expect(enviar(a!, act.id)).rejects.toThrow('falla a propósito');
    expect(await prisma.intentoEntrega.count({ where: { entrega: { actividadId: act.id } } })).toBe(0);
    expect(await prisma.eventoNotificacion.count({ where: { recurso: 'intento_entrega', datos: { path: ['actividadId'], equals: act.id } } })).toBe(0);

    const r1 = await enviar(a!, act.id, 0);
    const r2 = await enviar(a!, act.id, 1); // segundo intento: otro hecho
    const r3 = await enviar(b!, act.id, 0);
    const claves = [r1.intento.id, r2.intento.id, r3.intento.id].map((id) => `entrega.intento:${id}`);
    const eventos = await prisma.eventoNotificacion.findMany({ where: { claveEvento: { in: claves } } });
    expect(eventos).toHaveLength(3);
    expect(eventos[0]).toMatchObject({ tipo: 'entregas_por_revisar', recurso: 'intento_entrega', datos: { actividadId: act.id } });

    for (const ev of eventos) {
      expect(await procesarDosVeces(ev.id)).toBe(2);
      expect((await deUsuario(e.tutor.id, ev.id))[0]).toMatchObject({ tipo: 'entregas_por_revisar', enlace: '/tutor/por-revisar', leidaEn: null }); // curso completo
      expect(await deUsuario(propio, ev.id)).toHaveLength(1); // asignada a la asignatura
      expect(await deUsuario(e.tutorDeOtra.id, ev.id)).toHaveLength(0); // solo la otra asignatura
      expect(await deUsuario(suspendido, ev.id)).toHaveLength(0); // asignación no activa
      expect(await deUsuario(ajeno.tutor.id, ev.id)).toHaveLength(0); // otro curso
      expect(await deUsuario(a!.estudianteId, ev.id)).toHaveLength(0);
      expect(await deUsuario(admin.id, ev.id)).toHaveLength(0);
    }
    expect(await totalDe(eventos[0]!.id)).toBe(2);
    await sinDatosSensibles(eventos.map((x) => x.id));
  });

  it('un intento de evaluación con una abierta respondida avisa a los tutores; sin abiertas por revisar no avisa', async () => {
    const e = await escenario(2);
    const [a, b] = e.estudiantes;
    const ev = await evaluacionPublicada(e);
    const ia = await rendir(a!, ev, true);
    const ib = await rendir(b!, ev, false); // la abierta sin responder vale 0 y no queda por revisar

    const [evento] = await eventosConPrefijo(`evaluacion.intento_por_revisar:${ia}`);
    expect(evento).toMatchObject({ tipo: 'entregas_por_revisar', recurso: 'intento_evaluacion', recursoId: ia, datos: { evaluacionId: ev.id } });
    expect(await eventosConPrefijo(`evaluacion.intento_por_revisar:${ib}`)).toHaveLength(0);

    expect(await procesarDosVeces(evento!.id)).toBe(1);
    expect((await deUsuario(e.tutor.id, evento!.id))[0]).toMatchObject({ enlace: '/tutor/por-revisar' });
    expect(await deUsuario(e.tutorDeOtra.id, evento!.id)).toHaveLength(0);
    expect(await deUsuario(a!.estudianteId, evento!.id)).toHaveLength(0);
    await sinDatosSensibles([evento!.id]);
  });

  // ------------------------------------------------------------------------------- calificaciones de una actividad (D-299)

  it('actividad: al publicar las calificaciones avisa a quien tiene nota; una nota puesta o cambiada después, solo a ese estudiante; antes de publicar no avisa', async () => {
    const e = await escenario(4);
    const [a, b, c, retirado] = e.estudiantes;
    const act = await actividadPublicada(e);
    const ra = await enviar(a!, act.id);
    const rb = await enviar(b!, act.id);
    await enviar(c!, act.id);
    const rr = await enviar(retirado!, act.id);
    const entregaDe = async (intentoId: string) => (await prisma.intentoEntrega.findUniqueOrThrow({ where: { id: intentoId }, select: { entregaId: true } })).entregaId;

    // Antes de publicar, calificar no avisa.
    await calificacionesAct.calificar(e.tutor, await entregaDe(ra.intento.id), { intentoId: ra.intento.id, nota: NOTA_SECRETA, retroalimentacion: `Retro ${SECRETO}` });
    await calificacionesAct.calificar(e.tutor, await entregaDe(rr.intento.id), { intentoId: rr.intento.id, nota: 80 });
    await retirar(retirado!);
    const calA = await prisma.calificacion.findFirstOrThrow({ where: { entrega: { actividadId: act.id }, integrantes: { some: { matriculaId: a!.matriculaId } } }, select: { id: true } });
    expect(await eventosConPrefijo(`calificacion.actualizada:${calA.id}`)).toHaveLength(0);

    fallarTrasEmitir();
    await expect(calificacionesAct.publicar(e.tutor, act.id)).rejects.toThrow('falla a propósito');
    expect(await eventoDe(`calificaciones.actividad_publicadas:${act.id}`)).toBeNull();
    expect((await prisma.actividad.findUniqueOrThrow({ where: { id: act.id } })).calificacionesPublicadasEn).toBeNull();

    await calificacionesAct.publicar(e.tutor, act.id);
    const publicado = (await eventoDe(`calificaciones.actividad_publicadas:${act.id}`))!;
    expect(publicado).toMatchObject({ tipo: 'calificacion_publicada', recurso: 'actividad', datos: { actividadId: act.id } });
    expect(await procesarDosVeces(publicado.id)).toBe(1); // solo A: B y C no tienen nota; el retirado no recibe
    expect((await deUsuario(a!.estudianteId, publicado.id))[0]).toMatchObject({ enlace: '/estudiante/calificaciones', leidaEn: null });
    for (const otro of [b!, c!, retirado!]) expect(await deUsuario(otro.estudianteId, publicado.id)).toHaveLength(0);
    expect(await deUsuario(e.tutor.id, publicado.id)).toHaveLength(0);
    expect(await deUsuario(admin.id, publicado.id)).toHaveLength(0);

    // Nota puesta después de publicar (nueva) y nota cambiada (con motivo): solo a quien la recibe.
    await calificacionesAct.calificar(e.tutor, await entregaDe(rb.intento.id), { intentoId: rb.intento.id, nota: 90 });
    await calificacionesAct.calificar(e.tutor, await entregaDe(ra.intento.id), { intentoId: ra.intento.id, nota: 75.5, motivo: `Corrección ${SECRETO}` });
    const calB = await prisma.calificacion.findFirstOrThrow({ where: { entrega: { actividadId: act.id }, integrantes: { some: { matriculaId: b!.matriculaId } } }, select: { id: true } });
    const [actB] = await eventosConPrefijo(`calificacion.actualizada:${calB.id}`);
    const [actA] = await eventosConPrefijo(`calificacion.actualizada:${calA.id}`);
    expect(actB).toMatchObject({ tipo: 'calificacion_actualizada', recurso: 'calificacion', datos: { calificacionId: calB.id } });
    expect(actA).toBeDefined();
    expect(await eventosConPrefijo(`calificacion.actualizada:${calA.id}`)).toHaveLength(1);
    await procesar();
    expect(await totalDe(actB!.id)).toBe(1);
    expect(await deUsuario(b!.estudianteId, actB!.id)).toHaveLength(1);
    expect(await totalDe(actA!.id)).toBe(1);
    expect(await deUsuario(a!.estudianteId, actA!.id)).toHaveLength(1);
    expect(await deUsuario(c!.estudianteId, actA!.id)).toHaveLength(0);
    await sinDatosSensibles([publicado.id, actA!.id, actB!.id]);
  });

  it('actividad grupal: la nota ajustada de un integrante avisa solo a ese integrante (después de publicar)', async () => {
    const e = await escenario(3);
    const [a, b, c] = e.estudiantes;
    const { conjunto } = await grupos.crearConjunto(e.tutor, e.asignaturaId, { nombre: `Conjunto ${++contador}`, modo: 'manual', cantidadGrupos: 2, capacidadMaxima: 5, capacidadMinima: 1 });
    const [g1, g2] = conjunto.grupos.map((g) => g.id);
    await grupos.asignar(e.tutor, g1!, { matriculaId: a!.matriculaId });
    await grupos.asignar(e.tutor, g1!, { matriculaId: b!.matriculaId });
    await grupos.asignar(e.tutor, g2!, { matriculaId: c!.matriculaId });
    const act = await actividadPublicada(e, { modalidad: 'grupal', conjuntoId: conjunto.id });
    const r = await enviar(a!, act.id);
    const entregaId = (await prisma.intentoEntrega.findUniqueOrThrow({ where: { id: r.intento.id }, select: { entregaId: true } })).entregaId;
    await calificacionesAct.calificar(e.tutor, entregaId, { intentoId: r.intento.id, nota: 80 });
    await calificacionesAct.publicar(e.tutor, act.id);
    const publicado = (await eventoDe(`calificaciones.actividad_publicadas:${act.id}`))!;
    await procesar();
    expect(await totalDe(publicado.id)).toBe(2); // A y B (integrantes del intento); C, de otro grupo, no

    await calificacionesAct.ajustar(e.tutor, entregaId, b!.matriculaId, { nota: 60, justificacion: `Aportó menos ${SECRETO}` });
    const cal = await prisma.calificacion.findFirstOrThrow({ where: { entregaId }, select: { id: true } });
    const [ajuste] = await eventosConPrefijo(`calificacion.actualizada:${cal.id}`);
    expect(ajuste).toMatchObject({ datos: { calificacionId: cal.id, matriculaId: b!.matriculaId } });
    await procesar();
    expect(await totalDe(ajuste!.id)).toBe(1);
    expect(await deUsuario(b!.estudianteId, ajuste!.id)).toHaveLength(1);
    await sinDatosSensibles([publicado.id, ajuste!.id]);
  });

  // ------------------------------------------------------------------------------- calificaciones de una evaluación (D-299)

  it('evaluación: al publicar las calificaciones avisa a quien tiene nota; revisar una nota después de publicar avisa solo a ese estudiante', async () => {
    const e = await escenario(4);
    const [a, b, sinRendir, retirado] = e.estudiantes;
    const ev = await evaluacionPublicada(e);
    const ia = await rendir(a!, ev, true);
    const ib = await rendir(b!, ev, false);
    const ir = await rendir(retirado!, ev, false);
    const abiertaDe = (intentoId: string) => prisma.preguntaIntento.findFirstOrThrow({ where: { intentoId, versionPregunta: { preguntaId: ev.abierta } }, select: { id: true } });
    await calificacionesEv.puntuar(e.tutor, ia, (await abiertaDe(ia)).id, { puntos: 10 });
    for (const [est, intentoId] of [[a!, ia], [b!, ib], [retirado!, ir]] as const) await calificacionesEv.calificar(e.tutor, ev.id, est.matriculaId, { intentoId });
    await retirar(retirado!);
    await cerrarEvaluacion(ev.id);
    const calA = await prisma.calificacionEvaluacion.findFirstOrThrow({ where: { evaluacionId: ev.id, matriculaId: a!.matriculaId }, select: { id: true } });
    expect(await eventosConPrefijo(`calificacion_evaluacion.actualizada:${calA.id}`)).toHaveLength(0); // antes de publicar no avisa

    fallarTrasEmitir();
    await expect(calificacionesEv.publicar(e.tutor, ev.id)).rejects.toThrow('falla a propósito');
    expect(await eventoDe(`calificaciones.evaluacion_publicadas:${ev.id}`)).toBeNull();

    await calificacionesEv.publicar(e.tutor, ev.id);
    const publicado = (await eventoDe(`calificaciones.evaluacion_publicadas:${ev.id}`))!;
    expect(publicado).toMatchObject({ tipo: 'calificacion_publicada', recurso: 'evaluacion', datos: { evaluacionId: ev.id } });
    expect(await procesarDosVeces(publicado.id)).toBe(2); // A y B; no quien no rindió ni el retirado
    expect((await deUsuario(a!.estudianteId, publicado.id))[0]).toMatchObject({ enlace: '/estudiante/calificaciones' });
    expect(await deUsuario(b!.estudianteId, publicado.id)).toHaveLength(1);
    for (const otro of [sinRendir!, retirado!]) expect(await deUsuario(otro.estudianteId, publicado.id)).toHaveLength(0);
    expect(await deUsuario(e.tutor.id, publicado.id)).toHaveLength(0);

    // Revisión posterior (con motivo): cambia la nota de A y solo A recibe el aviso.
    await calificacionesEv.puntuar(e.tutor, ia, (await abiertaDe(ia)).id, { puntos: 4, motivo: `Revisión ${SECRETO}` });
    const [cambio] = await eventosConPrefijo(`calificacion_evaluacion.actualizada:${calA.id}`);
    expect(cambio).toMatchObject({ tipo: 'calificacion_actualizada', recurso: 'calificacion_evaluacion', datos: { calificacionEvaluacionId: calA.id } });
    await procesar();
    expect(await totalDe(cambio!.id)).toBe(1);
    expect(await deUsuario(a!.estudianteId, cambio!.id)).toHaveLength(1);
    await sinDatosSensibles([publicado.id, cambio!.id]);
  });

  // ------------------------------------------------------------------------------- publicación de resultados (§12.6)

  it('publicar un cierre avisa a los estudiantes del resultado; reabrir un cierre no genera nada (§12.5)', async () => {
    const e = await escenario(3);
    const [a, b, retirado] = e.estudiantes;
    const otro = await escenario(1, 'b');
    const cierreConResultados = async (asignaturaId: string, mats: Estudiante[]) => {
      const c = await prisma.cierreCalificacion.create({ data: { asignaturaId, numero: 1, cerradoPorId: e.tutor.id, notaMinima: 70, foto: {} }, select: { id: true } });
      await prisma.resultadoCierre.createMany({ data: mats.map((m) => ({ cierreId: c.id, matriculaId: m.matriculaId, notaFinal: NOTA_SECRETA, aprobado: true, detalle: {} })) });
      return c.id;
    };
    const cierreId = await cierreConResultados(e.asignaturaId, [a!, b!, retirado!]);
    const cierreOtra = await cierreConResultados(e.otraAsignaturaId, [a!]);
    await retirar(retirado!);

    // Reabrir el cierre no avisa a nadie (ni al tutor): no hay evento.
    const antes = await prisma.eventoNotificacion.count();
    await cierres.reabrir(admin, cierreOtra, `Revisar una nota ${SECRETO}`);
    expect(await prisma.eventoNotificacion.count()).toBe(antes);

    fallarTrasEmitir();
    await expect(cierres.publicar(admin, cierreId)).rejects.toThrow('falla a propósito');
    expect(await eventoDe(`cierre.publicado:${cierreId}`)).toBeNull();
    expect((await prisma.cierreCalificacion.findUniqueOrThrow({ where: { id: cierreId } })).estado).toBe('cerrado');

    await cierres.publicar(admin, cierreId);
    const evento = (await eventoDe(`cierre.publicado:${cierreId}`))!;
    expect(evento).toMatchObject({ tipo: 'resultados_publicados', recurso: 'cierre_calificacion', recursoId: cierreId, datos: { cierreId } });
    expect(await procesarDosVeces(evento.id)).toBe(2);
    expect((await deUsuario(a!.estudianteId, evento.id))[0]).toMatchObject({ tipo: 'resultados_publicados', enlace: '/estudiante/calificaciones', leidaEn: null });
    expect(await deUsuario(b!.estudianteId, evento.id)).toHaveLength(1);
    expect(await deUsuario(retirado!.estudianteId, evento.id)).toHaveLength(0);
    expect(await deUsuario(otro.estudiantes[0]!.estudianteId, evento.id)).toHaveLength(0);
    expect(await deUsuario(e.tutor.id, evento.id)).toHaveLength(0); // el tutor no recibe este aviso
    expect(await deUsuario(e.tutorDeOtra.id, evento.id)).toHaveLength(0);
    expect(await deUsuario(admin.id, evento.id)).toHaveLength(0); // el coordinador y el administrador no (pendiente E)
    await sinDatosSensibles([evento.id]);
  });
});

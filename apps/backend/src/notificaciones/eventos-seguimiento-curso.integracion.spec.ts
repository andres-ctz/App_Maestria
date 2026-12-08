import { randomBytes } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import { jest } from '@jest/globals';
import dotenv from 'dotenv';
import type { ArchivosService } from '../archivos/archivos.service.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { CalculoCalificacionesService } from '../calificaciones/calculo.service.js';
import { finDelDiaEnZona, localEnZona } from '../comun/zona-horaria.js';
import { ConvocatoriasService } from '../convocatorias/convocatorias.service.js';
import { TutoresService } from '../cursos/tutores.service.js';
import { GruposService } from '../grupos/grupos.service.js';
import { MatriculasService } from '../matriculas/matriculas.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { IndicadoresService } from '../seguimiento/indicadores.service.js';
import { hoyEnZona } from '../seguimiento/reglas.js';
import { SeguimientoService } from '../seguimiento/seguimiento.service.js';
import { NotificacionesService } from './notificaciones.service.js';
import { procesarTodo } from './prueba-utiles.js';

/**
 * Notificaciones, fases E3 y E4 (módulo 14; D-283, D-288, D-296, D-297, D-300): seguimiento, compromisos, vencimientos y eventos del curso,
 * contra la base local. Solo con PRUEBAS_BD=true:
 *   PRUEBAS_BD=true pnpm test -- eventos-seguimiento-curso.integracion
 * Crea sus datos ficticios y los borra al terminar; los usuarios que actúan son fijos (upsert por correo) y se dejan inactivos.
 */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

describeBd('Notificaciones, fases E3 y E4: seguimiento y eventos del curso (base local)', () => {
  let prisma: PrismaService;
  let notificaciones: NotificacionesService;
  let tutores: TutoresService;
  let convocatorias: ConvocatoriasService;
  let grupos: GruposService;
  let seguimiento: SeguimientoService;
  let admin: { id: string; direccionIp: string };
  const base: { facultadId?: string; programaId?: string; periodoId?: string } = {};
  const sufijo = randomBytes(4).toString('hex');
  const fijos: string[] = [];
  let contador = 0;
  let proximoEstudiante = 0;
  const creados = { postulaciones: [] as string[] };

  const FECHAS = {
    aperturaPostulaciones: new Date('2026-09-14T00:00:00Z'),
    cierrePostulaciones: new Date('2026-10-16T00:00:00Z'),
    fechaInicio: new Date('2026-11-02T00:00:00Z'),
    fechaFin: new Date('2027-01-29T00:00:00Z'),
  };
  // Textos que jamás deben aparecer en un aviso (D-297).
  const SECRETO = `secreto-${sufijo}`;

  async function paso(accion: () => Promise<unknown>): Promise<void> {
    try {
      await accion();
    } catch (error) {
      console.warn('Limpieza de eventos-seguimiento-curso.integracion:', error instanceof Error ? error.message : error);
    }
  }

  const usuarioFijo = async (rol: 'tutor' | 'postulante', clave: string, numero: number) => {
    const correo = `${clave}.pruebas-e34@correo.example`;
    const u = await prisma.usuario.upsert({
      where: { correo },
      create: {
        tipoIdentificacion: 'cedula',
        numeroIdentificacion: `99000087${String(numero).padStart(2, '0')}`,
        nombres: clave,
        apellidos: 'Pruebas de notificaciones E3 y E4',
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
    const estudianteId = await usuarioFijo('postulante', `estudiante${indice + 1}`, indice + 1);
    const p = await prisma.postulacion.create({ data: { convocatoriaId, postulanteId: estudianteId, estado: 'admitida', datosEnviados: {}, enviadaEn: new Date(), validadaEn: new Date() }, select: { id: true } });
    creados.postulaciones.push(p.id);
    const cupo = await prisma.asignacionCupo.create({ data: { convocatoriaId, postulacionId: p.id, asignadoPorId: admin.id }, select: { id: true } });
    const archivo = await prisma.archivo.create({
      data: { claveAlmacenamiento: `e34-${sufijo}-${randomBytes(6).toString('hex')}`, nombreOriginal: 'c.pdf', tamano: 1, formato: 'pdf', tipoMime: 'application/pdf', checksum: 'a'.repeat(64), subidoPorId: admin.id },
      select: { id: true },
    });
    const m = await prisma.matricula.create({
      data: { codigo: randomBytes(8).toString('hex').toUpperCase(), postulacionId: p.id, convocatoriaId, estudianteId, asignacionCupoId: cupo.id, responsableId: admin.id, comprobanteId: archivo.id, matriculadaEn: new Date(Date.now() - 3 * 86_400_000) },
      select: { id: true },
    });
    await prisma.historialMatricula.create({ data: { matriculaId: m.id, estadoAnterior: null, estadoNuevo: 'vigente', actorId: admin.id } });
    return { estudianteId, matriculaId: m.id };
  };
  type Estudiante = Awaited<ReturnType<typeof nuevoEstudiante>>;

  /** Curso En curso con una asignatura, un tutor del curso completo y `n` estudiantes Vigentes. */
  const escenario = async (n: number, tutorSufijo = 'a') => {
    contador += 1;
    const vista = await convocatorias.crear(admin, { nombre: `Notificaciones E34 ${sufijo} ${contador}`, descripcion: 'Descripción de integración', programaId: base.programaId!, periodoId: base.periodoId!, cupos: 50 });
    await prisma.convocatoria.update({ where: { id: vista.id }, data: { estado: 'en_curso', ...FECHAS } });
    const curso = await prisma.curso.findUniqueOrThrow({ where: { convocatoriaId: vista.id } });
    const asignatura = await prisma.asignatura.create({ data: { cursoId: curso.id, nombre: 'Redacción' }, select: { id: true } });
    const tutorId = await usuarioFijo('tutor', `tutor-${tutorSufijo}`, 90 + (tutorSufijo === 'a' ? 0 : 1));
    const { asignacionId } = await tutores.asignar(admin, curso.id, { tutorId });
    const estudiantes: Estudiante[] = [];
    for (let i = 0; i < n; i += 1) estudiantes.push(await nuevoEstudiante(vista.id, proximoEstudiante++));
    return { convocatoriaId: vista.id, cursoId: curso.id, asignaturaId: asignatura.id, asignacionId, tutor: { id: tutorId, direccionIp: '::1' }, estudiantes };
  };
  type Escenario = Awaited<ReturnType<typeof escenario>>;

  const retirar = (m: Estudiante) => prisma.matricula.update({ where: { id: m.matriculaId }, data: { estado: 'retirada', retiradaEn: new Date(), motivoRetiro: 'Retiro de prueba', retiradaPorId: admin.id } });
  /** Una hora atrás en la zona institucional: nunca futura ni anterior a la matrícula (creada hace 3 días), a cualquier hora del día. */
  const ahoraLocal = () => localEnZona(new Date(Date.now() - 3_600_000));
  const contacto = (extra: Partial<{ tipo: 'contacto_tutoria' | 'seguimiento' | 'observacion'; descripcion: string }> = {}) =>
    ({ tipo: 'seguimiento' as const, fechaContacto: ahoraLocal(), descripcion: `Descripción ${SECRETO}`, ...extra });
  const compromiso = (e: Escenario, est: Estudiante, fechaLimite = hoyEnZona(new Date(Date.now() + 2 * 86_400_000))) =>
    seguimiento.crearCompromiso(e.tutor, est.matriculaId, { descripcion: `Entregar informe ${SECRETO}`, fechaLimite });

  const eventoDe = (clave: string) => prisma.eventoNotificacion.findUnique({ where: { claveEvento: clave } });
  const eventosConPrefijo = (prefijo: string) => prisma.eventoNotificacion.findMany({ where: { claveEvento: { startsWith: prefijo } } });
  const deUsuario = (usuarioId: string, eventoId: string) => prisma.notificacion.findMany({ where: { usuarioId, eventoId } });
  const totalDe = (eventoId: string) => prisma.notificacion.count({ where: { eventoId } });

  /** D-297: ni los datos del evento ni los textos de los avisos llevan descripciones, motivos ni contenido de los registros. */
  const sinDatosSensibles = async (eventoIds: string[]) => {
    const eventos = await prisma.eventoNotificacion.findMany({ where: { id: { in: eventoIds } } });
    const avisos = await prisma.notificacion.findMany({ where: { eventoId: { in: eventoIds } } });
    const todo = JSON.stringify([eventos.map((x) => x.datos), avisos.map((a) => [a.titulo, a.cuerpo, a.enlace])]);
    expect(todo).not.toContain(SECRETO);
  };

  /** Hace que la siguiente emisión escriba el evento y luego falle: la transacción debe deshacerlo. */
  const fallarTrasEmitir = () => {
    const original = notificaciones.emitir.bind(notificaciones);
    return jest.spyOn(notificaciones, 'emitir').mockImplementationOnce(async (evento, cliente) => {
      await original(evento, cliente);
      throw new Error('falla a propósito');
    });
  };

  const procesar = async () => {
    await procesarTodo(notificaciones);
  };

  /** Procesa, vuelve a marcar el evento como pendiente y reprocesa: no puede haber duplicados. */
  const procesarDosVeces = async (eventoId: string) => {
    await procesar();
    const antes = await totalDe(eventoId);
    await prisma.eventoNotificacion.update({ where: { id: eventoId }, data: { procesadoEn: null } });
    await procesar();
    expect(await totalDe(eventoId)).toBe(antes);
    return antes;
  };

  beforeAll(async () => {
    dotenv.config({ path: '../../.env' });
    dotenv.config({ path: '.env', override: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    const config = { get: (k: string) => (k === 'TIME_ZONE' ? 'America/Guayaquil' : undefined) } as unknown as ConfigService;
    const raiz = await prisma.usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } });
    admin = { id: raiz.id, direccionIp: '::1' };
    const auditoria = new AuditoriaService(prisma);
    notificaciones = new NotificacionesService(prisma);
    const archivos = { preparar: async () => ({}), descartar: async () => undefined } as unknown as ArchivosService;
    tutores = new TutoresService(prisma, auditoria, notificaciones);
    grupos = new GruposService(prisma, auditoria, notificaciones);
    const matriculas = new MatriculasService(prisma, auditoria, archivos, notificaciones, config);
    convocatorias = new ConvocatoriasService(prisma, auditoria, config, matriculas, notificaciones);
    seguimiento = new SeguimientoService(prisma, auditoria, new IndicadoresService(prisma, new CalculoCalificacionesService(prisma)), notificaciones);

    const facultad = await prisma.facultad.create({ data: { codigo: `ZH${sufijo}`, nombre: 'Facultad de integración (notificaciones E34)' }, select: { id: true } });
    base.facultadId = facultad.id;
    const programa = await prisma.programa.create({ data: { codigo: `ZH${sufijo}`, nombre: 'Programa de integración (notificaciones E34)', facultadId: facultad.id, modalidad: 'virtual' }, select: { id: true } });
    base.programaId = programa.id;
    const periodo = await prisma.periodoAcademico.create({
      data: { codigo: `ZH${sufijo}`, nombre: 'Período de integración (notificaciones E34)', fechaInicio: new Date('2026-09-01T00:00:00Z'), fechaFin: new Date('2027-08-01T00:00:00Z') },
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
      const mats = await prisma.matricula.findMany({ where: { convocatoriaId: { in: convocatoriasIds } }, select: { id: true, comprobanteId: true } });
      const matsIds = mats.map((m) => m.id);
      const compromisosIds = (await prisma.compromiso.findMany({ where: { matriculaId: { in: matsIds } }, select: { id: true } })).map((x) => x.id);
      const registrosIds = (await prisma.registroSeguimiento.findMany({ where: { matriculaId: { in: matsIds } }, select: { id: true } })).map((x) => x.id);
      const asignacionesIds = (await prisma.asignacionTutor.findMany({ where: { cursoId: { in: cursosIds } }, select: { id: true } })).map((x) => x.id);
      const pertenenciasIds = (await prisma.pertenenciaGrupo.findMany({ where: { matriculaId: { in: matsIds } }, select: { id: true } })).map((x) => x.id);

      const ids = [...compromisosIds, ...registrosIds, ...asignacionesIds, ...pertenenciasIds, ...convocatoriasIds, ...matsIds];
      const eventosIds = (await prisma.$queryRaw<{ id: string }[]>`SELECT id FROM eventos_notificacion WHERE recurso_id = ANY(${ids}::text[]) OR datos->>'matriculaId' = ANY(${matsIds}::text[]) OR datos->>'convocatoriaId' = ANY(${convocatoriasIds}::text[])`).map((x) => x.id);
      await paso(() => prisma.envioNotificacion.deleteMany({ where: { notificacion: { eventoId: { in: eventosIds } } } }));
      await paso(() => prisma.notificacion.deleteMany({ where: { eventoId: { in: eventosIds } } }));
      await paso(() => prisma.eventoNotificacion.deleteMany({ where: { id: { in: eventosIds } } }));

      await paso(() =>
        prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT set_config('app.limpieza_pruebas', 'si', true)`;
          await tx.historialCompromiso.deleteMany({ where: { compromisoId: { in: compromisosIds } } });
          await tx.compromiso.deleteMany({ where: { id: { in: compromisosIds } } });
          await tx.registroSeguimiento.deleteMany({ where: { id: { in: registrosIds } } });
          await tx.pertenenciaGrupo.deleteMany({ where: { conjuntoId: { in: conjuntosIds } } });
          await tx.grupo.deleteMany({ where: { conjuntoId: { in: conjuntosIds } } });
          await tx.conjuntoGrupos.deleteMany({ where: { id: { in: conjuntosIds } } });
        }),
      );
      await paso(() => prisma.asignacionTutor.deleteMany({ where: { cursoId: { in: cursosIds } } }));
      await paso(() => prisma.historialMatricula.deleteMany({ where: { matriculaId: { in: matsIds } } }));
      await paso(() => prisma.matricula.deleteMany({ where: { id: { in: matsIds } } }));
      await paso(() => prisma.archivo.deleteMany({ where: { OR: [{ id: { in: mats.map((m) => m.comprobanteId) } }, { subidoPorId: { in: fijos } }] } }));
      await paso(() => prisma.asignacionCupo.deleteMany({ where: { convocatoriaId: { in: convocatoriasIds } } }));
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

  // ------------------------------------------------------------------------------- E3: compromisos

  it('compromiso nuevo: una transacción fallida no deja evento; avisa solo al estudiante, sin duplicados ni descripción', async () => {
    const e = await escenario(2);
    const [a, b] = e.estudiantes;

    fallarTrasEmitir();
    await expect(compromiso(e, a!)).rejects.toThrow('falla a propósito');
    expect(await prisma.compromiso.count({ where: { matriculaId: a!.matriculaId } })).toBe(0);

    const { compromiso: c } = await compromiso(e, a!);
    const evento = await eventoDe(`compromiso.asignado:${c.id}`);
    expect(evento).toMatchObject({ tipo: 'compromiso_asignado', recurso: 'compromiso', recursoId: c.id, procesadoEn: null, datos: { compromisoId: c.id, matriculaId: a!.matriculaId } });

    expect(await procesarDosVeces(evento!.id)).toBe(1);
    const [n] = await deUsuario(a!.estudianteId, evento!.id);
    expect(n).toMatchObject({ tipo: 'compromiso_asignado', enlace: '/estudiante', leidaEn: null });
    for (const otro of [b!.estudianteId, e.tutor.id, admin.id]) expect(await deUsuario(otro, evento!.id)).toHaveLength(0);
    await sinDatosSensibles([evento!.id]);
  });

  it('cambio de estado del compromiso: avisa al estudiante (no al tutor que lo hizo) y no lleva el motivo', async () => {
    const e = await escenario(2);
    const [a, b] = e.estudiantes;
    const { compromiso: c } = await compromiso(e, a!);

    fallarTrasEmitir();
    await expect(seguimiento.cambiarEstadoCompromiso(e.tutor, c.id, { estado: 'no_cumplido', motivo: `Motivo ${SECRETO}` })).rejects.toThrow('falla a propósito');
    expect((await prisma.compromiso.findUniqueOrThrow({ where: { id: c.id } })).estado).toBe('pendiente');
    expect(await eventoDe(`compromiso.estado:${c.id}`)).toBeNull();

    await seguimiento.cambiarEstadoCompromiso(e.tutor, c.id, { estado: 'no_cumplido', motivo: `Motivo ${SECRETO}` });
    const evento = await eventoDe(`compromiso.estado:${c.id}`);
    expect(evento).toMatchObject({ tipo: 'compromiso_estado_cambiado', recurso: 'compromiso', recursoId: c.id });
    expect(await procesarDosVeces(evento!.id)).toBe(1);
    expect(await deUsuario(a!.estudianteId, evento!.id)).toHaveLength(1);
    for (const otro of [b!.estudianteId, e.tutor.id, admin.id]) expect(await deUsuario(otro, evento!.id)).toHaveLength(0);
    await sinDatosSensibles([evento!.id]);
  });

  it('seguimiento y contacto avisan al estudiante; la observación interna y un registro anulado no', async () => {
    const e = await escenario(2);
    const [a, b] = e.estudiantes;
    const { registro: seg } = await seguimiento.crearRegistro(e.tutor, a!.matriculaId, contacto());
    const { registro: contactoReal } = await seguimiento.crearRegistro(e.tutor, a!.matriculaId, { ...contacto({ tipo: 'contacto_tutoria' }), medio: 'llamada', resultado: 'contactado' });
    const { registro: obs } = await seguimiento.crearRegistro(e.tutor, a!.matriculaId, contacto({ tipo: 'observacion' }));
    expect(await eventoDe(`seguimiento.registrado:${obs.id}`)).toBeNull();

    const eventoSeg = await eventoDe(`seguimiento.registrado:${seg.id}`);
    const eventoCon = await eventoDe(`seguimiento.registrado:${contactoReal.id}`);
    expect(eventoSeg).toMatchObject({ tipo: 'seguimiento_registrado', recurso: 'registro_seguimiento', datos: { registroId: seg.id, matriculaId: a!.matriculaId } });
    expect(eventoCon).toMatchObject({ tipo: 'seguimiento_registrado' });

    // Anular antes de procesar: ya no hay nada que avisar.
    await seguimiento.anularRegistro(e.tutor, contactoReal.id, { motivo: `Error ${SECRETO}` });
    expect(await procesarDosVeces(eventoSeg!.id)).toBe(1);
    await procesar();
    const [n] = await deUsuario(a!.estudianteId, eventoSeg!.id);
    expect(n).toMatchObject({ tipo: 'seguimiento_registrado', enlace: '/estudiante' });
    expect(await deUsuario(a!.estudianteId, eventoCon!.id)).toHaveLength(0);
    for (const otro of [b!.estudianteId, e.tutor.id, admin.id]) expect(await deUsuario(otro, eventoSeg!.id)).toHaveLength(0);
    // La observación no escribe evento alguno que avise (ni siquiera el de otros tipos del estudiante).
    expect(await prisma.eventoNotificacion.count({ where: { recursoId: obs.id } })).toBe(0);
    await sinDatosSensibles([eventoSeg!.id, eventoCon!.id]);
  });

  it('compromiso vencido: solo tras el fin del día en Ecuador, una sola vez, al estudiante y al tutor autor; cumplido o ajeno no', async () => {
    const e = await escenario(2);
    const [a, b] = e.estudiantes;
    const hoy = hoyEnZona(new Date());
    const { compromiso: c } = await compromiso(e, a!, hoy);
    const { compromiso: cumplido } = await compromiso(e, b!, hoy);
    await seguimiento.cambiarEstadoCompromiso(e.tutor, cumplido.id, { estado: 'cumplido' });
    const ids = [c.id, cumplido.id];
    const finDelDia = finDelDiaEnZona(new Date(`${hoy}T00:00:00Z`));

    // Un milisegundo antes del fin del día no vence; en el instante exacto, sí.
    expect(await seguimiento.avisarCompromisosVencidos(new Date(finDelDia.getTime() - 1), ids)).toBe(0);
    expect(await eventoDe(`compromiso.vencido:${c.id}`)).toBeNull();

    fallarTrasEmitir();
    await expect(seguimiento.avisarCompromisosVencidos(finDelDia, ids)).rejects.toThrow('falla a propósito');
    expect(await eventoDe(`compromiso.vencido:${c.id}`)).toBeNull();

    expect(await seguimiento.avisarCompromisosVencidos(finDelDia, ids)).toBe(1);
    expect(await seguimiento.avisarCompromisosVencidos(new Date(finDelDia.getTime() + 3_600_000), ids)).toBe(0);
    const alumno = await eventoDe(`compromiso.vencido:${c.id}`);
    const tutor = await eventoDe(`compromiso.vencido:${c.id}:tutor`);
    expect(await eventosConPrefijo(`compromiso.vencido:${c.id}`)).toHaveLength(2);
    expect(await eventosConPrefijo(`compromiso.vencido:${cumplido.id}`)).toHaveLength(0);
    expect(alumno).toMatchObject({ tipo: 'compromiso_vencido', recurso: 'compromiso', recursoId: c.id });

    await procesarDosVeces(alumno!.id);
    await procesarDosVeces(tutor!.id);
    expect(await deUsuario(a!.estudianteId, alumno!.id)).toHaveLength(1);
    expect((await deUsuario(a!.estudianteId, alumno!.id))[0]).toMatchObject({ enlace: '/estudiante' });
    expect(await totalDe(alumno!.id)).toBe(1);
    expect(await deUsuario(e.tutor.id, tutor!.id)).toHaveLength(1);
    expect((await deUsuario(e.tutor.id, tutor!.id))[0]).toMatchObject({ enlace: `/tutor/estudiantes/${a!.matriculaId}` });
    expect(await totalDe(tutor!.id)).toBe(1);
    for (const otro of [b!.estudianteId, admin.id]) {
      expect(await deUsuario(otro, alumno!.id)).toHaveLength(0);
      expect(await deUsuario(otro, tutor!.id)).toHaveLength(0);
    }
    await sinDatosSensibles([alumno!.id, tutor!.id]);
  });

  it('compromiso que deja de estar pendiente antes de procesarse el vencimiento no avisa', async () => {
    const e = await escenario(1);
    const [a] = e.estudiantes;
    const hoy = hoyEnZona(new Date());
    const { compromiso: c } = await compromiso(e, a!, hoy);
    await seguimiento.avisarCompromisosVencidos(finDelDiaEnZona(new Date(`${hoy}T00:00:00Z`)), [c.id]);
    await seguimiento.cambiarEstadoCompromiso(e.tutor, c.id, { estado: 'cancelado', motivo: 'Ya no aplica' });
    const eventos = await eventosConPrefijo(`compromiso.vencido:${c.id}`);
    expect(eventos).toHaveLength(2);
    await procesar();
    for (const ev of eventos) expect(await totalDe(ev.id)).toBe(0);
  });

  // ------------------------------------------------------------------------------- E4: eventos relevantes del curso

  it('asignación de tutor: avisa solo al tutor asignado (también al reasignar), una vez y sin motivo', async () => {
    const e = await escenario(1);
    const evento = await eventoDe(`tutor.asignado:${e.asignacionId}`);
    expect(evento).toMatchObject({ tipo: 'tutor_asignado', recurso: 'asignacion_tutor', recursoId: e.asignacionId, datos: { asignacionId: e.asignacionId } });
    expect(await procesarDosVeces(evento!.id)).toBe(1);
    expect((await deUsuario(e.tutor.id, evento!.id))[0]).toMatchObject({ tipo: 'tutor_asignado', enlace: '/tutor/cursos' });
    for (const otro of [e.estudiantes[0]!.estudianteId, admin.id]) expect(await deUsuario(otro, evento!.id)).toHaveLength(0);

    const nuevoId = await usuarioFijo('tutor', 'tutor-nuevo', 95);
    const r = await tutores.reasignar(admin, e.asignacionId, { nuevoTutorId: nuevoId, motivo: `Motivo ${SECRETO}` });
    const reasignado = await eventoDe(`tutor.asignado:${r.asignacionId}`);
    expect(reasignado).toMatchObject({ tipo: 'tutor_asignado' });
    await procesar();
    expect(await deUsuario(nuevoId, reasignado!.id)).toHaveLength(1);
    expect(await totalDe(reasignado!.id)).toBe(1);
    expect(await deUsuario(e.tutor.id, reasignado!.id)).toHaveLength(0);
    await sinDatosSensibles([evento!.id, reasignado!.id]);
  });

  it('asignación de tutor con la transacción fallida no deja evento', async () => {
    const e = await escenario(0);
    const otro = await usuarioFijo('tutor', 'tutor-fallido', 96);
    fallarTrasEmitir();
    await expect(tutores.asignar(admin, e.cursoId, { tutorId: otro, asignaturaId: e.asignaturaId })).rejects.toThrow('falla a propósito');
    expect(await prisma.asignacionTutor.count({ where: { tutorId: otro, cursoId: e.cursoId } })).toBe(0);
  });

  it('cambio de grupo: asignar, mover y quitar avisan solo al estudiante afectado; sin motivo y sin duplicados', async () => {
    const e = await escenario(3);
    const [a, b, c] = e.estudiantes;
    const { conjunto } = await grupos.crearConjunto(e.tutor, e.asignaturaId, { nombre: `Conjunto ${++contador}`, modo: 'manual', cantidadGrupos: 2, capacidadMaxima: 5, capacidadMinima: 1 });
    const [g1, g2] = conjunto.grupos.map((g) => g.id);

    fallarTrasEmitir();
    await expect(grupos.asignar(e.tutor, g1!, { matriculaId: a!.matriculaId, motivo: `Motivo ${SECRETO}` })).rejects.toThrow('falla a propósito');
    expect(await prisma.pertenenciaGrupo.count({ where: { matriculaId: a!.matriculaId } })).toBe(0);

    await grupos.asignar(e.tutor, g1!, { matriculaId: a!.matriculaId, motivo: `Motivo ${SECRETO}` });
    await grupos.asignar(e.tutor, g1!, { matriculaId: b!.matriculaId });
    const pa = await prisma.pertenenciaGrupo.findFirstOrThrow({ where: { matriculaId: a!.matriculaId, fechaFin: null } });
    const eventoAsignado = await eventoDe(`grupo.asignado:${pa.id}`);
    expect(eventoAsignado).toMatchObject({ tipo: 'grupo_cambiado', recurso: 'pertenencia_grupo', recursoId: pa.id, datos: { matriculaId: a!.matriculaId } });

    await grupos.mover(e.tutor, pa.id, { grupoDestinoId: g2!, motivo: `Motivo ${SECRETO}` });
    const nueva = await prisma.pertenenciaGrupo.findFirstOrThrow({ where: { matriculaId: a!.matriculaId, fechaFin: null } });
    const eventoMovido = await eventoDe(`grupo.movido:${nueva.id}`);
    expect(eventoMovido).toMatchObject({ tipo: 'grupo_cambiado' });

    await grupos.quitar(e.tutor, nueva.id, `Motivo ${SECRETO}`);
    const eventoQuitado = await eventoDe(`grupo.quitado:${nueva.id}`);
    expect(eventoQuitado).toMatchObject({ tipo: 'grupo_cambiado' });

    for (const ev of [eventoAsignado!, eventoMovido!, eventoQuitado!]) {
      expect(await procesarDosVeces(ev.id)).toBe(1);
      expect((await deUsuario(a!.estudianteId, ev.id))[0]).toMatchObject({ tipo: 'grupo_cambiado', enlace: '/estudiante' });
      for (const otro of [b!.estudianteId, c!.estudianteId, e.tutor.id, admin.id]) expect(await deUsuario(otro, ev.id)).toHaveLength(0);
    }
    // Un tercero asignado a la vez no recibe los avisos de otro.
    const eventoB = await eventosConPrefijo('grupo.asignado:');
    const delB = eventoB.filter((x) => (x.datos as { matriculaId?: string }).matriculaId === b!.matriculaId);
    expect(delB).toHaveLength(1);
    await procesar();
    expect(await deUsuario(b!.estudianteId, delB[0]!.id)).toHaveLength(1);
    await sinDatosSensibles([eventoAsignado!.id, eventoMovido!.id, eventoQuitado!.id]);
  });

  it('suspender y reanudar el curso: avisan a los estudiantes vigentes y a los tutores activos, y a nadie más', async () => {
    const e = await escenario(3);
    const otro = await escenario(1, 'b');
    const [a, b, retirado] = e.estudiantes;
    await retirar(retirado!);

    fallarTrasEmitir();
    await expect(convocatorias.cambiarEstado(admin, e.convocatoriaId, 'suspender', `Motivo ${SECRETO}`)).rejects.toThrow('falla a propósito');
    expect((await prisma.convocatoria.findUniqueOrThrow({ where: { id: e.convocatoriaId } })).estado).toBe('en_curso');
    expect(await eventosConPrefijo(`curso.suspendido:${e.convocatoriaId}`)).toHaveLength(0);

    await convocatorias.cambiarEstado(admin, e.convocatoriaId, 'suspender', `Motivo ${SECRETO}`);
    const suspendidos = await eventosConPrefijo(`curso.suspendido:${e.convocatoriaId}`);
    expect(suspendidos).toHaveLength(2);
    expect(suspendidos.every((x) => x.tipo === 'curso_suspendido' && x.recurso === 'convocatoria' && x.recursoId === e.convocatoriaId)).toBe(true);
    const deEstudiantes = suspendidos.find((x) => (x.datos as { audiencia?: string }).audiencia === 'estudiantes')!;
    const deTutores = suspendidos.find((x) => (x.datos as { audiencia?: string }).audiencia === 'tutores')!;

    await procesarDosVeces(deEstudiantes.id);
    await procesarDosVeces(deTutores.id);
    for (const est of [a!, b!]) expect((await deUsuario(est.estudianteId, deEstudiantes.id))[0]).toMatchObject({ tipo: 'curso_suspendido', enlace: '/estudiante' });
    expect(await totalDe(deEstudiantes.id)).toBe(2);
    expect((await deUsuario(e.tutor.id, deTutores.id))[0]).toMatchObject({ tipo: 'curso_suspendido', enlace: '/tutor/cursos' });
    expect(await totalDe(deTutores.id)).toBe(1);
    for (const ajeno of [retirado!.estudianteId, otro.estudiantes[0]!.estudianteId, otro.tutor.id, admin.id]) {
      expect(await deUsuario(ajeno, deEstudiantes.id)).toHaveLength(0);
      expect(await deUsuario(ajeno, deTutores.id)).toHaveLength(0);
    }

    await convocatorias.cambiarEstado(admin, e.convocatoriaId, 'reanudar');
    const reanudados = await eventosConPrefijo(`curso.reanudado:${e.convocatoriaId}`);
    expect(reanudados).toHaveLength(2);
    await procesar();
    const alumnos = reanudados.find((x) => (x.datos as { audiencia?: string }).audiencia === 'estudiantes')!;
    expect(alumnos.tipo).toBe('curso_reanudado');
    expect(await totalDe(alumnos.id)).toBe(2);
    await sinDatosSensibles([...suspendidos, ...reanudados].map((x) => x.id));
  });

  it('cancelar el curso: avisa a quienes la cancelación retiró y a los tutores que finalizó; no a quien ya se había retirado', async () => {
    const e = await escenario(3);
    const [a, b, yaRetirado] = e.estudiantes;
    await retirar(yaRetirado!);

    await convocatorias.cambiarEstado(admin, e.convocatoriaId, 'cancelar', `Motivo ${SECRETO}`);
    const cancelados = await eventosConPrefijo(`curso.cancelado:${e.convocatoriaId}`);
    expect(cancelados).toHaveLength(2);
    expect(cancelados.every((x) => x.tipo === 'curso_cancelado')).toBe(true);
    const deEstudiantes = cancelados.find((x) => (x.datos as { audiencia?: string }).audiencia === 'estudiantes')!;
    const deTutores = cancelados.find((x) => (x.datos as { audiencia?: string }).audiencia === 'tutores')!;

    await procesarDosVeces(deEstudiantes.id);
    await procesarDosVeces(deTutores.id);
    for (const est of [a!, b!]) expect(await deUsuario(est.estudianteId, deEstudiantes.id)).toHaveLength(1);
    expect(await totalDe(deEstudiantes.id)).toBe(2);
    expect(await deUsuario(yaRetirado!.estudianteId, deEstudiantes.id)).toHaveLength(0);
    expect(await deUsuario(e.tutor.id, deTutores.id)).toHaveLength(1);
    expect(await totalDe(deTutores.id)).toBe(1);
    expect(await deUsuario(admin.id, deTutores.id)).toHaveLength(0);
    await sinDatosSensibles(cancelados.map((x) => x.id));
  });
});

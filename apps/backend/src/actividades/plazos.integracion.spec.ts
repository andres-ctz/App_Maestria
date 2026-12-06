import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import dotenv from 'dotenv';
import { ArchivosService, type ArchivoRecibido } from '../archivos/archivos.service.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { localEnZona } from '../comun/zona-horaria.js';
import { ConvocatoriasService } from '../convocatorias/convocatorias.service.js';
import { TutoresService } from '../cursos/tutores.service.js';
import { GruposService } from '../grupos/grupos.service.js';
import { MatriculasService } from '../matriculas/matriculas.service.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ActividadesService } from './actividades.service.js';
import type { ActividadDto, SolicitudPlazoDto } from './dto.js';
import { CalificacionesService } from './calificaciones.service.js';
import { EntregasService } from './entregas.service.js';
import { PlazosEvaluacionService } from '../evaluaciones/plazos-evaluacion.service.js';
import { PlazosService } from './plazos.service.js';

/**
 * Extensiones y reaperturas (§10.4, §10.5; fase C, D-168…D-178) contra la base de datos local. Solo con PRUEBAS_BD=true:
 *   PRUEBAS_BD=true pnpm test -- plazos.integracion
 * Igual que `actividades.integracion.spec.ts`: crea sus propios datos ficticios y los borra al terminar; los usuarios que ACTÚAN son
 * usuarios de prueba fijos de esta suite (…pruebas-plazos…, upsert por correo) que no se borran y se dejan inactivos. Necesita ClamAV.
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

function codigos(resultados: PromiseSettledResult<unknown>[]): string[] {
  return resultados.map((r) => {
    if (r.status === 'fulfilled') return 'ok';
    const e = r.reason as { getResponse?: () => { error: string }; message?: string };
    return e.getResponse ? e.getResponse().error : `INESPERADO: ${e.message ?? String(r.reason)}`;
  });
}

describeBd('Extensiones y reaperturas — PostgreSQL y servicios (base local)', () => {
  let prisma: PrismaService;
  let convocatorias: ConvocatoriasService;
  let tutores: TutoresService;
  let matriculas: MatriculasService;
  let grupos: GruposService;
  let archivosSrv: ArchivosService;
  let actividades: ActividadesService;
  let entregas: EntregasService;
  let calificaciones: CalificacionesService;
  let plazos: PlazosService;
  let admin: { id: string; direccionIp: string };
  let carpeta: string;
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
  const HORA = 3_600_000;
  const DIA = 24 * HORA;
  const en = (ms: number) => localEnZona(new Date(Date.now() + ms));
  const MOTIVO = 'Problemas de conectividad comprobados';

  async function paso(accion: () => Promise<unknown>): Promise<void> {
    try {
      await accion();
    } catch (error) {
      console.warn('Limpieza de plazos.integracion:', error instanceof Error ? error.message : error);
    }
  }

  const usuarioFijo = async (rol: 'tutor' | 'postulante', correo: string, nombres: string, numero: number) => {
    const u = await prisma.usuario.upsert({
      where: { correo },
      create: {
        tipoIdentificacion: 'cedula',
        numeroIdentificacion: `99000031${String(numero).padStart(2, '0')}`,
        nombres,
        apellidos: 'Pruebas de plazos',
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
    const estudianteId = await usuarioFijo('postulante', `estudiante.pruebas-plazos.${indice + 1}@correo.example`, `Estudiante${indice + 1}`, indice + 1);
    const p = await prisma.postulacion.create({
      data: { convocatoriaId, postulanteId: estudianteId, estado: 'admitida', datosEnviados: {}, enviadaEn: new Date(), validadaEn: new Date() },
      select: { id: true },
    });
    postulacionesCreadas.push(p.id);
    const cupo = await prisma.asignacionCupo.create({ data: { convocatoriaId, postulacionId: p.id, asignadoPorId: admin.id }, select: { id: true } });
    const archivo = await prisma.archivo.create({
      data: { claveAlmacenamiento: `plazos-${sufijo}-${randomBytes(6).toString('hex')}`, nombreOriginal: 'c.pdf', tamano: 1, formato: 'pdf', tipoMime: 'application/pdf', checksum: 'a'.repeat(64), subidoPorId: admin.id },
      select: { id: true },
    });
    const m = await prisma.matricula.create({
      data: { codigo: randomBytes(8).toString('hex').toUpperCase(), postulacionId: p.id, convocatoriaId, estudianteId, asignacionCupoId: cupo.id, responsableId: admin.id, comprobanteId: archivo.id },
      select: { id: true },
    });
    await prisma.historialMatricula.create({ data: { matriculaId: m.id, estadoAnterior: null, estadoNuevo: 'vigente', actorId: admin.id } });
    return { estudianteId, matriculaId: m.id, actor: { id: estudianteId, direccionIp: '::1' } };
  };

  /** Curso En curso con una asignatura, un tutor asignado y `n` estudiantes con matrícula Vigente. */
  const escenario = async (n = 0, desde = 0) => {
    contador += 1;
    const vista = await convocatorias.crear(admin, { nombre: `Plazos ${sufijo} ${contador}`, descripcion: 'Descripción de integración', programaId: base.programaId!, periodoId: base.periodoId!, cupos: 50 });
    await prisma.convocatoria.update({ where: { id: vista.id }, data: { estado: 'en_curso', ...FECHAS } });
    const curso = await prisma.curso.findUniqueOrThrow({ where: { convocatoriaId: vista.id } });
    const asignatura = await prisma.asignatura.create({ data: { cursoId: curso.id, nombre: 'Redacción' }, select: { id: true } });
    const tutorId = await usuarioFijo('tutor', 'tutor.pruebas-plazos@posgrado.example', 'Tutor', 50);
    await tutores.asignar(admin, curso.id, { tutorId });
    const otroId = await usuarioFijo('tutor', 'tutor2.pruebas-plazos@posgrado.example', 'TutorAjeno', 51);
    const estudiantes: Awaited<ReturnType<typeof nuevoEstudiante>>[] = [];
    for (let i = 0; i < n; i += 1) estudiantes.push(await nuevoEstudiante(vista.id, desde + i));
    return { convocatoriaId: vista.id, cursoId: curso.id, asignaturaId: asignatura.id, tutor: { id: tutorId, direccionIp: '::1' }, otroTutor: { id: otroId, direccionIp: '::1' }, estudiantes };
  };
  type Escenario = Awaited<ReturnType<typeof escenario>>;

  const dto = (extra: Partial<ActividadDto> = {}): ActividadDto => ({
    titulo: `Ensayo ${++contador}`,
    descripcion: 'Descripción',
    instrucciones: 'Instrucciones',
    fechaPublicacion: en(-HORA),
    fechaVencimiento: en(DIA),
    intentosMaximos: 2,
    modalidad: 'individual',
    ...extra,
  });

  const publicada = async (e: Escenario, extra: Partial<ActividadDto> = {}) => {
    const a = await actividades.crear(e.tutor, e.asignaturaId, dto(extra));
    return actividades.publicar(e.tutor, a.id);
  };

  /**
   * Simula que ya pasó el plazo general: no hay reloj que adelantar, así que se mueven las fechas guardadas (a minutos exactos, para que
   * `editar` las reciba como las muestra la vista).
   */
  const vencer = (actividadId: string) => {
    const minuto = (ms: number) => new Date(Math.floor((Date.now() + ms) / 60_000) * 60_000);
    return prisma.actividad.update({ where: { id: actividadId }, data: { fechaVencimiento: minuto(-2 * HORA), vencimientoVigente: minuto(-2 * HORA), fechaPublicacion: minuto(-2 * DIA) } });
  };

  const pdf = (nombre = 'tarea.pdf'): ArchivoRecibido => {
    const buffer = Buffer.from(`%PDF-1.4\n% ${randomBytes(8).toString('hex')}\n%%EOF`);
    return { originalname: nombre, mimetype: 'application/pdf', size: buffer.length, buffer };
  };

  const enviar = (est: { actor: { id: string; direccionIp: string } }, actividadId: string, vistos = 0) =>
    entregas.enviarIntento(est.actor, actividadId, [pdf()], { intentosVistos: vistos }, new Date());

  const pedir = (extra: Partial<SolicitudPlazoDto> = {}): SolicitudPlazoDto => ({ tipo: 'extension', alcance: 'seleccionados', nuevaFecha: en(2 * DIA), motivo: MOTIVO, ...extra });

  const conjuntoDe = async (e: Escenario, cantidad = 2) => {
    const { conjunto } = await grupos.crearConjunto(e.tutor, e.asignaturaId, { nombre: `Conjunto ${++contador}`, modo: 'manual', cantidadGrupos: cantidad, capacidadMaxima: 5, capacidadMinima: 1 });
    return conjunto;
  };

  const auditorias = (accion: string, recursoId?: string) => prisma.auditoria.count({ where: { accion, ...(recursoId ? { recursoId } : {}) } });
  const actividadDe = (id: string) => prisma.actividad.findUniqueOrThrow({ where: { id } });
  const miActividad = async (est: { estudianteId: string }, cursoId: string, actividadId: string) =>
    (await entregas.misActividades(est.estudianteId)).cursos.find((c) => c.id === cursoId)!.asignaturas.flatMap((a) => a.actividades).find((x) => x.id === actividadId)!;

  beforeAll(async () => {
    dotenv.config({ path: '../../.env' });
    dotenv.config({ path: '.env', override: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    carpeta = await mkdtemp(join(tmpdir(), 'plazos-'));
    const config = {
      get: (k: string) => (k === 'TIME_ZONE' ? 'America/Guayaquil' : k === 'ALMACENAMIENTO_DIR' ? carpeta : k === 'CLAMAV_HOST' ? process.env.CLAMAV_HOST : k === 'CLAMAV_PORT' ? process.env.CLAMAV_PORT : undefined),
    } as unknown as ConfigService;
    const raiz = await prisma.usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } });
    admin = { id: raiz.id, direccionIp: '::1' };
    const auditoria = new AuditoriaService(prisma);
    tutores = new TutoresService(prisma, auditoria);
    grupos = new GruposService(prisma, auditoria);
    archivosSrv = new ArchivosService(config, auditoria);
    matriculas = new MatriculasService(prisma, auditoria, archivosSrv, new NotificacionesService(prisma), config);
    convocatorias = new ConvocatoriasService(prisma, auditoria, config, matriculas);
    actividades = new ActividadesService(prisma, auditoria, archivosSrv);
    calificaciones = new CalificacionesService(prisma, auditoria, archivosSrv);
    entregas = new EntregasService(prisma, auditoria, archivosSrv, calificaciones);
    plazos = new PlazosService(prisma, auditoria, new PlazosEvaluacionService(prisma, auditoria));

    const facultad = await prisma.facultad.create({ data: { codigo: `ZP${sufijo}`, nombre: 'Facultad de integración (plazos)' }, select: { id: true } });
    base.facultadId = facultad.id;
    const programa = await prisma.programa.create({ data: { codigo: `ZP${sufijo}`, nombre: 'Programa de integración (plazos)', facultadId: facultad.id, modalidad: 'virtual' }, select: { id: true } });
    base.programaId = programa.id;
    const periodo = await prisma.periodoAcademico.create({
      data: { codigo: `ZP${sufijo}`, nombre: 'Período de integración (plazos)', fechaInicio: new Date('2026-09-01T00:00:00Z'), fechaFin: new Date('2027-08-01T00:00:00Z') },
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
      const mats = await prisma.matricula.findMany({ where: { convocatoriaId: { in: convocatoriasIds } }, select: { id: true, comprobanteId: true } });
      const archivosDeActividad = (await prisma.archivoActividad.findMany({ where: { actividadId: { in: actividadesIds } }, select: { archivoId: true } })).map((x) => x.archivoId);
      const intentosIds = (await prisma.intentoEntrega.findMany({ where: { entrega: { actividadId: { in: actividadesIds } } }, select: { id: true } })).map((x) => x.id);
      const archivosDeIntento = (await prisma.archivoIntento.findMany({ where: { intentoId: { in: intentosIds } }, select: { archivoId: true } })).map((x) => x.archivoId);
      const calificacionesIds = (await prisma.calificacion.findMany({ where: { entrega: { actividadId: { in: actividadesIds } } }, select: { id: true } })).map((x) => x.id);
      // Los envíos y los plazos están protegidos contra borrado: solo la limpieza de las pruebas lo permite, dentro de su transacción.
      await paso(() =>
        prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT set_config('app.limpieza_pruebas', 'si', true)`;
          await tx.destinatarioPlazo.deleteMany({ where: { actividadId: { in: actividadesIds } } });
          await tx.solicitudPlazo.deleteMany({ where: { actividadId: { in: actividadesIds } } });
          await tx.archivoRetroalimentacion.deleteMany({ where: { calificacionId: { in: calificacionesIds } } });
          await tx.versionCalificacion.deleteMany({ where: { calificacionId: { in: calificacionesIds } } });
          await tx.integranteCalificacion.deleteMany({ where: { calificacionId: { in: calificacionesIds } } });
          await tx.calificacion.deleteMany({ where: { id: { in: calificacionesIds } } });
          await tx.integranteIntento.deleteMany({ where: { intentoId: { in: intentosIds } } });
          await tx.archivoIntento.deleteMany({ where: { intentoId: { in: intentosIds } } });
          await tx.intentoEntrega.deleteMany({ where: { id: { in: intentosIds } } });
          await tx.entrega.deleteMany({ where: { actividadId: { in: actividadesIds } } });
          await tx.cambioDisponibilidadActividad.deleteMany({ where: { actividadId: { in: actividadesIds } } });
        }),
      );
      await paso(() => prisma.archivoActividad.deleteMany({ where: { actividadId: { in: actividadesIds } } }));
      await paso(() => prisma.archivo.deleteMany({ where: { OR: [{ id: { in: [...archivosDeActividad, ...archivosDeIntento] } }, { subidoPorId: { in: fijos } }] } }));
      await paso(() => prisma.versionActividad.deleteMany({ where: { actividadId: { in: actividadesIds } } }));
      await paso(() => prisma.actividad.deleteMany({ where: { id: { in: actividadesIds } } }));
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
      await paso(() => prisma.usuario.updateMany({ where: { id: { in: fijos } }, data: { estado: 'inactivo' } }));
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

  it('la base protege los plazos: CHECK de la solicitud y del destinatario, inmutabilidad de lo resuelto y el índice parcial del registro', async () => {
    const e = await escenario(1);
    const [a] = e.estudiantes;
    const act = await publicada(e);
    const cj = await conjuntoDe(e);
    const g1 = cj.grupos[0]!.id;
    const nueva = new Date(Date.now() + 2 * DIA);
    const solicitud = (data: object) =>
      prisma.solicitudPlazo.create({ data: { actividadId: act.id, tipo: 'reapertura', alcance: 'todos', nuevaFecha: nueva, motivo: MOTIVO, solicitadoPorId: e.tutor.id, ...data } as never, select: { id: true } });

    // D-172: la extensión es solo para seleccionados. Motivo de 3 a 2000. D-173: quien resuelve no es quien pidió (salvo la directa).
    await expect(solicitud({ tipo: 'extension', alcance: 'todos' })).rejects.toThrow();
    await expect(solicitud({ motivo: 'ab' })).rejects.toThrow();
    await expect(solicitud({ estado: 'aprobada', resueltoPorId: e.tutor.id, resueltoEn: new Date() })).rejects.toThrow();
    await expect(solicitud({ estado: 'aprobada', directa: true, resueltoPorId: admin.id, resueltoEn: new Date() })).rejects.toThrow(); // directa: resuelve quien pidió
    await expect(solicitud({ directa: true })).rejects.toThrow(); // directa nace aprobada
    await expect(solicitud({ estado: 'rechazada', resueltoPorId: admin.id, resueltoEn: new Date() })).rejects.toThrow(); // rechazo sin motivo
    await expect(solicitud({ estado: 'aprobada' })).rejects.toThrow(); // aprobada sin quién ni cuándo
    await expect(solicitud({ resueltoPorId: admin.id })).rejects.toThrow(); // pendiente con resolución
    await expect(solicitud({ estado: 'cancelada' })).rejects.toThrow(); // cancelada sin quién ni cuándo

    const s = await solicitud({ tipo: 'extension', alcance: 'seleccionados' });
    // Destinatario: una matrícula o un grupo, nunca los dos; de la modalidad de la actividad; la matrícula, del curso.
    const dest = (data: object) => prisma.destinatarioPlazo.create({ data: { solicitudId: s.id, actividadId: act.id, modalidad: 'individual', ...data } as never });
    await expect(dest({ matriculaId: a!.matriculaId, grupoId: g1, conjuntoId: cj.id })).rejects.toThrow();
    await expect(dest({})).rejects.toThrow();
    await expect(dest({ modalidad: 'grupal', grupoId: g1, conjuntoId: cj.id })).rejects.toThrow(); // la actividad es individual
    const ajena = await escenario(1, 30);
    await expect(dest({ matriculaId: ajena.estudiantes[0]!.matriculaId })).rejects.toThrow(); // matrícula de otro curso
    const todos = await solicitud({});
    await expect(prisma.destinatarioPlazo.create({ data: { solicitudId: todos.id, actividadId: act.id, modalidad: 'individual', matriculaId: a!.matriculaId } })).rejects.toThrow(); // «todos» no tiene destinatarios
    const d = await dest({ matriculaId: a!.matriculaId });
    await expect(dest({ matriculaId: a!.matriculaId })).rejects.toThrow(); // único por solicitud
    await expect(prisma.destinatarioPlazo.update({ where: { id: d.id }, data: { matriculaId: null } })).rejects.toThrow();
    await expect(prisma.destinatarioPlazo.delete({ where: { id: d.id } })).rejects.toThrow();

    // Pendiente: solo cambia de estado; lo pedido no. Resuelta o cancelada: no cambia nada.
    await expect(prisma.solicitudPlazo.update({ where: { id: s.id }, data: { nuevaFecha: new Date(nueva.getTime() + DIA) } })).rejects.toThrow();
    await expect(prisma.solicitudPlazo.update({ where: { id: s.id }, data: { motivo: 'Otro motivo distinto' } })).rejects.toThrow();
    await prisma.solicitudPlazo.update({ where: { id: s.id }, data: { estado: 'rechazada', resueltoPorId: admin.id, resueltoEn: new Date(), motivoResolucion: 'No procede' } });
    await expect(prisma.solicitudPlazo.update({ where: { id: s.id }, data: { motivoResolucion: 'Cambio' } })).rejects.toThrow();
    await expect(prisma.solicitudPlazo.update({ where: { id: s.id }, data: { estado: 'aprobada', motivoResolucion: null } })).rejects.toThrow();
    await expect(prisma.solicitudPlazo.delete({ where: { id: s.id } })).rejects.toThrow();

    // El plazo general vigente nunca queda por debajo del original.
    await expect(prisma.actividad.update({ where: { id: act.id }, data: { vencimientoVigente: new Date(Date.now() - DIA) } })).rejects.toThrow();

    // Registro de disponibilidad: único por ciclo y tipo, salvo `extendida`, que puede repetirse.
    const cambio = (tipo: 'abierta' | 'extendida') => prisma.cambioDisponibilidadActividad.create({ data: { actividadId: act.id, tipo, ciclo: 9, efectivoEn: new Date(), origen: 'sistema' } });
    await cambio('abierta');
    await expect(cambio('abierta')).rejects.toThrow();
    await cambio('extendida');
    await expect(cambio('extendida')).resolves.toBeDefined();
  });

  // ------------------------------------------------------------------------------- permisos y alcance

  it('alcance: tutor fuera de alcance 404, coordinador de otro programa 404, administrador sí; el estudiante no ve el motivo (D-178)', async () => {
    const e = await escenario(2, 2);
    const [a, b] = e.estudiantes;
    const act = await publicada(e);
    const pedido = pedir({ matriculaIds: [a!.matriculaId] });
    // Otro tutor, sin asignación: 404 uniforme en todo.
    await expect(codigo(plazos.solicitar(e.otroTutor, act.id, pedido))).resolves.toBe('no-encontrado');
    await expect(codigo(plazos.deActividad(act.id, { tipo: 'tutor', usuarioId: e.otroTutor.id }))).resolves.toBe('no-encontrado');
    await expect(codigo(plazos.deActividad('inexistente', { tipo: 'tutor', usuarioId: e.tutor.id }))).resolves.toBe('no-encontrado');
    const { solicitud } = await plazos.solicitar(e.tutor, act.id, pedido);
    await expect(codigo(plazos.cancelar(e.otroTutor, solicitud.id))).resolves.toBe('no-encontrado');
    // Un tutor con alcance pero que no la pidió tampoco la cancela.
    await tutores.asignar(admin, e.cursoId, { tutorId: e.otroTutor.id });
    await expect(codigo(plazos.cancelar(e.otroTutor, solicitud.id))).resolves.toBe('no-encontrado');
    // Coordinador de otro programa: 404; administrador y coordinador del programa: sí.
    const ajeno = ['programa-ajeno'];
    await expect(codigo(plazos.aprobar(admin, ajeno, solicitud.id, {}))).resolves.toBe('no-encontrado');
    await expect(codigo(plazos.rechazar(admin, ajeno, solicitud.id, { motivo: 'No procede' }))).resolves.toBe('no-encontrado');
    await expect(codigo(plazos.conceder(admin, ajeno, act.id, pedido))).resolves.toBe('no-encontrado');
    await expect(codigo(plazos.deActividad(act.id, { tipo: 'gestion', usuarioId: admin.id, programas: ajeno }))).resolves.toBe('no-encontrado');
    expect((await plazos.listar(ajeno)).solicitudes).toEqual([]);
    expect((await plazos.listar([base.programaId!], 'pendiente')).solicitudes.map((s) => s.id)).toContain(solicitud.id);
    expect((await plazos.deActividad(act.id, { tipo: 'gestion', usuarioId: admin.id, programas: [base.programaId!] })).permisos).toMatchObject({ resolver: true, conceder: true, solicitar: false });
    expect((await plazos.deActividad(act.id, { tipo: 'tutor', usuarioId: e.tutor.id })).permisos).toMatchObject({ solicitar: true, resolver: false, conceder: false });
    expect((await plazos.deActividad(act.id, { tipo: 'gestion', usuarioId: admin.id })).solicitudes.find((x) => x.id === solicitud.id)).toMatchObject({ puedeAprobar: true, puedeRechazar: true, puedeCancelar: false });
    // D-173: un usuario con ambos roles (tutor y coordinador) no resuelve su propia solicitud desde la vista de gestión.
    expect((await plazos.deActividad(act.id, { tipo: 'gestion', usuarioId: e.tutor.id })).solicitudes.find((x) => x.id === solicitud.id)).toMatchObject({ propia: true, puedeAprobar: false, puedeRechazar: false });
    expect((await plazos.deActividad(act.id, { tipo: 'tutor', usuarioId: e.tutor.id })).solicitudes.find((x) => x.id === solicitud.id)).toMatchObject({ puedeCancelar: true, puedeAprobar: false, puedeRechazar: false });
    // Aprobada: el estudiante ve el plazo, pero ni el motivo ni la solicitud (D-178).
    await plazos.aprobar(admin, undefined, solicitud.id, {});
    const vista = await entregas.detalleParaEstudiante(a!.estudianteId, act.id);
    expect(vista).toMatchObject({ plazoExtendido: true });
    expect(JSON.stringify(vista)).not.toContain(MOTIVO);
    expect(JSON.stringify(await entregas.misActividades(a!.estudianteId))).not.toContain(MOTIVO);
    expect((await entregas.detalleParaEstudiante(b!.estudianteId, act.id)).plazoExtendido).toBe(false);
  });

  // ------------------------------------------------------------------------------- extensión individual

  it('extensión: la solicitud no cambia nada; aprobada, solo quien la recibe entrega tras vencer, con plazoAplicado y sin intentos extra (D-170, D-174)', async () => {
    const e = await escenario(2, 4);
    const [a, b] = e.estudiantes;
    const act = await publicada(e, { fechaPublicacion: en(-2 * HORA), fechaVencimiento: en(HORA), intentosMaximos: 2 });
    await enviar(a!, act.id, 0);
    await vencer(act.id);
    const original = (await actividadDe(act.id)).fechaVencimiento;
    await expect(codigo(enviar(a!, act.id, 1))).resolves.toBe('actividad-cerrada');
    await expect(codigo(enviar(b!, act.id, 0))).resolves.toBe('actividad-cerrada');

    const nuevaFecha = en(2 * DIA);
    const { solicitud, avisos } = await plazos.solicitar(e.tutor, act.id, pedir({ matriculaIds: [a!.matriculaId], nuevaFecha }));
    expect(avisos).toEqual([]);
    expect(solicitud).toMatchObject({ estado: 'pendiente', tipo: 'extension', alcance: 'seleccionados', directa: false, propia: true, motivo: MOTIVO });
    expect(solicitud.destinatarios).toEqual([expect.objectContaining({ tipo: 'estudiante', matriculaId: a!.matriculaId })]);
    await expect(codigo(enviar(a!, act.id, 1))).resolves.toBe('actividad-cerrada'); // pedir no cambia el plazo
    expect(await auditorias('plazo.solicitado', solicitud.id)).toBe(1);

    // D-173: quien la pidió no la resuelve. El rechazo exige motivo.
    await expect(codigo(plazos.aprobar(e.tutor, undefined, solicitud.id, {}))).resolves.toBe('autoaprobacion');
    await expect(codigo(plazos.rechazar(admin, undefined, solicitud.id, {}))).resolves.toBe('motivo-obligatorio');
    await expect(codigo(plazos.rechazar(admin, undefined, solicitud.id, { motivo: 'ab' }))).resolves.toBe('motivo-obligatorio');

    const aprobada = await plazos.aprobar(admin, undefined, solicitud.id, { motivo: 'Se comprobó la falla' });
    expect(aprobada.solicitud).toMatchObject({ estado: 'aprobada', motivoResolucion: 'Se comprobó la falla', vencimientoAnterior: { iso: (await actividadDe(act.id)).vencimientoVigente.toISOString() } });
    expect(aprobada.solicitud.resueltoPor).toMatchObject({ correo: 'rsalazar@posgrado.example' });
    expect(await auditorias('plazo.aprobado', solicitud.id)).toBe(1);
    await expect(codigo(plazos.aprobar(admin, undefined, solicitud.id, {}))).resolves.toBe('solicitud-resuelta');
    await expect(codigo(plazos.rechazar(admin, undefined, solicitud.id, { motivo: 'Tarde' }))).resolves.toBe('solicitud-resuelta');
    await expect(codigo(plazos.cancelar(e.tutor, solicitud.id))).resolves.toBe('solicitud-resuelta');
    // La actividad no cambió (seleccionados): ni el original ni el vigente general.
    expect(await actividadDe(act.id)).toMatchObject({ fechaVencimiento: original, vencimientoVigente: original });

    // Quien recibe el plazo entrega (también pasa la guardia previa a multer); el otro, no.
    await expect(entregas.comprobarEnvioPrevio(a!.estudianteId, act.id, new Date())).resolves.toMatchObject({ matriculaId: a!.matriculaId });
    await expect(codigo(entregas.comprobarEnvioPrevio(b!.estudianteId, act.id, new Date()))).resolves.toBe('actividad-cerrada');
    const r = await enviar(a!, act.id, 1);
    expect(r.intento).toMatchObject({ numero: 2, plazoAplicado: { iso: aprobada.solicitud.nuevaFecha.iso } });
    expect(r.actividad).toMatchObject({ plazoExtendido: true, estado: 'entregada', fechaVencimiento: { iso: aprobada.solicitud.nuevaFecha.iso }, vencimientoOriginal: { iso: original.toISOString() } });
    // D-170: el plazo no da intentos extra.
    await expect(codigo(enviar(a!, act.id, 2))).resolves.toBe('intentos-agotados');
    await expect(codigo(enviar(b!, act.id, 0))).resolves.toBe('actividad-cerrada');
    expect(await miActividad(b!, e.cursoId, act.id)).toMatchObject({ plazoExtendido: false, disponibilidad: 'cerrada', estado: 'vencida', puedeEntregar: false });
    expect(await miActividad(a!, e.cursoId, act.id)).toMatchObject({ plazoExtendido: true, disponibilidad: 'abierta' });

    // Vista del tutor: plazo y estado por fila.
    const resumen = await entregas.resumenDeActividad(act.id, { tipo: 'tutor', usuarioId: e.tutor.id });
    expect(resumen.actividad).toMatchObject({ vencimientoOriginal: { iso: original.toISOString() }, fechaVencimiento: { iso: original.toISOString() } });
    expect(resumen.sujetos.find((s) => s.matriculaId === a!.matriculaId)).toMatchObject({ plazoExtendido: true, estado: 'entregada', plazo: { iso: aprobada.solicitud.nuevaFecha.iso } });
    expect(resumen.sujetos.find((s) => s.matriculaId === b!.matriculaId)).toMatchObject({ plazoExtendido: false, estado: 'vencida' });
    const vistaPlazos = await plazos.deActividad(act.id, { tipo: 'tutor', usuarioId: e.tutor.id });
    expect(vistaPlazos.sujetos.find((s) => s.matriculaId === a!.matriculaId)).toMatchObject({ extendido: true, abierto: true });
    expect(vistaPlazos.solicitudes).toHaveLength(1);
  });

  // ------------------------------------------------------------------------------- validaciones

  it('validaciones de la solicitud: forma, destinatarios, fecha futura y monotonía (D-172, D-174)', async () => {
    const e = await escenario(1, 6);
    const [a] = e.estudiantes;
    const ajena = await escenario(1, 31);
    const act = await publicada(e);
    const ok = pedir({ matriculaIds: [a!.matriculaId] });
    const falla = (extra: Partial<SolicitudPlazoDto>) => codigo(plazos.solicitar(e.tutor, act.id, { ...ok, ...extra }));
    await expect(falla({ tipo: 'extension', alcance: 'todos', matriculaIds: [] })).resolves.toBe('alcance-invalido'); // D-172
    await expect(falla({ nuevaFecha: '2026-02-30T10:00' })).resolves.toBe('fecha-invalida');
    await expect(falla({ motivo: '  ab ' })).resolves.toBe('motivo-obligatorio');
    await expect(falla({ matriculaIds: [] })).resolves.toBe('destinatarios-invalidos');
    await expect(falla({ matriculaIds: ['inexistente'] })).resolves.toBe('destinatarios-invalidos');
    await expect(falla({ matriculaIds: [ajena.estudiantes[0]!.matriculaId] })).resolves.toBe('destinatarios-invalidos'); // matrícula de otro curso
    await expect(falla({ matriculaIds: [a!.matriculaId], grupoIds: ['g'] })).resolves.toBe('destinatarios-invalidos'); // individual: sin grupos
    await expect(falla({ tipo: 'reapertura', alcance: 'todos', matriculaIds: [a!.matriculaId] })).resolves.toBe('destinatarios-invalidos');
    await expect(falla({ nuevaFecha: en(-HORA) })).resolves.toBe('fecha-pasada');
    // Monotonía: la actividad sigue abierta hasta mañana; «todos» exige superar el plazo general.
    await expect(falla({ tipo: 'reapertura', alcance: 'todos', matriculaIds: [], nuevaFecha: en(HORA) })).resolves.toBe('fecha-no-posterior');
    // Con una concesión aprobada, otra igual o menor al mismo estudiante no se acepta (nada se acorta).
    const tres = en(3 * DIA);
    const concedida = await plazos.conceder(admin, undefined, act.id, { ...ok, nuevaFecha: tres });
    expect(concedida.solicitud).toMatchObject({ estado: 'aprobada', directa: true });
    await expect(falla({ nuevaFecha: en(2 * DIA) })).resolves.toBe('fecha-no-posterior');
    await expect(falla({ nuevaFecha: tres })).resolves.toBe('fecha-no-posterior');
    await expect(codigo(plazos.conceder(admin, undefined, act.id, { ...ok, nuevaFecha: en(2 * DIA) }))).resolves.toBe('fecha-no-posterior');
    const mayor = await plazos.solicitar(e.tutor, act.id, { ...ok, nuevaFecha: en(4 * DIA) });
    expect(mayor.solicitud.estado).toBe('pendiente');
    // Una actividad aún no visible no admite plazos (se editan sus fechas).
    const programada = await publicada(e, { fechaPublicacion: en(2 * HORA), fechaVencimiento: en(DIA) });
    await expect(codigo(plazos.solicitar(e.tutor, programada.id, ok))).resolves.toBe('actividad-no-visible');
    const borrador = await actividades.crear(e.tutor, e.asignaturaId, dto());
    await expect(codigo(plazos.solicitar(e.tutor, borrador.id, ok))).resolves.toBe('actividad-no-visible');
  });

  it('D-174: aprobar vuelve a comprobar la fecha y la monotonía; una fecha ya pasada o superada es 409 y la solicitud sigue pendiente', async () => {
    const e = await escenario(1, 7);
    const [a] = e.estudiantes;
    const act = await publicada(e);
    const p1 = (await plazos.solicitar(e.tutor, act.id, pedir({ matriculaIds: [a!.matriculaId], nuevaFecha: en(2 * DIA) }))).solicitud;
    const p2 = (await plazos.solicitar(e.tutor, act.id, pedir({ matriculaIds: [a!.matriculaId], nuevaFecha: en(3 * DIA) }))).solicitud;
    await expect(codigo(plazos.aprobar(admin, undefined, p1.id, {}, new Date(Date.now() + 5 * DIA)))).resolves.toBe('fecha-pasada');
    await plazos.aprobar(admin, undefined, p2.id, {});
    await expect(codigo(plazos.aprobar(admin, undefined, p1.id, {}))).resolves.toBe('fecha-no-posterior');
    const rechazada = await plazos.rechazar(admin, undefined, p1.id, { motivo: 'Ya tiene un plazo mayor' });
    expect(rechazada.solicitud).toMatchObject({ estado: 'rechazada', motivoResolucion: 'Ya tiene un plazo mayor' });
    expect(await auditorias('plazo.rechazado', p1.id)).toBe(1);
  });

  it('cancelar solo la propia y pendiente; resolver una ya resuelta es un conflicto; dos aprobaciones a la vez dejan una sola (concurrencia)', async () => {
    const e = await escenario(1, 8);
    const [a] = e.estudiantes;
    const act = await publicada(e);
    const s = (await plazos.solicitar(e.tutor, act.id, pedir({ matriculaIds: [a!.matriculaId] }))).solicitud;
    const cancelada = await plazos.cancelar(e.tutor, s.id);
    expect(cancelada.solicitud).toMatchObject({ estado: 'cancelada', origenCancelacion: 'usuario' });
    expect(cancelada.solicitud.canceladaEn).not.toBeNull();
    expect(await auditorias('plazo.cancelado', s.id)).toBe(1);
    await expect(codigo(plazos.cancelar(e.tutor, s.id))).resolves.toBe('solicitud-resuelta');
    await expect(codigo(plazos.aprobar(admin, undefined, s.id, {}))).resolves.toBe('solicitud-resuelta');
    await expect(codigo(plazos.cancelar(e.tutor, 'no-existe'))).resolves.toBe('no-encontrado');

    const carrera = (await plazos.solicitar(e.tutor, act.id, pedir({ matriculaIds: [a!.matriculaId], nuevaFecha: en(5 * DIA) }))).solicitud;
    const resultados = await Promise.allSettled([plazos.aprobar(admin, undefined, carrera.id, {}), plazos.aprobar(admin, [base.programaId!], carrera.id, {})]);
    expect(codigos(resultados).sort()).toEqual(['ok', 'solicitud-resuelta']);
    expect(await auditorias('plazo.aprobado', carrera.id)).toBe(1);
    expect((await plazos.listar(undefined, 'cancelada')).solicitudes.map((x) => x.id)).toContain(s.id);
    expect((await plazos.listar([base.programaId!], 'aprobada')).solicitudes.map((x) => x.id)).toContain(carrera.id);
  });

  // ------------------------------------------------------------------------------- estado del curso y D-171

  it('estado del curso: Suspendido no admite pedir, aprobar ni conceder (409; D-179 sí permite rechazar o cancelar lo pendiente), Cancelado es 404 para el tutor y solo consulta para administración (D-159, D-140)', async () => {
    const e = await escenario(1, 9);
    const [a] = e.estudiantes;
    const act = await publicada(e);
    const pedido = pedir({ matriculaIds: [a!.matriculaId] });
    const pendiente = (await plazos.solicitar(e.tutor, act.id, pedido)).solicitud;
    await prisma.convocatoria.update({ where: { id: e.convocatoriaId }, data: { estado: 'suspendida', estadoAnterior: 'en_curso' } });
    await expect(codigo(plazos.solicitar(e.tutor, act.id, pedido))).resolves.toBe('plazos-solo-lectura');
    await expect(codigo(plazos.aprobar(admin, undefined, pendiente.id, {}))).resolves.toBe('plazos-solo-lectura');
    await expect(codigo(plazos.conceder(admin, undefined, act.id, pedido))).resolves.toBe('plazos-solo-lectura');
    const lectura = await plazos.deActividad(act.id, { tipo: 'tutor', usuarioId: e.tutor.id });
    expect(lectura.permisos).toMatchObject({ solicitar: false });
    expect(lectura.aviso).toContain('solo consulta');
    // D-179: Suspendido permite cancelar la propia (tutor) y rechazar (gestión), pero no aprobar.
    expect(lectura.solicitudes.find((x) => x.id === pendiente.id)).toMatchObject({ puedeCancelar: true, puedeAprobar: false, puedeRechazar: false });
    expect((await plazos.deActividad(act.id, { tipo: 'gestion', usuarioId: admin.id })).solicitudes.find((x) => x.id === pendiente.id)).toMatchObject({ puedeCancelar: false, puedeAprobar: false, puedeRechazar: true });
    await prisma.convocatoria.update({ where: { id: e.convocatoriaId }, data: { estado: 'en_curso', estadoAnterior: null } });
    await convocatorias.cambiarEstado(admin, e.convocatoriaId, 'cancelar', 'Error');
    await expect(codigo(plazos.solicitar(e.tutor, act.id, pedido))).resolves.toBe('no-encontrado');
    await expect(codigo(plazos.deActividad(act.id, { tipo: 'tutor', usuarioId: e.tutor.id }))).resolves.toBe('no-encontrado');
    await expect(codigo(plazos.cancelar(e.tutor, pendiente.id))).resolves.toBe('no-encontrado');
    expect((await plazos.deActividad(act.id, { tipo: 'gestion', usuarioId: admin.id })).solicitudes).toHaveLength(1);
    await expect(codigo(plazos.aprobar(admin, undefined, pendiente.id, {}))).resolves.toBe('plazos-solo-lectura');
  });

  it('D-171: con las calificaciones publicadas no se solicita ni se concede; D-176: pendientes o plazos individuales abiertos impiden publicar', async () => {
    const e = await escenario(2, 10);
    const [a, b] = e.estudiantes;
    const act = await publicada(e);
    await vencer(act.id);
    await calificaciones.registrarSinEntrega(e.tutor, act.id, { todos: true });
    // Pendiente: no se publica; cancelada, sí.
    const pend = (await plazos.solicitar(e.tutor, act.id, pedir({ matriculaIds: [a!.matriculaId] }))).solicitud;
    await expect(codigo(calificaciones.publicar(e.tutor, act.id))).resolves.toBe('plazos-abiertos');
    await plazos.cancelar(e.tutor, pend.id);
    await calificaciones.publicar(e.tutor, act.id);
    await expect(codigo(plazos.solicitar(e.tutor, act.id, pedir({ matriculaIds: [a!.matriculaId] })))).resolves.toBe('calificaciones-publicadas');
    await expect(codigo(plazos.conceder(admin, undefined, act.id, pedir({ matriculaIds: [a!.matriculaId] })))).resolves.toBe('calificaciones-publicadas');
    const vista = await plazos.deActividad(act.id, { tipo: 'tutor', usuarioId: e.tutor.id });
    expect(vista.permisos).toMatchObject({ solicitar: false });
    expect(vista.actividad.calificacionesPublicadas).toBe(true);

    // Plazo individual aprobado y todavía abierto: tampoco se publica.
    const act2 = await publicada(e);
    await vencer(act2.id);
    await calificaciones.registrarSinEntrega(e.tutor, act2.id, { matriculaId: b!.matriculaId });
    await plazos.conceder(admin, undefined, act2.id, pedir({ matriculaIds: [a!.matriculaId] }));
    await expect(codigo(calificaciones.publicar(e.tutor, act2.id))).resolves.toBe('plazos-abiertos');
  });

  // ------------------------------------------------------------------------------- grupal

  it('grupal: el plazo es del grupo (D-169); quien cambia de grupo toma el plazo del nuevo', async () => {
    const e = await escenario(3, 11);
    const [a, b, c] = e.estudiantes;
    const cj = await conjuntoDe(e, 2);
    const [g1, g2] = cj.grupos.map((g) => g.id);
    await grupos.asignar(e.tutor, g1!, { matriculaId: a!.matriculaId });
    await grupos.asignar(e.tutor, g1!, { matriculaId: b!.matriculaId });
    await grupos.asignar(e.tutor, g2!, { matriculaId: c!.matriculaId });
    const act = await publicada(e, { modalidad: 'grupal', conjuntoId: cj.id, intentosMaximos: 3, fechaPublicacion: en(-2 * HORA), fechaVencimiento: en(HORA) });
    await vencer(act.id);
    const pedido = pedir({ tipo: 'reapertura', grupoIds: [g1!] });
    await expect(codigo(plazos.solicitar(e.tutor, act.id, { ...pedido, grupoIds: [], matriculaIds: [a!.matriculaId] }))).resolves.toBe('destinatarios-invalidos'); // grupal: grupos, no estudiantes
    const otro = await conjuntoDe(e, 1);
    await expect(codigo(plazos.solicitar(e.tutor, act.id, { ...pedido, grupoIds: [otro.grupos[0]!.id] }))).resolves.toBe('destinatarios-invalidos'); // grupo de otro conjunto
    const s = (await plazos.solicitar(e.tutor, act.id, pedido)).solicitud;
    expect(s.destinatarios).toEqual([expect.objectContaining({ tipo: 'grupo', grupoId: g1, nombre: 'Grupo 1' })]);
    await plazos.aprobar(admin, undefined, s.id, {});
    // Con destinatarios guardados (aunque aún sin intentos) no se cambia la modalidad ni el conjunto.
    const d = await actividades.detalleParaGestion(act.id, undefined);
    await expect(codigo(actividades.editar(e.tutor, act.id, dto({ titulo: act.titulo, fechaPublicacion: d.fechaPublicacion.local, fechaVencimiento: d.fechaVencimiento.local, modalidad: 'individual', motivo: 'Cambio' })))).resolves.toBe('modalidad-no-editable');

    // Integrantes del grupo 1 entregan tras vencer; el grupo 2, no.
    await expect(codigo(enviar(c!, act.id, 0))).resolves.toBe('actividad-cerrada');
    const r1 = await enviar(a!, act.id, 0);
    expect(r1.intento.plazoAplicado.iso).toBe(s.nuevaFecha.iso);
    expect((await entregas.detalleParaEstudiante(b!.estudianteId, act.id))).toMatchObject({ plazoExtendido: true, puedeEntregar: true });
    // B pasa al grupo 2: toma su plazo (cerrado). C pasa al grupo 1: toma el del grupo 1 y cuenta sus intentos (D-144).
    const pert = (m: string) => prisma.pertenenciaGrupo.findFirstOrThrow({ where: { matriculaId: m, fechaFin: null } }).then((p) => p.id);
    await grupos.mover(e.tutor, await pert(b!.matriculaId), { grupoDestinoId: g2!, motivo: 'Reubicación' });
    await grupos.mover(e.tutor, await pert(c!.matriculaId), { grupoDestinoId: g1!, motivo: 'Reubicación' });
    await expect(codigo(entregas.comprobarEnvioPrevio(b!.estudianteId, act.id, new Date()))).resolves.toBe('actividad-cerrada');
    await expect(codigo(enviar(b!, act.id, 0))).resolves.toBe('actividad-cerrada');
    expect(await miActividad(b!, e.cursoId, act.id)).toMatchObject({ plazoExtendido: false, puedeEntregar: false });
    const r2 = await enviar(c!, act.id, 1);
    expect(r2.intento).toMatchObject({ numero: 2, plazoAplicado: { iso: s.nuevaFecha.iso } });
    // «Sin entrega»: el grupo 2 (sin plazo) sí; el grupo 1 ya entregó.
    expect(await calificaciones.registrarSinEntrega(e.tutor, act.id, { todos: true })).toEqual({ registradas: 1, omitidas: 1 });
    const resumen = await entregas.resumenDeActividad(act.id, { tipo: 'tutor', usuarioId: e.tutor.id });
    expect(resumen.sujetos.find((x) => x.grupoId === g1)).toMatchObject({ plazoExtendido: true, estado: 'entregada' });
    expect(resumen.sujetos.find((x) => x.grupoId === g2)).toMatchObject({ plazoExtendido: false, estado: 'vencida' });
  });

  // ------------------------------------------------------------------------------- reapertura para todos

  it('reapertura para todos: `reabierta` en el ciclo siguiente, el cierre automático del plazo vigente es idempotente y el vencimiento original no cambia', async () => {
    const e = await escenario(2, 14);
    const [a, b] = e.estudiantes;
    const act = await publicada(e, { fechaPublicacion: en(-2 * HORA), fechaVencimiento: en(HORA), intentosMaximos: 1 });
    await vencer(act.id);
    const original = (await actividadDe(act.id)).fechaVencimiento;
    await actividades.registrarDisponibilidad();
    const cierre1 = await prisma.cambioDisponibilidadActividad.findFirstOrThrow({ where: { actividadId: act.id, tipo: 'cerrada', ciclo: 1 } });
    expect(cierre1.efectivoEn.getTime()).toBe(original.getTime());
    await expect(codigo(enviar(a!, act.id, 0))).resolves.toBe('actividad-cerrada');

    const nueva = en(2 * DIA);
    const r = await plazos.conceder(admin, undefined, act.id, pedir({ tipo: 'reapertura', alcance: 'todos', nuevaFecha: nueva }));
    expect(r.solicitud).toMatchObject({ estado: 'aprobada', directa: true, alcance: 'todos', destinatarios: [] });
    expect(await auditorias('plazo.concedido', r.solicitud.id)).toBe(1);
    expect(await auditorias('plazo.solicitado', r.solicitud.id)).toBe(0);
    const despues = await actividadDe(act.id);
    expect(despues.fechaVencimiento.getTime()).toBe(original.getTime()); // el original no cambia
    expect(despues.vencimientoVigente.toISOString()).toBe(r.solicitud.nuevaFecha.iso);
    expect(despues.version).toBeGreaterThan(1);
    const detalle = await actividades.detalleParaGestion(act.id, undefined);
    expect(detalle).toMatchObject({ vencimientoVigente: { iso: r.solicitud.nuevaFecha.iso }, fechaVencimiento: { iso: original.toISOString() }, disponibilidad: 'abierta' });
    expect(detalle.registroDisponibilidad.map((c) => [c.tipo, c.ciclo])).toEqual(expect.arrayContaining([['cerrada', 1], ['reabierta', 2]]));
    expect(detalle.historial[0]).toMatchObject({ campos: ['vencimientoVigente'], motivo: MOTIVO });
    // Todos entregan hasta el nuevo plazo; el intento queda con ese plazo aplicado, sin intentos extra (maximos 1).
    expect((await enviar(a!, act.id, 0)).intento.plazoAplicado.iso).toBe(r.solicitud.nuevaFecha.iso);
    await expect(codigo(enviar(a!, act.id, 1))).resolves.toBe('intentos-agotados');
    expect((await enviar(b!, act.id, 0)).actividad).toMatchObject({ plazoExtendido: true });
    // Ampliar el plazo no es una edición: la vista del estudiante no marca «actualizada».
    expect((await entregas.detalleParaEstudiante(a!.estudianteId, act.id)).actualizadaEn).toBeNull();

    // El registro automático no escribe un segundo «abierta» ni «cerrada» del ciclo 2 mientras el plazo siga vigente; luego, una sola vez.
    await actividades.registrarDisponibilidad();
    await actividades.registrarDisponibilidad();
    const registro = () => prisma.cambioDisponibilidadActividad.findMany({ where: { actividadId: act.id }, orderBy: [{ ciclo: 'asc' }, { efectivoEn: 'asc' }] });
    expect((await registro()).map((c) => [c.tipo, c.ciclo])).toEqual(expect.arrayContaining([['reabierta', 2]]));
    expect((await registro()).filter((c) => c.ciclo === 2).map((c) => c.tipo)).toEqual(['reabierta']);
    const pasado = new Date(Date.now() - 1000);
    await prisma.actividad.update({ where: { id: act.id }, data: { vencimientoVigente: pasado } });
    await actividades.registrarDisponibilidad();
    await actividades.registrarDisponibilidad();
    const ciclo2 = (await registro()).filter((c) => c.ciclo === 2);
    expect(ciclo2.map((c) => c.tipo).sort()).toEqual(['cerrada', 'reabierta']);
    expect(ciclo2.find((c) => c.tipo === 'cerrada')!.efectivoEn.getTime()).toBe(pasado.getTime());
    // D-171 no aplica (sin calificaciones publicadas): se puede reabrir otra vez, ahora en el ciclo 3.
    const otra = await plazos.conceder(admin, [base.programaId!], act.id, pedir({ tipo: 'reapertura', alcance: 'todos', nuevaFecha: en(4 * DIA) }));
    expect(otra.solicitud.vencimientoAnterior?.iso).toBe(pasado.toISOString());
    expect((await registro()).filter((c) => c.ciclo === 3).map((c) => c.tipo)).toEqual(['reabierta']);
  });

  it('extensión para todos con la actividad abierta: `extendida` en el mismo ciclo (puede repetirse); editar fechas sigue sin permitirse', async () => {
    const e = await escenario(1, 16);
    const act = await publicada(e);
    const original = (await actividadDe(act.id)).fechaVencimiento;
    await expect(codigo(plazos.conceder(admin, undefined, act.id, pedir({ tipo: 'reapertura', alcance: 'todos', nuevaFecha: en(HORA) })))).resolves.toBe('fecha-no-posterior');
    const uno = await plazos.conceder(admin, undefined, act.id, pedir({ tipo: 'reapertura', alcance: 'todos', nuevaFecha: en(3 * DIA) }));
    const dos = await plazos.conceder(admin, undefined, act.id, pedir({ tipo: 'reapertura', alcance: 'todos', nuevaFecha: en(5 * DIA) }));
    expect(dos.solicitud.vencimientoAnterior?.iso).toBe(uno.solicitud.nuevaFecha.iso);
    const registro = await prisma.cambioDisponibilidadActividad.findMany({ where: { actividadId: act.id }, orderBy: [{ efectivoEn: 'asc' }] });
    expect(registro.map((c) => [c.tipo, c.ciclo])).toEqual(expect.arrayContaining([['publicada', 1], ['abierta', 1], ['extendida', 1]]));
    expect(registro.filter((c) => c.tipo === 'extendida')).toHaveLength(2);
    expect(registro.some((c) => c.ciclo > 1)).toBe(false);
    expect((await actividadDe(act.id)).fechaVencimiento.getTime()).toBe(original.getTime());
    // Las fechas de una actividad visible no se editan aquí; repetir las originales no es un cambio; el vigente no se toca.
    const d = await actividades.detalleParaGestion(act.id, undefined);
    const base2 = { titulo: act.titulo, fechaPublicacion: act.fechaPublicacion.local, motivo: 'Aclaración' };
    await expect(codigo(actividades.editar(e.tutor, act.id, dto({ ...base2, fechaVencimiento: en(9 * DIA) })))).resolves.toBe('fechas-no-editables');
    await actividades.editar(e.tutor, act.id, dto({ ...base2, descripcion: 'Texto nuevo', fechaVencimiento: d.fechaVencimiento.local }));
    expect((await actividadDe(act.id)).vencimientoVigente.toISOString()).toBe(dos.solicitud.nuevaFecha.iso);
    // Antes de ser visible el vigente sigue al vencimiento.
    const prog = await publicada(e, { fechaPublicacion: en(3 * HORA), fechaVencimiento: en(DIA) });
    const nuevaProg = await actividades.editar(e.tutor, prog.id, dto({ titulo: prog.titulo, fechaPublicacion: en(3 * HORA), fechaVencimiento: en(2 * DIA), motivo: 'Se amplía' }));
    expect((await actividadDe(prog.id)).vencimientoVigente.getTime()).toBe((await actividadDe(prog.id)).fechaVencimiento.getTime());
    expect(nuevaProg.vencimientoVigente.iso).toBe(nuevaProg.fechaVencimiento.iso);
  });

  // ------------------------------------------------------------------------------- «Sin entrega» (D-162, D-177)

  it('«Sin entrega» omite a quien tiene plazo vigente; D-177: se extiende a quien ya tiene 0 sin publicar y, si entrega, el tutor recalifica', async () => {
    const e = await escenario(2, 17);
    const [a, b] = e.estudiantes;
    const act = await publicada(e);
    await vencer(act.id);
    await plazos.conceder(admin, undefined, act.id, pedir({ matriculaIds: [a!.matriculaId] }));
    await expect(codigo(calificaciones.registrarSinEntrega(e.tutor, act.id, { matriculaId: a!.matriculaId }))).resolves.toBe('plazo-vigente');
    expect(await calificaciones.registrarSinEntrega(e.tutor, act.id, { todos: true })).toEqual({ registradas: 1, omitidas: 1 });
    expect(await prisma.entrega.count({ where: { actividadId: act.id, matriculaId: a!.matriculaId } })).toBe(0); // ni siquiera se crea la fila
    const resumen = await entregas.resumenDeActividad(act.id, { tipo: 'tutor', usuarioId: e.tutor.id });
    expect(resumen.calificaciones.puedeRegistrarSinEntrega).toBe(true);

    // D-177: B ya tiene su «Sin entrega»; se le extiende el plazo (aviso) y entrega.
    const conceder = await plazos.conceder(admin, undefined, act.id, pedir({ matriculaIds: [b!.matriculaId] }));
    expect(conceder.avisos).toHaveLength(1);
    expect(conceder.avisos[0]).toContain('Pruebas de plazos');
    expect(conceder.avisos[0]).toContain('Sin entrega');
    const r = await enviar(b!, act.id, 0);
    const entregaId = (await prisma.entrega.findFirstOrThrow({ where: { actividadId: act.id, matriculaId: b!.matriculaId } })).id;
    await expect(codigo(calificaciones.calificar(e.tutor, entregaId, { intentoId: r.intento.id, nota: 85 }))).resolves.toBe('motivo-obligatorio'); // reemplazar un «Sin entrega»
    const c = await calificaciones.calificar(e.tutor, entregaId, { intentoId: r.intento.id, nota: 85, motivo: 'Entregó con la extensión' });
    expect(c).toMatchObject({ nota: 85, sinEntrega: false, intentoNumero: 1 });
  });
  it('concurrencia: un envío y la aprobación de su plazo a la vez: entra con el plazo nuevo o falla limpio, sin bloqueos', async () => {
    for (let i = 0; i < 3; i += 1) {
      const e = await escenario(1, 18 + i);
      const [a] = e.estudiantes;
      const act = await publicada(e);
      await vencer(act.id);
      const s = (await plazos.solicitar(e.tutor, act.id, pedir({ matriculaIds: [a!.matriculaId] }))).solicitud;
      const r = await Promise.allSettled([enviar(a!, act.id, 0), plazos.aprobar(admin, undefined, s.id, {})]);
      const [envio, aprobacion] = codigos(r);
      expect(aprobacion).toBe('ok');
      expect(['ok', 'actividad-cerrada']).toContain(envio);
      if (envio !== 'ok') await expect(enviar(a!, act.id, 0)).resolves.toBeDefined();
      expect(await prisma.intentoEntrega.count({ where: { entrega: { actividadId: act.id } } })).toBe(1);
    }
  });

  // ------------------------------------------------------------------------------- revisión de la fase C (D-179, D-180)

  it('D-179: al finalizar el curso, el sistema cancela las solicitudes pendientes (con auditoría) y después se publican las calificaciones', async () => {
    const e = await escenario(2, 40);
    const [a, b] = e.estudiantes;
    const act = await publicada(e);
    await vencer(act.id);
    await calificaciones.registrarSinEntrega(e.tutor, act.id, { todos: true });
    // `a` ya tiene un plazo individual aprobado y abierto; `b`, una solicitud pendiente.
    await plazos.conceder(admin, undefined, act.id, pedir({ matriculaIds: [a!.matriculaId] }));
    const pend = (await plazos.solicitar(e.tutor, act.id, pedir({ matriculaIds: [b!.matriculaId] }))).solicitud;
    await expect(codigo(calificaciones.publicar(e.tutor, act.id))).resolves.toBe('plazos-abiertos');

    await convocatorias.cambiarEstado(admin, e.convocatoriaId, 'cerrar');
    const fila = await prisma.solicitudPlazo.findUniqueOrThrow({ where: { id: pend.id } });
    expect(fila).toMatchObject({ estado: 'cancelada', origenCancelacion: 'sistema', canceladoPorId: null });
    expect(fila.canceladoEn).not.toBeNull();
    expect(await auditorias('plazo.cancelado', pend.id)).toBe(1);
    // Curso Finalizado: ni la pendiente cancelada ni el plazo individual aún abierto de `a` bloquean la publicación.
    await calificaciones.publicar(e.tutor, act.id);
    expect((await actividadDe(act.id)).calificacionesPublicadasEn).not.toBeNull();
  });

  it('D-179: al cancelar el curso también se cancelan las pendientes por el sistema; solo las de ese curso', async () => {
    const e = await escenario(1, 42);
    const otro = await escenario(1, 43);
    const [a] = e.estudiantes;
    const act = await publicada(e);
    const actOtro = await publicada(otro);
    const pend = (await plazos.solicitar(e.tutor, act.id, pedir({ matriculaIds: [a!.matriculaId] }))).solicitud;
    const pendOtro = (await plazos.solicitar(otro.tutor, actOtro.id, pedir({ matriculaIds: [otro.estudiantes[0]!.matriculaId] }))).solicitud;
    await convocatorias.cambiarEstado(admin, e.convocatoriaId, 'cancelar', 'Error de carga');
    expect(await prisma.solicitudPlazo.findUniqueOrThrow({ where: { id: pend.id } })).toMatchObject({ estado: 'cancelada', origenCancelacion: 'sistema' });
    expect((await prisma.solicitudPlazo.findUniqueOrThrow({ where: { id: pendOtro.id } })).estado).toBe('pendiente');
    expect(await auditorias('plazo.cancelado', pend.id)).toBe(1);
  });

  it('D-179: con el curso Suspendido se rechaza (gestión) o se cancela (tutor, la propia) lo pendiente; no se aprueba, solicita ni concede', async () => {
    const e = await escenario(3, 45);
    const [a, b, c] = e.estudiantes;
    const act = await publicada(e);
    const p1 = (await plazos.solicitar(e.tutor, act.id, pedir({ matriculaIds: [a!.matriculaId] }))).solicitud;
    const p2 = (await plazos.solicitar(e.tutor, act.id, pedir({ matriculaIds: [b!.matriculaId] }))).solicitud;
    const p3 = (await plazos.solicitar(e.tutor, act.id, pedir({ matriculaIds: [c!.matriculaId] }))).solicitud;
    await prisma.convocatoria.update({ where: { id: e.convocatoriaId }, data: { estado: 'suspendida', estadoAnterior: 'en_curso' } });
    await expect(codigo(plazos.aprobar(admin, undefined, p1.id, {}))).resolves.toBe('plazos-solo-lectura');
    await expect(codigo(plazos.solicitar(e.tutor, act.id, pedir({ matriculaIds: [a!.matriculaId] })))).resolves.toBe('plazos-solo-lectura');
    await expect(codigo(plazos.conceder(admin, undefined, act.id, pedir({ matriculaIds: [a!.matriculaId] })))).resolves.toBe('plazos-solo-lectura');
    await expect(codigo(plazos.rechazar(admin, undefined, p1.id, { motivo: '' }))).resolves.toBe('motivo-obligatorio');
    expect((await plazos.rechazar(admin, undefined, p1.id, { motivo: 'El curso está suspendido' })).solicitud.estado).toBe('rechazada');
    const cancelada = (await plazos.cancelar(e.tutor, p2.id)).solicitud;
    expect(cancelada).toMatchObject({ estado: 'cancelada', origenCancelacion: 'usuario' });
    // Lo cancelado o rechazado ya no se resuelve; lo pendiente sigue sin poder aprobarse.
    await expect(codigo(plazos.aprobar(admin, undefined, p3.id, {}))).resolves.toBe('plazos-solo-lectura');
    expect((await prisma.solicitudPlazo.findUniqueOrThrow({ where: { id: p3.id } })).estado).toBe('pendiente');
    expect(await auditorias('plazo.rechazado', p1.id)).toBe(1);
    expect(await auditorias('plazo.cancelado', p2.id)).toBe(1);
  });

  it('D-180: quien concede directamente deja sin efecto sus solicitudes pendientes en esa actividad (cancelación del sistema con auditoría)', async () => {
    const e = await escenario(2, 60);
    const [a, b] = e.estudiantes;
    const act = await publicada(e);
    const otraAct = await publicada(e);
    const propia = (data: object) =>
      prisma.solicitudPlazo.create({
        data: { actividadId: act.id, tipo: 'extension', alcance: 'seleccionados', nuevaFecha: new Date(Date.now() + 2 * DIA), motivo: MOTIVO, solicitadoPorId: admin.id, ...data, } as never,
        select: { id: true },
      });
    const mia = await propia({});
    await prisma.destinatarioPlazo.create({ data: { solicitudId: mia.id, actividadId: act.id, modalidad: 'individual', matriculaId: a!.matriculaId } });
    const miaEnOtra = await prisma.solicitudPlazo.create({
      data: { actividadId: otraAct.id, tipo: 'reapertura', alcance: 'todos', nuevaFecha: new Date(Date.now() + 2 * DIA), motivo: MOTIVO, solicitadoPorId: admin.id },
      select: { id: true },
    });
    const deTutor = (await plazos.solicitar(e.tutor, act.id, pedir({ matriculaIds: [b!.matriculaId] }))).solicitud;

    const r = await plazos.conceder(admin, undefined, act.id, pedir({ matriculaIds: [a!.matriculaId] }));
    expect(r.solicitud).toMatchObject({ estado: 'aprobada', directa: true });
    expect(await prisma.solicitudPlazo.findUniqueOrThrow({ where: { id: mia.id } })).toMatchObject({ estado: 'cancelada', origenCancelacion: 'sistema', canceladoPorId: null });
    expect(await auditorias('plazo.cancelado', mia.id)).toBe(1);
    expect(await auditorias('plazo.concedido', r.solicitud.id)).toBe(1);
    // Otra actividad y solicitudes de otras personas no se tocan.
    expect((await prisma.solicitudPlazo.findUniqueOrThrow({ where: { id: miaEnOtra.id } })).estado).toBe('pendiente');
    expect((await prisma.solicitudPlazo.findUniqueOrThrow({ where: { id: deTutor.id } })).estado).toBe('pendiente');
  });

  it('la base: a una solicitud ya resuelta no se le agregan destinatarios, salvo la concesión directa de la misma transacción; el motivo de la resolución tiene 3 a 2000 caracteres', async () => {
    const e = await escenario(3, 63);
    const [a, b, c] = e.estudiantes;
    const act = await publicada(e);
    const datos = (data: object) => ({ actividadId: act.id, tipo: 'extension' as const, alcance: 'seleccionados' as const, nuevaFecha: new Date(Date.now() + 2 * DIA), motivo: MOTIVO, solicitadoPorId: e.tutor.id, ...data });
    const dest = (solicitudId: string, matriculaId: string) => ({ solicitudId, actividadId: act.id, modalidad: 'individual' as const, matriculaId });

    // Rechazada o cancelada: ya no admite destinatarios.
    const rechazada = await prisma.solicitudPlazo.create({ data: datos({ estado: 'rechazada', resueltoPorId: admin.id, resueltoEn: new Date(), motivoResolucion: 'No procede' }), select: { id: true } });
    await expect(prisma.destinatarioPlazo.create({ data: dest(rechazada.id, a!.matriculaId) })).rejects.toThrow(/ya resuelta o cancelada/);
    const cancelada = await prisma.solicitudPlazo.create({ data: datos({ estado: 'cancelada', canceladoPorId: e.tutor.id, origenCancelacion: 'usuario', canceladoEn: new Date() }), select: { id: true } });
    await expect(prisma.destinatarioPlazo.create({ data: dest(cancelada.id, a!.matriculaId) })).rejects.toThrow(/ya resuelta o cancelada/);
    // Aprobada (no directa) creada y poblada en la misma transacción: tampoco.
    await expect(
      prisma.$transaction(async (tx) => {
        const s = await tx.solicitudPlazo.create({ data: datos({ estado: 'aprobada', resueltoPorId: admin.id, resueltoEn: new Date() }), select: { id: true } });
        await tx.destinatarioPlazo.create({ data: dest(s.id, a!.matriculaId) });
      }),
    ).rejects.toThrow(/ya resuelta o cancelada/);
    // Pendiente: sí.
    const pendiente = await prisma.solicitudPlazo.create({ data: datos({}), select: { id: true } });
    await expect(prisma.destinatarioPlazo.create({ data: dest(pendiente.id, a!.matriculaId) })).resolves.toBeDefined();
    // Directa creada en la misma transacción: sí; otra transacción después: no.
    const directa = await prisma.$transaction(async (tx) => {
      const s = await tx.solicitudPlazo.create({ data: datos({ directa: true, estado: 'aprobada', solicitadoPorId: admin.id, resueltoPorId: admin.id, resueltoEn: new Date() }), select: { id: true } });
      await tx.destinatarioPlazo.create({ data: dest(s.id, b!.matriculaId) });
      return s;
    });
    await expect(prisma.destinatarioPlazo.create({ data: dest(directa.id, c!.matriculaId) })).rejects.toThrow(/ya resuelta o cancelada/);
    // Aprobar una pendiente tampoco abre la puerta a agregar destinatarios después.
    await prisma.solicitudPlazo.update({ where: { id: pendiente.id }, data: { estado: 'aprobada', resueltoPorId: admin.id, resueltoEn: new Date() } });
    await expect(prisma.destinatarioPlazo.create({ data: dest(pendiente.id, c!.matriculaId) })).rejects.toThrow(/ya resuelta o cancelada/);

    // Motivo de la resolución: de 3 a 2000 caracteres.
    const rechazo = (motivoResolucion: string) => prisma.solicitudPlazo.create({ data: datos({ estado: 'rechazada', resueltoPorId: admin.id, resueltoEn: new Date(), motivoResolucion }), select: { id: true } });
    await expect(rechazo('ab')).rejects.toThrow();
    await expect(rechazo('x'.repeat(2001))).rejects.toThrow();
    await expect(rechazo('x'.repeat(2000))).resolves.toBeDefined();
  });

  it('aviso (no rechazo) cuando la nueva fecha cae después del fin del curso, también al solicitar y al aprobar', async () => {
    const e = await escenario(3, 67);
    const [a, b, c] = e.estudiantes;
    const act = await publicada(e);
    const tarde = localEnZona(new Date('2027-03-01T15:00:00Z'));
    const aviso = (avisos: string[]) => avisos.filter((x) => x.includes('fecha de fin del curso'));
    const sol = await plazos.solicitar(e.tutor, act.id, pedir({ matriculaIds: [a!.matriculaId], nuevaFecha: tarde }));
    expect(aviso(sol.avisos)).toHaveLength(1);
    expect(aviso((await plazos.aprobar(admin, undefined, sol.solicitud.id, {})).avisos)).toHaveLength(1);
    expect(aviso((await plazos.conceder(admin, undefined, act.id, pedir({ matriculaIds: [b!.matriculaId], nuevaFecha: tarde }))).avisos)).toHaveLength(1);
    // Dentro de las fechas del curso: sin aviso.
    const dentro = await plazos.conceder(admin, undefined, act.id, pedir({ matriculaIds: [c!.matriculaId], nuevaFecha: en(4 * DIA) }));
    expect(aviso(dentro.avisos)).toHaveLength(0);
  });

  it('«Mis actividades» se ordena por el plazo efectivo del estudiante, no por el vencimiento general', async () => {
    const e = await escenario(1, 70);
    const [a] = e.estudiantes;
    const pronto = await publicada(e, { fechaVencimiento: en(DIA) });
    const luego = await publicada(e, { fechaVencimiento: en(2 * DIA) });
    const orden = async () => (await entregas.misActividades(a!.estudianteId)).cursos.find((c) => c.id === e.cursoId)!.asignaturas.flatMap((x) => x.actividades).map((x) => x.id);
    expect(await orden()).toEqual([pronto.id, luego.id]);
    await plazos.conceder(admin, undefined, pronto.id, pedir({ matriculaIds: [a!.matriculaId], nuevaFecha: en(5 * DIA) }));
    expect(await orden()).toEqual([luego.id, pronto.id]);
  });
});

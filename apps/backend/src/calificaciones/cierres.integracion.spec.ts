import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BadRequestException, ConflictException, ExecutionContext, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import dotenv from 'dotenv';
import { ArchivosService } from '../archivos/archivos.service.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { ConvocatoriasService } from '../convocatorias/convocatorias.service.js';
import { TutoresService } from '../cursos/tutores.service.js';
import { InstitucionService } from '../institucion/institucion.service.js';
import { MatriculasService } from '../matriculas/matriculas.service.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CalculoCalificacionesService } from './calculo.service.js';
import { ActividadesService } from '../actividades/actividades.service.js';
import { PlazosService } from '../actividades/plazos.service.js';
import { CalificacionesService } from '../actividades/calificaciones.service.js';
import { CalificacionesEvaluacionService } from '../evaluaciones/calificaciones.service.js';
import { EvaluacionesService } from '../evaluaciones/evaluaciones.service.js';
import { PlazosEvaluacionService } from '../evaluaciones/plazos-evaluacion.service.js';
import { AdminCierresCalificacionController, MisCalificacionesController, TutorCierresCalificacionController } from './cierres.controller.js';
import { CierresCalificacionService } from './cierres.service.js';
import { MisCalificacionesService } from './mis-calificaciones.service.js';
import { PlanesCalificacionService, type Quien } from './planes.service.js';
import { PlantillasCalificacionService } from './plantillas.service.js';

/**
 * Cierre, reapertura, versiones y bloqueo D-166 (§12.5, §12.7) contra la base local. Solo con PRUEBAS_BD=true:
 *   PRUEBAS_BD=true pnpm test -- cierres.integracion
 * Crea sus datos ficticios y los borra al terminar; la auditoría es inalterable y se conserva.
 */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

describeBd('Cierre, reapertura y versiones de calificaciones (base local)', () => {
  let prisma: PrismaService;
  let convocatorias: ConvocatoriasService;
  let tutoresSrv: TutoresService;
  let plantillas: PlantillasCalificacionService;
  let planes: PlanesCalificacionService;
  let servicio: CalculoCalificacionesService;
  let cierres: CierresCalificacionService;
  let mis: MisCalificacionesService;
  let califActividades: CalificacionesService;
  let evaluacionesSrv: EvaluacionesService;
  let actividadesSrv: ActividadesService;
  let califEvaluaciones: CalificacionesEvaluacionService;
  let plazosActividades: PlazosService;
  let plazosEvaluaciones: PlazosEvaluacionService;
  let carpeta: string;
  let admin: { id: string; direccionIp: string };
  const base: { facultadId?: string; programaId?: string; periodoId?: string } = {};
  const sufijo = randomBytes(4).toString('hex');
  const fijos: string[] = [];
  const plantillasCreadas: string[] = [];
  const postulacionesCreadas: string[] = [];
  let contador = 0;
  const DIA = 24 * 3_600_000;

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
      console.warn('Limpieza de cierres.integracion:', error instanceof Error ? error.message : error);
    }
  }

  const usuarioFijo = async (rol: 'tutor' | 'postulante', correo: string, nombres: string, numero: number) => {
    const u = await prisma.usuario.upsert({
      where: { correo },
      create: {
        tipoIdentificacion: 'cedula',
        numeroIdentificacion: `99000091${String(numero).padStart(2, '0')}`,
        nombres,
        apellidos: 'Pruebas de cierres de calificaciones',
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
    const estudianteId = await usuarioFijo('postulante', `estudiante.pruebas-cierres.${indice + 1}@correo.example`, `Estudiante${indice + 1}`, indice + 1);
    const p = await prisma.postulacion.create({ data: { convocatoriaId, postulanteId: estudianteId, estado: 'admitida', datosEnviados: {}, enviadaEn: new Date(), validadaEn: new Date() }, select: { id: true } });
    postulacionesCreadas.push(p.id);
    const cupo = await prisma.asignacionCupo.create({ data: { convocatoriaId, postulacionId: p.id, asignadoPorId: admin.id }, select: { id: true } });
    const archivo = await prisma.archivo.create({
      data: { claveAlmacenamiento: `cierres-${sufijo}-${randomBytes(6).toString('hex')}`, nombreOriginal: 'c.pdf', tamano: 1, formato: 'pdf', tipoMime: 'application/pdf', checksum: 'a'.repeat(64), subidoPorId: admin.id },
      select: { id: true },
    });
    const m = await prisma.matricula.create({
      data: { codigo: randomBytes(8).toString('hex').toUpperCase(), postulacionId: p.id, convocatoriaId, estudianteId, asignacionCupoId: cupo.id, responsableId: admin.id, comprobanteId: archivo.id },
      select: { id: true },
    });
    await prisma.historialMatricula.create({ data: { matriculaId: m.id, estadoAnterior: null, estadoNuevo: 'vigente', actorId: admin.id } });
    return { estudianteId, matriculaId: m.id };
  };

  const escenario = async (n = 1) => {
    contador += 1;
    const vista = await convocatorias.crear(admin, { nombre: `Cierres ${sufijo} ${contador}`, descripcion: 'Descripción de integración', programaId: base.programaId!, periodoId: base.periodoId!, cupos: 50 });
    await prisma.convocatoria.update({ where: { id: vista.id }, data: { estado: 'en_curso', ...FECHAS } });
    const curso = await prisma.curso.findUniqueOrThrow({ where: { convocatoriaId: vista.id } });
    const asignatura = await prisma.asignatura.create({ data: { cursoId: curso.id, nombre: 'Redacción' }, select: { id: true } });
    const tutorId = await usuarioFijo('tutor', 'tutor.pruebas-cierres@posgrado.example', 'Tutor', 50);
    await tutoresSrv.asignar(admin, curso.id, { tutorId, asignaturaId: asignatura.id });
    const ajenoId = await usuarioFijo('tutor', 'tutor2.pruebas-cierres@posgrado.example', 'TutorAjeno', 51);
    const estudiantes: Awaited<ReturnType<typeof nuevoEstudiante>>[] = [];
    for (let i = 0; i < n; i += 1) estudiantes.push(await nuevoEstudiante(vista.id, i));
    return { convocatoriaId: vista.id, asignaturaId: asignatura.id, tutor: { id: tutorId, direccionIp: '::1' }, ajenoId, estudiantes };
  };
  type Escenario = Awaited<ReturnType<typeof escenario>>;
  const tutor = (e: Escenario): Quien => ({ tipo: 'tutor', usuarioId: e.tutor.id });

  /** Actividad ya vencida (sin plazos abiertos). */
  const actividad = (e: Escenario) =>
    prisma.actividad.create({
      data: {
        asignaturaId: e.asignaturaId,
        titulo: `Tarea ${++contador}`,
        fechaPublicacion: new Date(Date.now() - 10 * DIA),
        fechaVencimiento: new Date(Date.now() - 2 * DIA),
        vencimientoVigente: new Date(Date.now() - 2 * DIA),
        intentosMaximos: 1,
        modalidad: 'individual',
        creadoPorId: e.tutor.id,
        estado: 'publicada',
      },
      select: { id: true },
    });
  /** Evaluación ya cerrada. */
  const evaluacion = (e: Escenario) =>
    prisma.evaluacion.create({
      data: {
        asignaturaId: e.asignaturaId,
        titulo: `Examen ${++contador}`,
        fechaPublicacion: new Date(Date.now() - 6 * DIA),
        fechaApertura: new Date(Date.now() - 5 * DIA),
        fechaCierre: new Date(Date.now() - 2 * DIA),
        cierreVigente: new Date(Date.now() - 2 * DIA),
        duracionMinutos: 30,
        intentosMaximos: 1,
        creadoPorId: e.tutor.id,
        estado: 'publicada',
      },
      select: { id: true },
    });
  const publicar = (tabla: 'actividad' | 'evaluacion', id: string, e: Escenario) =>
    tabla === 'actividad'
      ? prisma.actividad.update({ where: { id }, data: { calificacionesPublicadasEn: new Date(), calificacionesPublicadasPorId: e.tutor.id } })
      : prisma.evaluacion.update({ where: { id }, data: { calificacionesPublicadasEn: new Date(), calificacionesPublicadasPorId: e.tutor.id } });

  /** Nota de una actividad: entrega con un intento calificado (nota resultante = `nota`) aplicada a la matrícula. */
  const calificarActividad = async (e: Escenario, actividadId: string, matriculaId: string, estudianteId: string, nota: number) => {
    const entrega = await prisma.entrega.create({ data: { actividadId, modalidad: 'individual', matriculaId }, select: { id: true } });
    const intento = await prisma.intentoEntrega.create({
      data: { entregaId: entrega.id, numero: 1, enviadoEn: new Date(Date.now() - 3 * DIA), enviadoPorId: estudianteId, matriculaEnviaId: matriculaId, plazoAplicado: new Date(Date.now() - 2 * DIA) },
      select: { id: true },
    });
    const c = await prisma.calificacion.create({ data: { entregaId: entrega.id, intentoId: intento.id, notaOriginal: nota, nota, calificadoPorId: e.tutor.id }, select: { id: true } });
    await prisma.integranteCalificacion.create({ data: { calificacionId: c.id, matriculaId } });
  };
  /** Nota de una evaluación: intento finalizado y calificación que cuenta. */
  const calificarEvaluacion = async (e: Escenario, evaluacionId: string, matriculaId: string, estudianteId: string, nota: number) => {
    const fin = new Date(Date.now() - 3 * DIA); // el mismo instante en el límite y en el fin (la base exige finalizado <= límite)
    const intento = await prisma.intentoEvaluacion.create({
      data: { evaluacionId, matriculaId, estudianteId, numero: 1, iniciadoEn: new Date(Date.now() - 4 * DIA), limiteEn: fin, estado: 'finalizado', finalizadoEn: fin, origenFin: 'estudiante', puntosPosibles: 10, puntosObtenidos: 9, notaAutomatica: nota },
      select: { id: true },
    });
    await prisma.calificacionEvaluacion.create({ data: { evaluacionId, matriculaId, intentoId: intento.id, nota, calificadoPorId: e.tutor.id } });
  };

  /** Plantilla «Tareas 60 / Examen 40» asignada, con la actividad (60) y la evaluación (40) ponderadas. */
  const conPlan = async (n = 1) => {
    const e = await escenario(n);
    const p = await plantillas.crear(admin, { nombre: `Plantilla cierres ${sufijo} ${++contador}`, categorias: [{ nombre: 'Tareas', puntos: 60 }, { nombre: 'Examen', puntos: 40 }] });
    plantillasCreadas.push(p.id);
    await plantillas.activar(admin, p.id);
    const { plan } = await planes.asignarPlantilla(e.tutor, tutor(e), e.asignaturaId, p.id);
    const cat = (nombre: string) => plan!.categorias.find((c) => c.nombre === nombre)!.id;
    const act = await actividad(e);
    const ev = await evaluacion(e);
    await planes.crearPonderacion(e.tutor, e.asignaturaId, { categoriaPlanId: cat('Tareas'), actividadId: act.id, puntos: 60 });
    const pe = await planes.crearPonderacion(e.tutor, e.asignaturaId, { categoriaPlanId: cat('Examen'), evaluacionId: ev.id, puntos: 40 });
    return { e, act, ev, ponderacionEvaluacionId: pe.ponderacionId };
  };

  beforeAll(async () => {
    dotenv.config({ path: '../../.env' });
    dotenv.config({ path: '.env', override: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    carpeta = await mkdtemp(join(tmpdir(), 'cierres-'));
    const config = { get: (k: string) => (k === 'TIME_ZONE' ? 'America/Guayaquil' : k === 'ALMACENAMIENTO_DIR' ? carpeta : undefined) } as unknown as ConfigService;
    const raiz = await prisma.usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } });
    admin = { id: raiz.id, direccionIp: '::1' };
    const auditoria = new AuditoriaService(prisma);
    tutoresSrv = new TutoresService(prisma, auditoria);
    const archivos = new ArchivosService(config, auditoria);
    convocatorias = new ConvocatoriasService(prisma, auditoria, config, new MatriculasService(prisma, auditoria, archivos, new NotificacionesService(prisma), config));
    plantillas = new PlantillasCalificacionService(prisma, auditoria);
    planes = new PlanesCalificacionService(prisma, auditoria);
    servicio = new CalculoCalificacionesService(prisma);
    cierres = new CierresCalificacionService(prisma, auditoria, servicio);
    mis = new MisCalificacionesService(prisma, new InstitucionService(prisma, auditoria, archivos));
    califActividades = new CalificacionesService(prisma, auditoria, archivos);
    evaluacionesSrv = new EvaluacionesService(prisma, auditoria);
    actividadesSrv = new ActividadesService(prisma, auditoria, archivos);
    califEvaluaciones = new CalificacionesEvaluacionService(prisma, auditoria, archivos, evaluacionesSrv);
    plazosEvaluaciones = new PlazosEvaluacionService(prisma, auditoria);
    plazosActividades = new PlazosService(prisma, auditoria, plazosEvaluaciones);

    const facultad = await prisma.facultad.create({ data: { codigo: `ZD${sufijo}`, nombre: 'Facultad de integración (cierres)' }, select: { id: true } });
    base.facultadId = facultad.id;
    const programa = await prisma.programa.create({ data: { codigo: `ZD${sufijo}`, nombre: 'Programa de integración (cierres)', facultadId: facultad.id, modalidad: 'virtual' }, select: { id: true } });
    base.programaId = programa.id;
    const periodo = await prisma.periodoAcademico.create({
      data: { codigo: `ZD${sufijo}`, nombre: 'Período de integración (cierres)', fechaInicio: new Date('2026-09-01T00:00:00Z'), fechaFin: new Date('2027-08-01T00:00:00Z') },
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
      const planesIds = (await prisma.planCalificacion.findMany({ where: { asignaturaId: { in: asignaturasIds } }, select: { id: true } })).map((p) => p.id);
      const ponderacionesIds = (await prisma.ponderacion.findMany({ where: { planId: { in: planesIds } }, select: { id: true } })).map((p) => p.id);
      const actividadesIds = (await prisma.actividad.findMany({ where: { asignaturaId: { in: asignaturasIds } }, select: { id: true } })).map((a) => a.id);
      const evaluacionesIds = (await prisma.evaluacion.findMany({ where: { asignaturaId: { in: asignaturasIds } }, select: { id: true } })).map((a) => a.id);
      const intentosEntregaIds = (await prisma.intentoEntrega.findMany({ where: { entrega: { actividadId: { in: actividadesIds } } }, select: { id: true } })).map((x) => x.id);
      const calificacionesIds = (await prisma.calificacion.findMany({ where: { entrega: { actividadId: { in: actividadesIds } } }, select: { id: true } })).map((x) => x.id);
      const calificacionesEvIds = (await prisma.calificacionEvaluacion.findMany({ where: { evaluacionId: { in: evaluacionesIds } }, select: { id: true } })).map((x) => x.id);
      const mats = await prisma.matricula.findMany({ where: { convocatoriaId: { in: convocatoriasIds } }, select: { id: true, comprobanteId: true } });
      await paso(() =>
        prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT set_config('app.limpieza_pruebas', 'si', true)`;
          await tx.resultadoCierre.deleteMany({ where: { cierre: { asignaturaId: { in: asignaturasIds } } } });
          await tx.cierreCalificacion.deleteMany({ where: { asignaturaId: { in: asignaturasIds } } });
          await tx.destinatarioPlazo.deleteMany({ where: { OR: [{ actividadId: { in: actividadesIds } }, { evaluacionId: { in: evaluacionesIds } }] } });
          await tx.solicitudPlazo.deleteMany({ where: { OR: [{ actividadId: { in: actividadesIds } }, { evaluacionId: { in: evaluacionesIds } }] } });
          await tx.versionPonderacion.deleteMany({ where: { ponderacionId: { in: ponderacionesIds } } });
          await tx.ponderacion.deleteMany({ where: { id: { in: ponderacionesIds } } });
          await tx.categoriaPlan.deleteMany({ where: { planId: { in: planesIds } } });
          await tx.planCalificacion.deleteMany({ where: { id: { in: planesIds } } });
          await tx.integranteCalificacion.deleteMany({ where: { calificacionId: { in: calificacionesIds } } });
          await tx.versionCalificacion.deleteMany({ where: { calificacionId: { in: calificacionesIds } } });
          await tx.calificacion.deleteMany({ where: { id: { in: calificacionesIds } } });
          await tx.integranteIntento.deleteMany({ where: { intentoId: { in: intentosEntregaIds } } });
          await tx.intentoEntrega.deleteMany({ where: { id: { in: intentosEntregaIds } } });
          await tx.entrega.deleteMany({ where: { actividadId: { in: actividadesIds } } });
          await tx.versionCalificacionEvaluacion.deleteMany({ where: { calificacionId: { in: calificacionesEvIds } } });
          await tx.calificacionEvaluacion.deleteMany({ where: { id: { in: calificacionesEvIds } } });
          await tx.intentoEvaluacion.deleteMany({ where: { evaluacionId: { in: evaluacionesIds } } });
          await tx.versionEvaluacion.deleteMany({ where: { evaluacionId: { in: evaluacionesIds } } });
          await tx.evaluacion.updateMany({ where: { id: { in: evaluacionesIds } }, data: { sustituyeAId: null } });
          await tx.evaluacion.deleteMany({ where: { id: { in: evaluacionesIds } } });
          await tx.versionActividad.deleteMany({ where: { actividadId: { in: actividadesIds } } });
          await tx.actividad.deleteMany({ where: { id: { in: actividadesIds } } });
          await tx.grupo.deleteMany({ where: { conjunto: { asignaturaId: { in: asignaturasIds } } } });
          await tx.conjuntoGrupos.deleteMany({ where: { asignaturaId: { in: asignaturasIds } } });
        }),
      );
      await paso(() => prisma.plantillaCalificacion.deleteMany({ where: { id: { in: plantillasCreadas } } }));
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
      if (carpeta) await rm(carpeta, { recursive: true, force: true });
      await prisma.$disconnect();
    }
  });

  /** Dos estudiantes con todo calificado y publicado: 80,50 / 90,25 → 84,40 (aprueba) y 60 / 70 → 64,00 (reprueba). */
  const listaParaCerrar = async () => {
    const c = await conPlan(2);
    const [a, b] = c.e.estudiantes;
    await calificarActividad(c.e, c.act.id, a!.matriculaId, a!.estudianteId, 80.5);
    await calificarEvaluacion(c.e, c.ev.id, a!.matriculaId, a!.estudianteId, 90.25);
    await calificarActividad(c.e, c.act.id, b!.matriculaId, b!.estudianteId, 60);
    await calificarEvaluacion(c.e, c.ev.id, b!.matriculaId, b!.estudianteId, 70);
    await publicar('actividad', c.act.id, c.e);
    await publicar('evaluacion', c.ev.id, c.e);
    return c;
  };
  const cuerpo = async (promesa: Promise<unknown>) => {
    try {
      await promesa;
    } catch (error) {
      if (error instanceof ConflictException || error instanceof BadRequestException || error instanceof NotFoundException) return error.getResponse() as { error: string; motivos?: Array<{ codigo: string }> };
      throw error;
    }
    return undefined;
  };
  const codigo = async (promesa: Promise<unknown>) => (await cuerpo(promesa))?.error;
  const FECHA_FUTURA = '2027-01-20T10:00';

  it('cierra con las condiciones cumplidas: versión 1 y resultados exactos', async () => {
    const { e } = await listaParaCerrar();
    const v = await cierres.cerrar(admin, e.asignaturaId);
    expect(v).toMatchObject({ numero: 1, estado: 'cerrado', vigente: true, notaMinima: '70.00' });
    const porMatricula = new Map(v.resultados.map((r) => [r.matriculaId, r]));
    expect(porMatricula.get(e.estudiantes[0]!.matriculaId)).toMatchObject({ notaFinal: '84.40', aprobado: true });
    expect(porMatricula.get(e.estudiantes[1]!.matriculaId)).toMatchObject({ notaFinal: '64.00', aprobado: false });
    expect(v.elementos).toHaveLength(2);
    const detalle = porMatricula.get(e.estudiantes[0]!.matriculaId)!.detalle as { elementos: Array<{ nota: string; aporte: string }>; sumaAportes: string };
    expect(detalle.elementos.map((x) => [x.nota, x.aporte])).toEqual([['80.50', '48.3000'], ['90.25', '36.1000']]);
    expect(detalle.sumaAportes).toBe('84.4000');
    expect(await prisma.resultadoCierre.count({ where: { cierreId: v.id } })).toBe(2);
    const auditado = await prisma.auditoria.findFirst({ where: { accion: 'calificaciones.cerradas', recursoId: v.id } });
    expect(auditado?.valorNuevo).toMatchObject({ numero: 1, estudiantes: 2, aprobados: 1, reprobados: 1 });
    // la vista de cálculo muestra el cierre vigente y sus permisos
    const vistaAdmin = await servicio.ver({ tipo: 'admin' }, e.asignaturaId);
    expect(vistaAdmin.cierreVigente).toMatchObject({ id: v.id, numero: 1, estado: 'cerrado', permisos: { reabrir: true } });
    expect((await servicio.ver(tutor(e), e.asignaturaId)).cierreVigente?.permisos.reabrir).toBe(false);
    // no se cierra dos veces
    expect(await codigo(cierres.cerrar(admin, e.asignaturaId))).toBe('ya-cerrada');
  });

  it('con condiciones sin cumplir responde 409 con los motivos y no crea nada', async () => {
    const { e } = await conPlan();
    const r = await cuerpo(cierres.cerrar(admin, e.asignaturaId));
    expect(r?.error).toBe('no-se-puede-cerrar');
    expect(r?.motivos?.map((m) => m.codigo)).toContain('elementos-sin-publicar');
    expect(await prisma.cierreCalificacion.count({ where: { asignaturaId: e.asignaturaId } })).toBe(0);
    await expect(cierres.cerrar(admin, 'no-existe')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('con un estudiante sin nota final no se cierra', async () => {
    const { e, act, ev } = await conPlan(2);
    const [a] = e.estudiantes;
    await calificarActividad(e, act.id, a!.matriculaId, a!.estudianteId, 90);
    await calificarEvaluacion(e, ev.id, a!.matriculaId, a!.estudianteId, 90);
    await publicar('actividad', act.id, e);
    await publicar('evaluacion', ev.id, e);
    // el otro estudiante no rindió la evaluación vencida: «Por revisar» ya lo bloquea con sus motivos
    expect(await codigo(cierres.cerrar(admin, e.asignaturaId))).toBe('no-se-puede-cerrar');
    expect(await prisma.cierreCalificacion.count({ where: { asignaturaId: e.asignaturaId } })).toBe(0);
  });

  it('reabrir exige motivo; la versión 1 queda reabierta y legible y al cerrar de nuevo nace la versión 2', async () => {
    const { e } = await listaParaCerrar();
    const v1 = await cierres.cerrar(admin, e.asignaturaId);
    await expect(cierres.reabrir(admin, v1.id, undefined)).rejects.toBeInstanceOf(BadRequestException);
    await expect(cierres.reabrir(admin, v1.id, '  ')).rejects.toBeInstanceOf(BadRequestException);
    await expect(cierres.reabrir(admin, v1.id, 'ab')).rejects.toBeInstanceOf(BadRequestException);
    await expect(cierres.reabrir(admin, v1.id, 'x'.repeat(2001))).rejects.toBeInstanceOf(BadRequestException);
    await expect(cierres.reabrir(admin, 'no-existe', 'Motivo válido')).rejects.toBeInstanceOf(NotFoundException);
    expect(await prisma.cierreCalificacion.findUniqueOrThrow({ where: { id: v1.id } })).toMatchObject({ estado: 'cerrado', motivoReapertura: null });

    const r = await cierres.reabrir(admin, v1.id, 'Corregir la nota de una tarea');
    expect(r).toMatchObject({ estado: 'reabierto', vigente: false, motivoReapertura: 'Corregir la nota de una tarea' });
    expect((await servicio.ver({ tipo: 'admin' }, e.asignaturaId)).cierreVigente).toBeNull();
    const auditada = await prisma.auditoria.findFirst({ where: { accion: 'calificaciones.reabiertas', recursoId: v1.id } });
    expect(auditada?.motivo).toBe('Corregir la nota de una tarea');
    expect(await codigo(cierres.reabrir(admin, v1.id, 'Otra vez'))).toBe('cierre-no-vigente');

    const v2 = await cierres.cerrar(admin, e.asignaturaId);
    expect(v2.numero).toBe(2);
    const h = await cierres.historial({ tipo: 'admin' }, e.asignaturaId);
    expect(h.cierres.map((c) => [c.numero, c.estado])).toEqual([[2, 'cerrado'], [1, 'reabierto']]);
    expect(h.cierres[1]!.resultados).toHaveLength(2);
    expect(h.cierres[1]!.permisos.reabrir).toBe(false);
  });

  it('dos cierres simultáneos crean un solo cierre', async () => {
    const { e } = await listaParaCerrar();
    const r = await Promise.allSettled([cierres.cerrar(admin, e.asignaturaId), cierres.cerrar(admin, e.asignaturaId)]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    const perdedor = r.find((x) => x.status === 'rejected') as PromiseRejectedResult;
    expect(perdedor.reason).toBeInstanceOf(ConflictException);
    expect(await prisma.cierreCalificacion.count({ where: { asignaturaId: e.asignaturaId } })).toBe(1);
  });

  it('con el cierre vigente se congela la asignatura (D-166) y al reabrir vuelve a permitirse', async () => {
    const { e, act, ev } = await listaParaCerrar();
    const [a] = e.estudiantes;
    const entrega = await prisma.entrega.findFirstOrThrow({ where: { actividadId: act.id, matriculaId: a!.matriculaId }, include: { intentos: { select: { id: true } } } });
    const intentoEv = await prisma.intentoEvaluacion.findFirstOrThrow({ where: { evaluacionId: ev.id, matriculaId: a!.matriculaId }, select: { id: true } });
    const cat = (await planes.ver(tutor(e), e.asignaturaId)).plan!.categorias[0]!;
    const ponderacionId = cat.ponderaciones[0]!.id;
    const cierre = await cierres.cerrar(admin, e.asignaturaId);

    const intentos = {
      calificarActividad: () => califActividades.calificar(e.tutor, entrega.id, { intentoId: entrega.intentos[0]!.id, nota: 55, motivo: 'Corrección' }),
      calificarEvaluacion: () => califEvaluaciones.calificar(e.tutor, ev.id, a!.matriculaId, { intentoId: intentoEv.id, nota: 55, motivo: 'Corrección' }),
      publicarEvaluacion: () => califEvaluaciones.publicar(e.tutor, ev.id),
      invalidar: () => evaluacionesSrv.invalidar(e.tutor, ev.id, 'Error en el enunciado'),
      plazoEvaluacion: () => plazosEvaluaciones.solicitar(e.tutor, ev.id, { tipo: 'extension', alcance: 'seleccionados', matriculaIds: [a!.matriculaId], nuevaFecha: FECHA_FUTURA, motivo: 'Motivo de prueba' }),
      plazoActividad: () => plazosActividades.solicitar(e.tutor, act.id, { tipo: 'extension', alcance: 'seleccionados', matriculaIds: [a!.matriculaId], nuevaFecha: FECHA_FUTURA, motivo: 'Motivo de prueba' }),
      editarPonderacion: () => planes.editarPonderacion(e.tutor, ponderacionId, { puntos: 50, motivo: 'Motivo de prueba' }),
      retirarPonderacion: () => planes.retirarPonderacion(e.tutor, ponderacionId, 'Motivo de prueba'),
    };
    for (const [nombre, accion] of Object.entries(intentos)) expect([nombre, await codigo(accion())]).toEqual([nombre, 'asignatura-cerrada']);
    expect(Number((await prisma.calificacion.findFirstOrThrow({ where: { entregaId: entrega.id }, select: { nota: true } })).nota)).toBe(80.5);

    await cierres.reabrir(admin, cierre.id, 'Revisión por reclamo');
    // ya no es «asignatura-cerrada»: la actividad se califica y lo demás responde por sus propias reglas
    await califActividades.calificar(e.tutor, entrega.id, { intentoId: entrega.intentos[0]!.id, nota: 55, motivo: 'Corrección tras reabrir' });
    expect(Number((await prisma.calificacion.findFirstOrThrow({ where: { entregaId: entrega.id }, select: { nota: true } })).nota)).toBe(55);
    expect(await codigo(intentos.publicarEvaluacion())).toBe('calificaciones-ya-publicadas');
    expect(await codigo(intentos.invalidar())).not.toBe('asignatura-cerrada');
  });

  it('cerrar un curso en lote devuelve por asignatura «cerrado» o sus motivos (D-262)', async () => {
    const { e } = await listaParaCerrar();
    const { cursoId } = await prisma.asignatura.findUniqueOrThrow({ where: { id: e.asignaturaId }, select: { cursoId: true } });
    const otra = await prisma.asignatura.create({ data: { cursoId, nombre: 'Sin plan', orden: 5 }, select: { id: true } });
    const lote = await cierres.cerrarCurso(admin, cursoId);
    expect(lote).toMatchObject({ cursoId, cerradas: 1, noCerradas: 1 });
    const porId = new Map(lote.resultados.map((r) => [r.asignaturaId, r]));
    expect(porId.get(e.asignaturaId)).toMatchObject({ estado: 'cerrado', cierre: { numero: 1 } });
    const fallida = porId.get(otra.id)!;
    expect(fallida).toMatchObject({ estado: 'no-cerrado', error: 'no-se-puede-cerrar' });
    expect((fallida as { motivos: Array<{ codigo: string }> }).motivos.map((m) => m.codigo)).toContain('plan-incompleto');
    // repetir el lote: la ya cerrada informa «ya-cerrada»
    const repetido = await cierres.cerrarCurso(admin, cursoId);
    expect(repetido.resultados.find((r) => r.asignaturaId === e.asignaturaId)).toMatchObject({ estado: 'no-cerrado', error: 'ya-cerrada' });
    await expect(cierres.cerrarCurso(admin, 'no-existe')).rejects.toBeInstanceOf(NotFoundException);
  });

  describe('disparadores (SQL directo)', () => {
    it('los resultados no se modifican ni se borran y los cierres no se borran', async () => {
      const { e } = await listaParaCerrar();
      const v = await cierres.cerrar(admin, e.asignaturaId);
      const resultadoId = (await prisma.resultadoCierre.findFirstOrThrow({ where: { cierreId: v.id }, select: { id: true } })).id;
      await expect(prisma.$executeRaw`UPDATE resultados_cierre SET nota_final = 100 WHERE id = ${resultadoId}`).rejects.toThrow();
      await expect(prisma.$executeRaw`DELETE FROM resultados_cierre WHERE id = ${resultadoId}`).rejects.toThrow();
      await expect(prisma.$executeRaw`DELETE FROM cierres_calificacion WHERE id = ${v.id}`).rejects.toThrow();
      await expect(prisma.$executeRaw`UPDATE cierres_calificacion SET foto = '{}'::jsonb WHERE id = ${v.id}`).rejects.toThrow();
      await expect(prisma.$executeRaw`UPDATE cierres_calificacion SET estado = 'reabierto', reabierto_en = now(), reabierto_por_id = ${admin.id} WHERE id = ${v.id}`).rejects.toThrow();
      await expect(prisma.$executeRaw`UPDATE cierres_calificacion SET estado = 'reabierto', reabierto_en = now(), reabierto_por_id = ${admin.id}, motivo_reapertura = 'ab' WHERE id = ${v.id}`).rejects.toThrow();
      expect(await prisma.cierreCalificacion.count({ where: { id: v.id } })).toBe(1);
    });

    it('solo hay un cierre vigente por asignatura y uno publicado no se toca', async () => {
      const { e } = await listaParaCerrar();
      const v = await cierres.cerrar(admin, e.asignaturaId);
      await expect(
        prisma.$executeRaw`INSERT INTO cierres_calificacion (id, asignatura_id, numero, estado, cerrado_por_id, nota_minima, foto) VALUES (${`x${sufijo}`}, ${e.asignaturaId}, 2, 'cerrado', ${admin.id}, 70, '{}'::jsonb)`,
      ).rejects.toThrow();
      await prisma.$executeRaw`UPDATE cierres_calificacion SET estado = 'publicado', publicado_en = now(), publicado_por_id = ${admin.id} WHERE id = ${v.id}`;
      await expect(prisma.$executeRaw`UPDATE cierres_calificacion SET estado = 'cerrado', publicado_en = NULL, publicado_por_id = NULL WHERE id = ${v.id}`).rejects.toThrow();
      await expect(prisma.$executeRaw`UPDATE cierres_calificacion SET numero = 9 WHERE id = ${v.id}`).rejects.toThrow();
      await expect(prisma.$executeRaw`DELETE FROM cierres_calificacion WHERE id = ${v.id}`).rejects.toThrow();
      expect(await codigo(cierres.reabrir(admin, v.id, 'Intento de reapertura'))).toBe('cierre-publicado');
      // un cierre publicado también congela
      expect(await codigo(planes.retirarPonderacion(e.tutor, (await planes.ver(tutor(e), e.asignaturaId)).plan!.categorias[0]!.ponderaciones[0]!.id, 'Motivo de prueba'))).toBe('asignatura-cerrada');
      expect((await cierres.historial({ tipo: 'admin' }, e.asignaturaId)).cierres[0]).toMatchObject({ estado: 'publicado', permisos: { reabrir: false } });
    });
  });

  describe('publicación y vista del estudiante (§12.6, §12.7, §8.3)', () => {
    // Los estudiantes de prueba se reutilizan entre escenarios: se aísla el curso de la matrícula.
    const delCurso = async (usuarioId: string, matriculaId: string) => {
      const todos = (await mis.listar(usuarioId)).cursos.filter((c) => c.matriculaId === matriculaId);
      return todos;
    };
    const cursoDe = async (asignaturaId: string) => (await prisma.asignatura.findUniqueOrThrow({ where: { id: asignaturaId }, select: { cursoId: true } })).cursoId;

    it('publica un cierre cerrado con auditoría; luego no se reabre, no se publica dos veces y el cierre sigue congelando (D-166)', async () => {
      const { e } = await listaParaCerrar();
      const v = await cierres.cerrar(admin, e.asignaturaId);
      const p = await cierres.publicar(admin, v.id);
      expect(p).toMatchObject({ estado: 'publicado', vigente: true, permisos: { reabrir: false } });
      expect(p.publicadoEn).toBeInstanceOf(Date);
      expect(p.publicadoPor?.id).toBe(admin.id);
      const auditada = await prisma.auditoria.findFirst({ where: { accion: 'calificaciones.publicadas', recursoId: v.id } });
      expect(auditada?.valorNuevo).toMatchObject({ asignaturaId: e.asignaturaId, asignatura: 'Redacción', numero: 1, estudiantes: 2 });
      expect(await codigo(cierres.reabrir(admin, v.id, 'Intento de reapertura'))).toBe('cierre-publicado');
      expect(await codigo(cierres.publicar(admin, v.id))).toBe('ya-publicado');
      await expect(cierres.publicar(admin, 'no-existe')).rejects.toBeInstanceOf(NotFoundException);
      await expect(prisma.$executeRaw`UPDATE cierres_calificacion SET estado = 'reabierto', reabierto_en = now(), reabierto_por_id = ${admin.id}, motivo_reapertura = 'Motivo SQL' WHERE id = ${v.id}`).rejects.toThrow();
      expect(await codigo(cierres.cerrar(admin, e.asignaturaId))).toBe('ya-cerrada');
      const ponderacionId = (await planes.ver(tutor(e), e.asignaturaId)).plan!.categorias[0]!.ponderaciones[0]!.id;
      expect(await codigo(planes.retirarPonderacion(e.tutor, ponderacionId, 'Motivo de prueba'))).toBe('asignatura-cerrada');
      expect((await cierres.historial(tutor(e), e.asignaturaId)).cierres[0]).toMatchObject({ estado: 'publicado' });
    });

    it('un cierre reabierto no se publica (cierre-no-vigente)', async () => {
      const { e } = await listaParaCerrar();
      const v = await cierres.cerrar(admin, e.asignaturaId);
      await cierres.reabrir(admin, v.id, 'Revisión por reclamo');
      expect(await codigo(cierres.publicar(admin, v.id))).toBe('cierre-no-vigente');
      expect(await prisma.cierreCalificacion.findUniqueOrThrow({ where: { id: v.id } })).toMatchObject({ estado: 'reabierto', publicadoEn: null });
    });

    it('publicar en lote por curso informa el resultado por asignatura', async () => {
      const { e } = await listaParaCerrar();
      const cursoId = await cursoDe(e.asignaturaId);
      const sinCierre = await prisma.asignatura.create({ data: { cursoId, nombre: 'Sin cierre', orden: 5 }, select: { id: true } });
      await cierres.cerrar(admin, e.asignaturaId);
      const lote = await cierres.publicarCurso(admin, cursoId);
      expect(lote).toMatchObject({ cursoId, publicadas: 1, noPublicadas: 1 });
      const porId = new Map(lote.resultados.map((r) => [r.asignaturaId, r]));
      expect(porId.get(e.asignaturaId)).toMatchObject({ estado: 'publicado', cierre: { numero: 1 } });
      expect(porId.get(sinCierre.id)).toMatchObject({ estado: 'no-publicado', error: 'cierre-no-vigente' });
      expect((await cierres.publicarCurso(admin, cursoId)).resultados.find((r) => r.asignaturaId === e.asignaturaId)).toMatchObject({ estado: 'no-publicado', error: 'ya-publicado' });
      await expect(cierres.publicarCurso(admin, 'no-existe')).rejects.toBeInstanceOf(NotFoundException);
    });

    it('el estudiante ve solo lo publicado y solo lo suyo; lo solo cerrado queda «Pendiente de publicación»', async () => {
      const { e } = await listaParaCerrar();
      const cursoId = await cursoDe(e.asignaturaId);
      const [a, b] = e.estudiantes;
      const v = await cierres.cerrar(admin, e.asignaturaId);
      // solo cerrado: no aparece como resultado
      let vista = { cursos: await delCurso(a!.estudianteId, a!.matriculaId) };
      expect(vista.cursos).toHaveLength(1);
      expect(vista.cursos[0]).toMatchObject({ matriculaId: a!.matriculaId, promedioCurso: null, aprobadoCurso: null, motivo: 'asignaturas-sin-publicar', asignaturasPublicadas: 0, asignaturasTotal: 1, reporteFinalDisponible: false, asignaturas: [], pendientes: [{ asignaturaId: e.asignaturaId, estado: 'Pendiente de publicación' }] });
      await cierres.publicar(admin, v.id);
      vista = { cursos: await delCurso(a!.estudianteId, a!.matriculaId) };
      const mia = vista.cursos[0]!.asignaturas[0]!;
      expect(mia).toMatchObject({ asignatura: 'Redacción', cierre: { numero: 1 }, notaFinal: '84.40', aprobado: true, notaMinima: '70.00' });
      expect(mia.detalle.map((d) => [d.tipo, d.categoria, d.puntos, d.nota, d.aporte])).toEqual([['actividad', 'Tareas', '60.00', '80.50', '48.3000'], ['evaluacion', 'Examen', '40.00', '90.25', '36.1000']]);
      expect(vista.cursos[0]!.pendientes).toEqual([]);
      const otra = (await delCurso(b!.estudianteId, b!.matriculaId))[0]!.asignaturas[0]!;
      expect(otra).toMatchObject({ notaFinal: '64.00', aprobado: false });
      expect(JSON.stringify(vista)).not.toContain('64.00');
      expect(JSON.stringify(vista)).not.toContain(b!.matriculaId);
      expect(cursoId).toBeTruthy();
    });

    it('promedio y resultado del curso (D-387, D-418) y reporte final en PDF (D-388, D-420)', async () => {
      const { e } = await listaParaCerrar();
      const [a, b] = e.estudiantes;
      const v = await cierres.cerrar(admin, e.asignaturaId);
      // Solo cerrado: sin promedio y el reporte responde 409.
      await expect(mis.reporteFinal(a!.estudianteId, a!.matriculaId)).rejects.toMatchObject({ status: 409, response: { error: 'reporte-no-disponible' } });
      await cierres.publicar(admin, v.id);
      expect((await delCurso(a!.estudianteId, a!.matriculaId))[0]).toMatchObject({ promedioCurso: '84.40', aprobadoCurso: true, motivo: null, reporteFinalDisponible: true });
      // Una asignatura no aprobada: el curso queda No aprobado (opción B).
      expect((await delCurso(b!.estudianteId, b!.matriculaId))[0]).toMatchObject({ promedioCurso: '64.00', aprobadoCurso: false, reporteFinalDisponible: true });
      const r = await mis.reporteFinal(a!.estudianteId, a!.matriculaId, new Date('2026-12-08T03:30:00Z'));
      expect(r.contenido.subarray(0, 5).toString('latin1')).toBe('%PDF-');
      expect(r.nombreArchivo).toBe('reporte-final-20261207-2230.pdf');
      // Lo ajeno es igual que lo inexistente.
      await expect(mis.reporteFinal(a!.estudianteId, b!.matriculaId)).rejects.toBeInstanceOf(NotFoundException);
      await expect(mis.reporteFinal(a!.estudianteId, 'no-existe')).rejects.toBeInstanceOf(NotFoundException);
      // Retirada: 404.
      await prisma.matricula.update({ where: { id: b!.matriculaId }, data: { estado: 'retirada', motivoRetiro: 'Retiro de prueba', retiradaEn: new Date(), retiradaPorId: admin.id } });
      await expect(mis.reporteFinal(b!.estudianteId, b!.matriculaId)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('no muestra versiones reabiertas: tras reabrir, el estudiante vuelve a «Pendiente de publicación»', async () => {
      const { e } = await listaParaCerrar();
      const v = await cierres.cerrar(admin, e.asignaturaId);
      await cierres.reabrir(admin, v.id, 'Revisión por reclamo');
      const [curso] = await delCurso(e.estudiantes[0]!.estudianteId, e.estudiantes[0]!.matriculaId);
      expect(curso!.asignaturas).toEqual([]);
      expect(curso!.pendientes).toHaveLength(1);
    });

    it('con la matrícula finalizada lo ve en solo lectura (§8.3); con la retirada no ve nada (D-268)', async () => {
      const { e } = await listaParaCerrar();
      const [a, b] = e.estudiantes;
      await cierres.publicar(admin, (await cierres.cerrar(admin, e.asignaturaId)).id);
      await prisma.convocatoria.update({ where: { id: e.convocatoriaId }, data: { estado: 'cerrada', cerradaEn: new Date() } });
      await prisma.matricula.update({ where: { id: a!.matriculaId }, data: { estado: 'finalizada', finalizadaEn: new Date() } });
      const fin = await delCurso(a!.estudianteId, a!.matriculaId);
      expect(fin[0]).toMatchObject({ soloLectura: true, estado: 'finalizado' });
      expect(fin[0]!.asignaturas[0]).toMatchObject({ notaFinal: '84.40' });
      await prisma.matricula.update({ where: { id: b!.matriculaId }, data: { estado: 'retirada', motivoRetiro: 'Retiro de prueba', retiradaEn: new Date(), retiradaPorId: admin.id } });
      expect(await delCurso(b!.estudianteId, b!.matriculaId)).toEqual([]);
    });
  });

  describe('ajustes de la revisión (D-274…D-277)', () => {
    const FECHA_PASADA = '2026-12-01T08:00';
    const pdf = (): { originalname: string; mimetype: string; size: number; buffer: Buffer } => {
      const buffer = Buffer.from(`%PDF-1.4\n% ${randomBytes(8).toString('hex')}\n%%EOF`);
      return { originalname: 'retro.pdf', mimetype: 'application/pdf', size: buffer.length, buffer };
    };
    const dtoActividad = () => ({ titulo: `Borrador ${++contador}`, descripcion: 'Descripción', instrucciones: 'Instrucciones', fechaPublicacion: FECHA_PASADA, fechaVencimiento: FECHA_FUTURA, intentosMaximos: 1, modalidad: 'individual' as const });
    const dtoEvaluacion = () => ({ titulo: `Examen borrador ${++contador}`, instrucciones: 'Instrucciones', fechaPublicacion: FECHA_PASADA, fechaApertura: '2026-12-02T08:00', fechaCierre: FECHA_FUTURA, duracionMinutos: 30, intentosMaximos: 1, navegacion: 'libre' as const });
    const abiertaAct = (e: Escenario) =>
      prisma.actividad.create({
        data: { asignaturaId: e.asignaturaId, titulo: `Abierta ${++contador}`, fechaPublicacion: new Date(Date.now() - 10 * DIA), fechaVencimiento: new Date(Date.now() + DIA), vencimientoVigente: new Date(Date.now() + DIA), intentosMaximos: 1, modalidad: 'individual', creadoPorId: e.tutor.id, estado: 'publicada' },
        select: { id: true },
      });
    const abiertaEv = (e: Escenario) =>
      prisma.evaluacion.create({
        data: { asignaturaId: e.asignaturaId, titulo: `Abierta ${++contador}`, fechaPublicacion: new Date(Date.now() - 6 * DIA), fechaApertura: new Date(Date.now() - 5 * DIA), fechaCierre: new Date(Date.now() + DIA), cierreVigente: new Date(Date.now() + DIA), duracionMinutos: 30, intentosMaximos: 1, creadoPorId: e.tutor.id, estado: 'publicada' },
        select: { id: true },
      });

    it('con el cierre vigente se bloquean TODOS los puntos de entrada enganchados (D-166, D-274)', async () => {
      const { e, act, ev } = await listaParaCerrar();
      const [a] = e.estudiantes;
      const entrega = await prisma.entrega.findFirstOrThrow({ where: { actividadId: act.id, matriculaId: a!.matriculaId }, include: { intentos: { select: { id: true } } } });
      const intentoEv = await prisma.intentoEvaluacion.findFirstOrThrow({ where: { evaluacionId: ev.id, matriculaId: a!.matriculaId }, select: { id: true } });
      const califEv = await prisma.calificacionEvaluacion.findFirstOrThrow({ where: { evaluacionId: ev.id, matriculaId: a!.matriculaId }, select: { id: true } });
      // elementos sin ponderar para lo que necesita un borrador, una publicada o una solicitud pendiente
      const act2 = await abiertaAct(e);
      const ev2 = await abiertaEv(e);
      const borradorAct = await actividadesSrv.crear(e.tutor, e.asignaturaId, dtoActividad());
      const borradorEv = await evaluacionesSrv.crear(e.tutor, e.asignaturaId, dtoEvaluacion());
      const pedido = { tipo: 'extension' as const, alcance: 'seleccionados' as const, matriculaIds: [a!.matriculaId], nuevaFecha: FECHA_FUTURA, motivo: 'Motivo de prueba' };
      const solAct = (await plazosActividades.solicitar(e.tutor, act2.id, pedido)).solicitud.id;
      const solEv = (await plazosEvaluaciones.solicitar(e.tutor, ev2.id, pedido)).solicitud.id;
      const plantilla2 = await plantillas.crear(admin, { nombre: `Otra plantilla ${sufijo} ${++contador}`, categorias: [{ nombre: 'Única', puntos: 100 }] });
      plantillasCreadas.push(plantilla2.id);
      await plantillas.activar(admin, plantilla2.id);
      const categoriaId = (await planes.ver(tutor(e), e.asignaturaId)).plan!.categorias[0]!.id;
      const ponderacionId = (await planes.ver(tutor(e), e.asignaturaId)).plan!.categorias[0]!.ponderaciones[0]!.id;
      const cierre = await cierres.cerrar(admin, e.asignaturaId);

      const entradas: Record<string, () => Promise<unknown>> = {
        // actividades: calificaciones
        calificarActividad: () => califActividades.calificar(e.tutor, entrega.id, { intentoId: entrega.intentos[0]!.id, nota: 55, motivo: 'Corrección' }),
        penalizar: () => califActividades.penalizar(e.tutor, entrega.id, { puntos: 5, motivo: 'Entrega tardía' }),
        ajustar: () => califActividades.ajustar(e.tutor, entrega.id, a!.matriculaId, { nota: 50, justificacion: 'Ajuste individual' }),
        sinEntrega: () => califActividades.registrarSinEntrega(e.tutor, act2.id, { todos: true }),
        publicarActividad: () => califActividades.publicar(e.tutor, act.id),
        quitarArchivoActividad: () => califActividades.quitarArchivo(e.tutor, entrega.id, 'no-existe', 'Motivo de prueba'),
        // evaluaciones: calificaciones
        calificarEvaluacion: () => califEvaluaciones.calificar(e.tutor, ev.id, a!.matriculaId, { intentoId: intentoEv.id, nota: 55, motivo: 'Corrección' }),
        puntuar: () => califEvaluaciones.puntuar(e.tutor, intentoEv.id, 'no-existe', { puntos: 1, motivo: 'Corrección' }),
        noRendida: () => califEvaluaciones.registrarNoRendida(e.tutor, ev2.id, { todos: true }),
        publicarEvaluacion: () => califEvaluaciones.publicar(e.tutor, ev.id),
        agregarArchivoEvaluacion: () => califEvaluaciones.agregarArchivo(e.tutor, califEv.id, pdf(), 'Motivo de prueba'),
        quitarArchivoEvaluacion: () => califEvaluaciones.quitarArchivo(e.tutor, califEv.id, 'no-existe', 'Motivo de prueba'),
        sustituta: () => evaluacionesSrv.crear(e.tutor, e.asignaturaId, { ...dtoEvaluacion(), sustituyeAId: ev.id }),
        invalidar: () => evaluacionesSrv.invalidar(e.tutor, ev.id, 'Error en el enunciado'),
        actualizarVersion: () => evaluacionesSrv.actualizarVersion(e.tutor, borradorEv.id, 'no-existe'),
        // plazos
        solicitarActividad: () => plazosActividades.solicitar(e.tutor, act2.id, pedido),
        aprobarActividad: () => plazosActividades.aprobar(admin, undefined, solAct, {}),
        rechazarActividad: () => plazosActividades.rechazar(admin, undefined, solAct, { motivo: 'Motivo de prueba' }),
        concederActividad: () => plazosActividades.conceder(admin, undefined, act2.id, pedido),
        solicitarEvaluacion: () => plazosEvaluaciones.solicitar(e.tutor, ev2.id, pedido),
        aprobarEvaluacion: () => plazosEvaluaciones.aprobar(admin, undefined, solEv, {}),
        rechazarEvaluacion: () => plazosEvaluaciones.rechazar(admin, undefined, solEv, { motivo: 'Motivo de prueba' }),
        concederEvaluacion: () => plazosEvaluaciones.conceder(admin, undefined, ev2.id, pedido),
        // plan
        crearPonderacion: () => planes.crearPonderacion(e.tutor, e.asignaturaId, { categoriaPlanId: categoriaId, actividadId: act2.id, puntos: 1 }),
        editarPonderacion: () => planes.editarPonderacion(e.tutor, ponderacionId, { puntos: 50, motivo: 'Motivo de prueba' }),
        retirarPonderacion: () => planes.retirarPonderacion(e.tutor, ponderacionId, 'Motivo de prueba'),
        asignarPlantilla: () => planes.asignarPlantilla(e.tutor, tutor(e), e.asignaturaId, plantilla2.id),
        // D-274: actividades y evaluaciones de la asignatura
        crearActividad: () => actividadesSrv.crear(e.tutor, e.asignaturaId, dtoActividad()),
        editarActividad: () => actividadesSrv.editar(e.tutor, borradorAct.id, { ...dtoActividad(), motivo: 'Motivo de prueba' }),
        publicarActividadEntrega: () => actividadesSrv.publicar(e.tutor, borradorAct.id),
        retirarActividad: () => actividadesSrv.retirarPublicacion(e.tutor, act2.id, 'Motivo de prueba'),
        borrarActividad: () => actividadesSrv.borrar(e.tutor, borradorAct.id),
        crearEvaluacion: () => evaluacionesSrv.crear(e.tutor, e.asignaturaId, dtoEvaluacion()),
        editarEvaluacion: () => evaluacionesSrv.editar(e.tutor, borradorEv.id, { ...dtoEvaluacion(), motivo: 'Motivo de prueba' }),
        publicarEvaluacionEntrega: () => evaluacionesSrv.publicar(e.tutor, borradorEv.id),
        retirarEvaluacion: () => evaluacionesSrv.retirarPublicacion(e.tutor, ev2.id, 'Motivo de prueba'),
        borrarEvaluacion: () => evaluacionesSrv.borrar(e.tutor, borradorEv.id),
      };
      const resultado: Array<[string, string | undefined]> = [];
      for (const [nombre, accion] of Object.entries(entradas)) resultado.push([nombre, await codigo(accion())]);
      expect(resultado).toEqual(Object.keys(entradas).map((n) => [n, 'asignatura-cerrada']));
      expect(await prisma.actividad.count({ where: { id: borradorAct.id } })).toBe(1);
      expect(await prisma.evaluacion.count({ where: { id: borradorEv.id } })).toBe(1);

      // al reabrir se vuelve a poder crear y borrar
      await cierres.reabrir(admin, cierre.id, 'Revisión por reclamo');
      await actividadesSrv.borrar(e.tutor, borradorAct.id);
      await evaluacionesSrv.borrar(e.tutor, borradorEv.id);
      expect(await prisma.actividad.count({ where: { id: borradorAct.id } })).toBe(0);
    });

    it('cerrar y calificar a la vez: la nota queda en el cierre o la escritura recibe 409', async () => {
      const { e, act } = await listaParaCerrar();
      const [a] = e.estudiantes;
      const entrega = await prisma.entrega.findFirstOrThrow({ where: { actividadId: act.id, matriculaId: a!.matriculaId }, include: { intentos: { select: { id: true } } } });
      const [cierre, escritura] = await Promise.allSettled([
        cierres.cerrar(admin, e.asignaturaId),
        califActividades.calificar(e.tutor, entrega.id, { intentoId: entrega.intentos[0]!.id, nota: 55, motivo: 'Corrección simultánea' }),
      ]);
      expect(cierre.status).toBe('fulfilled');
      const v = (cierre as PromiseFulfilledResult<Awaited<ReturnType<typeof cierres.cerrar>>>).value;
      const mia = v.resultados.find((r) => r.matriculaId === a!.matriculaId)!;
      if (escritura.status === 'fulfilled') {
        expect(mia.notaFinal).toBe('69.10'); // 0,6 × 55 + 0,4 × 90,25: la nota nueva entró antes del cierre
      } else {
        expect(escritura.reason).toBeInstanceOf(ConflictException);
        expect((escritura.reason as ConflictException).getResponse()).toMatchObject({ error: 'asignatura-cerrada' });
        expect(mia.notaFinal).toBe('84.40');
      }
      const enBd = await prisma.calificacion.findFirstOrThrow({ where: { entregaId: entrega.id }, select: { nota: true } });
      expect(Number(enBd.nota)).toBe(escritura.status === 'fulfilled' ? 55 : 80.5);
    });

    it('una actividad o evaluación con ponderación (vigente o retirada) no se borra (D-277)', async () => {
      const e = await escenario();
      const p = await plantillas.crear(admin, { nombre: `Plantilla borrar ${sufijo} ${++contador}`, categorias: [{ nombre: 'Todo', puntos: 100 }] });
      plantillasCreadas.push(p.id);
      await plantillas.activar(admin, p.id);
      const { plan } = await planes.asignarPlantilla(e.tutor, tutor(e), e.asignaturaId, p.id);
      const categoriaPlanId = plan!.categorias[0]!.id;
      const act = await actividadesSrv.crear(e.tutor, e.asignaturaId, dtoActividad());
      const ev = await evaluacionesSrv.crear(e.tutor, e.asignaturaId, dtoEvaluacion());
      const pa = await planes.crearPonderacion(e.tutor, e.asignaturaId, { categoriaPlanId, actividadId: act.id, puntos: 40 });
      const pe = await planes.crearPonderacion(e.tutor, e.asignaturaId, { categoriaPlanId, evaluacionId: ev.id, puntos: 40 });
      expect(await codigo(actividadesSrv.borrar(e.tutor, act.id))).toBe('elemento-ponderado');
      expect(await codigo(evaluacionesSrv.borrar(e.tutor, ev.id))).toBe('elemento-ponderado');
      // retirada sigue siendo historial
      await planes.retirarPonderacion(e.tutor, pa.ponderacionId, undefined);
      await planes.retirarPonderacion(e.tutor, pe.ponderacionId, undefined);
      expect(await codigo(actividadesSrv.borrar(e.tutor, act.id))).toBe('elemento-ponderado');
      expect(await codigo(evaluacionesSrv.borrar(e.tutor, ev.id))).toBe('elemento-ponderado');
      expect(await prisma.actividad.count({ where: { id: act.id } })).toBe(1);
      expect(await prisma.evaluacion.count({ where: { id: ev.id } })).toBe(1);
    });

    it('publicar y reabrir exigen el curso En curso o Finalizado (D-275)', async () => {
      const { e } = await listaParaCerrar();
      const v = await cierres.cerrar(admin, e.asignaturaId);
      await prisma.convocatoria.update({ where: { id: e.convocatoriaId }, data: { estado: 'suspendida', estadoAnterior: 'en_curso' } });
      expect(await codigo(cierres.publicar(admin, v.id))).toBe('curso-no-admite');
      expect(await codigo(cierres.reabrir(admin, v.id, 'Revisión por reclamo'))).toBe('curso-no-admite');
      expect(await prisma.cierreCalificacion.findUniqueOrThrow({ where: { id: v.id } })).toMatchObject({ estado: 'cerrado' });
      // Finalizado sí lo admite
      await prisma.convocatoria.update({ where: { id: e.convocatoriaId }, data: { estado: 'cerrada', estadoAnterior: null, cerradaEn: new Date() } });
      expect((await cierres.publicar(admin, v.id)).estado).toBe('publicado');
    });

    it('sin estudiantes vigentes ni finalizados no se cierra (D-276)', async () => {
      const { e, act, ev } = await conPlan(0);
      await publicar('actividad', act.id, e);
      await publicar('evaluacion', ev.id, e);
      expect(await codigo(cierres.cerrar(admin, e.asignaturaId))).toBe('sin-estudiantes');
      expect(await prisma.cierreCalificacion.count({ where: { asignaturaId: e.asignaturaId } })).toBe(0);
    });

    it('un plazo concedido a un grupo cuenta en «plazos-pendientes» mientras el grupo no esté archivado', async () => {
      const e = await escenario();
      const p = await plantillas.crear(admin, { nombre: `Plantilla grupal ${sufijo} ${++contador}`, categorias: [{ nombre: 'Todo', puntos: 100 }] });
      plantillasCreadas.push(p.id);
      await plantillas.activar(admin, p.id);
      const { plan } = await planes.asignarPlantilla(e.tutor, tutor(e), e.asignaturaId, p.id);
      const conjunto = await prisma.conjuntoGrupos.create({ data: { asignaturaId: e.asignaturaId, nombre: 'Conjunto de plazos', modo: 'manual', creadoPorId: e.tutor.id }, select: { id: true } });
      const grupo = await prisma.grupo.create({ data: { conjuntoId: conjunto.id, nombre: 'Grupo 1', capacidadMaxima: 5 }, select: { id: true } });
      const act = await prisma.actividad.create({
        data: { asignaturaId: e.asignaturaId, titulo: `Grupal ${++contador}`, fechaPublicacion: new Date(Date.now() - 10 * DIA), fechaVencimiento: new Date(Date.now() - 2 * DIA), vencimientoVigente: new Date(Date.now() - 2 * DIA), intentosMaximos: 1, modalidad: 'grupal', conjuntoId: conjunto.id, creadoPorId: e.tutor.id, estado: 'publicada' },
        select: { id: true },
      });
      await planes.crearPonderacion(e.tutor, e.asignaturaId, { categoriaPlanId: plan!.categorias[0]!.id, actividadId: act.id, puntos: 100 });
      const solicitud = await prisma.solicitudPlazo.create({
        data: { actividadId: act.id, tipo: 'extension', alcance: 'seleccionados', nuevaFecha: new Date(Date.now() + 5 * DIA), motivo: 'Motivo de prueba', solicitadoPorId: e.tutor.id},
        select: { id: true },
      });
      await prisma.destinatarioPlazo.create({ data: { solicitudId: solicitud.id, actividadId: act.id, modalidad: 'grupal', grupoId: grupo.id, conjuntoId: conjunto.id } });
      await prisma.solicitudPlazo.update({ where: { id: solicitud.id }, data: { estado: 'aprobada', resueltoPorId: admin.id, resueltoEn: new Date() } });
      const motivos = async () => (await servicio.ver({ tipo: 'admin' }, e.asignaturaId)).precondiciones.motivos.map((m) => m.codigo);
      expect(await motivos()).toContain('plazos-pendientes');
      await prisma.grupo.update({ where: { id: grupo.id }, data: { archivadoEn: new Date(), archivadoPorId: admin.id } });
      expect(await motivos()).not.toContain('plazos-pendientes');
    });

    it('el tutor con alcance parcial solo ve las asignaturas que tiene asignadas (dos asignaturas del mismo curso)', async () => {
      const { e } = await listaParaCerrar();
      const { cursoId } = await prisma.asignatura.findUniqueOrThrow({ where: { id: e.asignaturaId }, select: { cursoId: true } });
      const otra = await prisma.asignatura.create({ data: { cursoId, nombre: 'Sin asignar al tutor', orden: 7 }, select: { id: true } });
      await cierres.cerrar(admin, e.asignaturaId);
      expect((await cierres.historial(tutor(e), e.asignaturaId)).cierres).toHaveLength(1);
      await expect(cierres.historial(tutor(e), otra.id)).rejects.toBeInstanceOf(NotFoundException);
      await expect(servicio.ver(tutor(e), otra.id)).rejects.toBeInstanceOf(NotFoundException);
      await expect(planes.ver(tutor(e), otra.id)).rejects.toBeInstanceOf(NotFoundException);
      await expect(planes.crearPonderacion(e.tutor, otra.id, { categoriaPlanId: 'x', actividadId: 'y', puntos: 1 })).rejects.toBeInstanceOf(NotFoundException);
    });

    it('publicar el curso con una asignatura reabierta publica solo la cerrada', async () => {
      const { e } = await listaParaCerrar();
      const { cursoId } = await prisma.asignatura.findUniqueOrThrow({ where: { id: e.asignaturaId }, select: { cursoId: true } });
      const b = await prisma.asignatura.create({ data: { cursoId, nombre: 'Segunda', orden: 6 }, select: { id: true } });
      await tutoresSrv.asignar(admin, cursoId, { tutorId: e.tutor.id, asignaturaId: b.id });
      const p = await plantillas.crear(admin, { nombre: `Plantilla segunda ${sufijo} ${++contador}`, categorias: [{ nombre: 'Tareas', puntos: 60 }, { nombre: 'Examen', puntos: 40 }] });
      plantillasCreadas.push(p.id);
      await plantillas.activar(admin, p.id);
      const { plan } = await planes.asignarPlantilla(e.tutor, tutor(e), b.id, p.id);
      const cat = (n: string) => plan!.categorias.find((c) => c.nombre === n)!.id;
      const actB = await actividad({ ...e, asignaturaId: b.id });
      const evB = await evaluacion({ ...e, asignaturaId: b.id });
      await planes.crearPonderacion(e.tutor, b.id, { categoriaPlanId: cat('Tareas'), actividadId: actB.id, puntos: 60 });
      await planes.crearPonderacion(e.tutor, b.id, { categoriaPlanId: cat('Examen'), evaluacionId: evB.id, puntos: 40 });
      for (const m of e.estudiantes) {
        await calificarActividad(e, actB.id, m.matriculaId, m.estudianteId, 75);
        await calificarEvaluacion(e, evB.id, m.matriculaId, m.estudianteId, 85);
      }
      await publicar('actividad', actB.id, e);
      await publicar('evaluacion', evB.id, e);
      await cierres.cerrar(admin, e.asignaturaId);
      const cierreB = await cierres.cerrar(admin, b.id);
      await cierres.reabrir(admin, cierreB.id, 'Revisión por reclamo');
      const lote = await cierres.publicarCurso(admin, cursoId);
      expect(lote).toMatchObject({ publicadas: 1, noPublicadas: 1 });
      const porId = new Map(lote.resultados.map((r) => [r.asignaturaId, r]));
      expect(porId.get(e.asignaturaId)).toMatchObject({ estado: 'publicado' });
      expect(porId.get(b.id)).toMatchObject({ estado: 'no-publicado', error: 'cierre-no-vigente' });
      expect(await prisma.cierreCalificacion.findUniqueOrThrow({ where: { id: cierreB.id } })).toMatchObject({ estado: 'reabierto' });
    });

    it('cambiar de plantilla audita plan.plantilla_asignada con el valor anterior', async () => {
      const e = await escenario();
      const crearPlantilla = async (nombre: string) => {
        const p = await plantillas.crear(admin, { nombre: `${nombre} ${sufijo} ${++contador}`, categorias: [{ nombre: 'Única', puntos: 100 }] });
        plantillasCreadas.push(p.id);
        await plantillas.activar(admin, p.id);
        return p;
      };
      const p1 = await crearPlantilla('Primera');
      const p2 = await crearPlantilla('Segunda');
      const { plan } = await planes.asignarPlantilla(e.tutor, tutor(e), e.asignaturaId, p1.id);
      await planes.asignarPlantilla(e.tutor, tutor(e), e.asignaturaId, p2.id);
      const registros = await prisma.auditoria.findMany({ where: { accion: 'plan.plantilla_asignada', recursoId: plan!.id }, orderBy: { creadoEn: 'asc' } });
      expect(registros).toHaveLength(2);
      expect(registros[0]!.valorAnterior).toBeNull();
      expect(registros[1]!.valorAnterior).toMatchObject({ plantillaId: p1.id, version: 1 });
      expect(registros[1]!.valorNuevo).toMatchObject({ plantillaId: p2.id, asignaturaId: e.asignaturaId });
    });

    it('la base impide un resultado incoherente con la nota mínima y ponderar en una categoría reemplazada', async () => {
      const { e } = await listaParaCerrar();
      const v = await cierres.cerrar(admin, e.asignaturaId);
      const [a] = e.estudiantes;
      // la nota de la primera persona es 84,40 (aprobada): marcarla como reprobada es incoherente
      await expect(
        prisma.$executeRaw`INSERT INTO resultados_cierre (id, cierre_id, matricula_id, nota_final, aprobado, detalle) VALUES (${`r${sufijo}`}, ${v.id}, ${a!.matriculaId}, 84.40, false, '{}'::jsonb)`,
      ).rejects.toThrow(/nota mínima|resultado-incoherente/);

      const e2 = await escenario();
      const crear = async (nombre: string) => {
        const p = await plantillas.crear(admin, { nombre: `${nombre} ${sufijo} ${++contador}`, categorias: [{ nombre: 'Única', puntos: 100 }] });
        plantillasCreadas.push(p.id);
        await plantillas.activar(admin, p.id);
        return p;
      };
      const { plan } = await planes.asignarPlantilla(e2.tutor, tutor(e2), e2.asignaturaId, (await crear('Antes')).id);
      const vieja = plan!.categorias[0]!.id;
      await planes.asignarPlantilla(e2.tutor, tutor(e2), e2.asignaturaId, (await crear('Después')).id);
      const act = await actividad(e2);
      await expect(
        prisma.ponderacion.create({ data: { planId: plan!.id, categoriaPlanId: vieja, actividadId: act.id, puntos: 10, creadoPorId: e2.tutor.id } }),
      ).rejects.toThrow(/categoría ya no pertenece|categoria-reemplazada/);
    });
  });

  describe('historial del tutor y permisos', () => {
    it('el tutor ve el historial de su asignatura (solo lectura) y recibe 404 en otra o inexistente', async () => {
      const { e } = await listaParaCerrar();
      await cierres.cerrar(admin, e.asignaturaId);
      const h = await cierres.historial(tutor(e), e.asignaturaId);
      expect(h.cierres).toHaveLength(1);
      expect(h.cierres[0]).toMatchObject({ numero: 1, estado: 'cerrado', permisos: { reabrir: false } });
      expect(h.cierres[0]!.resultados).toHaveLength(2);
      await expect(cierres.historial({ tipo: 'tutor', usuarioId: e.ajenoId }, e.asignaturaId)).rejects.toBeInstanceOf(NotFoundException);
      await expect(cierres.historial(tutor(e), 'no-existe')).rejects.toBeInstanceOf(NotFoundException);
    });

    const guard = new RolesGuard(new Reflector());
    const contexto = <T extends object>(clase: new (...a: never[]) => T, rol: string, metodo: keyof T) =>
      ({
        getHandler: () => (clase.prototype as T)[metodo],
        getClass: () => clase,
        switchToHttp: () => ({ getRequest: () => ({ usuario: { roles: [rol] } }) }),
      }) as unknown as ExecutionContext;

    it.each(['cerrar', 'cerrarCurso', 'reabrir', 'publicar', 'publicarCurso', 'historial'] as const)('el coordinador, el tutor y el postulante reciben 403 en %s del administrador', (metodo) => {
      for (const rol of ['coordinador', 'tutor', 'postulante']) expect(() => guard.canActivate(contexto(AdminCierresCalificacionController, rol, metodo))).toThrow(ForbiddenException);
      expect(guard.canActivate(contexto(AdminCierresCalificacionController, 'administrador', metodo))).toBe(true);
    });

    it('las calificaciones del estudiante solo las abre el postulante', () => {
      for (const rol of ['coordinador', 'administrador', 'tutor']) expect(() => guard.canActivate(contexto(MisCalificacionesController, rol, 'listar'))).toThrow(ForbiddenException);
      expect(guard.canActivate(contexto(MisCalificacionesController, 'postulante', 'listar'))).toBe(true);
    });

    it('el historial del tutor: el coordinador, el administrador y el postulante reciben 403', () => {
      for (const rol of ['coordinador', 'administrador', 'postulante']) expect(() => guard.canActivate(contexto(TutorCierresCalificacionController, rol, 'historial'))).toThrow(ForbiddenException);
      expect(guard.canActivate(contexto(TutorCierresCalificacionController, 'tutor', 'historial'))).toBe(true);
    });
  });
});

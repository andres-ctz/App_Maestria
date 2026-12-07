import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ExecutionContext, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import dotenv from 'dotenv';
import { ArchivosService } from '../archivos/archivos.service.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { ConvocatoriasService } from '../convocatorias/convocatorias.service.js';
import { TutoresService } from '../cursos/tutores.service.js';
import { MatriculasService } from '../matriculas/matriculas.service.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AdminCalculoCalificacionesController, TutorCalculoCalificacionesController } from './calculo.controller.js';
import { CalculoCalificacionesService } from './calculo.service.js';
import { PlanesCalificacionService, type Quien } from './planes.service.js';
import { PlantillasCalificacionService } from './plantillas.service.js';

/**
 * Cálculo provisional y precondiciones de cierre (§12.3, §12.4, §12.9) contra la base local. Solo con PRUEBAS_BD=true:
 *   PRUEBAS_BD=true pnpm test -- calculo.integracion
 * Crea sus datos ficticios y los borra al terminar; la auditoría es inalterable y se conserva.
 */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

describeBd('Cálculo provisional de calificaciones (base local)', () => {
  let prisma: PrismaService;
  let convocatorias: ConvocatoriasService;
  let tutoresSrv: TutoresService;
  let plantillas: PlantillasCalificacionService;
  let planes: PlanesCalificacionService;
  let servicio: CalculoCalificacionesService;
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
      console.warn('Limpieza de calculo.integracion:', error instanceof Error ? error.message : error);
    }
  }

  const usuarioFijo = async (rol: 'tutor' | 'postulante', correo: string, nombres: string, numero: number) => {
    const u = await prisma.usuario.upsert({
      where: { correo },
      create: {
        tipoIdentificacion: 'cedula',
        numeroIdentificacion: `99000090${String(numero).padStart(2, '0')}`,
        nombres,
        apellidos: 'Pruebas de cálculo de calificaciones',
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
    const estudianteId = await usuarioFijo('postulante', `estudiante.pruebas-calculo.${indice + 1}@correo.example`, `Estudiante${indice + 1}`, indice + 1);
    const p = await prisma.postulacion.create({ data: { convocatoriaId, postulanteId: estudianteId, estado: 'admitida', datosEnviados: {}, enviadaEn: new Date(), validadaEn: new Date() }, select: { id: true } });
    postulacionesCreadas.push(p.id);
    const cupo = await prisma.asignacionCupo.create({ data: { convocatoriaId, postulacionId: p.id, asignadoPorId: admin.id }, select: { id: true } });
    const archivo = await prisma.archivo.create({
      data: { claveAlmacenamiento: `calculo-${sufijo}-${randomBytes(6).toString('hex')}`, nombreOriginal: 'c.pdf', tamano: 1, formato: 'pdf', tipoMime: 'application/pdf', checksum: 'a'.repeat(64), subidoPorId: admin.id },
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
    const vista = await convocatorias.crear(admin, { nombre: `Cálculo ${sufijo} ${contador}`, descripcion: 'Descripción de integración', programaId: base.programaId!, periodoId: base.periodoId!, cupos: 50 });
    await prisma.convocatoria.update({ where: { id: vista.id }, data: { estado: 'en_curso', ...FECHAS } });
    const curso = await prisma.curso.findUniqueOrThrow({ where: { convocatoriaId: vista.id } });
    const asignatura = await prisma.asignatura.create({ data: { cursoId: curso.id, nombre: 'Redacción' }, select: { id: true } });
    const tutorId = await usuarioFijo('tutor', 'tutor.pruebas-calculo@posgrado.example', 'Tutor', 50);
    await tutoresSrv.asignar(admin, curso.id, { tutorId, asignaturaId: asignatura.id });
    const ajenoId = await usuarioFijo('tutor', 'tutor2.pruebas-calculo@posgrado.example', 'TutorAjeno', 51);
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
    const limite = new Date(Date.now() - 3 * DIA); // una sola lectura del reloj: finalizadoEn no puede pasar de limiteEn
    const intento = await prisma.intentoEvaluacion.create({
      data: { evaluacionId, matriculaId, estudianteId, numero: 1, iniciadoEn: new Date(Date.now() - 4 * DIA), limiteEn: limite, estado: 'finalizado', finalizadoEn: limite, origenFin: 'estudiante', puntosPosibles: 10, puntosObtenidos: 9, notaAutomatica: nota },
      select: { id: true },
    });
    await prisma.calificacionEvaluacion.create({ data: { evaluacionId, matriculaId, intentoId: intento.id, nota, calificadoPorId: e.tutor.id } });
  };

  /** Plantilla «Tareas 60 / Examen 40» asignada, con la actividad (60) y la evaluación (40) ponderadas. */
  const conPlan = async (n = 1) => {
    const e = await escenario(n);
    const p = await plantillas.crear(admin, { nombre: `Plantilla cálculo ${sufijo} ${++contador}`, categorias: [{ nombre: 'Tareas', puntos: 60 }, { nombre: 'Examen', puntos: 40 }] });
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
    carpeta = await mkdtemp(join(tmpdir(), 'calculo-'));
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

    const facultad = await prisma.facultad.create({ data: { codigo: `ZC${sufijo}`, nombre: 'Facultad de integración (cálculo)' }, select: { id: true } });
    base.facultadId = facultad.id;
    const programa = await prisma.programa.create({ data: { codigo: `ZC${sufijo}`, nombre: 'Programa de integración (cálculo)', facultadId: facultad.id, modalidad: 'virtual' }, select: { id: true } });
    base.programaId = programa.id;
    const periodo = await prisma.periodoAcademico.create({
      data: { codigo: `ZC${sufijo}`, nombre: 'Período de integración (cálculo)', fechaInicio: new Date('2026-09-01T00:00:00Z'), fechaFin: new Date('2027-08-01T00:00:00Z') },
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

  it('con notas publicadas calcula la nota exacta (60 % actividad, 40 % evaluación) y la marca como provisional', async () => {
    const { e, act, ev } = await conPlan();
    const [m] = e.estudiantes;
    await calificarActividad(e, act.id, m!.matriculaId, m!.estudianteId, 80.5);
    await calificarEvaluacion(e, ev.id, m!.matriculaId, m!.estudianteId, 90.25);
    await publicar('actividad', act.id, e);
    await publicar('evaluacion', ev.id, e);

    const v = await servicio.ver(tutor(e), e.asignaturaId);
    expect(v.provisional).toBe(true);
    expect(v.notaMinima).toBe(70);
    expect(v.planCompleto).toBe(true);
    expect(v.elementos.map((x) => [x.tipo, x.puntos])).toEqual([['actividad', '60.00'], ['evaluacion', '40.00']]);
    const [est] = v.estudiantes;
    // 80,50 × 60 / 100 + 90,25 × 40 / 100 = 48,30 + 36,10
    expect(est!.elementos.map((x) => [x.estado, x.nota, x.aporte])).toEqual([['calificada', '80.50', '48.3000'], ['calificada', '90.25', '36.1000']]);
    expect(est!.notaProvisional).toBe('84.40');
    expect(est!.motivoSinNota).toBeNull();
    expect(est!.aprobado).toBe(true);
    expect(v.precondiciones).toEqual({ puedeCerrar: true, motivos: [] });
    // el administrador ve lo mismo
    const admin1 = await servicio.ver({ tipo: 'admin' }, e.asignaturaId);
    expect(admin1.estudiantes[0]!.notaProvisional).toBe('84.40');
  });

  it('sin publicar o sin calificar la nota es pendiente (no 0), la final queda nula y hay precondición', async () => {
    const { e, act, ev } = await conPlan(2);
    const [a, b] = e.estudiantes;
    await calificarActividad(e, act.id, a!.matriculaId, a!.estudianteId, 100);
    await calificarEvaluacion(e, ev.id, a!.matriculaId, a!.estudianteId, 100);
    await publicar('actividad', act.id, e); // la evaluación sigue sin publicar
    const v = await servicio.ver(tutor(e), e.asignaturaId);
    const porId = new Map(v.estudiantes.map((x) => [x.matriculaId, x]));
    const ea = porId.get(a!.matriculaId)!;
    expect(ea.elementos.map((x) => x.estado)).toEqual(['calificada', 'sin-publicar']);
    expect(ea.notaProvisional).toBeNull();
    expect(ea.motivoSinNota).toBe('pendientes');
    expect(ea.aprobado).toBeNull();
    const eb = porId.get(b!.matriculaId)!;
    expect(eb.elementos.map((x) => [x.estado, x.nota])).toEqual([['sin-calificar', null], ['sin-publicar', null]]);
    expect(v.precondiciones.puedeCerrar).toBe(false);
    const sinPublicar = v.precondiciones.motivos.find((m) => m.codigo === 'elementos-sin-publicar')!;
    expect(sinPublicar.elementos.map((x) => x.id)).toEqual([ev.id]);
    // b no rindió la evaluación ya cerrada: aparece en «Por revisar» (sin rendir, D-216)
    expect(v.precondiciones.motivos.find((m) => m.codigo === 'por-revisar')!.elementos.map((x) => x.id)).toEqual([ev.id]);
  });

  it('excluye a los retirados e incluye a los finalizados (D-268)', async () => {
    const { e, act, ev } = await conPlan(3);
    await prisma.matricula.update({ where: { id: e.estudiantes[0]!.matriculaId }, data: { estado: 'retirada', retiradaEn: new Date(), motivoRetiro: 'Retiro de prueba', retiradaPorId: admin.id } });
    await prisma.matricula.update({ where: { id: e.estudiantes[1]!.matriculaId }, data: { estado: 'finalizada', finalizadaEn: new Date() } });
    await publicar('actividad', act.id, e);
    await publicar('evaluacion', ev.id, e);
    const v = await servicio.ver(tutor(e), e.asignaturaId);
    const ids = v.estudiantes.map((x) => x.matriculaId);
    expect(ids).not.toContain(e.estudiantes[0]!.matriculaId);
    expect(ids).toEqual(expect.arrayContaining([e.estudiantes[1]!.matriculaId, e.estudiantes[2]!.matriculaId]));
    expect(v.estudiantes.find((x) => x.matriculaId === e.estudiantes[1]!.matriculaId)!.estadoMatricula).toBe('finalizada');
  });

  it('«No rendida» cuenta 0 en la evaluación', async () => {
    const { e, act, ev } = await conPlan();
    const [m] = e.estudiantes;
    await calificarActividad(e, act.id, m!.matriculaId, m!.estudianteId, 100);
    await prisma.calificacionEvaluacion.create({ data: { evaluacionId: ev.id, matriculaId: m!.matriculaId, noRendida: true, nota: 0, calificadoPorId: e.tutor.id } });
    await publicar('actividad', act.id, e);
    await publicar('evaluacion', ev.id, e);
    const est = (await servicio.ver(tutor(e), e.asignaturaId)).estudiantes[0]!;
    expect(est.elementos[1]).toMatchObject({ estado: 'calificada', nota: '0.00' });
    expect(est.notaProvisional).toBe('60.00');
    expect(est.aprobado).toBe(false);
  });

  it('una evaluación invalidada con puntos liberados bloquea el cierre y deja la nota nula (P1)', async () => {
    const { e, act, ev } = await conPlan();
    await publicar('actividad', act.id, e);
    await prisma.evaluacion.update({ where: { id: ev.id }, data: { invalidadaEn: new Date(), invalidadaPorId: e.tutor.id, motivoInvalidacion: 'Error en el enunciado' } });
    const v = await servicio.ver(tutor(e), e.asignaturaId);
    const codigos = v.precondiciones.motivos.map((m) => m.codigo);
    expect(codigos).toEqual(expect.arrayContaining(['plan-incompleto', 'puntos-liberados']));
    expect(v.elementos).toHaveLength(1);
    expect(v.estudiantes[0]!.notaProvisional).toBeNull();
    expect(v.estudiantes[0]!.motivoSinNota).toBe('plan-incompleto');
  });

  it('una entrega sin calificar es «por revisar» y una solicitud de plazo pendiente es «plazos-pendientes»', async () => {
    const { e, act } = await conPlan();
    const [m] = e.estudiantes;
    const entrega = await prisma.entrega.create({ data: { actividadId: act.id, modalidad: 'individual', matriculaId: m!.matriculaId }, select: { id: true } });
    await prisma.intentoEntrega.create({ data: { entregaId: entrega.id, numero: 1, enviadoEn: new Date(Date.now() - 3 * DIA), enviadoPorId: m!.estudianteId, matriculaEnviaId: m!.matriculaId, plazoAplicado: new Date(Date.now() - 2 * DIA) } });
    await prisma.solicitudPlazo.create({ data: { actividadId: act.id, tipo: 'reapertura', alcance: 'todos', nuevaFecha: new Date(Date.now() + DIA), motivo: 'Motivo de prueba', solicitadoPorId: e.tutor.id } });
    const v = await servicio.ver(tutor(e), e.asignaturaId);
    const porRevisar = v.precondiciones.motivos.find((x) => x.codigo === 'por-revisar')!;
    expect(porRevisar.elementos.map((x) => x.id)).toContain(act.id);
    const plazos = v.precondiciones.motivos.find((x) => x.codigo === 'plazos-pendientes')!;
    expect(plazos.elementos.map((x) => x.id)).toEqual([act.id]);
  });

  it('con el curso suspendido o en preparación el cierre no se admite (D-269)', async () => {
    const { e } = await conPlan();
    await prisma.convocatoria.update({ where: { id: e.convocatoriaId }, data: { estado: 'suspendida', estadoAnterior: 'en_curso' } });
    const v = await servicio.ver({ tipo: 'admin' }, e.asignaturaId);
    expect(v.precondiciones.motivos[0]!.codigo).toBe('curso-no-admite');
  });

  it('sin plan no hay notas: plan incompleto', async () => {
    const e = await escenario(1);
    const v = await servicio.ver(tutor(e), e.asignaturaId);
    expect(v.elementos).toEqual([]);
    expect(v.estudiantes[0]!.motivoSinNota).toBe('plan-incompleto');
    expect(v.precondiciones.motivos.map((m) => m.codigo)).toContain('plan-incompleto');
  });

  it('un tutor ajeno o una asignatura inexistente reciben 404', async () => {
    const { e } = await conPlan();
    await expect(servicio.ver({ tipo: 'tutor', usuarioId: e.ajenoId }, e.asignaturaId)).rejects.toBeInstanceOf(NotFoundException);
    await expect(servicio.ver({ tipo: 'admin' }, 'no-existe')).rejects.toBeInstanceOf(NotFoundException);
  });

  describe('permisos (RolesGuard sobre los controladores)', () => {
    const guard = new RolesGuard(new Reflector());
    const contexto = <T extends object>(clase: new (...a: never[]) => T, rol: string, metodo: keyof T) =>
      ({
        getHandler: () => (clase.prototype as T)[metodo],
        getClass: () => clase,
        switchToHttp: () => ({ getRequest: () => ({ usuario: { roles: [rol] } }) }),
      }) as unknown as ExecutionContext;

    it.each(['coordinador', 'administrador', 'postulante'])('%s recibe 403 en la ruta del tutor', (rol) => {
      expect(() => guard.canActivate(contexto(TutorCalculoCalificacionesController, rol, 'ver'))).toThrow(ForbiddenException);
    });

    it.each(['coordinador', 'tutor', 'postulante'])('%s recibe 403 en la ruta del administrador', (rol) => {
      expect(() => guard.canActivate(contexto(AdminCalculoCalificacionesController, rol, 'ver'))).toThrow(ForbiddenException);
    });

    it('el tutor y el administrador pasan en sus rutas', () => {
      expect(guard.canActivate(contexto(TutorCalculoCalificacionesController, 'tutor', 'ver'))).toBe(true);
      expect(guard.canActivate(contexto(AdminCalculoCalificacionesController, 'administrador', 'ver'))).toBe(true);
    });
  });
});

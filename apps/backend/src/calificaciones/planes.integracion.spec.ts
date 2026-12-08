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
import { MatriculasService } from '../matriculas/matriculas.service.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AdminPlanCalificacionController, TutorPlanCalificacionController } from './planes.controller.js';
import { PlanesCalificacionService, type Quien } from './planes.service.js';
import { PlantillasCalificacionService } from './plantillas.service.js';

/**
 * Plan de calificación y ponderaciones (§12.2) contra la base local. Solo con PRUEBAS_BD=true:
 *   PRUEBAS_BD=true pnpm test -- planes.integracion
 * Crea sus datos ficticios (curso En curso con dos asignaturas, actividades y evaluaciones insertadas directamente) y los borra al terminar;
 * la auditoría es inalterable y se conserva. Los tutores son fijos (upsert por correo) y se dejan inactivos.
 */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

type ErrorHttp = BadRequestException | ConflictException | NotFoundException;
const esHttp = (e: unknown): e is ErrorHttp => e instanceof BadRequestException || e instanceof ConflictException || e instanceof NotFoundException;

async function respuesta(promesa: Promise<unknown>): Promise<{ error: string; [k: string]: unknown }> {
  try {
    await promesa;
  } catch (e) {
    if (esHttp(e)) return e.getResponse() as { error: string };
    throw e;
  }
  throw new Error('Se esperaba un error');
}
const codigo = async (promesa: Promise<unknown>) => (await respuesta(promesa)).error;

describeBd('Plan de calificación y ponderaciones (base local)', () => {
  let prisma: PrismaService;
  let convocatorias: ConvocatoriasService;
  let tutoresSrv: TutoresService;
  let plantillas: PlantillasCalificacionService;
  let servicio: PlanesCalificacionService;
  let carpeta: string;
  let admin: { id: string; direccionIp: string };
  const base: { facultadId?: string; programaId?: string; periodoId?: string } = {};
  const sufijo = randomBytes(4).toString('hex');
  const fijos: string[] = [];
  const plantillasCreadas: string[] = [];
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
      console.warn('Limpieza de planes.integracion:', error instanceof Error ? error.message : error);
    }
  }

  const tutorFijo = async (correo: string, numero: number) => {
    const u = await prisma.usuario.upsert({
      where: { correo },
      create: {
        tipoIdentificacion: 'cedula',
        numeroIdentificacion: `99000080${String(numero).padStart(2, '0')}`,
        nombres: `Tutor${numero}`,
        apellidos: 'Pruebas de planes de calificación',
        correo,
        telefono: '+593990000098',
        roles: { create: [{ rol: 'tutor' }] },
      },
      update: { estado: 'activo' },
      select: { id: true },
    });
    fijos.push(u.id);
    return u.id;
  };

  const escenario = async () => {
    contador += 1;
    const vista = await convocatorias.crear(admin, { nombre: `Plan ${sufijo} ${contador}`, descripcion: 'Descripción de integración', programaId: base.programaId!, periodoId: base.periodoId!, cupos: 50 });
    await prisma.convocatoria.update({ where: { id: vista.id }, data: { estado: 'en_curso', ...FECHAS } });
    const curso = await prisma.curso.findUniqueOrThrow({ where: { convocatoriaId: vista.id } });
    const asignatura = await prisma.asignatura.create({ data: { cursoId: curso.id, nombre: 'Redacción' }, select: { id: true } });
    const otra = await prisma.asignatura.create({ data: { cursoId: curso.id, nombre: 'Metodología' }, select: { id: true } });
    const tutorId = await tutorFijo('tutor.pruebas-planes@posgrado.example', 1);
    await tutoresSrv.asignar(admin, curso.id, { tutorId, asignaturaId: asignatura.id });
    const ajenoId = await tutorFijo('tutor2.pruebas-planes@posgrado.example', 2);
    return { convocatoriaId: vista.id, cursoId: curso.id, asignaturaId: asignatura.id, otraAsignaturaId: otra.id, tutor: { id: tutorId, direccionIp: '::1' }, ajeno: { id: ajenoId, direccionIp: '::1' } };
  };
  type Escenario = Awaited<ReturnType<typeof escenario>>;

  const actividad = (asignaturaId: string, creadoPorId: string, titulo = `Tarea ${++contador}`) =>
    prisma.actividad.create({
      data: { asignaturaId, titulo, fechaPublicacion: new Date(Date.now() - DIA), fechaVencimiento: new Date(Date.now() + 7 * DIA), vencimientoVigente: new Date(Date.now() + 7 * DIA), intentosMaximos: 1, modalidad: 'individual', creadoPorId, estado: 'publicada' },
      select: { id: true },
    });
  const evaluacion = (asignaturaId: string, creadoPorId: string, extra: { sustituyeAId?: string } = {}) =>
    prisma.evaluacion.create({
      data: {
        asignaturaId,
        titulo: `Examen ${++contador}`,
        fechaPublicacion: new Date(Date.now() - 2 * DIA),
        fechaApertura: new Date(Date.now() - DIA),
        fechaCierre: new Date(Date.now() + 7 * DIA),
        cierreVigente: new Date(Date.now() + 7 * DIA),
        duracionMinutos: 30,
        intentosMaximos: 1,
        creadoPorId,
        estado: 'publicada',
        ...extra,
      },
      select: { id: true },
    });
  const invalidar = (evaluacionId: string, tutorId: string) =>
    prisma.evaluacion.update({ where: { id: evaluacionId }, data: { invalidadaEn: new Date(), invalidadaPorId: tutorId, motivoInvalidacion: 'Error en el enunciado' } });
  const publicarNotas = (tabla: 'actividad' | 'evaluacion', id: string, porId: string) =>
    tabla === 'actividad'
      ? prisma.actividad.update({ where: { id }, data: { calificacionesPublicadasEn: new Date(), calificacionesPublicadasPorId: porId } })
      : prisma.evaluacion.update({ where: { id }, data: { calificacionesPublicadasEn: new Date(), calificacionesPublicadasPorId: porId } });

  /** Plantilla activa con las categorías dadas (suman 100): por defecto Tareas 20, Examen 30, Proyecto 50. */
  const plantillaActiva = async (categorias = [{ nombre: 'Tareas', puntos: 20 }, { nombre: 'Examen', puntos: 30 }, { nombre: 'Proyecto', puntos: 50 }]) => {
    const p = await plantillas.crear(admin, { nombre: `Plantilla planes ${sufijo} ${++contador}`, categorias });
    plantillasCreadas.push(p.id);
    await plantillas.activar(admin, p.id);
    return p;
  };

  /** Escenario con plan asignado (plantilla por defecto) y la categoría `nombre`. */
  const conPlan = async () => {
    const e = await escenario();
    const pl = await plantillaActiva();
    const { plan } = await servicio.asignarPlantilla(e.tutor, tutor(e), e.asignaturaId, pl.id);
    const cat = (nombre: string) => plan!.categorias.find((c) => c.nombre === nombre)!;
    return { e, pl, plan: plan!, cat };
  };
  const tutor = (e: Escenario): Quien => ({ tipo: 'tutor', usuarioId: e.tutor.id });
  const ponderar = (e: Escenario, categoriaPlanId: string, elemento: { actividadId?: string; evaluacionId?: string }, puntos: number) =>
    servicio.crearPonderacion(e.tutor, e.asignaturaId, { categoriaPlanId, puntos, ...elemento });
  const rechazoDeBd = async (accion: () => Promise<unknown>): Promise<string> => {
    try {
      await accion();
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
    throw new Error('Se esperaba que la base rechazara la operación');
  };

  beforeAll(async () => {
    dotenv.config({ path: '../../.env' });
    dotenv.config({ path: '.env', override: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    carpeta = await mkdtemp(join(tmpdir(), 'planes-'));
    const config = { get: (k: string) => (k === 'TIME_ZONE' ? 'America/Guayaquil' : k === 'ALMACENAMIENTO_DIR' ? carpeta : undefined) } as unknown as ConfigService;
    const raiz = await prisma.usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } });
    admin = { id: raiz.id, direccionIp: '::1' };
    const auditoria = new AuditoriaService(prisma);
    tutoresSrv = new TutoresService(prisma, auditoria);
    const archivos = new ArchivosService(config, auditoria);
    convocatorias = new ConvocatoriasService(prisma, auditoria, config, new MatriculasService(prisma, auditoria, archivos, new NotificacionesService(prisma), config));
    plantillas = new PlantillasCalificacionService(prisma, auditoria);
    servicio = new PlanesCalificacionService(prisma, auditoria);

    const facultad = await prisma.facultad.create({ data: { codigo: `ZP${sufijo}`, nombre: 'Facultad de integración (planes)' }, select: { id: true } });
    base.facultadId = facultad.id;
    const programa = await prisma.programa.create({ data: { codigo: `ZP${sufijo}`, nombre: 'Programa de integración (planes)', facultadId: facultad.id, modalidad: 'virtual' }, select: { id: true } });
    base.programaId = programa.id;
    const periodo = await prisma.periodoAcademico.create({
      data: { codigo: `ZP${sufijo}`, nombre: 'Período de integración (planes)', fechaInicio: new Date('2026-09-01T00:00:00Z'), fechaFin: new Date('2027-08-01T00:00:00Z') },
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
      await paso(() =>
        prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT set_config('app.limpieza_pruebas', 'si', true)`;
          await tx.versionPonderacion.deleteMany({ where: { ponderacionId: { in: ponderacionesIds } } });
          await tx.ponderacion.deleteMany({ where: { id: { in: ponderacionesIds } } });
          await tx.categoriaPlan.deleteMany({ where: { planId: { in: planesIds } } });
          await tx.planCalificacion.deleteMany({ where: { id: { in: planesIds } } });
          await tx.evaluacion.updateMany({ where: { asignaturaId: { in: asignaturasIds } }, data: { sustituyeAId: null } });
          await tx.evaluacion.deleteMany({ where: { asignaturaId: { in: asignaturasIds } } });
          await tx.versionActividad.deleteMany({ where: { actividad: { asignaturaId: { in: asignaturasIds } } } });
          await tx.actividad.deleteMany({ where: { asignaturaId: { in: asignaturasIds } } });
        }),
      );
      await paso(() => prisma.plantillaCalificacion.deleteMany({ where: { id: { in: plantillasCreadas } } }));
      await paso(() => prisma.asignacionTutor.deleteMany({ where: { cursoId: { in: cursosIds } } }));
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

  // ------------------------------------------------------------------ plantilla del plan (D-263, D-264)

  describe('plantilla del plan', () => {
    it('asigna una plantilla activa, copia las categorías y audita; editar la plantilla después no cambia el plan', async () => {
      const e = await escenario();
      const pl = await plantillaActiva();
      const { plan } = await servicio.asignarPlantilla(e.tutor, tutor(e), e.asignaturaId, pl.id);
      expect(plan!.categorias.map((c) => [c.nombre, c.puntos])).toEqual([['Tareas', '20.00'], ['Examen', '30.00'], ['Proyecto', '50.00']]);
      expect(plan!.versionPlantilla).toBe(1);
      expect(plan!.totalPuntos).toBe('100.00');
      expect(plan!.completo).toBe(false);
      const reg = await prisma.auditoria.findFirstOrThrow({ where: { accion: 'plan.plantilla_asignada', recursoId: plan!.id } });
      expect(reg.actorId).toBe(e.tutor.id);

      await plantillas.editar(admin, pl.id, { nombre: pl.nombre, categorias: [{ nombre: 'Solo', puntos: 100 }] });
      const despues = await servicio.ver(tutor(e), e.asignaturaId);
      expect(despues.plan!.categorias.map((c) => c.nombre)).toEqual(['Tareas', 'Examen', 'Proyecto']);
      expect(despues.plan!.plantilla.versionActual).toBe(2);
      expect(despues.plan!.versionPlantilla).toBe(1);
    });

    it('rechaza una plantilla inactiva o inexistente', async () => {
      const e = await escenario();
      const inactiva = await plantillas.crear(admin, { nombre: `Inactiva ${sufijo}`, categorias: [{ nombre: 'A', puntos: 100 }] });
      plantillasCreadas.push(inactiva.id);
      expect(await codigo(servicio.asignarPlantilla(e.tutor, tutor(e), e.asignaturaId, inactiva.id))).toBe('plantilla-inactiva');
      await expect(servicio.asignarPlantilla(e.tutor, tutor(e), e.asignaturaId, 'no-existe')).rejects.toBeInstanceOf(NotFoundException);
    });

    it('permite cambiar de plantilla sin ponderaciones vigentes (conserva lo retirado) y lo impide con ponderaciones vigentes', async () => {
      const { e, plan, cat } = await conPlan();
      const act = await actividad(e.asignaturaId, e.tutor.id);
      const { ponderacionId } = await ponderar(e, cat('Tareas').id, { actividadId: act.id }, 10);
      const otra = await plantillaActiva([{ nombre: 'Único', puntos: 100 }]);
      expect(await codigo(servicio.asignarPlantilla(e.tutor, tutor(e), e.asignaturaId, otra.id))).toBe('plan-con-ponderaciones');

      await servicio.retirarPonderacion(e.tutor, ponderacionId);
      const { plan: nuevo } = await servicio.asignarPlantilla(e.tutor, tutor(e), e.asignaturaId, otra.id);
      expect(nuevo!.id).toBe(plan.id);
      expect(nuevo!.categorias.map((c) => c.nombre)).toEqual(['Único']);
      // las categorías anteriores siguen en la base (la ponderación retirada las referencia), marcadas como reemplazadas
      expect(await prisma.categoriaPlan.count({ where: { planId: plan.id, reemplazadaEn: { not: null } } })).toBe(3);
      expect(await codigo(servicio.asignarPlantilla(e.tutor, tutor(e), e.asignaturaId, otra.id))).toBe('plan-sin-cambios');
    });

    it('el administrador ve el plan y elige plantilla; el tutor ajeno recibe 404', async () => {
      const e = await escenario();
      const pl = await plantillaActiva();
      const sinPlan = await servicio.ver({ tipo: 'admin' }, e.asignaturaId);
      expect(sinPlan.plan).toBeNull();
      expect(sinPlan.plantillasDisponibles.some((p) => p.id === pl.id)).toBe(true);
      const asignado = await servicio.asignarPlantilla(admin, { tipo: 'admin' }, e.asignaturaId, pl.id);
      expect(asignado.plan!.categorias).toHaveLength(3);
      expect(asignado.permisos.ponderar).toBe(false);
      expect((await servicio.ver({ tipo: 'admin' }, e.asignaturaId)).permisos.ponderar).toBe(false);
      await expect(servicio.ver({ tipo: 'tutor', usuarioId: e.ajeno.id }, e.asignaturaId)).rejects.toBeInstanceOf(NotFoundException);
      await expect(servicio.asignarPlantilla(e.ajeno, { tipo: 'tutor', usuarioId: e.ajeno.id }, e.asignaturaId, pl.id)).rejects.toBeInstanceOf(NotFoundException);
      await expect(servicio.ver({ tipo: 'admin' }, 'no-existe')).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  // ------------------------------------------------------------------ ponderaciones (D-265…D-267, D-272)

  describe('ponderaciones', () => {
    it('crea, edita y retira con límites por categoría, versiones y auditoría', async () => {
      const { e, cat } = await conPlan();
      const a1 = await actividad(e.asignaturaId, e.tutor.id);
      const a2 = await actividad(e.asignaturaId, e.tutor.id);
      const a3 = await actividad(e.asignaturaId, e.tutor.id);
      const c = cat('Tareas');

      const p1 = await ponderar(e, c.id, { actividadId: a1.id }, 6.67);
      await ponderar(e, c.id, { actividadId: a2.id }, 6.67);
      const vista = await ponderar(e, c.id, { actividadId: a3.id }, 6.66);
      const tareas = vista.plan!.categorias.find((x) => x.nombre === 'Tareas')!;
      expect(tareas.usados).toBe('20.00');
      expect(tareas.disponibles).toBe('0.00');
      expect(vista.elementosSinPonderar).toHaveLength(0);

      const a4 = await actividad(e.asignaturaId, e.tutor.id);
      const agotada = await respuesta(ponderar(e, c.id, { actividadId: a4.id }, 1));
      expect(agotada.error).toBe('categoria-agotada');
      expect(agotada.disponibles).toBe('0.00');

      // editar: bajar libera, subir por encima de lo disponible excede (con cifras)
      await servicio.editarPonderacion(e.tutor, p1.ponderacionId, { puntos: 5 });
      const excede = await respuesta(servicio.editarPonderacion(e.tutor, p1.ponderacionId, { puntos: 7 }));
      expect(excede.error).toBe('excede-categoria');
      expect(excede.disponibles).toBe('6.67');
      expect(excede.puntosCategoria).toBe('20.00');
      expect(await codigo(servicio.editarPonderacion(e.tutor, p1.ponderacionId, { puntos: 5 }))).toBe('sin-cambios');
      expect(await codigo(servicio.editarPonderacion(e.tutor, p1.ponderacionId, { puntos: 0 }))).toBe('puntos-invalidos');
      expect(await codigo(servicio.editarPonderacion(e.tutor, p1.ponderacionId, { puntos: 1.005 }))).toBe('puntos-invalidos');

      // cambiar de categoría
      const examen = cat('Examen');
      const movida = await servicio.editarPonderacion(e.tutor, p1.ponderacionId, { puntos: 5, categoriaPlanId: examen.id });
      expect(movida.plan!.categorias.find((x) => x.nombre === 'Examen')!.usados).toBe('5.00');
      expect(await codigo(servicio.editarPonderacion(e.tutor, p1.ponderacionId, { puntos: 5, categoriaPlanId: 'otra' }))).toBe('categoria-invalida');

      // retirar: los puntos vuelven a estar disponibles y el elemento aparece sin ponderar; no se puede retirar dos veces
      const retirada = await servicio.retirarPonderacion(e.tutor, p1.ponderacionId);
      expect(retirada.plan!.categorias.find((x) => x.nombre === 'Examen')!.usados).toBe('0.00');
      expect(retirada.elementosSinPonderar.some((x) => x.id === a1.id)).toBe(true);
      expect(await codigo(servicio.retirarPonderacion(e.tutor, p1.ponderacionId))).toBe('ponderacion-retirada');
      expect(await codigo(servicio.editarPonderacion(e.tutor, p1.ponderacionId, { puntos: 4 }))).toBe('ponderacion-retirada');

      const versiones = await prisma.versionPonderacion.findMany({ where: { ponderacionId: p1.ponderacionId }, orderBy: { version: 'asc' } });
      expect(versiones.map((v) => [v.version, v.tipo])).toEqual([[1, 'creada'], [2, 'modificada'], [3, 'modificada'], [4, 'retirada']]);
      const mod = await prisma.auditoria.findMany({ where: { accion: 'ponderacion.modificada', recursoId: p1.ponderacionId } });
      expect(mod).toHaveLength(2);
      const bajada = mod.find((m) => (m.valorAnterior as { puntos: string }).puntos === '6.67')!;
      expect((bajada.valorNuevo as { puntos: string }).puntos).toBe('5.00');
      expect(await prisma.auditoria.count({ where: { accion: 'ponderacion.creada', recursoId: p1.ponderacionId } })).toBe(1);
      expect(await prisma.auditoria.count({ where: { accion: 'ponderacion.retirada', recursoId: p1.ponderacionId } })).toBe(1);
    });

    it('un elemento solo se pondera una vez y apunta a actividad O evaluación', async () => {
      const { e, cat } = await conPlan();
      const act = await actividad(e.asignaturaId, e.tutor.id);
      const ev = await evaluacion(e.asignaturaId, e.tutor.id);
      await ponderar(e, cat('Tareas').id, { actividadId: act.id }, 5);
      expect(await codigo(ponderar(e, cat('Examen').id, { actividadId: act.id }, 5))).toBe('elemento-ya-ponderado');
      expect(await codigo(ponderar(e, cat('Examen').id, { actividadId: act.id, evaluacionId: ev.id }, 5))).toBe('un-solo-elemento');
      expect(await codigo(ponderar(e, cat('Examen').id, {}, 5))).toBe('un-solo-elemento');
      await ponderar(e, cat('Examen').id, { evaluacionId: ev.id }, 10);
    });

    it('la base impone el CHECK de un solo tipo y el índice único entre las vigentes', async () => {
      const { e, plan, cat } = await conPlan();
      const act = await actividad(e.asignaturaId, e.tutor.id);
      const ev = await evaluacion(e.asignaturaId, e.tutor.id);
      const datos = { planId: plan.id, categoriaPlanId: cat('Tareas').id, puntos: 1, creadoPorId: e.tutor.id };
      expect(await rechazoDeBd(() => prisma.ponderacion.create({ data: { ...datos, actividadId: act.id, evaluacionId: ev.id } }))).toMatch(/ponderaciones_un_elemento|check/i);
      expect(await rechazoDeBd(() => prisma.ponderacion.create({ data: datos }))).toMatch(/ponderaciones_un_elemento|check/i);
      expect(await rechazoDeBd(() => prisma.ponderacion.create({ data: { ...datos, puntos: 0, actividadId: act.id } }))).toMatch(/ponderaciones_puntos|check/i);
      const primera = await prisma.ponderacion.create({ data: { ...datos, actividadId: act.id } });
      await prisma.versionPonderacion.create({ data: { ponderacionId: primera.id, version: 1, tipo: 'creada', cambiadoPorId: e.tutor.id, despues: {} } });
      expect(await rechazoDeBd(() => prisma.ponderacion.create({ data: { ...datos, actividadId: act.id } }))).toMatch(/ponderaciones_actividad_vigente|unique|único/i);
      expect(await rechazoDeBd(() => prisma.ponderacion.create({ data: { ...datos, evaluacionId: ev.id } }).then(() => prisma.ponderacion.create({ data: { ...datos, evaluacionId: ev.id } })))).toMatch(/ponderaciones_evaluacion_vigente|unique|único/i);
      // retirada, el elemento se puede volver a ponderar
      await prisma.ponderacion.update({ where: { id: primera.id }, data: { retiradaEn: new Date(), retiradaPorId: e.tutor.id } });
      await prisma.ponderacion.create({ data: { ...datos, actividadId: act.id } });
      // el historial es solo de inserciones
      expect(await rechazoDeBd(() => prisma.versionPonderacion.updateMany({ where: { ponderacionId: primera.id }, data: { motivo: 'x' } }))).toMatch(/modifica|inmutable/i);
      expect(await rechazoDeBd(() => prisma.versionPonderacion.deleteMany({ where: { ponderacionId: primera.id } }))).toMatch(/borra|inmutable/i);
    });

    it('rechaza un elemento de otra asignatura (servicio) y la base lo impide con la pista elemento-ajeno (trigger)', async () => {
      const { e, plan, cat } = await conPlan();
      const ajena = await actividad(e.otraAsignaturaId, e.tutor.id);
      const evAjena = await evaluacion(e.otraAsignaturaId, e.tutor.id);
      expect(await codigo(ponderar(e, cat('Tareas').id, { actividadId: ajena.id }, 5))).toBe('elemento-ajeno');
      expect(await codigo(ponderar(e, cat('Tareas').id, { evaluacionId: evAjena.id }, 5))).toBe('elemento-ajeno');
      const intento = async () => {
        try {
          await prisma.ponderacion.create({ data: { planId: plan.id, categoriaPlanId: cat('Tareas').id, puntos: 1, creadoPorId: e.tutor.id, actividadId: ajena.id } });
        } catch (error) {
          return JSON.stringify(error, Object.getOwnPropertyNames(error)) + String(error);
        }
        throw new Error('Se esperaba un rechazo de la base');
      };
      expect(await intento()).toMatch(/elemento-ajeno|no es de la asignatura del plan/);
      await expect(prisma.ponderacion.count({ where: { planId: plan.id } })).resolves.toBe(0);
    });

    it('una evaluación invalidada libera sus puntos; no se pondera y la sustituta propone categoría y puntos (D-266)', async () => {
      const { e, cat } = await conPlan();
      const ev = await evaluacion(e.asignaturaId, e.tutor.id);
      const act = await actividad(e.asignaturaId, e.tutor.id);
      const examen = cat('Examen');
      const p = await ponderar(e, examen.id, { evaluacionId: ev.id }, 30);
      await ponderar(e, cat('Tareas').id, { actividadId: act.id }, 20);
      expect(await codigo(ponderar(e, examen.id, { actividadId: (await actividad(e.asignaturaId, e.tutor.id)).id }, 1))).toBe('categoria-agotada');

      await invalidar(ev.id, e.tutor.id);
      const vista = await servicio.ver(tutor(e), e.asignaturaId);
      const cEx = vista.plan!.categorias.find((c) => c.nombre === 'Examen')!;
      expect(cEx.usados).toBe('0.00');
      expect(cEx.liberados).toBe('30.00');
      expect(cEx.disponibles).toBe('30.00');
      expect(cEx.liberadosPendientes).toBe('30.00');
      expect(cEx.ponderaciones[0].liberada).toBe(true);
      expect(vista.plan!.completo).toBe(false);
      expect(vista.plan!.liberados).toBe('30.00');
      // la invalidada no aparece como pendiente de ponderar y no se puede editar su ponderación
      expect(vista.elementosSinPonderar.some((x) => x.id === ev.id)).toBe(false);
      expect(await codigo(servicio.editarPonderacion(e.tutor, p.ponderacionId, { puntos: 10 }))).toBe('elemento-invalidado');

      // la sustituta trae la propuesta
      const sustituta = await evaluacion(e.asignaturaId, e.tutor.id, { sustituyeAId: ev.id });
      const conPropuesta = (await servicio.ver(tutor(e), e.asignaturaId)).elementosSinPonderar.find((x) => x.id === sustituta.id)!;
      expect(conPropuesta.propuesta).toEqual({ categoriaPlanId: examen.id, categoria: 'Examen', puntos: '30.00' });
      const otra = (await servicio.ver(tutor(e), e.asignaturaId)).elementosSinPonderar.find((x) => x.id !== sustituta.id && x.tipo === 'evaluacion');
      expect(otra).toBeUndefined();

      // reasignar lo liberado a la sustituta cierra la categoría sin pendientes y el plan queda completo tras repartir el resto
      const tras = await ponderar(e, examen.id, { evaluacionId: sustituta.id }, 30);
      const cTras = tras.plan!.categorias.find((c) => c.nombre === 'Examen')!;
      expect(cTras.disponibles).toBe('0.00');
      expect(cTras.liberadosPendientes).toBe('0.00');
      const proyecto = await actividad(e.asignaturaId, e.tutor.id);
      const final = await ponderar(e, cat('Proyecto').id, { actividadId: proyecto.id }, 50);
      expect(final.plan!.completo).toBe(true);
      // no se pondera una evaluación ya invalidada
      expect(await codigo(ponderar(e, cat('Proyecto').id, { evaluacionId: ev.id }, 1))).toBe('elemento-invalidado');
      await servicio.retirarPonderacion(e.tutor, p.ponderacionId);
      expect(await codigo(ponderar(e, examen.id, { evaluacionId: ev.id }, 1))).toBe('elemento-invalidado');
    });

    it('con calificaciones publicadas el motivo es obligatorio al editar y al retirar (D-272)', async () => {
      const { e, cat } = await conPlan();
      const act = await actividad(e.asignaturaId, e.tutor.id);
      const ev = await evaluacion(e.asignaturaId, e.tutor.id);
      const pa = await ponderar(e, cat('Tareas').id, { actividadId: act.id }, 10);
      const pe = await ponderar(e, cat('Examen').id, { evaluacionId: ev.id }, 10);
      await publicarNotas('actividad', act.id, e.tutor.id);
      await publicarNotas('evaluacion', ev.id, e.tutor.id);
      expect(await codigo(servicio.editarPonderacion(e.tutor, pa.ponderacionId, { puntos: 12 }))).toBe('motivo-obligatorio');
      expect(await codigo(servicio.editarPonderacion(e.tutor, pa.ponderacionId, { puntos: 12, motivo: 'a' }))).toBe('motivo-invalido');
      await servicio.editarPonderacion(e.tutor, pa.ponderacionId, { puntos: 12, motivo: 'Corrección del reparto' });
      expect(await codigo(servicio.retirarPonderacion(e.tutor, pe.ponderacionId))).toBe('motivo-obligatorio');
      await servicio.retirarPonderacion(e.tutor, pe.ponderacionId, 'Se anula el examen del plan');
      const reg = await prisma.auditoria.findFirstOrThrow({ where: { accion: 'ponderacion.retirada', recursoId: pe.ponderacionId } });
      expect(reg.motivo).toBe('Se anula el examen del plan');
      expect((await prisma.ponderacion.findUniqueOrThrow({ where: { id: pe.ponderacionId } })).motivoRetiro).toBe('Se anula el examen del plan');
    });

    it('sin plan no se pondera', async () => {
      const e = await escenario();
      const act = await actividad(e.asignaturaId, e.tutor.id);
      expect(await codigo(ponderar(e, 'x', { actividadId: act.id }, 5))).toBe('sin-plan');
    });

    it('dos ponderaciones simultáneas no superan la categoría', async () => {
      const { e, cat } = await conPlan();
      const act = await Promise.all([actividad(e.asignaturaId, e.tutor.id), actividad(e.asignaturaId, e.tutor.id), actividad(e.asignaturaId, e.tutor.id)]);
      const tareas = cat('Tareas');
      const resultados = await Promise.allSettled(act.map((a) => ponderar(e, tareas.id, { actividadId: a.id }, 12)));
      expect(resultados.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const codigos = await Promise.all(resultados.filter((r) => r.status === 'rejected').map((r) => respuesta(Promise.reject((r as PromiseRejectedResult).reason)).then((x) => x.error)));
      expect(codigos.sort()).toEqual(['excede-categoria', 'excede-categoria']);
      const vista = await servicio.ver(tutor(e), e.asignaturaId);
      expect(vista.plan!.categorias.find((c) => c.nombre === 'Tareas')!.usados).toBe('12.00');
    });
  });

  // ------------------------------------------------------------------ estados del curso y permisos

  describe('estado del curso', () => {
    it('Suspendido: solo lectura (409); Finalizado se puede ajustar; Cancelado es 404 para el tutor', async () => {
      const { e, pl, cat } = await conPlan();
      const act = await actividad(e.asignaturaId, e.tutor.id);
      const p = await ponderar(e, cat('Tareas').id, { actividadId: act.id }, 5);
      await prisma.convocatoria.update({ where: { id: e.convocatoriaId }, data: { estado: 'suspendida', estadoAnterior: 'en_curso' } });
      expect(await codigo(servicio.editarPonderacion(e.tutor, p.ponderacionId, { puntos: 6 }))).toBe('plan-solo-lectura');
      expect(await codigo(servicio.retirarPonderacion(e.tutor, p.ponderacionId))).toBe('plan-solo-lectura');
      expect(await codigo(ponderar(e, cat('Tareas').id, { actividadId: (await actividad(e.asignaturaId, e.tutor.id)).id }, 1))).toBe('plan-solo-lectura');
      expect(await codigo(servicio.asignarPlantilla(e.tutor, tutor(e), e.asignaturaId, pl.id))).toBe('plan-solo-lectura');
      const lectura = await servicio.ver(tutor(e), e.asignaturaId);
      expect(lectura.permisos).toEqual({ ponderar: false, cambiarPlantilla: false });

      await prisma.convocatoria.update({ where: { id: e.convocatoriaId }, data: { estado: 'cerrada', estadoAnterior: null, cerradaEn: new Date() } });
      await servicio.editarPonderacion(e.tutor, p.ponderacionId, { puntos: 6 });

      await prisma.convocatoria.update({ where: { id: e.convocatoriaId }, data: { estado: 'cancelada', estadoAnterior: null, cerradaEn: null } });
      await expect(servicio.ver(tutor(e), e.asignaturaId)).rejects.toBeInstanceOf(NotFoundException);
      await expect(servicio.editarPonderacion(e.tutor, p.ponderacionId, { puntos: 7 })).rejects.toBeInstanceOf(NotFoundException);
    });

    it('un tutor ajeno recibe 404 al ponderar, editar y retirar', async () => {
      const { e, cat } = await conPlan();
      const act = await actividad(e.asignaturaId, e.tutor.id);
      const p = await ponderar(e, cat('Tareas').id, { actividadId: act.id }, 5);
      await expect(servicio.crearPonderacion(e.ajeno, e.asignaturaId, { categoriaPlanId: cat('Tareas').id, actividadId: act.id, puntos: 1 })).rejects.toBeInstanceOf(NotFoundException);
      await expect(servicio.editarPonderacion(e.ajeno, p.ponderacionId, { puntos: 6 })).rejects.toBeInstanceOf(NotFoundException);
      await expect(servicio.retirarPonderacion(e.ajeno, p.ponderacionId)).rejects.toBeInstanceOf(NotFoundException);
      await expect(servicio.editarPonderacion(e.tutor, 'no-existe', { puntos: 6 })).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('permisos (RolesGuard sobre los controladores)', () => {
    const guard = new RolesGuard(new Reflector());
    const contexto = <T extends object>(clase: new (...a: never[]) => T, rol: string, metodo: keyof T) =>
      ({
        getHandler: () => (clase.prototype as T)[metodo],
        getClass: () => clase,
        switchToHttp: () => ({ getRequest: () => ({ usuario: { roles: [rol] } }) }),
      }) as unknown as ExecutionContext;

    it.each(['coordinador', 'administrador', 'postulante'])('%s recibe 403 en las rutas del tutor', (rol) => {
      for (const m of ['plan', 'asignarPlantilla', 'crearPonderacion', 'editarPonderacion', 'retirarPonderacion'] as const) {
        expect(() => guard.canActivate(contexto(TutorPlanCalificacionController, rol, m))).toThrow(ForbiddenException);
      }
    });

    it.each(['coordinador', 'tutor', 'postulante'])('%s recibe 403 en las rutas del administrador', (rol) => {
      for (const m of ['plan', 'asignarPlantilla'] as const) {
        expect(() => guard.canActivate(contexto(AdminPlanCalificacionController, rol, m))).toThrow(ForbiddenException);
      }
    });

    it('el tutor y el administrador pasan en sus rutas', () => {
      expect(guard.canActivate(contexto(TutorPlanCalificacionController, 'tutor', 'plan'))).toBe(true);
      expect(guard.canActivate(contexto(AdminPlanCalificacionController, 'administrador', 'plan'))).toBe(true);
    });
  });
});

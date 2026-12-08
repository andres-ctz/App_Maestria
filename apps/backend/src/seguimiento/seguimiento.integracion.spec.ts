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
import { localEnZona } from '../comun/zona-horaria.js';
import { CalculoCalificacionesService } from '../calificaciones/calculo.service.js';
import { PlanesCalificacionService, type Quien } from '../calificaciones/planes.service.js';
import { CalificacionesService } from '../actividades/calificaciones.service.js';
import { CalificacionesEvaluacionService } from '../evaluaciones/calificaciones.service.js';
import { EvaluacionesService } from '../evaluaciones/evaluaciones.service.js';
import { cerrarPertenenciasDeMatricula } from '../grupos/pertenencias.js';
import { PlantillasCalificacionService } from '../calificaciones/plantillas.service.js';
import { ConvocatoriasService } from '../convocatorias/convocatorias.service.js';
import { TutoresService } from '../cursos/tutores.service.js';
import { MatriculasService } from '../matriculas/matriculas.service.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { bloquearMatriculasDeRiesgo, recalcularRiesgo, recalcularTodosLosCursos } from '../riesgo/recalcular.js';
import { CATALOGO } from '../notificaciones/catalogo.js';
import { CierresCalificacionService } from '../calificaciones/cierres.service.js';
import { GestionSeguimientoController, MiSeguimientoController, TutorSeguimientoController } from './seguimiento.controller.js';
import { IndicadoresService } from './indicadores.service.js';
import { SeguimientoService } from './seguimiento.service.js';

/**
 * Seguimiento académico (§13.1; D-278…D-288) contra la base local. Solo con PRUEBAS_BD=true:
 *   PRUEBAS_BD=true pnpm test -- seguimiento.integracion
 * Crea sus datos ficticios y los borra al terminar (la limpieza fija `app.limpieza_pruebas`); la auditoría es inalterable y se conserva.
 */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

describeBd('Seguimiento académico (base local)', () => {
  import.meta.jest.setTimeout(30_000);
  let prisma: PrismaService;
  let convocatorias: ConvocatoriasService;
  let tutoresSrv: TutoresService;
  let servicio: SeguimientoService;
  let cierres: CierresCalificacionService;
  let plantillas: PlantillasCalificacionService;
  let planes: PlanesCalificacionService;
  let carpeta: string;
  let admin: { id: string; direccionIp: string };
  const base: { facultadId?: string; programaId?: string; otroProgramaId?: string; programaResumenId?: string; programaEstadosId?: string; periodoId?: string } = {};
  const sufijo = randomBytes(4).toString('hex');
  const fijos: string[] = [];
  const postulacionesCreadas: string[] = [];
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
      console.warn('Limpieza de seguimiento.integracion:', error instanceof Error ? error.message : error);
    }
  }

  const usuarioFijo = async (rol: 'tutor' | 'postulante' | 'coordinador', correo: string, nombres: string, numero: number) => {
    const u = await prisma.usuario.upsert({
      where: { correo },
      create: {
        tipoIdentificacion: 'cedula',
        numeroIdentificacion: `99000093${String(numero).padStart(2, '0')}`,
        nombres,
        apellidos: 'Pruebas de seguimiento',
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
    const estudianteId = await usuarioFijo('postulante', `estudiante.pruebas-seguimiento.${indice + 1}@correo.example`, `Estudiante${indice + 1}`, indice + 1);
    const p = await prisma.postulacion.create({ data: { convocatoriaId, postulanteId: estudianteId, estado: 'admitida', datosEnviados: {}, enviadaEn: new Date(), validadaEn: new Date() }, select: { id: true } });
    postulacionesCreadas.push(p.id);
    const cupo = await prisma.asignacionCupo.create({ data: { convocatoriaId, postulacionId: p.id, asignadoPorId: admin.id }, select: { id: true } });
    const archivo = await prisma.archivo.create({
      data: { claveAlmacenamiento: `seguimiento-${sufijo}-${randomBytes(6).toString('hex')}`, nombreOriginal: 'c.pdf', tamano: 1, formato: 'pdf', tipoMime: 'application/pdf', checksum: 'a'.repeat(64), subidoPorId: admin.id },
      select: { id: true },
    });
    const m = await prisma.matricula.create({
      data: { codigo: randomBytes(8).toString('hex').toUpperCase(), postulacionId: p.id, convocatoriaId, estudianteId, asignacionCupoId: cupo.id, responsableId: admin.id, comprobanteId: archivo.id, matriculadaEn: new Date(Date.now() - 3 * 86_400_000) },
      select: { id: true },
    });
    await prisma.historialMatricula.create({ data: { matriculaId: m.id, estadoAnterior: null, estadoNuevo: 'vigente', actorId: admin.id } });
    return { estudianteId, matriculaId: m.id };
  };

  /** Curso En curso con dos asignaturas: el tutor 1 solo alcanza A (si `conTutor`); el tutor 2 tiene el curso completo. */
  const escenario = async (opciones: { n?: number; conTutor?: boolean; programaId?: string } = {}) => {
    contador += 1;
    const vista = await convocatorias.crear(admin, {
      nombre: `Seguimiento ${sufijo} ${contador}`,
      descripcion: 'Descripción de integración',
      programaId: opciones.programaId ?? base.programaId!,
      periodoId: base.periodoId!,
      cupos: 50,
    });
    await prisma.convocatoria.update({ where: { id: vista.id }, data: { estado: 'en_curso', ...FECHAS } });
    const curso = await prisma.curso.findUniqueOrThrow({ where: { convocatoriaId: vista.id } });
    const a = await prisma.asignatura.create({ data: { cursoId: curso.id, nombre: 'Redacción' }, select: { id: true } });
    const b = await prisma.asignatura.create({ data: { cursoId: curso.id, nombre: 'Metodología' }, select: { id: true } });
    const tutorId = await usuarioFijo('tutor', 'tutor.pruebas-seguimiento@posgrado.example', 'Tutor', 50);
    const tutor2Id = await usuarioFijo('tutor', 'tutor2.pruebas-seguimiento@posgrado.example', 'TutorDos', 51);
    if (opciones.conTutor !== false) {
      await tutoresSrv.asignar(admin, curso.id, { tutorId, asignaturaId: a.id });
      await tutoresSrv.asignar(admin, curso.id, { tutorId: tutor2Id });
    }
    const estudiantes: Awaited<ReturnType<typeof nuevoEstudiante>>[] = [];
    for (let i = 0; i < (opciones.n ?? 1); i += 1) estudiantes.push(await nuevoEstudiante(vista.id, i));
    return {
      convocatoriaId: vista.id,
      cursoId: curso.id,
      asignaturaA: a.id,
      asignaturaB: b.id,
      tutor: { id: tutorId, direccionIp: '::1' },
      tutor2: { id: tutor2Id, direccionIp: '::2' },
      estudiantes,
    };
  };
  type Escenario = Awaited<ReturnType<typeof escenario>>;

  const hace = (ms: number) => localEnZona(new Date(Date.now() - ms));
  const enDias = (n: number) => new Date(Date.now() - 5 * 3600_000 + n * DIA).toISOString().slice(0, 10); // fecha en America/Guayaquil (UTC-5, sin horario de verano)
  const contacto = (extra: Record<string, unknown> = {}) => ({ tipo: 'contacto_tutoria' as const, medio: 'llamada' as const, resultado: 'contactado' as const, fechaContacto: hace(3_600_000) /* una hora atrás: nunca futura ni anterior a la matrícula (hace 3 días) */, descripcion: 'Se conversó sobre el avance.', ...extra });
  const registrar = (e: Escenario, extra: Record<string, unknown> = {}, tutor = e.tutor) => servicio.crearRegistro(tutor, e.estudiantes[0]!.matriculaId, contacto(extra) as never);
  /** Ejecuta SQL de prueba y devuelve el mensaje del error (o null si no falló). */
  const sqlFalla = async (sql: string, ...params: unknown[]): Promise<string | null> => {
    try {
      await prisma.$executeRawUnsafe(sql, ...params);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  };

  beforeAll(async () => {
    dotenv.config({ path: '../../.env' });
    dotenv.config({ path: '.env', override: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    carpeta = await mkdtemp(join(tmpdir(), 'seguimiento-'));
    const config = { get: (k: string) => (k === 'TIME_ZONE' ? 'America/Guayaquil' : k === 'ALMACENAMIENTO_DIR' ? carpeta : undefined) } as unknown as ConfigService;
    const raiz = await prisma.usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } });
    admin = { id: raiz.id, direccionIp: '::1' };
    const auditoria = new AuditoriaService(prisma);
    tutoresSrv = new TutoresService(prisma, auditoria);
    const archivos = new ArchivosService(config, auditoria);
    convocatorias = new ConvocatoriasService(prisma, auditoria, config, new MatriculasService(prisma, auditoria, archivos, new NotificacionesService(prisma), config));
    plantillas = new PlantillasCalificacionService(prisma, auditoria);
    planes = new PlanesCalificacionService(prisma, auditoria);
    const indicadoresSrv = new IndicadoresService(prisma, new CalculoCalificacionesService(prisma));
    servicio = new SeguimientoService(prisma, auditoria, indicadoresSrv);
    cierres = new CierresCalificacionService(prisma, auditoria, new CalculoCalificacionesService(prisma));

    const facultad = await prisma.facultad.create({ data: { codigo: `ZS${sufijo}`, nombre: 'Facultad de integración (seguimiento)' }, select: { id: true } });
    base.facultadId = facultad.id;
    const programa = await prisma.programa.create({ data: { codigo: `ZS${sufijo}`, nombre: 'Programa de integración (seguimiento)', facultadId: facultad.id, modalidad: 'virtual' }, select: { id: true } });
    base.programaId = programa.id;
    const otro = await prisma.programa.create({ data: { codigo: `ZT${sufijo}`, nombre: 'Otro programa de integración (seguimiento)', facultadId: facultad.id, modalidad: 'virtual' }, select: { id: true } });
    base.otroProgramaId = otro.id;
    const resumen = await prisma.programa.create({ data: { codigo: `ZU${sufijo}`, nombre: 'Programa de integración (resumen de seguimiento)', facultadId: facultad.id, modalidad: 'virtual' }, select: { id: true } });
    base.programaResumenId = resumen.id;
    const estados = await prisma.programa.create({ data: { codigo: `ZV${sufijo}`, nombre: 'Programa de integración (estados de seguimiento)', facultadId: facultad.id, modalidad: 'virtual' }, select: { id: true } });
    base.programaEstadosId = estados.id;
    const periodo = await prisma.periodoAcademico.create({
      data: { codigo: `ZS${sufijo}`, nombre: 'Período de integración (seguimiento)', fechaInicio: new Date('2026-09-01T00:00:00Z'), fechaFin: new Date('2027-08-01T00:00:00Z') },
      select: { id: true },
    });
    base.periodoId = periodo.id;
    await prisma.programaPeriodo.create({ data: { programaId: programa.id, periodoId: periodo.id } });
    await prisma.programaPeriodo.create({ data: { programaId: otro.id, periodoId: periodo.id } });
    await prisma.programaPeriodo.create({ data: { programaId: resumen.id, periodoId: periodo.id } });
    await prisma.programaPeriodo.create({ data: { programaId: estados.id, periodoId: periodo.id } });
  });

  afterAll(async () => {
    if (!prisma) return;
    try {
      const programas = [base.programaId, base.otroProgramaId, base.programaResumenId, base.programaEstadosId].filter((x): x is string => !!x);
      const convocatoriasIds = (await prisma.convocatoria.findMany({ where: { programaId: { in: programas } }, select: { id: true } })).map((c) => c.id);
      const cursosIds = (await prisma.curso.findMany({ where: { convocatoriaId: { in: convocatoriasIds } }, select: { id: true } })).map((c) => c.id);
      const asignaturasIds = (await prisma.asignatura.findMany({ where: { cursoId: { in: cursosIds } }, select: { id: true } })).map((a) => a.id);
      const mats = await prisma.matricula.findMany({ where: { convocatoriaId: { in: convocatoriasIds } }, select: { id: true, comprobanteId: true } });
      const matIds = mats.map((m) => m.id);
      const planesIds = (await prisma.planCalificacion.findMany({ where: { asignaturaId: { in: asignaturasIds } }, select: { id: true } })).map((p) => p.id);
      const ponderacionesIds = (await prisma.ponderacion.findMany({ where: { planId: { in: planesIds } }, select: { id: true } })).map((p) => p.id);
      const actividadesIds = (await prisma.actividad.findMany({ where: { asignaturaId: { in: asignaturasIds } }, select: { id: true } })).map((a) => a.id);
      const evaluacionesIds = (await prisma.evaluacion.findMany({ where: { asignaturaId: { in: asignaturasIds } }, select: { id: true } })).map((a) => a.id);
      const intentosEntregaIds = (await prisma.intentoEntrega.findMany({ where: { entrega: { actividadId: { in: actividadesIds } } }, select: { id: true } })).map((x) => x.id);
      const calificacionesIds = (await prisma.calificacion.findMany({ where: { entrega: { actividadId: { in: actividadesIds } } }, select: { id: true } })).map((x) => x.id);
      const calificacionesEvIds = (await prisma.calificacionEvaluacion.findMany({ where: { evaluacionId: { in: evaluacionesIds } }, select: { id: true } })).map((x) => x.id);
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
          await tx.pertenenciaGrupo.deleteMany({ where: { conjunto: { asignaturaId: { in: asignaturasIds } } } });
          await tx.grupo.deleteMany({ where: { conjunto: { asignaturaId: { in: asignaturasIds } } } });
          await tx.conjuntoGrupos.deleteMany({ where: { asignaturaId: { in: asignaturasIds } } });
          await tx.evaluacionRiesgo.deleteMany({ where: { matriculaId: { in: matIds } } });
          await tx.historialCompromiso.deleteMany({ where: { compromiso: { matriculaId: { in: matIds } } } });
          await tx.compromiso.deleteMany({ where: { matriculaId: { in: matIds } } });
          await tx.registroSeguimiento.deleteMany({ where: { matriculaId: { in: matIds }, reemplazaAId: { not: null } } });
          await tx.registroSeguimiento.deleteMany({ where: { matriculaId: { in: matIds } } });
        }),
      );
      await paso(() => prisma.plantillaCalificacion.deleteMany({ where: { id: { in: plantillasCreadas } } }));
      await paso(() => prisma.asignacionTutor.deleteMany({ where: { cursoId: { in: cursosIds } } }));
      await paso(() => prisma.historialMatricula.deleteMany({ where: { matriculaId: { in: matIds } } }));
      await paso(() => prisma.matricula.deleteMany({ where: { id: { in: matIds } } }));
      await paso(() => prisma.archivo.deleteMany({ where: { id: { in: mats.map((m) => m.comprobanteId) } } }));
      await paso(() => prisma.asignacionCupo.deleteMany({ where: { convocatoriaId: { in: convocatoriasIds } } }));
      await paso(() => prisma.decisionAdmision.deleteMany({ where: { postulacionId: { in: postulacionesCreadas } } }));
      await paso(() => prisma.postulacion.updateMany({ where: { id: { in: postulacionesCreadas } }, data: { estado: 'borrador' } }));
      await paso(() => prisma.postulacion.deleteMany({ where: { id: { in: postulacionesCreadas } } }));
      await paso(() => prisma.asignatura.deleteMany({ where: { id: { in: asignaturasIds } } }));
      await paso(() => prisma.curso.deleteMany({ where: { id: { in: cursosIds } } }));
      await paso(() => prisma.convocatoria.deleteMany({ where: { id: { in: convocatoriasIds } } }));
      await paso(() => prisma.usuario.updateMany({ where: { id: { in: fijos } }, data: { estado: 'inactivo' } }));
      await paso(() => prisma.asignacionCoordinador.deleteMany({ where: { programaId: { in: programas } } }));
      await paso(() => prisma.programaPeriodo.deleteMany({ where: { programaId: { in: programas } } }));
      if (base.periodoId) await paso(() => prisma.periodoAcademico.deleteMany({ where: { id: base.periodoId } }));
      await paso(() => prisma.programa.deleteMany({ where: { id: { in: programas } } }));
      if (base.facultadId) await paso(() => prisma.facultad.deleteMany({ where: { id: base.facultadId } }));
      // La limpieza debe haberlo borrado todo: si algo queda, la suite falla.
      const restos = {
        facultad: base.facultadId ? await prisma.facultad.count({ where: { id: base.facultadId } }) : 0,
        programas: await prisma.programa.count({ where: { id: { in: programas } } }),
        actividades: await prisma.actividad.count({ where: { id: { in: actividadesIds } } }),
        evaluaciones: await prisma.evaluacion.count({ where: { id: { in: evaluacionesIds } } }),
        entregas: await prisma.entrega.count({ where: { actividadId: { in: actividadesIds } } }),
        cierres: await prisma.cierreCalificacion.count({ where: { asignaturaId: { in: asignaturasIds } } }),
        planes: await prisma.planCalificacion.count({ where: { id: { in: planesIds } } }),
        plantillas: await prisma.plantillaCalificacion.count({ where: { id: { in: plantillasCreadas } } }),
        conjuntos: await prisma.conjuntoGrupos.count({ where: { asignaturaId: { in: asignaturasIds } } }),
        matriculas: await prisma.matricula.count({ where: { id: { in: matIds } } }),
        evaluacionesRiesgo: await prisma.evaluacionRiesgo.count({ where: { matriculaId: { in: matIds } } }),
      };
      if (Object.values(restos).some((n) => n > 0)) throw new Error(`La limpieza dejó datos de prueba: ${JSON.stringify(restos)}`);
    } finally {
      if (carpeta) await rm(carpeta, { recursive: true, force: true });
      await prisma.$disconnect();
    }
  });

  // ------------------------------------------------------------------ alcance del tutor

  it('el tutor lista y abre solo matrículas de su alcance; otro curso es 404', async () => {
    const e = await escenario({ n: 2 });
    const ajeno = await escenario({ conTutor: false });
    const lista = await servicio.listarTutor(e.tutor.id, {});
    const ids = lista.estudiantes.map((x) => x.matriculaId);
    expect(ids).toEqual(expect.arrayContaining(e.estudiantes.map((x) => x.matriculaId)));
    expect(ids).not.toContain(ajeno.estudiantes[0]!.matriculaId);
    await expect(servicio.detalleTutor(e.tutor.id, ajeno.estudiantes[0]!.matriculaId)).rejects.toBeInstanceOf(NotFoundException);
    await expect(servicio.listarTutor(e.tutor.id, { cursoId: ajeno.cursoId })).rejects.toBeInstanceOf(NotFoundException);
    await expect(servicio.crearRegistro(e.tutor, ajeno.estudiantes[0]!.matriculaId, contacto() as never)).rejects.toBeInstanceOf(NotFoundException);
    await expect(servicio.crearCompromiso(e.tutor, ajeno.estudiantes[0]!.matriculaId, { descripcion: 'x', fechaLimite: enDias(3) })).rejects.toBeInstanceOf(NotFoundException);
    const ficha = lista.estudiantes.find((x) => x.matriculaId === e.estudiantes[0]!.matriculaId)!;
    expect(ficha.conteos).toEqual({ registros: 0, compromisosPendientes: 0, compromisosVencidos: 0 });
  });

  it('el filtro de asignatura exige que el tutor la alcance y registrar con una que no alcanza es 404', async () => {
    const e = await escenario();
    await expect(servicio.listarTutor(e.tutor.id, { asignaturaId: e.asignaturaB })).rejects.toBeInstanceOf(NotFoundException);
    await expect(servicio.listarTutor(e.tutor.id, { asignaturaId: e.asignaturaA })).resolves.toBeDefined();
    await expect(registrar(e, { asignaturaId: e.asignaturaB })).rejects.toBeInstanceOf(NotFoundException);
    // El tutor del curso completo sí alcanza B.
    await expect(registrar(e, { asignaturaId: e.asignaturaB }, e.tutor2)).resolves.toBeDefined();
    const { registro } = await registrar(e, { asignaturaId: e.asignaturaA });
    expect(registro.asignatura).toEqual({ id: e.asignaturaA, nombre: 'Redacción' });
    const lista = await servicio.listarTutor(e.tutor.id, { asignaturaId: e.asignaturaA });
    expect(lista.estudiantes[0]!.conteos.registros).toBe(1); // solo el de la asignatura A
  });

  // ------------------------------------------------------------------ registros

  it('valida el contacto de tutoría, el tipo y la fecha', async () => {
    const e = await escenario();
    await expect(registrar(e, { medio: undefined })).rejects.toBeInstanceOf(BadRequestException);
    await expect(registrar(e, { tipo: 'observacion' })).rejects.toBeInstanceOf(BadRequestException); // observación con medio
    await expect(registrar(e, { fechaContacto: localEnZona(new Date(Date.now() + 2 * DIA)) })).rejects.toMatchObject({ response: { error: 'fecha-futura' } });
    await expect(registrar(e, { descripcion: '   ' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(registrar(e, { descripcion: 'x'.repeat(2001) })).rejects.toBeInstanceOf(BadRequestException);
    const { registro } = await registrar(e, { tipo: 'seguimiento', medio: undefined, resultado: undefined });
    expect(registro).toMatchObject({ tipo: 'seguimiento', medio: null, resultado: null, anulacion: null, autor: { id: e.tutor.id } });
  });

  it('anular: solo el autor, con motivo, una vez, con corrección enlazada y auditoría (D-280, D-282, D-287)', async () => {
    const e = await escenario();
    const { registro } = await registrar(e);
    await expect(servicio.anularRegistro(e.tutor2, registro.id, { motivo: 'Error de captura' })).rejects.toMatchObject({ response: { error: 'solo-el-autor' } });
    await expect(servicio.anularRegistro(e.tutor, registro.id, { motivo: '  ' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(servicio.anularRegistro(e.tutor, registro.id, { motivo: 'ab' })).rejects.toBeInstanceOf(BadRequestException);
    const r = await servicio.anularRegistro(e.tutor, registro.id, { motivo: 'Error de captura', reemplazo: contacto({ descripcion: 'Descripción corregida.' }) as never });
    expect(r.registro.anulacion).toMatchObject({ motivo: 'Error de captura', anuladoPor: { id: e.tutor.id } });
    expect(r.registro.reemplazadoPorId).toBe(r.reemplazo!.id);
    expect(r.reemplazo!.reemplazaAId).toBe(registro.id);
    await expect(servicio.anularRegistro(e.tutor, registro.id, { motivo: 'Otra vez' })).rejects.toMatchObject({ response: { error: 'ya-anulado' } });
    const auditoria = await prisma.auditoria.findMany({ where: { accion: 'seguimiento.registro_anulado', recursoId: registro.id } });
    expect(auditoria).toHaveLength(1);
    expect(auditoria[0]).toMatchObject({ actorId: e.tutor.id, motivo: 'Error de captura' });
    const detalle = await servicio.detalleTutor(e.tutor2.id, e.estudiantes[0]!.matriculaId);
    expect(detalle.registros).toHaveLength(2); // el anulado se conserva con su anulación
    const lista = await servicio.listarTutor(e.tutor.id, {});
    expect(lista.estudiantes.find((x) => x.matriculaId === e.estudiantes[0]!.matriculaId)!.conteos.registros).toBe(1); // los anulados no cuentan
  });

  it('anular sin corrección tampoco reemplaza nada', async () => {
    const e = await escenario();
    const { registro } = await registrar(e);
    const r = await servicio.anularRegistro(e.tutor, registro.id, { motivo: 'Registro duplicado' });
    expect(r.reemplazo).toBeNull();
    expect(r.registro.reemplazadoPorId).toBeNull();
  });

  // ------------------------------------------------------------------ compromisos

  it('compromisos: transiciones desde pendiente, motivo obligatorio, historial y auditoría (D-281, D-287)', async () => {
    const e = await escenario();
    const m = e.estudiantes[0]!.matriculaId;
    await expect(servicio.crearCompromiso(e.tutor, m, { descripcion: 'Entregar el borrador', fechaLimite: enDias(-1) })).rejects.toMatchObject({ response: { error: 'fecha-pasada' } });
    await expect(servicio.crearCompromiso(e.tutor, m, { descripcion: 'Entregar el borrador', fechaLimite: '2026-02-31' })).rejects.toBeInstanceOf(BadRequestException);
    const { registro } = await registrar(e);
    const { compromiso } = await servicio.crearCompromiso(e.tutor, m, { descripcion: 'Entregar el borrador', fechaLimite: enDias(5), registroId: registro.id });
    expect(compromiso).toMatchObject({ estado: 'pendiente', vencido: false, registroId: registro.id });
    expect(compromiso.fechaLimite.texto).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
    expect(compromiso.historial).toHaveLength(1);

    await expect(servicio.cambiarEstadoCompromiso(e.tutor, compromiso.id, { estado: 'no_cumplido' })).rejects.toMatchObject({ response: { error: 'motivo-obligatorio' } });
    await expect(servicio.cambiarEstadoCompromiso(e.tutor, compromiso.id, { estado: 'cancelado', motivo: ' ' })).rejects.toMatchObject({ response: { error: 'motivo-obligatorio' } });
    const r = await servicio.cambiarEstadoCompromiso(e.tutor2, compromiso.id, { estado: 'no_cumplido', motivo: 'No entregó' });
    expect(r.compromiso.estado).toBe('no_cumplido');
    expect(r.compromiso.historial.map((h) => [h.estadoAnterior, h.estadoNuevo, h.motivo])).toEqual([
      [null, 'pendiente', null],
      ['pendiente', 'no_cumplido', 'No entregó'],
    ]);
    await expect(servicio.cambiarEstadoCompromiso(e.tutor, compromiso.id, { estado: 'cumplido' })).rejects.toMatchObject({ response: { error: 'transicion-invalida' } });
    const auditoria = await prisma.auditoria.findMany({ where: { accion: 'seguimiento.compromiso_estado', recursoId: compromiso.id } });
    expect(auditoria).toHaveLength(1);
    expect(auditoria[0]).toMatchObject({ actorId: e.tutor2.id, motivo: 'No entregó', valorAnterior: { estado: 'pendiente' } });

    // Un compromiso no se enlaza a un registro anulado ni a uno de otra matrícula.
    const anulado = await servicio.anularRegistro(e.tutor, registro.id, { motivo: 'Error de captura' });
    await expect(servicio.crearCompromiso(e.tutor, m, { descripcion: 'Otro', fechaLimite: enDias(5), registroId: anulado.registro.id })).rejects.toBeInstanceOf(ConflictException);
    await expect(servicio.crearCompromiso(e.tutor, m, { descripcion: 'Otro', fechaLimite: enDias(5), registroId: 'no-existe' })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('un compromiso pendiente cuya fecha límite pasó figura como vencido en la lista y el detalle', async () => {
    const e = await escenario();
    const m = e.estudiantes[0]!.matriculaId;
    await prisma.compromiso.create({ data: { matriculaId: m, autorId: e.tutor.id, descripcion: 'Vencido ayer', fechaLimite: new Date(`${enDias(-2)}T00:00:00Z`) } });
    await prisma.compromiso.create({ data: { matriculaId: m, autorId: e.tutor.id, descripcion: 'Vence mañana', fechaLimite: new Date(`${enDias(2)}T00:00:00Z`) } });
    const lista = await servicio.listarTutor(e.tutor.id, {});
    expect(lista.estudiantes.find((x) => x.matriculaId === m)!.conteos).toMatchObject({ compromisosPendientes: 2, compromisosVencidos: 1 });
    const detalle = await servicio.detalleTutor(e.tutor.id, m);
    expect(detalle.compromisos.map((c) => [c.descripcion, c.vencido])).toEqual([['Vencido ayer', true], ['Vence mañana', false]]);
  });

  it('dos cambios de estado simultáneos del mismo compromiso: uno gana y el otro recibe 409', async () => {
    const e = await escenario();
    const { compromiso } = await servicio.crearCompromiso(e.tutor, e.estudiantes[0]!.matriculaId, { descripcion: 'Carrera', fechaLimite: enDias(5) });
    const r = await Promise.allSettled([
      servicio.cambiarEstadoCompromiso(e.tutor, compromiso.id, { estado: 'cumplido' }),
      servicio.cambiarEstadoCompromiso(e.tutor2, compromiso.id, { estado: 'no_cumplido', motivo: 'No entregó' }),
    ]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    const perdedor = r.find((x) => x.status === 'rejected') as PromiseRejectedResult;
    expect(perdedor.reason).toBeInstanceOf(ConflictException);
    expect(perdedor.reason).toMatchObject({ response: { error: 'transicion-invalida' } });
    expect(await prisma.historialCompromiso.count({ where: { compromisoId: compromiso.id } })).toBe(2);
  });

  it('el motivo conserva los saltos de línea igual que la descripción (M9)', async () => {
    const e = await escenario();
    const { compromiso } = await servicio.crearCompromiso(e.tutor, e.estudiantes[0]!.matriculaId, { descripcion: 'Con saltos\nde línea', fechaLimite: enDias(5) });
    expect(compromiso.descripcion).toBe('Con saltos\nde línea');
    const r = await servicio.cambiarEstadoCompromiso(e.tutor, compromiso.id, { estado: 'cancelado', motivo: '  Primera   línea\nsegunda  ' });
    expect(r.compromiso.historial[1]!.motivo).toBe('Primera línea\nsegunda');
  });

  it('la fecha límite de hoy se acepta entre las 19:00 y las 23:59 de Ecuador, aunque en UTC ya sea mañana', async () => {
    const e = await escenario();
    const m = e.estudiantes[0]!.matriculaId;
    const ahora = new Date('2026-12-05T03:30:00Z'); // 22:30 del 04/12/2026 en Guayaquil
    await expect(servicio.crearCompromiso(e.tutor, m, { descripcion: 'Hoy en Ecuador', fechaLimite: '2026-12-04' }, ahora)).resolves.toBeDefined();
    await expect(servicio.crearCompromiso(e.tutor, m, { descripcion: 'Ayer en Ecuador', fechaLimite: '2026-12-03' }, ahora)).rejects.toMatchObject({ response: { error: 'fecha-pasada' } });
  });

  it('el contacto no puede ser de un día anterior a la matrícula (M6)', async () => {
    const e = await escenario();
    await expect(registrar(e, { fechaContacto: hace(4 * DIA) })).rejects.toMatchObject({ response: { error: 'fecha-anterior-matricula' } });
  });

  it('gestión pagina el listado con total, página y tamaño (por defecto 50)', async () => {
    const e = await escenario({ n: 3 });
    const todo = await servicio.listarGestion({ cursoId: e.cursoId }, undefined);
    expect(todo).toMatchObject({ total: 3, pagina: 1, tamano: 50 });
    expect(todo.estudiantes).toHaveLength(3);
    const segunda = await servicio.listarGestion({ cursoId: e.cursoId, pagina: 2, tamano: 2 }, undefined);
    expect(segunda).toMatchObject({ total: 3, pagina: 2, tamano: 2 });
    expect(segunda.estudiantes.map((x) => x.matriculaId)).toEqual([todo.estudiantes[2]!.matriculaId]);
    expect((await servicio.listarGestion({ cursoId: e.cursoId, pagina: 9, tamano: 2 }, undefined)).estudiantes).toEqual([]);
  });

  // ------------------------------------------------------------------ estados (D-284)

  it('retirada: solo lectura y fuera de la lista por defecto', async () => {
    const e = await escenario({ n: 2 });
    const [a, b] = e.estudiantes;
    await registrar(e);
    await prisma.matricula.update({ where: { id: a!.matriculaId }, data: { estado: 'retirada', retiradaEn: new Date(), motivoRetiro: 'Prueba', retiradaPorId: admin.id } });
    const ids = (r: { estudiantes: { matriculaId: string }[] }) => r.estudiantes.map((x) => x.matriculaId);
    expect(ids(await servicio.listarTutor(e.tutor.id, {}))).not.toContain(a!.matriculaId);
    expect(ids(await servicio.listarTutor(e.tutor.id, {}))).toContain(b!.matriculaId);
    expect(ids(await servicio.listarTutor(e.tutor.id, { incluirRetiradas: 'true' }))).toContain(a!.matriculaId);
    const detalle = await servicio.detalleTutor(e.tutor.id, a!.matriculaId);
    expect(detalle.matricula.puedeEscribir).toBe(false);
    expect(detalle.registros).toHaveLength(1);
    await expect(servicio.crearRegistro(e.tutor, a!.matriculaId, contacto() as never)).rejects.toMatchObject({ response: { error: 'seguimiento-solo-lectura' } });
    await expect(servicio.crearCompromiso(e.tutor, a!.matriculaId, { descripcion: 'x', fechaLimite: enDias(3) })).rejects.toMatchObject({ response: { error: 'seguimiento-solo-lectura' } });
    await expect(servicio.anularRegistro(e.tutor, detalle.registros[0]!.id, { motivo: 'Motivo' })).rejects.toMatchObject({ response: { error: 'seguimiento-solo-lectura' } });
  });

  it('curso Suspendido: solo lectura; Finalizado: se escribe; Cancelado: 404 para el tutor', async () => {
    const e = await escenario();
    const m = e.estudiantes[0]!.matriculaId;
    const { registro } = await registrar(e);
    const { compromiso } = await servicio.crearCompromiso(e.tutor, m, { descripcion: 'Pendiente', fechaLimite: enDias(4) });

    await prisma.convocatoria.update({ where: { id: e.convocatoriaId }, data: { estado: 'suspendida', estadoAnterior: 'en_curso', motivoEstado: 'Prueba' } });
    await expect(registrar(e)).rejects.toMatchObject({ response: { error: 'seguimiento-solo-lectura' } });
    await expect(servicio.cambiarEstadoCompromiso(e.tutor, compromiso.id, { estado: 'cumplido' })).rejects.toMatchObject({ response: { error: 'seguimiento-solo-lectura' } });
    await expect(servicio.anularRegistro(e.tutor, registro.id, { motivo: 'Motivo' })).rejects.toMatchObject({ response: { error: 'seguimiento-solo-lectura' } });
    expect((await servicio.detalleTutor(e.tutor.id, m)).matricula.puedeEscribir).toBe(false);

    await prisma.convocatoria.update({ where: { id: e.convocatoriaId }, data: { estado: 'cerrada', estadoAnterior: null, motivoEstado: null, cerradaEn: new Date() } });
    await expect(registrar(e)).resolves.toBeDefined();
    await expect(servicio.cambiarEstadoCompromiso(e.tutor, compromiso.id, { estado: 'cumplido' })).resolves.toBeDefined();

    await prisma.convocatoria.update({ where: { id: e.convocatoriaId }, data: { estado: 'cancelada', estadoAnterior: null, motivoEstado: 'Prueba', cerradaEn: null } });
    await expect(servicio.detalleTutor(e.tutor.id, m)).rejects.toBeInstanceOf(NotFoundException);
    await expect(registrar(e)).rejects.toBeInstanceOf(NotFoundException);
    expect((await servicio.listarTutor(e.tutor.id, {})).estudiantes.map((x) => x.matriculaId)).not.toContain(m);
  });

  // ------------------------------------------------------------------ gestión (solo lectura)

  it('gestión: el administrador ve todo y el coordinador solo sus programas; fuera de alcance es 404', async () => {
    const e = await escenario();
    const otro = await escenario({ conTutor: false, programaId: base.otroProgramaId });
    await registrar(e, { tipo: 'observacion', medio: undefined, resultado: undefined, descripcion: 'Nota interna.' });
    const m = e.estudiantes[0]!.matriculaId;
    const mOtro = otro.estudiantes[0]!.matriculaId;

    const admin1 = await servicio.listarGestion({ programaId: base.programaId }, undefined);
    expect(admin1.estudiantes.map((x) => x.matriculaId)).toContain(m);
    expect(admin1.estudiantes[0]).toMatchObject({ programa: { id: base.programaId }, convocatoria: { id: expect.any(String) } });
    // Se filtra por el programa de este escenario (la base puede tener muchas más matrículas: demostración, restos de otras suites).
    const deAdmin = async (programaId: string) => (await servicio.listarGestion({ programaId }, undefined)).estudiantes.map((x) => x.matriculaId);
    expect(await deAdmin(base.programaId!)).toContain(m);
    expect(await deAdmin(base.otroProgramaId!)).toContain(mOtro);

    const coordinador = [base.programaId!];
    const lista = (await servicio.listarGestion({ programaId: base.programaId }, coordinador)).estudiantes.map((x) => x.matriculaId);
    expect(lista).toContain(m);
    expect(lista).not.toContain(mOtro);
    await expect(servicio.listarGestion({ programaId: base.otroProgramaId }, coordinador)).rejects.toBeInstanceOf(NotFoundException);
    expect((await servicio.listarGestion({ convocatoriaId: otro.convocatoriaId }, coordinador)).estudiantes).toHaveLength(0);
    await expect(servicio.detalleGestion(mOtro, coordinador)).rejects.toBeInstanceOf(NotFoundException);
    await expect(servicio.detalleGestion('no-existe', undefined)).rejects.toBeInstanceOf(NotFoundException);
    const detalle = await servicio.detalleGestion(m, coordinador);
    expect(detalle.matricula.puedeEscribir).toBe(false);
    expect(detalle.registros.map((r) => r.tipo)).toEqual(['observacion']); // la coordinación sí ve las observaciones internas
    expect((await servicio.listarGestion({ cursoId: e.cursoId }, undefined)).estudiantes).toHaveLength(1);
  });

  it('los controladores exigen el rol: el tutor no entra en gestión ni el estudiante en el seguimiento del tutor', () => {
    const guard = new RolesGuard(new Reflector());
    const contexto = (clase: new (...a: never[]) => unknown, metodo: string, roles: string[]) =>
      ({
        getHandler: () => (clase.prototype as Record<string, () => void>)[metodo],
        getClass: () => clase,
        switchToHttp: () => ({ getRequest: () => ({ usuario: { roles } }) }),
      }) as unknown as ExecutionContext;
    expect(() => guard.canActivate(contexto(GestionSeguimientoController, 'listar', ['tutor']))).toThrow(ForbiddenException);
    expect(guard.canActivate(contexto(GestionSeguimientoController, 'listar', ['coordinador']))).toBe(true);
    expect(() => guard.canActivate(contexto(TutorSeguimientoController, 'listar', ['postulante']))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(contexto(TutorSeguimientoController, 'listar', ['coordinador']))).toThrow(ForbiddenException);
    expect(guard.canActivate(contexto(MiSeguimientoController, 'listar', ['postulante']))).toBe(true);
    expect(() => guard.canActivate(contexto(MiSeguimientoController, 'listar', ['tutor']))).toThrow(ForbiddenException);
  });

  // ------------------------------------------------------------------ estudiante

  it('el estudiante ve solo lo suyo: sin observaciones, sin anulados y sin autoría (D-283)', async () => {
    const e = await escenario({ n: 2 });
    const [yo, otro] = e.estudiantes;
    const sobre = (m: string, extra: Record<string, unknown>) => servicio.crearRegistro(e.tutor, m, contacto(extra) as never);
    await sobre(yo!.matriculaId, { descripcion: 'Contacto visible.' });
    await sobre(yo!.matriculaId, { tipo: 'seguimiento', medio: undefined, resultado: undefined, descripcion: 'Seguimiento visible.' });
    await sobre(yo!.matriculaId, { tipo: 'observacion', medio: undefined, resultado: undefined, descripcion: 'Observación interna.' });
    const { registro: anulable } = await sobre(yo!.matriculaId, { descripcion: 'Registro anulado.' });
    await servicio.anularRegistro(e.tutor, anulable.id, { motivo: 'Error de captura' });
    await sobre(otro!.matriculaId, { descripcion: 'Contacto de otra persona.' });
    const { compromiso } = await servicio.crearCompromiso(e.tutor, yo!.matriculaId, { descripcion: 'Mi compromiso', fechaLimite: enDias(3) });
    await servicio.cambiarEstadoCompromiso(e.tutor, compromiso.id, { estado: 'cancelado', motivo: 'Cambio de plan' });
    await servicio.crearCompromiso(e.tutor, otro!.matriculaId, { descripcion: 'Compromiso ajeno', fechaLimite: enDias(3) });

    const { cursos } = await servicio.miSeguimiento(yo!.estudianteId);
    const c = cursos.find((x) => x.matriculaId === yo!.matriculaId)!;
    expect(cursos.map((x) => x.matriculaId)).not.toContain(otro!.matriculaId);
    expect(c.registros.map((r) => r.descripcion).sort()).toEqual(['Contacto visible.', 'Seguimiento visible.']);
    expect(c.compromisos.map((x) => x.descripcion)).toEqual(['Mi compromiso']);
    expect(c.compromisos[0]).not.toHaveProperty('registroId'); // M3
    expect(c.compromisos[0]!.historial.map((h) => h.estadoNuevo)).toEqual(['pendiente', 'cancelado']);
    const texto = JSON.stringify(cursos);
    expect(texto).not.toContain('Observación interna');
    expect(texto).not.toContain('Registro anulado');
    expect(texto).not.toContain('ajen');
    expect(texto).not.toContain(e.tutor.id); // sin autoría
    expect(texto).not.toMatch(/ajen|Error de captura/);
    expect(texto).not.toContain('Error de captura'); // el motivo de anulación no se expone
  });

  it('el estudiante retirado no ve seguimiento', async () => {
    const e = await escenario();
    await registrar(e);
    await prisma.matricula.update({ where: { id: e.estudiantes[0]!.matriculaId }, data: { estado: 'retirada', retiradaEn: new Date(), motivoRetiro: 'Prueba', retiradaPorId: admin.id } });
    expect((await servicio.miSeguimiento(e.estudiantes[0]!.estudianteId)).cursos.map((c) => c.matriculaId)).not.toContain(e.estudiantes[0]!.matriculaId);
  });

  // ------------------------------------------------------------------ disparadores (SQL directo)

  describe('disparadores y restricciones de la base', () => {
    it('un registro solo admite el UPDATE de anulación, una vez, y nunca DELETE', async () => {
      const e = await escenario();
      const { registro } = await registrar(e);
      expect(await sqlFalla(`UPDATE registros_seguimiento SET descripcion = 'Cambiada' WHERE id = $1`, registro.id)).toMatch(/no se modifica|solo se anula/);
      expect(await sqlFalla(`UPDATE registros_seguimiento SET autor_id = $2 WHERE id = $1`, registro.id, e.tutor2.id)).toMatch(/solo se anula/);
      expect(await sqlFalla(`DELETE FROM registros_seguimiento WHERE id = $1`, registro.id)).toMatch(/no se borra/);
      // Anulación incompleta: la restricción de todo o nada.
      expect(await sqlFalla(`UPDATE registros_seguimiento SET anulado_por_id = $2 WHERE id = $1`, registro.id, e.tutor.id)).toMatch(/solo se anula/);
      expect(await sqlFalla(`UPDATE registros_seguimiento SET anulado_por_id = $2, anulado_en = now(), motivo_anulacion = 'ab' WHERE id = $1`, registro.id, e.tutor.id)).toMatch(/registros_seguimiento_anulacion/);
      expect(await sqlFalla(`UPDATE registros_seguimiento SET anulado_por_id = $2, anulado_en = now(), motivo_anulacion = 'Motivo válido' WHERE id = $1`, registro.id, e.tutor.id)).toBeNull();
      expect(await sqlFalla(`UPDATE registros_seguimiento SET motivo_anulacion = 'Otro motivo' WHERE id = $1`, registro.id)).toMatch(/solo se anula/);
      expect(await sqlFalla(`DELETE FROM registros_seguimiento WHERE id = $1`, registro.id)).toMatch(/no se borra/);
    });

    it('el compromiso solo cambia el estado (desde pendiente) y no se borra; el historial solo se inserta', async () => {
      const e = await escenario();
      const { compromiso } = await servicio.crearCompromiso(e.tutor, e.estudiantes[0]!.matriculaId, { descripcion: 'Compromiso', fechaLimite: enDias(3) });
      expect(await sqlFalla(`UPDATE compromisos SET descripcion = 'Cambiada' WHERE id = $1`, compromiso.id)).toMatch(/solo cambia el estado/);
      expect(await sqlFalla(`UPDATE compromisos SET fecha_limite = '2030-01-01' WHERE id = $1`, compromiso.id)).toMatch(/solo cambia el estado/);
      expect(await sqlFalla(`UPDATE compromisos SET estado = 'pendiente' WHERE id = $1`, compromiso.id)).toMatch(/solo cambia desde pendiente/);
      expect(await sqlFalla(`DELETE FROM compromisos WHERE id = $1`, compromiso.id)).toMatch(/no se borra/);
      expect(await sqlFalla(`UPDATE compromisos SET estado = 'cumplido' WHERE id = $1`, compromiso.id)).toBeNull();
      expect(await sqlFalla(`UPDATE compromisos SET estado = 'cancelado' WHERE id = $1`, compromiso.id)).toMatch(/solo cambia desde pendiente/);
      expect(await sqlFalla(`UPDATE historial_compromisos SET motivo = 'x' WHERE compromiso_id = $1`, compromiso.id)).toMatch(/no se modifica/);
      expect(await sqlFalla(`DELETE FROM historial_compromisos WHERE compromiso_id = $1`, compromiso.id)).toMatch(/no se borra/);
      // El historial exige motivo en «no cumplido» y «cancelado».
      expect(await sqlFalla(`INSERT INTO historial_compromisos (id, compromiso_id, estado_anterior, estado_nuevo, actor_id) VALUES ('h-${sufijo}', $1, 'pendiente', 'cancelado', $2)`, compromiso.id, e.tutor.id)).toMatch(/historial_compromisos_motivo/);
    });

    it('un compromiso nace pendiente y la descripción tiene 1–2000 caracteres', async () => {
      const e = await escenario();
      const m = e.estudiantes[0]!.matriculaId;
      expect(await sqlFalla(`INSERT INTO compromisos (id, matricula_id, autor_id, descripcion, fecha_limite, estado) VALUES ('c1-${sufijo}', $1, $2, 'x', '2030-01-01', 'cumplido')`, m, e.tutor.id)).toMatch(/nace pendiente/);
      expect(await sqlFalla(`INSERT INTO compromisos (id, matricula_id, autor_id, descripcion, fecha_limite) VALUES ('c2-${sufijo}', $1, $2, '', '2030-01-01')`, m, e.tutor.id)).toMatch(/compromisos_descripcion/);
    });

    it('la matrícula y el curso deben corresponder; el contacto exige medio y resultado; no hay fecha futura', async () => {
      const e = await escenario();
      const otro = await escenario({ conTutor: false });
      const m = e.estudiantes[0]!.matriculaId;
      const insertar = (id: string, cursoId: string, tipo: string, medio: string | null, resultado: string | null, fecha: string) =>
        sqlFalla(
          `INSERT INTO registros_seguimiento (id, matricula_id, curso_id, autor_id, tipo, medio, resultado, fecha_contacto, descripcion) VALUES ($1, $2, $3, $4, $5::tipo_registro_seguimiento, $6::medio_contacto, $7::resultado_contacto, $8::timestamptz, 'Descripción')`,
          `${id}-${sufijo}`, m, cursoId, e.tutor.id, tipo, medio, resultado, fecha,
        );
      expect(await insertar('r1', otro.cursoId, 'observacion', null, null, new Date().toISOString())).toMatch(/no corresponde al curso/);
      expect(await insertar('r2', e.cursoId, 'contacto_tutoria', null, null, new Date().toISOString())).toMatch(/registros_seguimiento_contacto/);
      expect(await insertar('r3', e.cursoId, 'observacion', 'llamada', null, new Date().toISOString())).toMatch(/registros_seguimiento_contacto/);
      expect(await insertar('r4', e.cursoId, 'observacion', null, null, new Date(Date.now() + 2 * DIA).toISOString())).toMatch(/no puede ser futura/);
      expect(await insertar('r5', e.cursoId, 'observacion', null, null, new Date().toISOString())).toBeNull();
      // La corrección solo reemplaza un registro anulado de la misma matrícula.
      expect(await sqlFalla(`INSERT INTO registros_seguimiento (id, matricula_id, curso_id, autor_id, tipo, fecha_contacto, descripcion, reemplaza_a_id) VALUES ($1, $2, $3, $4, 'observacion', now(), 'Corrección', $5)`, `r6-${sufijo}`, m, e.cursoId, e.tutor.id, `r5-${sufijo}`)).toMatch(/reemplazar un registro anulado/);
    });
  });
  // ------------------------------------------------------------------ indicadores (§13.2; D-285, D-286)

  describe('indicadores factuales', () => {
    const tutorQuien = (e: Escenario): Quien => ({ tipo: 'tutor', usuarioId: e.tutor.id });

    const actividad = (e: Escenario, asignaturaId: string, extra: Record<string, unknown> = {}) => {
      const vence = (extra.vence as Date | undefined) ?? new Date(Date.now() - 2 * DIA);
      return prisma.actividad.create({
        data: {
          asignaturaId,
          titulo: `Tarea ${++contador}`,
          fechaPublicacion: new Date(Date.now() - 10 * DIA),
          fechaVencimiento: vence,
          vencimientoVigente: vence,
          intentosMaximos: 1,
          modalidad: 'individual',
          creadoPorId: e.tutor.id,
          estado: 'publicada',
          ...(extra.datos as object),
        },
        select: { id: true },
      });
    };
    const evaluacion = (e: Escenario, asignaturaId: string, cierre = new Date(Date.now() - 2 * DIA)) =>
      prisma.evaluacion.create({
        data: {
          asignaturaId,
          titulo: `Examen ${++contador}`,
          fechaPublicacion: new Date(Date.now() - 6 * DIA),
          fechaApertura: new Date(Date.now() - 5 * DIA),
          fechaCierre: cierre,
          cierreVigente: cierre,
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
    /** Entrega individual con un intento enviado; con `nota`, calificada. */
    const entregar = async (e: Escenario, actividadId: string, est: { matriculaId: string; estudianteId: string }, nota?: number) => {
      const entrega = await prisma.entrega.create({ data: { actividadId, modalidad: 'individual', matriculaId: est.matriculaId }, select: { id: true } });
      const intento = await prisma.intentoEntrega.create({
        data: { entregaId: entrega.id, numero: 1, enviadoEn: new Date(Date.now() - 3 * DIA), enviadoPorId: est.estudianteId, matriculaEnviaId: est.matriculaId, plazoAplicado: new Date(Date.now() - 2 * DIA) },
        select: { id: true },
      });
      if (nota !== undefined) {
        const c = await prisma.calificacion.create({ data: { entregaId: entrega.id, intentoId: intento.id, notaOriginal: nota, nota, calificadoPorId: e.tutor.id }, select: { id: true } });
        await prisma.integranteCalificacion.create({ data: { calificacionId: c.id, matriculaId: est.matriculaId } });
      }
    };
    const rendir = async (e: Escenario, evaluacionId: string, est: { matriculaId: string; estudianteId: string }, nota: number) => {
      const intento = await prisma.intentoEvaluacion.create({
        data: { evaluacionId, matriculaId: est.matriculaId, estudianteId: est.estudianteId, numero: 1, iniciadoEn: new Date(Date.now() - 4 * DIA), limiteEn: new Date(Date.now() - 3 * DIA), estado: 'finalizado', finalizadoEn: new Date(Date.now() - 3 * DIA), origenFin: 'estudiante', puntosPosibles: 10, puntosObtenidos: 9, notaAutomatica: nota },
        select: { id: true },
      });
      await prisma.calificacionEvaluacion.create({ data: { evaluacionId, matriculaId: est.matriculaId, intentoId: intento.id, nota, calificadoPorId: e.tutor.id } });
    };
    /** Plan «Tareas 60 / Examen 40» en la asignatura A, con `act` (60) y `ev` (40) ponderadas. */
    const conPlan = async (e: Escenario, act: string, ev: string) => {
      const p = await plantillas.crear(admin, { nombre: `Plantilla seguimiento ${sufijo} ${++contador}`, categorias: [{ nombre: 'Tareas', puntos: 60 }, { nombre: 'Examen', puntos: 40 }] });
      plantillasCreadas.push(p.id);
      await plantillas.activar(admin, p.id);
      const { plan } = await planes.asignarPlantilla(e.tutor, tutorQuien(e), e.asignaturaA, p.id);
      const cat = (nombre: string) => plan!.categorias.find((c) => c.nombre === nombre)!.id;
      await planes.crearPonderacion(e.tutor, e.asignaturaA, { categoriaPlanId: cat('Tareas'), actividadId: act, puntos: 60 });
      await planes.crearPonderacion(e.tutor, e.asignaturaA, { categoriaPlanId: cat('Examen'), evaluacionId: ev, puntos: 40 });
    };
    const ficha = async (e: Escenario, i: number, tutorId = e.tutor.id) => (await servicio.listarTutor(tutorId, {})).estudiantes.find((x) => x.matriculaId === e.estudiantes[i]!.matriculaId)!;

    /** Escenario común: A con act1 (vencida, 60), ev1 (cerrada, 40) y act2 (abierta); B con act3 (vencida). E2 entregó y rindió; E1 nada. */
    const completo = async () => {
      const e = await escenario({ n: 2 });
      const [e1, e2] = e.estudiantes as [(typeof e.estudiantes)[number], (typeof e.estudiantes)[number]];
      const act1 = await actividad(e, e.asignaturaA);
      const ev1 = await evaluacion(e, e.asignaturaA);
      const act2 = await actividad(e, e.asignaturaA, { vence: new Date(Date.now() + 3 * DIA) });
      const act3 = await actividad(e, e.asignaturaB);
      await conPlan(e, act1.id, ev1.id);
      await entregar(e, act1.id, e2, 69.99);
      await rendir(e, ev1.id, e2, 85);
      await prisma.compromiso.create({ data: { matriculaId: e1.matriculaId, autorId: e.tutor.id, descripcion: 'Vencido ayer', fechaLimite: new Date(`${enDias(-2)}T00:00:00Z`) } });
      return { e, e1, e2, act1, ev1, act2, act3 };
    };

    it('conteos exactos por estudiante y alcance del tutor por asignatura (D-282, D-285)', async () => {
      const { e, act1, ev1, act2, act3 } = await completo();
      // Tutor 1 solo alcanza A: act3 (de B) no cuenta.
      const e1 = await ficha(e, 0);
      expect(e1.indicadores).toMatchObject({
        actividadesVencidas: 1,
        evaluacionesSinRendir: 1,
        calificacionesBajoMinimo: 0,
        asignaturasNoAprobadas: 0,
        fechasLimitePendientes: 1,
        compromisosVencidos: 1,
        progreso: { actividades: { total: 2, entregadas: 0, vencidas: 1, pendientes: 1 }, evaluaciones: { total: 1, rendidas: 0, sinRendir: 1, pendientes: 0 }, calificaciones: { ponderados: 2, calificados: 0 } },
      });
      const e2 = await ficha(e, 1);
      expect(e2.indicadores).toMatchObject({
        actividadesVencidas: 0,
        evaluacionesSinRendir: 0,
        calificacionesBajoMinimo: 1,
        calificacionesBajoMinimoProvisionales: 1,
        fechasLimitePendientes: 1,
        compromisosVencidos: 0,
        progreso: { actividades: { total: 2, entregadas: 1, vencidas: 0, pendientes: 1 }, evaluaciones: { rendidas: 1, sinRendir: 0 }, calificaciones: { ponderados: 2, calificados: 0 } },
      });
      // Tutor 2 (curso completo) también ve act3 de B; el filtro por asignatura lo limita a esa.
      expect((await ficha(e, 0, e.tutor2.id)).indicadores.actividadesVencidas).toBe(2);
      const soloA = (await servicio.listarTutor(e.tutor2.id, { asignaturaId: e.asignaturaA })).estudiantes.find((x) => x.matriculaId === e.estudiantes[0]!.matriculaId)!;
      expect(soloA.indicadores.actividadesVencidas).toBe(1);

      const d1 = await servicio.detalleTutor(e.tutor.id, e.estudiantes[0]!.matriculaId);
      expect(d1.indicadores.actividadesVencidas.items.map((x) => x.id)).toEqual([act1.id]);
      expect(d1.indicadores.actividadesVencidas.items[0]).toMatchObject({ asignatura: { id: e.asignaturaA }, plazo: { texto: expect.stringMatching(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/) } });
      expect(d1.indicadores.evaluacionesSinRendir.items.map((x) => [x.id, x.motivo])).toEqual([[ev1.id, 'sin-intentos']]);
      expect(d1.indicadores.fechasLimitePendientes.items.map((x) => [x.tipo, x.id])).toEqual([['actividad', act2.id]]);
      expect(d1.indicadores.compromisosVencidos.items.map((x) => x.descripcion)).toEqual(['Vencido ayer']);
      const d1completo = await servicio.detalleTutor(e.tutor2.id, e.estudiantes[0]!.matriculaId);
      expect(d1completo.indicadores.actividadesVencidas.items.map((x) => x.id).sort()).toEqual([act1.id, act3.id].sort());
    });

    it('nota 69,99 contra 70: provisional hasta publicar; luego publicada y contada como calificada', async () => {
      const { e, act1, ev1 } = await completo();
      const m2 = e.estudiantes[1]!.matriculaId;
      const antes = (await servicio.detalleTutor(e.tutor.id, m2)).indicadores;
      expect(antes.calificacionesBajoMinimo.items).toEqual([expect.objectContaining({ tipo: 'actividad', id: act1.id, nota: '69.99', notaMinima: '70.00', provisional: true })]);
      // La evaluación con 85 no está bajo el mínimo.
      await publicar('actividad', act1.id, e);
      await publicar('evaluacion', ev1.id, e);
      const despues = (await servicio.detalleTutor(e.tutor.id, m2)).indicadores;
      expect(despues.calificacionesBajoMinimo.items).toEqual([expect.objectContaining({ id: act1.id, nota: '69.99', provisional: false })]);
      expect(despues.calificacionesBajoMinimo.provisionales).toBe(0);
      expect(despues.progreso.calificaciones).toEqual({ ponderados: 2, calificados: 2 });
    });

    it('nota provisional ponderada: tutor y administrador la ven; el coordinador no (P4)', async () => {
      const { e, act1, ev1 } = await completo();
      const m2 = e.estudiantes[1]!.matriculaId;
      const sinPublicar = (await servicio.detalleTutor(e.tutor.id, m2)).notasProvisionales!;
      expect(sinPublicar).toEqual([expect.objectContaining({ asignatura: { id: e.asignaturaA, nombre: 'Redacción' }, planCompleto: true, notaProvisional: null, motivoSinNota: 'pendientes' })]);
      await publicar('actividad', act1.id, e);
      await publicar('evaluacion', ev1.id, e);
      // 69,99 × 60 % + 85 × 40 % = 75,994 → 75,99: la asignatura aprueba aunque una tarea esté bajo el mínimo.
      const tutor = await servicio.detalleTutor(e.tutor.id, m2);
      expect(tutor.notasProvisionales).toEqual([expect.objectContaining({ notaProvisional: '75.99', aprobado: true, notaMinima: 70 })]);
      const admin1 = await servicio.detalleGestion(m2, undefined);
      expect(admin1.notasProvisionales!.map((n) => [n.asignatura.id, n.notaProvisional])).toEqual([
        [e.asignaturaB, null], // sin plan: sin nota (se ordenan por nombre: Metodología, Redacción)
        [e.asignaturaA, '75.99'],
      ]);
      const coordinador = await servicio.detalleGestion(m2, [base.programaId!]);
      expect(coordinador).not.toHaveProperty('notasProvisionales');
      expect(JSON.stringify(coordinador)).not.toContain('75.99');
      expect(coordinador.indicadores.calificacionesBajoMinimo.cantidad).toBe(1); // lo demás sí lo ve
      // La lista de gestión solo trae conteos.
      const lista = (await servicio.listarGestion({ cursoId: e.cursoId }, [base.programaId!])).estudiantes;
      expect(lista).toHaveLength(2);
      expect(lista[0]).not.toHaveProperty('notasProvisionales');
      // La coordinación recibe el nivel y la explicación del riesgo, nunca los puntos (D-415).
      expect(lista.every((x) => x.riesgo.estado === 'evaluado' && x.riesgo.nivel === 'bajo' && x.riesgo.asignaturas.every((a) => a.puntos === undefined))).toBe(true);
    });

    it('una concesión aprobada mueve el plazo y no hay vencida (D-174)', async () => {
      const e = await escenario();
      const [est] = e.estudiantes;
      const act = await actividad(e, e.asignaturaA);
      expect((await ficha(e, 0)).indicadores.actividadesVencidas).toBe(1);
      const s = await prisma.solicitudPlazo.create({
        data: { actividadId: act.id, tipo: 'extension', alcance: 'seleccionados', nuevaFecha: new Date(Date.now() + DIA), motivo: 'Concesión de prueba', solicitadoPorId: e.tutor.id } as never,
        select: { id: true },
      });
      await prisma.destinatarioPlazo.create({ data: { solicitudId: s.id, actividadId: act.id, modalidad: 'individual', matriculaId: est!.matriculaId } });
      // Pendiente no cuenta: solo las aprobadas.
      expect((await ficha(e, 0)).indicadores.actividadesVencidas).toBe(1);
      await prisma.solicitudPlazo.update({ where: { id: s.id }, data: { estado: 'aprobada', resueltoPorId: admin.id, resueltoEn: new Date(), vencimientoAnterior: new Date(Date.now() - 2 * DIA) } });
      const f = await ficha(e, 0);
      expect(f.indicadores).toMatchObject({ actividadesVencidas: 0, fechasLimitePendientes: 1 });
    });

    it('grupal: el intento de su grupo cuenta como entrega propia', async () => {
      const e = await escenario({ n: 2 });
      const [a, b] = e.estudiantes as [(typeof e.estudiantes)[number], (typeof e.estudiantes)[number]];
      const conjunto = await prisma.conjuntoGrupos.create({ data: { asignaturaId: e.asignaturaA, nombre: 'Equipos', modo: 'manual', creadoPorId: e.tutor.id }, select: { id: true } });
      const grupo = await prisma.grupo.create({ data: { conjuntoId: conjunto.id, nombre: 'Equipo 1', capacidadMaxima: 4 }, select: { id: true } });
      for (const est of [a, b]) {
        await prisma.pertenenciaGrupo.create({ data: { grupoId: grupo.id, conjuntoId: conjunto.id, matriculaId: est.matriculaId, estudianteId: est.estudianteId, origen: 'tutor', registradoPorId: e.tutor.id } });
      }
      const grupal = (extra: Record<string, unknown> = {}) => actividad(e, e.asignaturaA, { datos: { modalidad: 'grupal', conjuntoId: conjunto.id }, ...extra });
      const conEntrega = await grupal();
      await grupal(); // sin ninguna entrega del grupo
      const entrega = await prisma.entrega.create({ data: { actividadId: conEntrega.id, modalidad: 'grupal', grupoId: grupo.id, conjuntoId: conjunto.id }, select: { id: true } });
      await prisma.intentoEntrega.create({ data: { entregaId: entrega.id, numero: 1, enviadoEn: new Date(Date.now() - 3 * DIA), enviadoPorId: b.estudianteId, matriculaEnviaId: b.matriculaId, plazoAplicado: new Date(Date.now() - 2 * DIA) } });
      for (const i of [0, 1]) {
        const f = await ficha(e, i);
        expect(f.indicadores.actividadesVencidas).toBe(1);
        expect(f.indicadores.progreso.actividades).toMatchObject({ total: 2, entregadas: 1, vencidas: 1 });
      }
    });

    /** Conjunto y grupo con las matrículas indicadas (pertenencias vigentes). */
    const conGrupo = async (e: Escenario, estudiantes: Array<{ matriculaId: string; estudianteId: string }>) => {
      const conjunto = await prisma.conjuntoGrupos.create({ data: { asignaturaId: e.asignaturaA, nombre: `Equipos ${++contador}`, modo: 'manual', creadoPorId: e.tutor.id }, select: { id: true } });
      const grupo = await prisma.grupo.create({ data: { conjuntoId: conjunto.id, nombre: 'Equipo 1', capacidadMaxima: 4 }, select: { id: true } });
      const pertenencias: string[] = [];
      for (const est of estudiantes) {
        const p = await prisma.pertenenciaGrupo.create({ data: { grupoId: grupo.id, conjuntoId: conjunto.id, matriculaId: est.matriculaId, estudianteId: est.estudianteId, origen: 'tutor', registradoPorId: e.tutor.id }, select: { id: true } });
        pertenencias.push(p.id);
      }
      return { conjuntoId: conjunto.id, grupoId: grupo.id, pertenencias };
    };
    const grupal = (e: Escenario, conjuntoId: string) => actividad(e, e.asignaturaA, { datos: { modalidad: 'grupal', conjuntoId } });

    it('D-160: quien entregó con su grupo anterior conserva la entrega aunque ya no esté en ese grupo', async () => {
      const e = await escenario({ n: 2 });
      const [a, b] = e.estudiantes as [(typeof e.estudiantes)[number], (typeof e.estudiantes)[number]];
      const g = await conGrupo(e, [a, b]);
      const act = await grupal(e, g.conjuntoId);
      const entrega = await prisma.entrega.create({ data: { actividadId: act.id, modalidad: 'grupal', grupoId: g.grupoId, conjuntoId: g.conjuntoId }, select: { id: true } });
      const intento = await prisma.intentoEntrega.create({
        data: { entregaId: entrega.id, numero: 1, enviadoEn: new Date(Date.now() - 3 * DIA), enviadoPorId: b.estudianteId, matriculaEnviaId: b.matriculaId, plazoAplicado: new Date(Date.now() - 2 * DIA) },
        select: { id: true },
      });
      await prisma.integranteIntento.create({ data: { intentoId: intento.id, pertenenciaId: g.pertenencias[0]!, matriculaId: a.matriculaId, estudianteId: a.estudianteId } });
      // A sale del grupo: su pertenencia termina.
      await prisma.pertenenciaGrupo.update({ where: { id: g.pertenencias[0]! }, data: { fechaFin: new Date(), causaFin: 'movido' } });
      const fa = await ficha(e, 0);
      expect(fa.indicadores.actividadesVencidas).toBe(0);
      expect(fa.indicadores.progreso.actividades).toMatchObject({ total: 1, entregadas: 1, vencidas: 0, sinGrupo: 0 });
    });

    it('grupal sin grupo: no cuenta como vencida y se informa aparte (M5)', async () => {
      const e = await escenario({ n: 2 });
      const [a, b] = e.estudiantes as [(typeof e.estudiantes)[number], (typeof e.estudiantes)[number]];
      const g = await conGrupo(e, [b]);
      await grupal(e, g.conjuntoId);
      const fa = await ficha(e, 0); // A no tiene grupo
      expect(a.matriculaId).toBe(e.estudiantes[0]!.matriculaId);
      expect(fa.indicadores.actividadesVencidas).toBe(0);
      expect(fa.indicadores.progreso.actividades).toMatchObject({ total: 1, vencidas: 0, sinGrupo: 1 });
      expect((await ficha(e, 1)).indicadores.actividadesVencidas).toBe(1); // B sí: tiene grupo y nadie entregó
    });

    it('una concesión aprobada al grupo mueve el plazo de la actividad grupal', async () => {
      const e = await escenario({ n: 2 });
      const g = await conGrupo(e, e.estudiantes);
      const act = await grupal(e, g.conjuntoId);
      expect((await ficha(e, 0)).indicadores.actividadesVencidas).toBe(1);
      const s = await prisma.solicitudPlazo.create({
        data: { actividadId: act.id, tipo: 'extension', alcance: 'seleccionados', nuevaFecha: new Date(Date.now() + DIA), motivo: 'Concesión de prueba al grupo', solicitadoPorId: e.tutor.id } as never,
        select: { id: true },
      });
      await prisma.destinatarioPlazo.create({ data: { solicitudId: s.id, actividadId: act.id, modalidad: 'grupal', grupoId: g.grupoId, conjuntoId: g.conjuntoId } });
      await prisma.solicitudPlazo.update({ where: { id: s.id }, data: { estado: 'aprobada', resueltoPorId: admin.id, resueltoEn: new Date(), vencimientoAnterior: new Date(Date.now() - 2 * DIA) } });
      for (const i of [0, 1]) expect((await ficha(e, i)).indicadores).toMatchObject({ actividadesVencidas: 0, fechasLimitePendientes: 1 });
    });

    it('evaluación invalidada: no cuenta en sin rendir, bajo el mínimo ni ponderados', async () => {
      const e = await escenario({ n: 2 });
      const [e1, e2] = e.estudiantes as [(typeof e.estudiantes)[number], (typeof e.estudiantes)[number]];
      const act = await actividad(e, e.asignaturaA);
      const ev = await evaluacion(e, e.asignaturaA);
      await conPlan(e, act.id, ev.id);
      await rendir(e, ev.id, e2, 50);
      expect(e1.matriculaId).toBe(e.estudiantes[0]!.matriculaId);
      const antes = [await ficha(e, 0), await ficha(e, 1)];
      expect(antes[0]!.indicadores.evaluacionesSinRendir).toBe(1);
      expect(antes[1]!.indicadores).toMatchObject({ calificacionesBajoMinimo: 1, progreso: { calificaciones: { ponderados: 2 } } });
      await prisma.evaluacion.update({ where: { id: ev.id }, data: { invalidadaEn: new Date(), invalidadaPorId: e.tutor.id, motivoInvalidacion: 'Error en las preguntas' } });
      const despues = [await ficha(e, 0), await ficha(e, 1)];
      expect(despues[0]!.indicadores.evaluacionesSinRendir).toBe(0);
      expect(despues[0]!.indicadores.progreso.evaluaciones.total).toBe(0);
      expect(despues[1]!.indicadores).toMatchObject({ calificacionesBajoMinimo: 0, progreso: { calificaciones: { ponderados: 1 } } });
    });

    it('la vista del estudiante no revela «No rendida» antes de publicar (D-213) y un intento en curso no cuenta como rendido (M4)', async () => {
      const e = await escenario({ n: 2 });
      const [e1, e2] = e.estudiantes as [(typeof e.estudiantes)[number], (typeof e.estudiantes)[number]];
      const ev = await evaluacion(e, e.asignaturaA); // cerrada
      const abierta = await evaluacion(e, e.asignaturaA, new Date(Date.now() + 2 * DIA));
      await prisma.calificacionEvaluacion.create({ data: { evaluacionId: ev.id, matriculaId: e1.matriculaId, noRendida: true, nota: 0, calificadoPorId: e.tutor.id } });
      await prisma.calificacionEvaluacion.create({ data: { evaluacionId: abierta.id, matriculaId: e1.matriculaId, noRendida: true, nota: 0, calificadoPorId: e.tutor.id } });
      // El tutor ve la marca; el estudiante, el hecho (sin intentos) y la abierta sigue pendiente.
      const tutor = (await servicio.detalleTutor(e.tutor.id, e1.matriculaId)).indicadores;
      expect(tutor.evaluacionesSinRendir.items.map((x) => [x.id, x.motivo]).sort()).toEqual([[ev.id, 'no-rendida'], [abierta.id, 'no-rendida']].sort());
      const propio = (await servicio.miSeguimiento(e1.estudianteId)).cursos[0]!.indicadores;
      expect(propio.evaluacionesSinRendir.items.map((x) => [x.id, x.motivo])).toEqual([[ev.id, 'sin-intentos']]);
      expect(propio.progreso.evaluaciones).toMatchObject({ sinRendir: 1, pendientes: 1 });
      await publicar('evaluacion', abierta.id, e);
      expect((await servicio.miSeguimiento(e1.estudianteId)).cursos[0]!.indicadores.evaluacionesSinRendir.cantidad).toBe(2);
      // Intento en curso (sin finalizar) de E2 en la evaluación cerrada: sigue sin rendir.
      await prisma.intentoEvaluacion.create({ data: { evaluacionId: ev.id, matriculaId: e2.matriculaId, estudianteId: e2.estudianteId, numero: 1, iniciadoEn: new Date(Date.now() - 4 * DIA), limiteEn: new Date(Date.now() - 3 * DIA), estado: 'en_curso', puntosPosibles: 10 } });
      expect((await servicio.detalleTutor(e.tutor.id, e2.matriculaId)).indicadores.evaluacionesSinRendir.items.map((x) => x.id)).toEqual([ev.id]);
    });

    it('resumen: la convocatoria cancelada no cuenta y la suspendida sí; el administrador usa el mismo criterio (I5, D-306)', async () => {
      const normal = await escenario({ programaId: base.programaEstadosId });
      const suspendido = await escenario({ programaId: base.programaEstadosId });
      const cancelado = await escenario({ programaId: base.programaEstadosId });
      const vencido = new Date(`${enDias(-2)}T00:00:00Z`);
      for (const e of [normal, suspendido, cancelado]) {
        const est = e.estudiantes[0]!;
        const act = await actividad(e, e.asignaturaA);
        await entregar(e, act.id, est); // entregada sin calificar: por revisar
        await prisma.compromiso.create({ data: { matriculaId: est.matriculaId, autorId: e.tutor.id, descripcion: 'Vencido', fechaLimite: vencido } });
      }
      await prisma.convocatoria.update({ where: { id: suspendido.convocatoriaId }, data: { estado: 'suspendida', estadoAnterior: 'en_curso', motivoEstado: 'Prueba' } });
      await prisma.convocatoria.update({ where: { id: cancelado.convocatoriaId }, data: { estado: 'cancelada', estadoAnterior: null, motivoEstado: 'Prueba' } });
      const r = await servicio.resumenGestion([base.programaEstadosId!]);
      expect(r).toMatchObject({ matriculasVigentes: 2, entregasPorRevisar: 2, compromisosVencidos: 2 });
      expect(Object.keys(r).sort()).toEqual(['calculadoEn', 'compromisosVencidos', 'entregasPorRevisar', 'matriculasVigentes', 'postulacionesEnProceso', 'riesgo']);
      const admin2 = await servicio.resumenGestion(undefined);
      expect(admin2.matriculasVigentes).toBeGreaterThanOrEqual(2);
      expect(admin2.entregasPorRevisar).toBeGreaterThanOrEqual(2);
      expect(await servicio.resumenGestion([])).toMatchObject({ matriculasVigentes: 0, entregasPorRevisar: 0, compromisosVencidos: 0 });
    });

    it('asignaturas no aprobadas: solo cierres publicados y solo de las asignaturas del alcance', async () => {
      const e = await escenario();
      const est = e.estudiantes[0]!;
      const cerrar = async (asignaturaId: string, notaFinal: number, publicar: boolean) => {
        const c = await prisma.cierreCalificacion.create({ data: { asignaturaId, numero: 1, cerradoPorId: e.tutor.id, notaMinima: 70, foto: {} }, select: { id: true } });
        await prisma.resultadoCierre.create({ data: { cierreId: c.id, matriculaId: est.matriculaId, notaFinal, aprobado: notaFinal >= 70, detalle: {} } });
        if (publicar) await prisma.cierreCalificacion.update({ where: { id: c.id }, data: { estado: 'publicado', publicadoPorId: e.tutor.id, publicadoEn: new Date() } });
      };
      await cerrar(e.asignaturaA, 55, false); // cerrado sin publicar: no cuenta (P5)
      await cerrar(e.asignaturaB, 40, true);
      expect((await ficha(e, 0)).indicadores.asignaturasNoAprobadas).toBe(0); // B no la alcanza el tutor 1 y A no está publicada
      const d2 = (await servicio.detalleTutor(e.tutor2.id, est.matriculaId)).indicadores.asignaturasNoAprobadas;
      expect(d2.cantidad).toBe(1);
      expect(d2.items[0]).toMatchObject({ asignatura: { id: e.asignaturaB }, notaFinal: '40.00', notaMinima: '70.00', cierreNumero: 1 });
    });

    it('el estudiante ve sus indicadores y su riesgo, pero no notas sin publicar', async () => {
      const { e, e2, act1 } = await completo();
      const antes = (await servicio.miSeguimiento(e2.estudianteId)).cursos[0]!;
      expect(antes.indicadores.calificacionesBajoMinimo.cantidad).toBe(0); // 69,99 aún sin publicar
      expect(antes.indicadores.fechasLimitePendientes.cantidad).toBe(1); // solo act2, la abierta
      expect(antes).not.toHaveProperty('notasProvisionales');
      expect(JSON.stringify(antes)).not.toMatch(/75\.99|69\.99/);
      expect(antes.riesgo).toMatchObject({ estado: 'evaluado', nivel: 'bajo', pocosDatos: true });
      await publicar('actividad', act1.id, e);
      const despues = (await servicio.miSeguimiento(e2.estudianteId)).cursos[0]!;
      expect(despues.indicadores.calificacionesBajoMinimo.items).toEqual([expect.objectContaining({ id: act1.id, nota: '69.99', provisional: false })]);
      // Sin restricción de alcance: ve también las actividades de B; el otro estudiante tiene su propio conteo.
      const otro = (await servicio.miSeguimiento(e.estudiantes[0]!.estudianteId)).cursos[0]!;
      expect(otro.indicadores.actividadesVencidas.cantidad).toBe(2);
      expect(otro.indicadores.compromisosVencidos.cantidad).toBe(1);
    });

    it('resumen de gestión: conteos con el alcance del coordinador y del administrador', async () => {
      const e = await escenario({ n: 2, programaId: base.programaResumenId });
      const [e1, e2] = e.estudiantes as [(typeof e.estudiantes)[number], (typeof e.estudiantes)[number]];
      const act = await actividad(e, e.asignaturaA);
      await entregar(e, act.id, e2, 50); // E2 con una nota bajo el mínimo
      const otraAct = await actividad(e, e.asignaturaA);
      await entregar(e, otraAct.id, e1); // E1 entregó y no está calificada: por revisar
      await prisma.compromiso.create({ data: { matriculaId: e1.matriculaId, autorId: e.tutor.id, descripcion: 'Vencido', fechaLimite: new Date(`${enDias(-2)}T00:00:00Z`) } });
      await prisma.compromiso.create({ data: { matriculaId: e1.matriculaId, autorId: e.tutor.id, descripcion: 'Futuro', fechaLimite: new Date(`${enDias(4)}T00:00:00Z`) } });
      const postulante = await usuarioFijo('postulante', 'estudiante.pruebas-seguimiento.9@correo.example', 'Estudiante9', 9);
      const p = await prisma.postulacion.create({ data: { convocatoriaId: e.convocatoriaId, postulanteId: postulante, estado: 'en_revision', datosEnviados: {}, enviadaEn: new Date() }, select: { id: true } });
      postulacionesCreadas.push(p.id);

      const r = await servicio.resumenGestion([base.programaResumenId!]);
      expect(r).toMatchObject({ matriculasVigentes: 2, postulacionesEnProceso: 1, entregasPorRevisar: 1, compromisosVencidos: 1 });
      expect(r).not.toHaveProperty('estudiantesConCalificacionBajoMinimo'); // D-306
      expect(r.calculadoEn.texto).toMatch(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/);
      // Otro programa del coordinador: nada de lo anterior.
      const ajeno = await servicio.resumenGestion([base.otroProgramaId!]);
      expect(ajeno).toMatchObject({ postulacionesEnProceso: 0, entregasPorRevisar: 0, compromisosVencidos: 0 });
      // El administrador ve al menos lo mismo.
      const global = await servicio.resumenGestion(undefined);
      expect(global.matriculasVigentes).toBeGreaterThanOrEqual(2);
      expect(global.compromisosVencidos).toBeGreaterThanOrEqual(1);
    });

    it('el controlador de gestión expone el resumen solo a administración y coordinación', () => {
      const guard = new RolesGuard(new Reflector());
      const contexto = (roles: string[]) =>
        ({
          getHandler: () => (GestionSeguimientoController.prototype as unknown as Record<string, () => void>).resumen,
          getClass: () => GestionSeguimientoController,
          switchToHttp: () => ({ getRequest: () => ({ usuario: { roles } }) }),
        }) as unknown as ExecutionContext;
      expect(guard.canActivate(contexto(['administrador']))).toBe(true);
      expect(guard.canActivate(contexto(['coordinador']))).toBe(true);
      expect(() => guard.canActivate(contexto(['tutor']))).toThrow(ForbiddenException);
      expect(() => guard.canActivate(contexto(['postulante']))).toThrow(ForbiddenException);
    });

    // ---------------------------------------------------------------- riesgo académico (§13.3, §13.4; D-389…D-399, D-415…D-422)

    describe('riesgo académico v1 «puntos alcanzables»', () => {
      const desde = new Date();
      const ids = (e: Escenario) => e.estudiantes.map((x) => x.matriculaId);
      const filas = (matriculaIds: string[]) => prisma.evaluacionRiesgo.findMany({ where: { matriculaId: { in: matriculaIds } }, orderBy: [{ calculadoEn: 'asc' }, { id: 'asc' }] });
      const recalcular = (e: Escenario, extra: { matriculaIds?: string[]; notificar?: boolean } = {}) => prisma.$transaction((tx) => recalcularRiesgo(tx, { cursoId: e.cursoId, ...extra }));
      const vigente = async (matriculaId: string) => (await prisma.matricula.findUniqueOrThrow({ where: { id: matriculaId }, select: { riesgoActual: true } })).riesgoActual;
      /** Eventos de aviso de riesgo alto creados por esta suite para las matrículas dadas. */
      const avisos = async (matriculaIds: string[]) =>
        (await prisma.eventoNotificacion.findMany({ where: { tipo: { in: ['riesgo_alto_estudiante', 'riesgo_alto_seguimiento'] }, creadoEn: { gte: desde } }, orderBy: { claveEvento: 'asc' } })).filter((ev) =>
          matriculaIds.includes((ev.datos as { matriculaId: string }).matriculaId),
        );
      const asignaturaA = (fila: { indicadores: unknown } | null, asignaturaId: string) => (fila!.indicadores as { asignaturas: Array<{ asignaturaId: string; nivel: string; pocosDatos: boolean }> }).asignaturas.find((a) => a.asignaturaId === asignaturaId)!;
      const tutorSoloB = async (e: Escenario) => {
        const tutorId = await usuarioFijo('tutor', 'tutor3.pruebas-seguimiento@posgrado.example', 'TutorTres', 52);
        await tutoresSrv.asignar(admin, e.cursoId, { tutorId, asignaturaId: e.asignaturaB });
        return tutorId;
      };

      it('al completar el plan se guarda la primera evaluación (Bajo, pocos datos) y la matrícula apunta a ella; repetir no crea filas', async () => {
        const { e } = await completo();
        const todas = await filas(ids(e));
        expect(todas).toHaveLength(2);
        expect(todas.every((f) => f.nivel === 'bajo' && f.versionCriterios === 'v1-puntos-alcanzables')).toBe(true);
        expect(asignaturaA(todas[0]!, e.asignaturaA)).toMatchObject({ nivel: 'bajo', pocosDatos: true });
        expect(asignaturaA(todas[0]!, e.asignaturaB)).toMatchObject({ nivel: 'sin-calcular' });
        for (const m of ids(e)) expect((await vigente(m))?.matriculaId).toBe(m);
        const r = await recalcular(e);
        expect(r).toMatchObject({ evaluadas: 2, sinCambios: 2, creadas: [] });
        expect(await filas(ids(e))).toHaveLength(2);
      });

      it('publicar una actividad con el servicio recalcula en la misma transacción; cambiar una nota publicada, también', async () => {
        const { e, act1, ev1 } = await completo();
        const [e1, e2] = e.estudiantes as [(typeof e.estudiantes)[number], (typeof e.estudiantes)[number]];
        await publicar('evaluacion', ev1.id, e);
        const servicioActividades = new CalificacionesService(prisma, new AuditoriaService(prisma), new ArchivosService({ getOrThrow: () => carpeta, get: (_: string, d: unknown) => d } as unknown as ConfigService, new AuditoriaService(prisma)));
        await servicioActividades.publicar(e.tutor, act1.id);
        // E2: 69,99 en 60 puntos y 85 en 40: evaluado todo, rendimiento 75,994 %. E1 no tiene notas: nada evaluado.
        const f2 = await vigente(e2.matriculaId);
        expect(f2).toMatchObject({ nivel: 'bajo' });
        expect(asignaturaA(f2, e.asignaturaA)).toMatchObject({ nivel: 'bajo', pocosDatos: false });
        expect((f2!.indicadores as { progreso: unknown }).progreso).toEqual({ evaluados: '100.00', total: '100.00' });
        expect(await filas([e1.matriculaId])).toHaveLength(1); // sin cambios: sin fila nueva
        expect(await filas([e2.matriculaId])).toHaveLength(2);

        // Cambiar la nota ya publicada de E2: 69,99 → 30; con todo evaluado suma 52 de 100: ya no alcanza el 70.
        const entrega = await prisma.entrega.findFirstOrThrow({ where: { actividadId: act1.id, matriculaId: e2.matriculaId }, select: { id: true, calificacion: { select: { intentoId: true } } } });
        await servicioActividades.calificar(e.tutor, entrega.id, { intentoId: entrega.calificacion!.intentoId!, nota: 30, motivo: 'Corrección tras revisión' });
        const despues = await vigente(e2.matriculaId);
        expect(despues).toMatchObject({ nivel: 'alto' });
        expect(await filas([e2.matriculaId])).toHaveLength(3);
      });

      it('sube a Alto: una fila, avisos al estudiante y al equipo una sola vez por subida; sin avisos con notificar=false', async () => {
        const { e, act1, ev1 } = await completo();
        const [e1] = e.estudiantes as [(typeof e.estudiantes)[number]];
        await publicar('actividad', act1.id, e);
        await publicar('evaluacion', ev1.id, e);
        await entregar(e, act1.id, e1, 0); // «Sin entrega»/0 en 60 puntos: el máximo alcanzable es 40
        const r = await recalcular(e, { matriculaIds: [e1.matriculaId] });
        expect(r.creadas).toHaveLength(1);
        const fila = await vigente(e1.matriculaId);
        expect(fila).toMatchObject({ nivel: 'alto' });
        expect(asignaturaA(fila, e.asignaturaA)).toMatchObject({ nivel: 'alto' });
        const eventos = await avisos([e1.matriculaId]);
        expect(eventos.map((x) => x.claveEvento)).toEqual([`riesgo.alto:${fila!.id}:${e.asignaturaA}`, `riesgo.alto:${fila!.id}:${e.asignaturaA}:coordinacion`, `riesgo.alto:${fila!.id}:${e.asignaturaA}:tutores`]);
        expect(eventos.map((x) => x.tipo).sort()).toEqual(['riesgo_alto_estudiante', 'riesgo_alto_seguimiento', 'riesgo_alto_seguimiento']);
        // Solo identificadores (D-297): ni notas ni nombres.
        expect(Object.keys(eventos[0]!.datos as object).sort()).toEqual(['evaluacionRiesgoId', 'asignaturaId', 'matriculaId'].sort().concat(eventos[0]!.tipo === 'riesgo_alto_seguimiento' ? ['audiencia'] : []).sort());
        // Sin cambios: ni fila ni avisos nuevos.
        expect((await recalcular(e, { matriculaIds: [e1.matriculaId] })).creadas).toHaveLength(0);
        expect(await avisos([e1.matriculaId])).toHaveLength(3);
        // Baja a Bajo (nota 90) y vuelve a subir a Alto (0): cada subida avisa una vez.
        const c = await prisma.calificacion.findFirstOrThrow({ where: { entrega: { actividadId: act1.id, matriculaId: e1.matriculaId } }, select: { id: true } });
        await prisma.calificacion.update({ where: { id: c.id }, data: { nota: 90, notaOriginal: 90 } });
        await recalcular(e, { matriculaIds: [e1.matriculaId] });
        expect((await vigente(e1.matriculaId))?.nivel).toBe('bajo');
        expect(await avisos([e1.matriculaId])).toHaveLength(3);
        await prisma.calificacion.update({ where: { id: c.id }, data: { nota: 0, notaOriginal: 0 } });
        await recalcular(e, { matriculaIds: [e1.matriculaId] });
        expect((await vigente(e1.matriculaId))?.nivel).toBe('alto');
        expect(await avisos([e1.matriculaId])).toHaveLength(6);

        // Con notificar=false (publicar el cierre, carga inicial) la subida no avisa.
        const otro = await completo();
        await publicar('actividad', otro.act1.id, otro.e);
        await publicar('evaluacion', otro.ev1.id, otro.e);
        await entregar(otro.e, otro.act1.id, otro.e1, 0);
        await recalcular(otro.e, { notificar: false });
        expect((await vigente(otro.e1.matriculaId))?.nivel).toBe('alto');
        expect(await avisos(ids(otro.e))).toHaveLength(0);
      });

      it('los destinatarios se resuelven con el alcance vigente: estudiante, tutores de la asignatura y coordinación del programa', async () => {
        const { e } = await completo();
        const [e1] = e.estudiantes as [(typeof e.estudiantes)[number]];
        const datos = { matriculaId: e1.matriculaId, asignaturaId: e.asignaturaA, evaluacionRiesgoId: 'x' };
        expect(await CATALOGO.riesgo_alto_estudiante.destinatarios(prisma, datos)).toEqual([e1.estudianteId]);
        const tutores = await CATALOGO.riesgo_alto_seguimiento.destinatarios(prisma, { ...datos, audiencia: 'tutores' });
        expect([...tutores].sort()).toEqual([e.tutor.id, e.tutor2.id].sort()); // tutor 1 (asignatura A) y tutor 2 (curso completo)
        const soloB = await CATALOGO.riesgo_alto_seguimiento.destinatarios(prisma, { ...datos, asignaturaId: e.asignaturaB, audiencia: 'tutores' });
        expect(soloB).toEqual([e.tutor2.id]); // el tutor de A no alcanza B
        // Coordinación: solo quien tiene una asignación ACTIVA en el programa de la matrícula (ni otro programa ni una asignación finalizada).
        const coordA = await usuarioFijo('coordinador', 'coordinador.pruebas-seguimiento@posgrado.example', 'CoordinadorUno', 53);
        const coordOtro = await usuarioFijo('coordinador', 'coordinador2.pruebas-seguimiento@posgrado.example', 'CoordinadorDos', 54);
        const coordFin = await usuarioFijo('coordinador', 'coordinador3.pruebas-seguimiento@posgrado.example', 'CoordinadorTres', 55);
        await prisma.asignacionCoordinador.createMany({
          data: [
            { coordinadorId: coordA, programaId: base.programaId!, asignadoPorId: admin.id },
            { coordinadorId: coordOtro, programaId: base.otroProgramaId!, asignadoPorId: admin.id },
            { coordinadorId: coordFin, programaId: base.programaId!, asignadoPorId: admin.id, estado: 'finalizada', fechaFin: new Date() },
          ],
        });
        expect(await CATALOGO.riesgo_alto_seguimiento.destinatarios(prisma, { ...datos, audiencia: 'coordinacion' })).toEqual([coordA]);
        // Una matrícula retirada ya no se avisa a nadie.
        await prisma.matricula.update({ where: { id: e1.matriculaId }, data: { estado: 'retirada', retiradaEn: new Date(), motivoRetiro: 'Prueba', retiradaPorId: admin.id } });
        expect(await CATALOGO.riesgo_alto_estudiante.destinatarios(prisma, datos)).toEqual([]);
        expect(await CATALOGO.riesgo_alto_seguimiento.destinatarios(prisma, { ...datos, audiencia: 'tutores' })).toEqual([]);
        // Los textos no llevan notas ni nombres.
        for (const t of ['riesgo_alto_estudiante', 'riesgo_alto_seguimiento'] as const) expect(CATALOGO[t].cuerpo).not.toMatch(/\d|@/);
      });

      it('invalidar una evaluación deja «Sin calcular» (fila con nivel nulo) y reasignar los puntos recalcula', async () => {
        const { e, ev1 } = await completo();
        // Con el servicio (que recalcula en su propia transacción), no con un UPDATE directo ni un recálculo manual.
        await new EvaluacionesService(prisma, new AuditoriaService(prisma)).invalidar(e.tutor, ev1.id, 'Prueba de invalidación');
        for (const m of ids(e)) {
          const f = await vigente(m);
          expect(f).toMatchObject({ nivel: null });
          expect(f!.explicacion).toMatch(/^Sin calcular/);
          expect(await filas([m])).toHaveLength(2);
        }
        // Reasignar los 40 puntos liberados a otra evaluación (con el servicio de planes, que recalcula en su transacción).
        const nueva = await evaluacion(e, e.asignaturaA);
        const plan = (await planes.ver(tutorQuien(e), e.asignaturaA)).plan!;
        await planes.crearPonderacion(e.tutor, e.asignaturaA, { categoriaPlanId: plan.categorias.find((c) => c.nombre === 'Examen')!.id, evaluacionId: nueva.id, puntos: 40 });
        for (const m of ids(e)) {
          expect(await vigente(m)).toMatchObject({ nivel: 'bajo' });
          expect(await filas([m])).toHaveLength(3);
        }
      });

      it('una matrícula retirada no se calcula; una finalizada sí, y su puntero también se mueve', async () => {
        const { e, act1, ev1 } = await completo();
        const [e1, e2] = e.estudiantes as [(typeof e.estudiantes)[number], (typeof e.estudiantes)[number]];
        await prisma.matricula.update({ where: { id: e1.matriculaId }, data: { estado: 'retirada', retiradaEn: new Date(), motivoRetiro: 'Prueba', retiradaPorId: admin.id } });
        await prisma.matricula.update({ where: { id: e2.matriculaId }, data: { estado: 'finalizada', finalizadaEn: new Date() } });
        await publicar('actividad', act1.id, e);
        await publicar('evaluacion', ev1.id, e);
        const antes = await filas([e1.matriculaId]);
        const r = await recalcular(e);
        expect(r.evaluadas).toBe(1);
        expect(await filas([e1.matriculaId])).toHaveLength(antes.length); // la retirada no cambia
        expect(await filas([e2.matriculaId])).toHaveLength(2);
        expect(asignaturaA(await vigente(e2.matriculaId), e.asignaturaA)).toMatchObject({ pocosDatos: false });
        // Una retirada se lee como «Sin calcular» aunque conserve su última evaluación.
        const lista = await servicio.listarTutor(e.tutor.id, { incluirRetiradas: 'true' });
        expect(lista.estudiantes.find((x) => x.matriculaId === e1.matriculaId)!.riesgo).toMatchObject({ estado: 'sin-calcular', nivel: null });
      });

      it('dos recálculos simultáneos del mismo curso no duplican filas ni se bloquean entre sí', async () => {
        const { e, act1, ev1 } = await completo();
        await publicar('actividad', act1.id, e);
        await publicar('evaluacion', ev1.id, e);
        const [a, b] = await Promise.all([recalcular(e), recalcular(e)]);
        expect(a.creadas.length + b.creadas.length).toBe(1); // solo E2 cambia (E1 sigue sin notas)
        expect(await filas(ids(e))).toHaveLength(3);
        // El bloqueo ignora las matrículas retiradas.
        const [e1] = e.estudiantes as [(typeof e.estudiantes)[number]];
        await prisma.matricula.update({ where: { id: e1.matriculaId }, data: { estado: 'retirada', retiradaEn: new Date(), motivoRetiro: 'Prueba', retiradaPorId: admin.id } });
        expect(await prisma.$transaction((tx) => bloquearMatriculasDeRiesgo(tx, ids(e)))).toEqual([e.estudiantes[1]!.matriculaId]);
      });

      it('si la transacción falla, nada del recálculo queda (filas, puntero ni avisos)', async () => {
        const { e, act1, ev1 } = await completo();
        const [e1] = e.estudiantes as [(typeof e.estudiantes)[number]];
        await publicar('actividad', act1.id, e);
        await publicar('evaluacion', ev1.id, e);
        await entregar(e, act1.id, e1, 0);
        const antes = await vigente(e1.matriculaId);
        await expect(
          prisma.$transaction(async (tx) => {
            const r = await recalcularRiesgo(tx, { cursoId: e.cursoId });
            expect(r.creadas.length).toBeGreaterThan(0);
            throw new Error('fallo simulado');
          }),
        ).rejects.toThrow('fallo simulado');
        expect((await vigente(e1.matriculaId))?.id).toBe(antes?.id);
        expect(await filas([e1.matriculaId])).toHaveLength(1);
        expect(await avisos([e1.matriculaId])).toHaveLength(0);
      });

      it('publicar el cierre fija el nivel con su resultado (no aprobada = Alto, aprobada = Bajo) y no avisa de riesgo (D-397, D-417)', async () => {
        const { e, e1, e2, act1, ev1 } = await completo();
        await entregar(e, act1.id, e1, 40);
        await rendir(e, ev1.id, e1, 30);
        await publicar('actividad', act1.id, e);
        await publicar('evaluacion', ev1.id, e);
        await recalcular(e, { notificar: false });
        const cierre = await cierres.cerrar(admin, e.asignaturaA);
        await cierres.publicar(admin, cierre.id);
        const f1 = await vigente(e1.matriculaId);
        const f2 = await vigente(e2.matriculaId);
        expect(f1).toMatchObject({ nivel: 'alto' });
        expect(asignaturaA(f1, e.asignaturaA)).toMatchObject({ nivel: 'alto', cierre: 'no-aprobada' });
        expect(f2).toMatchObject({ nivel: 'bajo' });
        expect(asignaturaA(f2, e.asignaturaA)).toMatchObject({ nivel: 'bajo', cierre: 'aprobada' });
        expect(await avisos(ids(e))).toHaveLength(0);
      });

      it('lectura según quién lee: estudiante con puntos, tutor solo con sus asignaturas, coordinación sin puntos, administración todo (D-415)', async () => {
        const { e, act1, ev1 } = await completo();
        const [e1, e2] = e.estudiantes as [(typeof e.estudiantes)[number], (typeof e.estudiantes)[number]];
        await publicar('actividad', act1.id, e);
        await publicar('evaluacion', ev1.id, e);
        await entregar(e, act1.id, e1, 0);
        await recalcular(e);
        const tutor3 = await tutorSoloB(e);

        const mio = (await servicio.miSeguimiento(e1.estudianteId)).cursos[0]!.riesgo;
        expect(mio).toMatchObject({ estado: 'evaluado', nivel: 'alto', version: 'v1-puntos-alcanzables', progreso: { puntosEvaluados: '60.00', puntosTotales: '100.00', porcentaje: 60 } });
        expect(mio.vigenteDesde!.texto).toMatch(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/);
        expect(mio.asignaturas.find((a) => a.asignaturaId === e.asignaturaA)).toMatchObject({ nombre: 'Redacción', nivel: 'alto', puntos: { total: '100.00', evaluados: '60.00', obtenidos: '0.0000', maximoAlcanzable: '40.00', notaMinima: 70 } });

        // El tutor 1 solo alcanza A; el tutor 3, solo B (sin plan): su nivel derivado es «Sin calcular» aunque el curso esté en Alto.
        const t1 = (await servicio.listarTutor(e.tutor.id, {})).estudiantes.find((x) => x.matriculaId === e1.matriculaId)!.riesgo;
        expect(t1).toMatchObject({ nivel: 'alto' });
        expect(t1.asignaturas.map((a) => a.nombre)).toEqual(['Redacción']);
        const t3 = (await servicio.listarTutor(tutor3, {})).estudiantes.find((x) => x.matriculaId === e1.matriculaId)!.riesgo;
        expect(t3).toMatchObject({ estado: 'sin-calcular', nivel: null });
        expect(t3.asignaturas.map((a) => a.nombre)).toEqual(['Metodología']);
        expect(JSON.stringify(t3)).not.toContain('Redacción');
        expect((await servicio.detalleTutor(tutor3, e1.matriculaId)).riesgo).toMatchObject({ nivel: null });
        expect((await servicio.detalleTutor(e.tutor2.id, e1.matriculaId)).riesgo).toMatchObject({ nivel: 'alto' }); // curso completo
        // Filtro por nivel del tutor: sobre el nivel que él ve.
        const delEscenario = (l: { estudiantes: Array<{ matriculaId: string }> }) => l.estudiantes.map((x) => x.matriculaId).filter((id) => ids(e).includes(id));
        expect(delEscenario(await servicio.listarTutor(e.tutor.id, { riesgo: 'alto' }))).toEqual([e1.matriculaId]);
        expect(delEscenario(await servicio.listarTutor(tutor3, { riesgo: 'alto' }))).toHaveLength(0);
        expect(delEscenario(await servicio.listarTutor(tutor3, { riesgo: 'sin-calcular' }))).toHaveLength(2);

        // Coordinación: nivel y explicación, sin puntos ni progreso; administración: todo.
        const coord = (await servicio.listarGestion({ cursoId: e.cursoId }, [base.programaId!])).estudiantes.find((x) => x.matriculaId === e1.matriculaId)!.riesgo;
        expect(coord).toMatchObject({ nivel: 'alto' });
        expect(JSON.stringify(coord)).not.toMatch(/"(obtenidos|evaluados|maximoAlcanzable|noEvaluados|puntos|progreso)"/);
        const dCoord = (await servicio.detalleGestion(e1.matriculaId, [base.programaId!])).riesgo;
        expect(JSON.stringify(dCoord)).not.toMatch(/"(obtenidos|evaluados|maximoAlcanzable|noEvaluados|puntos|progreso)"/);
        const adm = (await servicio.detalleGestion(e1.matriculaId, undefined)).riesgo;
        expect(adm.progreso).toMatchObject({ porcentaje: 60 });
        expect(adm.asignaturas.find((a) => a.asignaturaId === e.asignaturaA)!.puntos).toBeDefined();
        // Filtro de gestión por nivel (consulta) y «sin-calcular».
        expect((await servicio.listarGestion({ cursoId: e.cursoId, riesgo: 'alto' }, undefined)).estudiantes.map((x) => x.matriculaId)).toEqual([e1.matriculaId]);
        expect((await servicio.listarGestion({ cursoId: e.cursoId, riesgo: 'bajo' }, undefined)).estudiantes.map((x) => x.matriculaId)).toEqual([e2.matriculaId]);
        expect((await servicio.listarGestion({ cursoId: e.cursoId, riesgo: 'sin-calcular' }, undefined)).estudiantes).toHaveLength(0);
      });

      it('el resumen del panel cuenta las matrículas vigentes por nivel', async () => {
        const antes = await servicio.resumenGestion([base.programaId!]);
        const { e, act1, ev1 } = await completo();
        const [e1] = e.estudiantes as [(typeof e.estudiantes)[number]];
        await publicar('actividad', act1.id, e);
        await publicar('evaluacion', ev1.id, e);
        await entregar(e, act1.id, e1, 0);
        await recalcular(e);
        const despues = await servicio.resumenGestion([base.programaId!]);
        expect(despues.riesgo.alto - antes.riesgo.alto).toBe(1);
        expect(despues.riesgo.bajo - antes.riesgo.bajo).toBe(1);
        expect(despues.riesgo.medio).toBe(antes.riesgo.medio);
        expect(despues.matriculasVigentes - antes.matriculasVigentes).toBe(2);
        expect(Object.keys(despues.riesgo).sort()).toEqual(['alto', 'bajo', 'medio', 'sinCalcular']);
      });

      it('el comando de carga crea las filas que faltan, sin avisos, y repetirlo no crea nada (D-422)', async () => {
        const { e, act1, ev1 } = await completo();
        const [e1] = e.estudiantes as [(typeof e.estudiantes)[number]];
        await publicar('actividad', act1.id, e);
        await publicar('evaluacion', ev1.id, e);
        await entregar(e, act1.id, e1, 0);
        // Simula una base anterior al riesgo: sin evaluaciones ni puntero.
        await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT set_config('app.limpieza_pruebas', 'si', true)`;
          await tx.evaluacionRiesgo.deleteMany({ where: { matriculaId: { in: ids(e) } } });
        });
        expect(await filas(ids(e))).toHaveLength(0);
        expect((await vigente(e1.matriculaId))).toBeNull();
        const r = await recalcularTodosLosCursos(prisma, new Date(), [e.cursoId]);
        expect(r).toMatchObject({ cursos: 1, matriculas: 2, filasCreadas: 2, porNivel: { alto: 1, bajo: 1, medio: 0, 'sin-calcular': 0 } });
        expect((await vigente(e1.matriculaId))?.nivel).toBe('alto');
        expect(await avisos(ids(e))).toHaveLength(0);
        expect(await recalcularTodosLosCursos(prisma, new Date(), [e.cursoId])).toMatchObject({ cursos: 1, matriculas: 2, filasCreadas: 0 });
      });

      // ---------------------------------------------------------------- revisión: bloqueos, avisos (D-423, D-424) y escrituras por el servicio

      const auditoriaSrv = () => new AuditoriaService(prisma);
      const actividadesSrv = () => new CalificacionesService(prisma, auditoriaSrv(), new ArchivosService({ getOrThrow: () => carpeta, get: (_: string, d: unknown) => d } as unknown as ConfigService, auditoriaSrv()));
      const calificacionesEvaluacionSrv = () => new CalificacionesEvaluacionService(prisma, auditoriaSrv(), new ArchivosService({ getOrThrow: () => carpeta, get: (_: string, d: unknown) => d } as unknown as ConfigService, auditoriaSrv()), new EvaluacionesService(prisma, auditoriaSrv()));

      /** Espera a que alguna otra conexión esté bloqueada esperando un candado (la transacción de la prueba retiene el suyo). */
      const hayEsperaPorCandado = async (): Promise<void> => {
        for (let i = 0; i < 200; i += 1) {
          const [{ n }] = await prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND pid <> pg_backend_pid()`;
          if (n > 0) return;
          await new Promise((r) => setTimeout(r, 50));
        }
        throw new Error('Ninguna transacción llegó a esperar un candado.');
      };

      it('D-398: «Sin entrega», «No rendida», penalizar y retirar o editar una ponderación, con notas publicadas, recalculan el riesgo por el servicio', async () => {
        const { e, e1, e2, act1, ev1 } = await completo();
        await publicar('actividad', act1.id, e);
        await publicar('evaluacion', ev1.id, e);
        await recalcular(e);
        expect(await vigente(e2.matriculaId)).toMatchObject({ nivel: 'bajo' });
        const total = async (m: string) => (await filas([m])).length;

        // «Sin entrega» (0 en las 60 puntos de la tarea) y «No rendida» (0 en el examen) para E1, que no hizo nada.
        const antes1 = await total(e1.matriculaId);
        expect(await actividadesSrv().registrarSinEntrega(e.tutor, act1.id, { matriculaId: e1.matriculaId })).toEqual({ registradas: 1, omitidas: 0 });
        expect(await vigente(e1.matriculaId)).toMatchObject({ nivel: 'alto' });
        expect(await total(e1.matriculaId)).toBe(antes1 + 1);
        expect(await avisos([e1.matriculaId])).toHaveLength(3);
        expect(await calificacionesEvaluacionSrv().registrarNoRendida(e.tutor, ev1.id, { matriculaId: e1.matriculaId, motivo: 'No rindió la evaluación' })).toEqual({ registradas: 1, omitidas: 0 });
        expect(await total(e1.matriculaId)).toBe(antes1 + 2); // cambian los indicadores (todo evaluado), sigue en Alto sin avisar otra vez
        expect(await avisos([e1.matriculaId])).toHaveLength(3);

        // Penalizar la tarea de E2 (69,99 − 40): con el examen en 85 queda en 51,99 → Alto.
        const entrega = await prisma.entrega.findFirstOrThrow({ where: { actividadId: act1.id, matriculaId: e2.matriculaId }, select: { id: true } });
        await actividadesSrv().penalizar(e.tutor, entrega.id, { puntos: 40, motivo: 'Entrega fuera de formato' });
        expect(await vigente(e2.matriculaId)).toMatchObject({ nivel: 'alto' });
        expect(await avisos([e2.matriculaId])).toHaveLength(3);

        // Editar y retirar ponderaciones con las notas publicadas (exigen motivo): el plan queda incompleto → «Sin calcular».
        const pAct = await prisma.ponderacion.findFirstOrThrow({ where: { actividadId: act1.id }, select: { id: true } });
        const pEv = await prisma.ponderacion.findFirstOrThrow({ where: { evaluacionId: ev1.id }, select: { id: true } });
        const antes2 = await total(e2.matriculaId);
        await planes.editarPonderacion(e.tutor, pAct.id, { puntos: 50, motivo: 'Se reparte distinto' });
        expect((await vigente(e2.matriculaId))!.nivel).toBeNull();
        expect(await total(e2.matriculaId)).toBe(antes2 + 1);
        await planes.editarPonderacion(e.tutor, pAct.id, { puntos: 60, motivo: 'Se restituye' });
        expect(await vigente(e2.matriculaId)).toMatchObject({ nivel: 'alto' });
        await planes.retirarPonderacion(e.tutor, pEv.id, 'Se retira el examen');
        expect((await vigente(e2.matriculaId))!.nivel).toBeNull();
        expect(await total(e2.matriculaId)).toBe(antes2 + 3);
      });

      it('D-423: Alto → «Sin calcular» → Alto no vuelve a avisar; tras un nivel no Alto, sí', async () => {
        const { e, e1, act1, ev1 } = await completo();
        await publicar('actividad', act1.id, e);
        await entregar(e, act1.id, e1, 0);
        await recalcular(e, { matriculaIds: [e1.matriculaId] }); // 0 de 60 publicados: máximo 40 → Alto (hay evaluación previa de la carga del plan)
        expect(await vigente(e1.matriculaId)).toMatchObject({ nivel: 'alto' });
        expect(await avisos([e1.matriculaId])).toHaveLength(3);

        // Invalidar el examen (por el servicio) libera sus 40 puntos: «Sin calcular». Reasignarlos a otro examen devuelve el nivel Alto.
        await new EvaluacionesService(prisma, auditoriaSrv()).invalidar(e.tutor, ev1.id, 'Prueba de invalidación');
        expect((await vigente(e1.matriculaId))!.nivel).toBeNull();
        expect(await avisos([e1.matriculaId])).toHaveLength(3);
        const nueva = await evaluacion(e, e.asignaturaA);
        const plan = (await planes.ver(tutorQuien(e), e.asignaturaA)).plan!;
        await planes.crearPonderacion(e.tutor, e.asignaturaA, { categoriaPlanId: plan.categorias.find((c) => c.nombre === 'Examen')!.id, evaluacionId: nueva.id, puntos: 40 });
        expect(await vigente(e1.matriculaId)).toMatchObject({ nivel: 'alto' });
        expect(await filas([e1.matriculaId])).toHaveLength(4); // plan, Alto, Sin calcular, Alto
        expect(await avisos([e1.matriculaId])).toHaveLength(3); // ni un aviso más
      });

      it('D-423: sin evaluación previa no se avisa de la subida a Alto (carga inicial pendiente)', async () => {
        const { e, e1, act1, ev1 } = await completo();
        await publicar('actividad', act1.id, e);
        await publicar('evaluacion', ev1.id, e);
        await entregar(e, act1.id, e1, 0);
        await prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT set_config('app.limpieza_pruebas', 'si', true)`;
          await tx.evaluacionRiesgo.deleteMany({ where: { matriculaId: { in: ids(e) } } });
        });
        expect(await vigente(e1.matriculaId)).toBeNull();
        await recalcular(e); // con avisos activados: aun así, sin evaluación previa no hay aviso
        expect(await vigente(e1.matriculaId)).toMatchObject({ nivel: 'alto' });
        expect(await avisos(ids(e))).toHaveLength(0);
        // Con la evaluación ya existente, la siguiente subida sí avisa: baja a Bajo (nota 90) y vuelve a Alto.
        const c = await prisma.calificacion.findFirstOrThrow({ where: { entrega: { actividadId: act1.id, matriculaId: e1.matriculaId } }, select: { id: true } });
        await prisma.calificacion.update({ where: { id: c.id }, data: { nota: 90, notaOriginal: 90 } });
        await recalcular(e, { matriculaIds: [e1.matriculaId] });
        await prisma.calificacion.update({ where: { id: c.id }, data: { nota: 0, notaOriginal: 0 } });
        await recalcular(e, { matriculaIds: [e1.matriculaId] });
        expect(await avisos([e1.matriculaId])).toHaveLength(3);
      });

      it('publicar el cierre que SOLO él hace subir a Alto no avisa de riesgo (D-397, D-417)', async () => {
        const { e, e1, act1, ev1 } = await completo();
        await entregar(e, act1.id, e1, 80);
        await rendir(e, ev1.id, e1, 80);
        await publicar('actividad', act1.id, e);
        await publicar('evaluacion', ev1.id, e);
        await recalcular(e);
        expect(await vigente(e1.matriculaId)).toMatchObject({ nivel: 'bajo' });
        // Las notas bajan sin recalcular: el nivel Alto aparece por primera vez al publicar el cierre.
        await prisma.calificacion.updateMany({ where: { entrega: { actividadId: act1.id, matriculaId: e1.matriculaId } }, data: { nota: 40, notaOriginal: 40 } });
        await prisma.calificacionEvaluacion.updateMany({ where: { evaluacionId: ev1.id, matriculaId: e1.matriculaId }, data: { nota: 30 } });
        const antes = await filas([e1.matriculaId]);
        const cierre = await cierres.cerrar(admin, e.asignaturaA);
        await cierres.publicar(admin, cierre.id);
        const f1 = await vigente(e1.matriculaId);
        expect(f1).toMatchObject({ nivel: 'alto' });
        expect(f1!.id).not.toBe(antes.at(-1)!.id);
        expect(asignaturaA(f1, e.asignaturaA)).toMatchObject({ nivel: 'alto', cierre: 'no-aprobada' });
        expect(await avisos([e1.matriculaId])).toHaveLength(0);
      });

      /** Actividad grupal (60) + examen (40) en A, con E1 y E2 en un solo grupo; con `entrega`, el grupo entregó y fue calificado con 80. */
      const grupal = async (conEntrega: boolean) => {
        const e = await escenario({ n: 2 });
        const [e1, e2] = e.estudiantes as [(typeof e.estudiantes)[number], (typeof e.estudiantes)[number]];
        const conjunto = await prisma.conjuntoGrupos.create({ data: { asignaturaId: e.asignaturaA, nombre: `Conjunto ${++contador}`, modo: 'manual', creadoPorId: e.tutor.id }, select: { id: true } });
        const grupo = await prisma.grupo.create({ data: { conjuntoId: conjunto.id, nombre: 'Grupo 1', capacidadMaxima: 5 }, select: { id: true } });
        const pertenencias: Record<string, string> = {};
        for (const est of [e1, e2]) {
          const p = await prisma.pertenenciaGrupo.create({ data: { grupoId: grupo.id, conjuntoId: conjunto.id, matriculaId: est.matriculaId, estudianteId: est.estudianteId, origen: 'tutor', registradoPorId: e.tutor.id }, select: { id: true } });
          pertenencias[est.matriculaId] = p.id;
        }
        const act = await actividad(e, e.asignaturaA, { datos: { modalidad: 'grupal', conjuntoId: conjunto.id } });
        const ev = await evaluacion(e, e.asignaturaA);
        await conPlan(e, act.id, ev.id);
        let entregaId: string | null = null;
        if (conEntrega) {
          const entrega = await prisma.entrega.create({ data: { actividadId: act.id, modalidad: 'grupal', grupoId: grupo.id, conjuntoId: conjunto.id }, select: { id: true } });
          entregaId = entrega.id;
          const intento = await prisma.intentoEntrega.create({ data: { entregaId, numero: 1, enviadoEn: new Date(Date.now() - 3 * DIA), enviadoPorId: e1.estudianteId, matriculaEnviaId: e1.matriculaId, plazoAplicado: new Date(Date.now() - 2 * DIA) }, select: { id: true } });
          for (const est of [e1, e2]) await prisma.integranteIntento.create({ data: { intentoId: intento.id, pertenenciaId: pertenencias[est.matriculaId]!, matriculaId: est.matriculaId, estudianteId: est.estudianteId } });
          const c = await prisma.calificacion.create({ data: { entregaId, intentoId: intento.id, notaOriginal: 80, nota: 80, calificadoPorId: e.tutor.id }, select: { id: true } });
          for (const est of [e1, e2]) await prisma.integranteCalificacion.create({ data: { calificacionId: c.id, matriculaId: est.matriculaId } });
        }
        await publicar('actividad', act.id, e);
        return { e, e1, e2, act, ev, grupo, conjunto, pertenencias, entregaId };
      };

      it('el ajuste individual de un integrante, con las notas publicadas, recalcula su riesgo por el servicio', async () => {
        const { e, e1, e2, entregaId } = await grupal(true);
        await recalcular(e);
        const antes = await filas([e1.matriculaId]);
        await actividadesSrv().ajustar(e.tutor, entregaId!, e1.matriculaId, { nota: 10, justificacion: 'No participó en el trabajo' });
        expect(await filas([e1.matriculaId])).toHaveLength(antes.length + 1);
        expect((await vigente(e1.matriculaId))!.nivel).toBe('alto'); // 10 de 60 y el examen sin publicar: el máximo queda en 46
        expect((await vigente(e2.matriculaId))!.nivel).not.toBe('alto'); // E2 conserva 80
      });

      it('«Sin entrega» grupal frente a un retiro simultáneo: sin interbloqueo (matrícula antes que conjunto, grupo y entrega)', async () => {
        const { e, e1, e2, act, grupo } = await grupal(false);
        await recalcular(e);
        // Transacción A = el retiro de E1 (matrícula → grupos). Retiene la matrícula hasta que «Sin entrega» ya esté esperándola.
        const retiro = prisma.$transaction(
          async (tx) => {
            await tx.matricula.updateMany({ where: { id: e1.matriculaId, estado: 'vigente' }, data: { estado: 'retirada', retiradaEn: new Date(), motivoRetiro: 'Prueba de concurrencia', retiradaPorId: admin.id } });
            const sinEntrega = actividadesSrv().registrarSinEntrega(e.tutor, act.id, { grupoId: grupo.id });
            const resultado = sinEntrega.then((r) => ({ r }), (error: unknown) => ({ error }));
            await hayEsperaPorCandado();
            // Con el orden antiguo «Sin entrega» ya tendría el grupo FOR SHARE y esto sería un interbloqueo (40P01).
            await cerrarPertenenciasDeMatricula(tx, auditoriaSrv(), e1.matriculaId, 'Prueba de concurrencia', admin);
            return { resultado }; // envuelto: devolver la promesa misma haría esperar a la transacción por quien espera su commit
          },
          { timeout: 30_000 },
        );
        const resultado = await (await retiro).resultado;
        expect(resultado).toEqual({ r: { registradas: 1, omitidas: 0 } });
        // Se volvió a leer a los integrantes con el bloqueo: solo E2 recibe el 0.
        const integrantes = await prisma.integranteCalificacion.findMany({ where: { calificacion: { entrega: { actividadId: act.id } } }, select: { matriculaId: true } });
        expect(integrantes.map((i) => i.matriculaId)).toEqual([e2.matriculaId]);
      });

      it('calificar y ajustar bloquean TODAS las matrículas de la entrega (incluso exintegrantes) antes que la entrega', async () => {
        const { e, e1, e2, grupo, entregaId, pertenencias } = await grupal(true);
        await recalcular(e);
        // E2 sale del grupo: ya no es integrante actual, pero sigue en la calificación y en el intento.
        await prisma.pertenenciaGrupo.update({ where: { id: pertenencias[e2.matriculaId]! }, data: { fechaFin: new Date(), causaFin: 'quitado', finalizadoPorId: e.tutor.id } });
        let entregaLibre = false;
        const resultado = await prisma.$transaction(
          async (tx) => {
            await tx.$queryRaw`SELECT id FROM matriculas WHERE id = ${e2.matriculaId} FOR NO KEY UPDATE`;
            const ajuste = actividadesSrv().ajustar(e.tutor, entregaId!, e1.matriculaId, { nota: 20, justificacion: 'Ajuste de prueba' });
            const terminado = ajuste.then(() => 'ok', (error: unknown) => error);
            await hayEsperaPorCandado();
            // El servicio espera la matrícula de E2 SIN haber tomado aún la entrega ni el grupo: con el orden antiguo esto fallaría (55P03).
            await tx.$queryRaw`SELECT id FROM entregas WHERE id = ${entregaId} FOR UPDATE NOWAIT`;
            await tx.$queryRaw`SELECT id FROM grupos WHERE id = ${grupo.id} FOR UPDATE NOWAIT`;
            entregaLibre = true;
            return { terminado };
          },
          { timeout: 30_000 },
        );
        expect(entregaLibre).toBe(true);
        expect(await resultado.terminado).toBe('ok');
      });

      it('el puntero de riesgo de la matrícula solo se mueve en una finalizada, hacia una evaluación de la misma matrícula (o a nulo); en una retirada no', async () => {
        const { e, e1, e2, act1, ev1 } = await completo();
        await publicar('actividad', act1.id, e);
        await publicar('evaluacion', ev1.id, e);
        await entregar(e, act1.id, e1, 0);
        await recalcular(e); // E1 pasa a Alto (2 filas); E2 también cambia
        const filasE1 = await filas([e1.matriculaId]);
        const filasE2 = await filas([e2.matriculaId]);
        expect(filasE1.length).toBeGreaterThanOrEqual(2);
        await prisma.matricula.update({ where: { id: e1.matriculaId }, data: { estado: 'retirada', retiradaEn: new Date(), motivoRetiro: 'Prueba', retiradaPorId: admin.id } });
        await prisma.matricula.update({ where: { id: e2.matriculaId }, data: { estado: 'finalizada', finalizadaEn: new Date() } });
        const mover = (matriculaId: string, evaluacionId: string | null) => sqlFalla(`UPDATE matriculas SET riesgo_actual_id = $1 WHERE id = $2`, evaluacionId, matriculaId);
        expect(await mover(e1.matriculaId, filasE1[0]!.id)).toMatch(/retirada no se modifica/); // retirada: ni siquiera hacia una propia
        expect(await mover(e2.matriculaId, filasE1[0]!.id)).toMatch(/misma matrícula/); // finalizada: no hacia la de otra matrícula
        expect(await mover(e2.matriculaId, filasE2[0]!.id)).toBeNull(); // finalizada: sí hacia una propia
        expect(await mover(e2.matriculaId, null)).toBeNull(); // y a nulo
      });
    });
  });
});

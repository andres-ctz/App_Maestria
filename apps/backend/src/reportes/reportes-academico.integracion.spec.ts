import { randomBytes, randomInt } from 'node:crypto';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import dotenv from 'dotenv';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { CalculoCalificacionesService } from '../calificaciones/calculo.service.js';
import { EstadisticasEvaluacionService } from '../evaluaciones/estadisticas.service.js';
import { EvaluacionesService } from '../evaluaciones/evaluaciones.service.js';
import { ProgramasService } from '../institucional/programas.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { IndicadoresService } from '../seguimiento/indicadores.service.js';
import { TIPOS_REPORTE } from './definiciones.js';
import { Prisma } from '../generated/prisma/client.js';
import { CRITERIOS_V1 } from '../seguimiento/riesgo.js';
import { FiltroReporteDto } from './dto.js';
import { ReportesService } from './reportes.service.js';
import type { FilaReporte, Quien } from './tipos.js';

/**
 * Reportes académicos y de seguimiento (módulo 17, fase C) contra la base local. Solo con PRUEBAS_BD=true:
 *   PRUEBAS_BD=true pnpm test -- reportes-academico.integracion
 * Dos programas ficticios (A y B); la coordinadora de la siembra solo coordina A. Todo se borra al terminar.
 * Tutores: T1 (curso completo de A), T2 (solo «Metodología» activa y «Redacción» finalizada), T3 (curso completo de B), T4 (suspendida en A).
 */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

describeBd('Reportes académicos y de seguimiento (PostgreSQL local)', () => {
  let prisma: PrismaService;
  let reportes: ReportesService;
  let adminId: string;
  let coordId: string;
  let admin: Quien;
  let coord: Quien;
  const tutor: Record<'t1' | 't2' | 't3' | 't4', Quien> = {} as never;
  const sufijo = randomBytes(4).toString('hex');
  const ids: Record<string, string> = {};
  const u: Record<string, string> = {};
  const m: Record<string, string> = {};
  const creados = { usuarios: [] as string[], postulaciones: [] as string[], archivos: [] as string[], matriculas: [] as string[] };
  const CEDULAS: string[] = [];
  const TELEFONO = '+593990000078';
  const TEXTO_INTERNO = 'Texto interno del seguimiento que no debe salir';
  const OBSERVACION = 'Observación interna secreta';
  const MOTIVO_LIBRE = 'Motivo libre de retiro que no debe salir';

  const filtro = (datos: Partial<FiltroReporteDto> = {}) => Object.assign(new FiltroReporteDto(), datos);
  let estadisticas: EstadisticasEvaluacionService;
  const consultar = (tipo: Parameters<ReportesService['consultar']>[0], datos: Partial<FiltroReporteDto>, quien: Quien = admin) => reportes.consultar(tipo, filtro(datos), quien);
  const todas = async (tipo: Parameters<ReportesService['consultar']>[0], datos: Partial<FiltroReporteDto>, quien: Quien = admin): Promise<FilaReporte[]> => (await consultar(tipo, { ...datos, tamano: 100 }, quien)).filas;
  const propios = (filas: FilaReporte[], campo: string) => filas.map((f) => String(f[campo])).filter((v) => v.includes(sufijo));
  const nombre = (clave: string) => `Reporte ${clave} ${sufijo}`;

  async function usuario(clave: string): Promise<string> {
    const cedula = `99${String(randomInt(0, 100_000_000)).padStart(8, '0')}`;
    CEDULAS.push(cedula);
    const fila = await prisma.usuario.create({
      data: { tipoIdentificacion: 'cedula', numeroIdentificacion: cedula, nombres: `Nombre${clave}`, apellidos: nombre(clave), correo: `rep-ac-${clave.toLowerCase()}-${sufijo}@correo.example`, telefono: TELEFONO },
      select: { id: true },
    });
    creados.usuarios.push(fila.id);
    u[clave] = fila.id;
    return fila.id;
  }

  async function matricula(clave: string, convocatoriaId: string, estado: 'vigente' | 'retirada' = 'vigente') {
    const estudianteId = await usuario(clave);
    const post = await prisma.postulacion.create({ data: { convocatoriaId, postulanteId: estudianteId, estado: 'admitida', datosEnviados: {}, enviadaEn: new Date('2026-11-10T15:00:00Z'), validadaEn: new Date('2026-11-11T15:00:00Z') }, select: { id: true } });
    creados.postulaciones.push(post.id);
    const cupo = await prisma.asignacionCupo.create({ data: { convocatoriaId, postulacionId: post.id, asignadoPorId: adminId }, select: { id: true } });
    const archivo = await prisma.archivo.create({
      data: { claveAlmacenamiento: `rep-ac-${sufijo}-${clave}`, nombreOriginal: `${clave}.pdf`, tamano: 10, formato: 'pdf', tipoMime: 'application/pdf', checksum: 'a'.repeat(64), subidoPorId: adminId },
      select: { id: true },
    });
    creados.archivos.push(archivo.id);
    const fila = await prisma.matricula.create({
      data: {
        codigo: `ZA${randomBytes(7).toString('hex').toUpperCase()}`,
        postulacionId: post.id,
        convocatoriaId,
        estudianteId,
        asignacionCupoId: cupo.id,
        estado,
        matriculadaEn: new Date('2026-12-01T20:00:00Z'),
        responsableId: adminId,
        comprobanteId: archivo.id,
        retiradaEn: estado === 'retirada' ? new Date('2026-12-03T15:00:00Z') : null,
        motivoRetiro: estado === 'retirada' ? MOTIVO_LIBRE : null,
        retiradaPorId: estado === 'retirada' ? adminId : null,
      },
      select: { id: true },
    });
    creados.matriculas.push(fila.id);
    m[clave] = fila.id;
  }

  const asignacion = (clave: string, cursoId: string, asignaturaId: string | null, estado: 'activa' | 'suspendida' | 'finalizada') =>
    prisma.asignacionTutor.create({ data: { tutorId: u[clave]!, cursoId, asignaturaId, estado, asignadoPorId: adminId, ...(estado === 'finalizada' && { fechaFin: new Date('2026-12-02T15:00:00Z') }) }, select: { id: true } });

  const actividad = async (asignaturaId: string, titulo: string, estado: 'publicada' | 'borrador') =>
    (
      await prisma.actividad.create({
        data: { asignaturaId, titulo, estado, modalidad: 'individual', intentosMaximos: 1, fechaPublicacion: new Date('2026-11-01T15:00:00Z'), fechaVencimiento: new Date('2026-11-20T15:00:00Z'), vencimientoVigente: new Date('2026-11-20T15:00:00Z'), creadoPorId: adminId },
        select: { id: true },
      })
    ).id;

  const evaluacion = async (asignaturaId: string, titulo: string) =>
    (
      await prisma.evaluacion.create({
        data: {
          asignaturaId,
          titulo,
          estado: 'publicada',
          fechaPublicacion: new Date('2026-11-01T15:00:00Z'),
          fechaApertura: new Date('2026-11-02T15:00:00Z'),
          fechaCierre: new Date('2026-11-20T15:00:00Z'),
          cierreVigente: new Date('2026-11-20T15:00:00Z'),
          duracionMinutos: 30,
          intentosMaximos: 1,
          creadoPorId: adminId,
        },
        select: { id: true },
      })
    ).id;

  beforeAll(async () => {
    dotenv.config({ path: '../../.env', quiet: true });
    dotenv.config({ path: '.env', override: true, quiet: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    const calculo = new CalculoCalificacionesService(prisma);
    estadisticas = new EstadisticasEvaluacionService(prisma, new EvaluacionesService(prisma, new AuditoriaService(prisma)));
    reportes = new ReportesService(prisma, calculo, new IndicadoresService(prisma, calculo), estadisticas, new AuditoriaService(prisma));
    const programasSvc = new ProgramasService(prisma, new AuditoriaService(prisma));
    adminId = (await prisma.usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } })).id;
    coordId = (await prisma.usuario.findFirstOrThrow({ where: { correo: 'mherrera@posgrado.example' }, select: { id: true } })).id;

    ids.facultad = (await prisma.facultad.create({ data: { codigo: `ZC${sufijo}`, nombre: `Facultad de reportes académicos ${sufijo}` }, select: { id: true } })).id;
    ids.periodo = (await prisma.periodoAcademico.create({ data: { codigo: `ZC${sufijo}`, nombre: 'Período de reportes académicos', fechaInicio: new Date('2026-09-01T00:00:00Z'), fechaFin: new Date('2027-08-01T00:00:00Z') }, select: { id: true } })).id;
    for (const [clave, codigo] of [['a', `ZCA${sufijo}`], ['b', `ZCB${sufijo}`]] as const) {
      ids[clave] = (await prisma.programa.create({ data: { codigo, nombre: `Programa ${codigo}`, facultadId: ids.facultad, modalidad: 'virtual' }, select: { id: true } })).id;
      await prisma.programaPeriodo.create({ data: { programaId: ids[clave]!, periodoId: ids.periodo } });
    }
    ids.asignacionCoord = (await prisma.asignacionCoordinador.create({ data: { coordinadorId: coordId, programaId: ids.a!, asignadoPorId: adminId }, select: { id: true } })).id;

    const convocatoria = async (programaId: string, nombreConv: string) =>
      (
        await prisma.convocatoria.create({
          data: { nombre: nombreConv, programaId, periodoId: ids.periodo!, cupos: 10, estado: 'en_curso', aperturaPostulaciones: new Date('2026-10-01T00:00:00Z'), cierrePostulaciones: new Date('2026-11-20T00:00:00Z'), fechaInicio: new Date('2026-12-01T00:00:00Z'), fechaFin: new Date('2027-07-01T00:00:00Z') },
          select: { id: true },
        })
      ).id;
    ids.convA = await convocatoria(ids.a!, `Convocatoria A ${sufijo}`);
    ids.convB = await convocatoria(ids.b!, `Convocatoria B ${sufijo}`);
    ids.cursoA = (await prisma.curso.create({ data: { convocatoriaId: ids.convA, nombre: `Curso A ${sufijo}` }, select: { id: true } })).id;
    ids.cursoB = (await prisma.curso.create({ data: { convocatoriaId: ids.convB, nombre: `Curso B ${sufijo}` }, select: { id: true } })).id;
    ids.modulo = (await prisma.moduloCurso.create({ data: { cursoId: ids.cursoA, nombre: 'Módulo 1', orden: 1 }, select: { id: true } })).id;
    ids.redaccion = (await prisma.asignatura.create({ data: { cursoId: ids.cursoA, moduloId: ids.modulo, nombre: `Redacción ${sufijo}`, orden: 1 }, select: { id: true } })).id;
    ids.metodologia = (await prisma.asignatura.create({ data: { cursoId: ids.cursoA, nombre: `Metodología ${sufijo}`, orden: 2 }, select: { id: true } })).id;
    ids.seminario = (await prisma.asignatura.create({ data: { cursoId: ids.cursoA, nombre: `Seminario ${sufijo}`, orden: 3 }, select: { id: true } })).id;
    ids.estadistica = (await prisma.asignatura.create({ data: { cursoId: ids.cursoB, nombre: `Estadística ${sufijo}`, orden: 1 }, select: { id: true } })).id;

    await matricula('E1', ids.convA);
    await matricula('E2', ids.convA);
    await matricula('E3', ids.convA, 'retirada');
    await matricula('E4', ids.convB);

    for (const clave of ['T1', 'T2', 'T3', 'T4']) await usuario(clave);
    await asignacion('T1', ids.cursoA, null, 'activa');
    await asignacion('T2', ids.cursoA, ids.metodologia, 'activa');
    await asignacion('T2', ids.cursoA, ids.redaccion, 'finalizada');
    await asignacion('T3', ids.cursoB, null, 'activa');
    await asignacion('T4', ids.cursoA, null, 'suspendida');

    // Actividades: Redacción (publicada con una entrega sin calificar de E1; E2 no entregó), Metodología (borrador) y Estadística (publicada, de B).
    ids.actRedaccion = await actividad(ids.redaccion, `Ensayo ${sufijo}`, 'publicada');
    ids.actMetodologia = await actividad(ids.metodologia, `Borrador de protocolo ${sufijo}`, 'borrador');
    ids.actEstadistica = await actividad(ids.estadistica, `Taller ${sufijo}`, 'publicada');
    const entrega = async (actividadId: string, clave: string) => {
      const e = await prisma.entrega.create({ data: { actividadId, modalidad: 'individual', matriculaId: m[clave]! }, select: { id: true } });
      await prisma.intentoEntrega.create({ data: { entregaId: e.id, numero: 1, enviadoEn: new Date('2026-11-10T15:00:00Z'), enviadoPorId: u[clave]!, matriculaEnviaId: m[clave]!, plazoAplicado: new Date('2026-11-20T15:00:00Z') } });
    };
    await entrega(ids.actRedaccion, 'E1');
    await entrega(ids.actEstadistica, 'E4');

    // Evaluaciones publicadas: la de Redacción con la calificación de E1 (85); la de B sin intentos.
    ids.evRedaccion = await evaluacion(ids.redaccion, `Examen ${sufijo}`);
    ids.evEstadistica = await evaluacion(ids.estadistica, `Prueba ${sufijo}`);
    const intento = await prisma.intentoEvaluacion.create({
      data: {
        evaluacionId: ids.evRedaccion,
        matriculaId: m.E1!,
        estudianteId: u.E1!,
        numero: 1,
        iniciadoEn: new Date('2026-11-05T15:00:00Z'),
        limiteEn: new Date('2026-11-05T15:30:00Z'),
        estado: 'finalizado',
        finalizadoEn: new Date('2026-11-05T15:20:00Z'),
        origenFin: 'estudiante',
        puntosObtenidos: 85,
        puntosPosibles: 100,
        notaAutomatica: 85,
      },
      select: { id: true },
    });
    await prisma.calificacionEvaluacion.create({ data: { evaluacionId: ids.evRedaccion, matriculaId: m.E1!, intentoId: intento.id, nota: 85, calificadoPorId: adminId } });

    // Cierres: Redacción cerrada v1 (E1 aprobó con 85; E2 no, con 60); Seminario publicada v1.
    const cierre = async (asignaturaId: string, estado: 'cerrado' | 'publicado', resultados: [string, number, boolean][]) => {
      const c = await prisma.cierreCalificacion.create({
        data: {
          asignaturaId,
          numero: 1,
          estado,
          cerradoPorId: adminId,
          notaMinima: 70,
          foto: { plan: null, elementos: [] },
          ...(estado === 'publicado' && { publicadoPorId: adminId, publicadoEn: new Date('2026-12-04T15:00:00Z') }),
        },
        select: { id: true },
      });
      for (const [clave, nota, aprobado] of resultados) await prisma.resultadoCierre.create({ data: { cierreId: c.id, matriculaId: m[clave]!, notaFinal: nota, aprobado, detalle: { elementos: [] } } });
    };
    await cierre(ids.redaccion, 'cerrado', [['E1', 85, true], ['E2', 60, false]]);
    await cierre(ids.seminario, 'publicado', [['E1', 90.5, true]]);

    // Seguimiento de E1: un contacto, un seguimiento, una observación interna (no se cuenta) y tres compromisos.
    const registro = (tipo: 'contacto_tutoria' | 'seguimiento' | 'observacion', descripcion: string, fecha: string) =>
      prisma.registroSeguimiento.create({
        data: { matriculaId: m.E1!, cursoId: ids.cursoA!, autorId: u.T1!, tipo, fechaContacto: new Date(fecha), descripcion, ...(tipo === 'contacto_tutoria' && { medio: 'llamada' as const, resultado: 'contactado' as const }) },
        select: { id: true },
      });
    await registro('contacto_tutoria', TEXTO_INTERNO, '2026-12-02T15:00:00Z');
    await registro('seguimiento', TEXTO_INTERNO, '2026-12-03T15:00:00Z');
    await registro('observacion', OBSERVACION, '2026-12-04T15:00:00Z');
    const compromiso = async (fechaLimite: string, cumplido = false) => {
      const c = await prisma.compromiso.create({ data: { matriculaId: m.E1!, autorId: u.T1!, descripcion: TEXTO_INTERNO, fechaLimite: new Date(`${fechaLimite}T00:00:00Z`) }, select: { id: true } });
      if (cumplido) await prisma.compromiso.update({ where: { id: c.id }, data: { estado: 'cumplido' } });
    };
    await compromiso('2026-11-30');
    await compromiso('2099-01-01');
    await compromiso('2026-11-15', true);

    admin = { tipo: 'admin' };
    coord = { tipo: 'coordinador', programas: await programasSvc.programasDeCoordinador(coordId) };
    for (const clave of ['t1', 't2', 't3', 't4'] as const) tutor[clave] = { tipo: 'tutor', usuarioId: u[clave.toUpperCase()]! };
  });

  afterAll(async () => {
    if (!prisma) return;
    try {
      const convs = { in: [ids.convA, ids.convB].filter((x): x is string => !!x) };
      const cursos = (await prisma.curso.findMany({ where: { convocatoriaId: convs }, select: { id: true } })).map((c) => c.id);
      const asignaturas = (await prisma.asignatura.findMany({ where: { cursoId: { in: cursos } }, select: { id: true } })).map((a) => a.id);
      const actividades = (await prisma.actividad.findMany({ where: { asignaturaId: { in: asignaturas } }, select: { id: true } })).map((a) => a.id);
      const evaluaciones = (await prisma.evaluacion.findMany({ where: { asignaturaId: { in: asignaturas } }, select: { id: true } })).map((a) => a.id);
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT set_config('app.limpieza_pruebas', 'si', true)`;
        await tx.resultadoCierre.deleteMany({ where: { cierre: { asignaturaId: { in: asignaturas } } } });
        await tx.cierreCalificacion.deleteMany({ where: { asignaturaId: { in: asignaturas } } });
        await tx.historialCompromiso.deleteMany({ where: { compromiso: { matriculaId: { in: creados.matriculas } } } });
        await tx.compromiso.deleteMany({ where: { matriculaId: { in: creados.matriculas } } });
        await tx.evaluacionRiesgo.deleteMany({ where: { matriculaId: { in: creados.matriculas } } });
        await tx.registroSeguimiento.deleteMany({ where: { matriculaId: { in: creados.matriculas } } });
        await tx.versionCalificacionEvaluacion.deleteMany({ where: { calificacion: { evaluacionId: { in: evaluaciones } } } });
        await tx.calificacionEvaluacion.deleteMany({ where: { evaluacionId: { in: evaluaciones } } });
        await tx.intentoEvaluacion.deleteMany({ where: { evaluacionId: { in: evaluaciones } } });
        await tx.versionEvaluacion.deleteMany({ where: { evaluacionId: { in: evaluaciones } } });
        await tx.evaluacion.deleteMany({ where: { id: { in: evaluaciones } } });
        await tx.intentoEntrega.deleteMany({ where: { entrega: { actividadId: { in: actividades } } } });
        await tx.entrega.deleteMany({ where: { actividadId: { in: actividades } } });
        await tx.versionActividad.deleteMany({ where: { actividadId: { in: actividades } } });
        await tx.actividad.deleteMany({ where: { id: { in: actividades } } });
      });
      await prisma.asignacionTutor.deleteMany({ where: { cursoId: { in: cursos } } });
      await prisma.matricula.deleteMany({ where: { id: { in: creados.matriculas } } });
      await prisma.archivo.deleteMany({ where: { id: { in: creados.archivos } } });
      await prisma.asignacionCupo.deleteMany({ where: { convocatoriaId: convs } });
      await prisma.postulacion.updateMany({ where: { id: { in: creados.postulaciones } }, data: { estado: 'borrador' } });
      await prisma.postulacion.deleteMany({ where: { id: { in: creados.postulaciones } } });
      await prisma.asignatura.deleteMany({ where: { id: { in: asignaturas } } });
      await prisma.moduloCurso.deleteMany({ where: { cursoId: { in: cursos } } });
      await prisma.curso.deleteMany({ where: { id: { in: cursos } } });
      await prisma.convocatoria.deleteMany({ where: { id: convs } });
      await prisma.usuario.deleteMany({ where: { id: { in: creados.usuarios } } });
      if (ids.asignacionCoord) await prisma.asignacionCoordinador.deleteMany({ where: { id: ids.asignacionCoord } });
      await prisma.programaPeriodo.deleteMany({ where: { periodoId: ids.periodo } });
      await prisma.periodoAcademico.deleteMany({ where: { id: ids.periodo } });
      await prisma.programa.deleteMany({ where: { id: { in: [ids.a, ids.b].filter((x): x is string => !!x) } } });
      await prisma.facultad.deleteMany({ where: { id: ids.facultad } });
      // La limpieza debe haberlo borrado todo: si algo queda, la suite falla.
      const restos = {
        usuarios: await prisma.usuario.count({ where: { id: { in: creados.usuarios } } }),
        matriculas: await prisma.matricula.count({ where: { id: { in: creados.matriculas } } }),
        cursos: await prisma.curso.count({ where: { id: { in: cursos } } }),
        cierres: await prisma.cierreCalificacion.count({ where: { asignaturaId: { in: asignaturas } } }),
        programas: await prisma.programa.count({ where: { facultadId: ids.facultad } }),
      };
      if (Object.values(restos).some((n) => n > 0)) throw new Error(`La limpieza dejó datos de prueba: ${JSON.stringify(restos)}`);
    } finally {
      await prisma.$disconnect();
    }
  });

  describe('cursos', () => {
    it('la administración ve ambos; la coordinación, solo A; cada tutor, solo el suyo y sin el conteo de tutores', async () => {
      const filas = await todas('cursos', {});
      expect(propios(filas, 'curso').sort()).toEqual([`Curso A ${sufijo}`, `Curso B ${sufijo}`]);
      const a = filas.find((f) => f.curso === `Curso A ${sufijo}`)!;
      expect(a).toMatchObject({ estado: 'En curso', modulos: 1, asignaturas: 3, matriculasVigentes: 2, matriculasFinalizadas: 0, matriculasRetiradas: 1, tutores: 2 });
      expect(propios(await todas('cursos', {}, coord), 'curso')).toEqual([`Curso A ${sufijo}`]);
      expect(propios(await todas('cursos', {}, tutor.t1), 'curso')).toEqual([`Curso A ${sufijo}`]);
      expect(propios(await todas('cursos', {}, tutor.t3), 'curso')).toEqual([`Curso B ${sufijo}`]);
      // El tutor de una sola asignatura cuenta solo las que alcanza; el reporte del tutor no trae la columna «tutores» (D-356).
      const t2 = (await consultar('cursos', {}, tutor.t2)).filas[0]!;
      expect(t2).toMatchObject({ curso: `Curso A ${sufijo}`, asignaturas: 1 });
      expect(Object.keys(t2)).not.toContain('tutores');
      // La asignación suspendida no da acceso.
      expect((await consultar('cursos', {}, tutor.t4)).total).toBe(0);
    });

    it('filtros por programa, período y estado', async () => {
      expect(propios(await todas('cursos', { programaId: ids.b }), 'curso')).toEqual([`Curso B ${sufijo}`]);
      expect(propios(await todas('cursos', { periodoId: ids.periodo, estado: 'en_curso' }), 'curso')).toHaveLength(2);
      expect(propios(await todas('cursos', { periodoId: ids.periodo, estado: 'finalizado' }), 'curso')).toEqual([]);
      await expect(consultar('cursos', { programaId: ids.b }, coord)).rejects.toBeInstanceOf(NotFoundException);
      await expect(consultar('cursos', { programaId: ids.b }, tutor.t1)).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('estudiantes', () => {
    it('la coordinación ve A con identificación; las retiradas solo si se piden; nunca los de B', async () => {
      const filas = await todas('estudiantes', {}, coord);
      expect(propios(filas, 'apellidos').sort()).toEqual([nombre('E1'), nombre('E2')]);
      expect(filas.filter((f) => String(f.apellidos).includes(sufijo)).every((f) => /^99\d{8}$/.test(String(f.identificacion)))).toBe(true);
      const conRetiradas = await todas('estudiantes', { incluirRetiradas: true }, coord);
      expect(propios(conRetiradas, 'apellidos')).toContain(nombre('E3'));
      expect(conRetiradas.find((f) => f.apellidos === nombre('E3'))).toMatchObject({ estadoMatricula: 'Retirada' });
      expect(propios(conRetiradas, 'apellidos')).not.toContain(nombre('E4'));
      await expect(consultar('estudiantes', { cursoId: ids.cursoB }, coord)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('el tutor ve a los estudiantes de sus cursos, sin identificación y con sus asignaturas; el de una asignatura, solo esa', async () => {
      const t1 = await todas('estudiantes', {}, tutor.t1);
      expect(propios(t1, 'apellidos').sort()).toEqual([nombre('E1'), nombre('E2')]);
      expect(t1.every((f) => !('identificacion' in f))).toBe(true);
      expect(JSON.stringify(t1)).not.toMatch(new RegExp(CEDULAS.join('|')));
      expect(String(t1[0]!.asignaturas)).toContain(`Redacción ${sufijo}`);
      const t2 = await todas('estudiantes', {}, tutor.t2);
      expect(t2.find((f) => f.apellidos === nombre('E1'))!.asignaturas).toBe(`Metodología ${sufijo}`);
      expect(propios(await todas('estudiantes', {}, tutor.t3), 'apellidos')).toEqual([nombre('E4')]);
      expect((await consultar('estudiantes', {}, tutor.t4)).total).toBe(0);
      await expect(consultar('estudiantes', { cursoId: ids.cursoB }, tutor.t1)).rejects.toBeInstanceOf(NotFoundException);
      await expect(consultar('estudiantes', { convocatoriaId: ids.convB }, tutor.t1)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('la paginación respeta el total', async () => {
      const p1 = await consultar('estudiantes', { cursoId: ids.cursoA, pagina: 1, tamano: 1 }, tutor.t1);
      const p2 = await consultar('estudiantes', { cursoId: ids.cursoA, pagina: 2, tamano: 1 }, tutor.t1);
      const p3 = await consultar('estudiantes', { cursoId: ids.cursoA, pagina: 3, tamano: 1 }, tutor.t1);
      expect([p1.total, p2.total, p3.total]).toEqual([2, 2, 2]);
      expect([p1.filas.length, p2.filas.length, p3.filas.length]).toEqual([1, 1, 0]);
      expect(p1.filas[0]!.apellidos).not.toBe(p2.filas[0]!.apellidos);
    });
  });

  describe('actividades', () => {
    it('cuenta entregas recibidas, por revisar y sin entrega; sin ponderación se dice así', async () => {
      const filas = await todas('actividades', { cursoId: ids.cursoA });
      const ensayo = filas.find((f) => f.actividad === `Ensayo ${sufijo}`)!;
      expect(ensayo).toMatchObject({ estado: 'Publicada', modalidad: 'Individual', entregasRecibidas: 1, porRevisar: 1, calificadas: 0, sinEntrega: 1, ponderacion: 'Sin ponderación', curso: `Curso A ${sufijo}`, asignatura: `Redacción ${sufijo}` });
      expect(ensayo.cierre).toMatchObject({ texto: '20/11/2026 10:00' });
      expect(filas.find((f) => f.actividad === `Borrador de protocolo ${sufijo}`)).toMatchObject({ estado: 'Borrador', porRevisar: 0 });
      expect(propios(await todas('actividades', { cursoId: ids.cursoA, estado: 'publicada' }), 'actividad')).toEqual([`Ensayo ${sufijo}`]);
    });

    it('alcance: coordinación solo A; tutor T1 todo A; T2 solo su asignatura; T3 solo B; asignatura ajena es 404', async () => {
      const nombres = async (quien: Quien) => propios(await todas('actividades', {}, quien), 'actividad').sort();
      expect(await nombres(coord)).toEqual([`Borrador de protocolo ${sufijo}`, `Ensayo ${sufijo}`]);
      expect(await nombres(tutor.t1)).toEqual([`Borrador de protocolo ${sufijo}`, `Ensayo ${sufijo}`]);
      expect(await nombres(tutor.t2)).toEqual([`Borrador de protocolo ${sufijo}`]);
      expect(await nombres(tutor.t3)).toEqual([`Taller ${sufijo}`]);
      expect(await nombres(tutor.t4)).toEqual([]);
      expect(await nombres(admin)).toHaveLength(3);
      await expect(consultar('actividades', { asignaturaId: ids.redaccion }, tutor.t2)).rejects.toBeInstanceOf(NotFoundException);
      await expect(consultar('actividades', { asignaturaId: ids.estadistica }, coord)).rejects.toBeInstanceOf(NotFoundException);
      await expect(consultar('actividades', { asignaturaId: ids.estadistica }, tutor.t1)).rejects.toBeInstanceOf(NotFoundException);
      await expect(consultar('actividades', { cursoId: ids.cursoA, asignaturaId: ids.estadistica })).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('evaluaciones', () => {
    it('trae las estadísticas de D-239 y las marca provisionales mientras no se publiquen las calificaciones', async () => {
      const filas = await todas('evaluaciones', { cursoId: ids.cursoA });
      expect(filas.find((f) => f.evaluacion === `Examen ${sufijo}`)).toMatchObject({
        estado: 'Publicada',
        promedio: 85,
        masAlta: 85,
        masBaja: 85,
        aprobados: 1,
        noAprobados: 0,
        noRendidas: 0,
        provisional: 'Provisional',
        intentosFinalizados: 1,
        porRevisar: 0,
      });
    });

    it('el resumen por lotes coincide con las estadísticas de una evaluación (deEvaluacion)', async () => {
      const ahora = new Date();
      const lote = (await estadisticas.resumenesDeEvaluaciones([ids.evRedaccion!], ahora)).get(ids.evRedaccion!)!;
      const { resumen } = await estadisticas.deEvaluacion({ tipo: 'gestion', programas: undefined }, ids.evRedaccion!, ahora);
      expect(lote).toEqual({
        promedio: resumen.promedio,
        notaMaxima: resumen.notaMaxima,
        notaMinima: resumen.notaMinima,
        aprobados: resumen.aprobados,
        noAprobados: resumen.noAprobados,
        noRendidas: resumen.noRendidas,
        provisional: resumen.provisional,
      });
      expect(lote.promedio).toBe(85);
    });

    it('alcance: la coordinación (D-204) solo ve A; T1 la de A, T2 ninguna de Redacción, T3 la de B', async () => {
      const nombres = async (quien: Quien) => propios(await todas('evaluaciones', {}, quien), 'evaluacion').sort();
      expect(await nombres(coord)).toEqual([`Examen ${sufijo}`]);
      expect(await nombres(tutor.t1)).toEqual([`Examen ${sufijo}`]);
      expect(await nombres(tutor.t2)).toEqual([]);
      expect(await nombres(tutor.t3)).toEqual([`Prueba ${sufijo}`]);
      expect(await nombres(admin)).toHaveLength(2);
      await expect(consultar('evaluaciones', { asignaturaId: ids.redaccion }, tutor.t2)).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('calificaciones', () => {
    it('informa el cierre vigente (Cerrada o Publicada vN) o la nota provisional, con el resultado del curso (D-387, D-419)', async () => {
      const r = await consultar('calificaciones', { cursoId: ids.cursoA, tamano: 100 });
      expect(r.pendientes).toEqual([]);
      const de = (asignatura: string) => r.filas.filter((f) => f.asignatura === `${asignatura} ${sufijo}`);
      expect(de('Redacción')).toEqual([
        expect.objectContaining({ apellidos: nombre('E1'), nota: 85, aprobado: 'Sí', situacion: 'Cerrada v1' }),
        expect.objectContaining({ apellidos: nombre('E2'), nota: 60, aprobado: 'No', situacion: 'Cerrada v1' }),
      ]);
      expect(de('Seminario')).toEqual([
        expect.objectContaining({ apellidos: nombre('E1'), nota: 90.5, aprobado: 'Sí', situacion: 'Publicada v1' }),
        expect.objectContaining({ apellidos: nombre('E2'), nota: null, aprobado: null, situacion: 'Publicada v1' }),
      ]);
      expect(de('Metodología').map((f) => [f.nota, f.aprobado, f.situacion])).toEqual([[null, null, 'Provisional (plan incompleto)'], [null, null, 'Provisional (plan incompleto)']]);
      // Nada de la matrícula retirada ni de B.
      expect(r.filas.some((f) => f.apellidos === nombre('E3') || f.apellidos === nombre('E4'))).toBe(false);
      // Redacción está cerrada, no publicada, y el curso tiene más asignaturas: sin todos los cierres publicados no hay promedio.
      expect(r.filas.every((f) => /^Pendiente \(\d+ de \d+\)$/.test(String(f.resultadoCurso)))).toBe(true);
      expect(r.total).toBe(6);
    });

    it('D-419: el tutor ve «No disponible» como resultado del curso', async () => {
      const filas = await todas('calificaciones', { cursoId: ids.cursoA }, tutor.t1);
      expect(filas.length).toBeGreaterThan(0);
      expect(filas.every((f) => f.resultadoCurso === 'No disponible')).toBe(true);
    });

    it('la paginación recorre las asignaturas con un total coherente y los filtros por situación y asignatura', async () => {
      const completas = await todas('calificaciones', { cursoId: ids.cursoA });
      const paginas: FilaReporte[] = [];
      for (let pagina = 1; pagina <= 7; pagina += 1) {
        const r = await consultar('calificaciones', { cursoId: ids.cursoA, pagina, tamano: 4 });
        expect(r.total).toBe(6);
        paginas.push(...r.filas);
        if (pagina > 2) expect(r.filas).toEqual([]);
      }
      expect(paginas).toEqual(completas);
      expect(propios(await todas('calificaciones', { cursoId: ids.cursoA, estado: 'cerrada' }), 'asignatura')).toEqual([`Redacción ${sufijo}`, `Redacción ${sufijo}`]);
      expect(propios(await todas('calificaciones', { cursoId: ids.cursoA, estado: 'publicada' }), 'asignatura')).toHaveLength(2);
      expect(propios(await todas('calificaciones', { cursoId: ids.cursoA, estado: 'provisional' }), 'asignatura')).toHaveLength(2);
      expect((await todas('calificaciones', { asignaturaId: ids.estadistica })).map((f) => f.situacion)).toEqual(['Provisional (plan incompleto)']);
    });

    it('D-354: la coordinación no tiene el reporte; D-356: el tutor ve solo sus asignaturas (provisional y cerrada)', async () => {
      await expect(consultar('calificaciones', {}, coord)).rejects.toBeInstanceOf(ForbiddenException);
      const t1 = await todas('calificaciones', {}, tutor.t1);
      expect(propios(t1, 'asignatura').sort()).toEqual([`Metodología ${sufijo}`, `Metodología ${sufijo}`, `Redacción ${sufijo}`, `Redacción ${sufijo}`, `Seminario ${sufijo}`, `Seminario ${sufijo}`]);
      expect(propios(await todas('calificaciones', {}, tutor.t2), 'asignatura')).toEqual([`Metodología ${sufijo}`, `Metodología ${sufijo}`]);
      expect(propios(await todas('calificaciones', {}, tutor.t3), 'asignatura')).toEqual([`Estadística ${sufijo}`]);
      expect((await consultar('calificaciones', {}, tutor.t4)).total).toBe(0);
      await expect(consultar('calificaciones', { asignaturaId: ids.redaccion }, tutor.t2)).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('seguimiento', () => {
    it('cuenta contactos, seguimientos y compromisos sin las observaciones ni los textos', async () => {
      const filas = await todas('seguimiento', { cursoId: ids.cursoA }, coord);
      const e1 = filas.find((f) => f.apellidos === nombre('E1'))!;
      expect(e1).toMatchObject({ curso: `Curso A ${sufijo}`, contactos: 1, seguimientos: 1, compromisosPendientes: 2, compromisosVencidos: 1, compromisosCumplidos: 1, compromisosNoCumplidos: 0 });
      expect(e1.ultimoContacto).toMatchObject({ texto: '02/12/2026 10:00' });
      expect(typeof e1.actividadesVencidasSinEntrega).toBe('number');
      expect(typeof e1.notasBajoMinimo).toBe('number');
      expect(typeof e1.notasBajoMinimoProvisionales).toBe('number');
      expect(e1.notasBajoMinimoProvisionales as number).toBeLessThanOrEqual(e1.notasBajoMinimo as number);
      expect(filas.find((f) => f.apellidos === nombre('E2'))).toMatchObject({ contactos: 0, ultimoContacto: null, compromisosPendientes: 0 });
      expect(propios(filas, 'apellidos').sort()).toEqual([nombre('E1'), nombre('E2')]);
      const texto = JSON.stringify(filas);
      expect(texto).not.toContain(TEXTO_INTERNO);
      expect(texto).not.toContain(OBSERVACION);
    });

    it('alcance: coordinación solo A (y B es 404); tutores solo sus cursos; retiradas solo si se piden', async () => {
      expect(propios(await todas('seguimiento', {}, coord), 'apellidos').sort()).toEqual([nombre('E1'), nombre('E2')]);
      await expect(consultar('seguimiento', { programaId: ids.b }, coord)).rejects.toBeInstanceOf(NotFoundException);
      expect(propios(await todas('seguimiento', {}, tutor.t1), 'apellidos').sort()).toEqual([nombre('E1'), nombre('E2')]);
      expect(propios(await todas('seguimiento', {}, tutor.t3), 'apellidos')).toEqual([nombre('E4')]);
      expect((await consultar('seguimiento', {}, tutor.t4)).total).toBe(0);
      await expect(consultar('seguimiento', { cursoId: ids.cursoB }, tutor.t1)).rejects.toBeInstanceOf(NotFoundException);
      expect(propios(await todas('seguimiento', { incluirRetiradas: true }, coord), 'apellidos')).toContain(nombre('E3'));
      expect(propios(await todas('seguimiento', { programaId: ids.a, cursoId: ids.cursoA }, admin), 'apellidos')).toHaveLength(2);
    });

    it('pagina con total', async () => {
      const p1 = await consultar('seguimiento', { cursoId: ids.cursoA, pagina: 1, tamano: 1 }, coord);
      const p2 = await consultar('seguimiento', { cursoId: ids.cursoA, pagina: 2, tamano: 1 }, coord);
      expect([p1.total, p2.total, p1.filas.length, p2.filas.length]).toEqual([2, 2, 1, 1]);
    });
  });

  describe('tutores y asignaciones', () => {
    it('la gestión ve las de sus cursos con estado y fechas; el tutor, solo las suyas (D-356)', async () => {
      const deA = await todas('tutores', { cursoId: ids.cursoA });
      expect(deA).toHaveLength(4);
      expect(deA.map((f) => f.estado).sort()).toEqual(['Activa', 'Activa', 'Finalizada', 'Suspendida']);
      expect(deA.some((f) => f.asignatura === 'Curso completo')).toBe(true);
      const finalizada = deA.find((f) => f.estado === 'Finalizada')!;
      expect(finalizada.hasta).toMatchObject({ texto: '02/12/2026' });
      expect(deA.every((f) => String(f.correo).endsWith('.example'))).toBe(true);
      expect((await todas('tutores', {}, coord)).every((f) => String(f.curso) !== `Curso B ${sufijo}`)).toBe(true);
      expect(propios(await todas('tutores', {}, admin), 'curso')).toHaveLength(5);
      expect(await todas('tutores', { estado: 'suspendida', programaId: ids.a }, coord)).toHaveLength(1);

      const t2 = await todas('tutores', {}, tutor.t2);
      expect(t2.map((f) => f.tutor)).toEqual([`NombreT2 ${nombre('T2')}`, `NombreT2 ${nombre('T2')}`]);
      expect(propios(await todas('tutores', {}, tutor.t3), 'curso')).toEqual([`Curso B ${sufijo}`]);
      // El tutor con solo una asignación suspendida no tiene acceso.
      expect((await consultar('tutores', {}, tutor.t4)).total).toBe(0);
      await expect(consultar('tutores', { cursoId: ids.cursoB }, tutor.t1)).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('riesgos, solo lectura y datos mínimos', () => {
    it('riesgos (D-421, D-415): nivel, asignaturas en riesgo y explicación sin puntos, con el alcance de cada ámbito', async () => {
      // E1 quedó en Alto por Redacción (0 de 60 puntos evaluados) y Bajo en Metodología; E2 y los demás, sin evaluación («Sin calcular»).
      const d = (n: number) => new Prisma.Decimal(n);
      const asig = (asignaturaId: string, evaluados: number, obtenidos: number) => ({ asignaturaId, planCompleto: true, totalPuntos: d(100), evaluados: d(evaluados), obtenidos: d(obtenidos), noEvaluados: d(100 - evaluados), cierrePublicado: null, notaMinima: 70 });
      const r = CRITERIOS_V1.evaluar({ asignaturas: [asig(ids.redaccion!, 60, 0), asig(ids.metodologia!, 50, 50)] });
      const fila = await prisma.evaluacionRiesgo.create({ data: { matriculaId: m.E1!, nivel: r.nivel, indicadores: JSON.parse(JSON.stringify(r.indicadores)), explicacion: r.explicacion, versionCriterios: CRITERIOS_V1.version }, select: { id: true } });
      await prisma.$executeRaw`UPDATE matriculas SET riesgo_actual_id = ${fila.id} WHERE id = ${m.E1!}`;

      const rA = await consultar('riesgos', { cursoId: ids.cursoA }, admin);
      expect(rA.total).toBe(2); // E1 y E2; la retirada E3 solo si se pide
      const e1 = rA.filas.find((f) => String(f.apellidos).includes(nombre('E1')))!;
      expect(e1).toMatchObject({ curso: `Curso A ${sufijo}`, nivel: 'Alto', asignaturasEnRiesgo: `Redacción ${sufijo} (Alto)` });
      expect(String(e1.explicacion)).toMatch(/^Riesgo alto/);
      expect((e1.vigenteDesde as { texto: string }).texto).toMatch(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/);
      expect(rA.filas.find((f) => String(f.apellidos).includes(nombre('E2')))).toMatchObject({ nivel: 'Sin calcular', asignaturasEnRiesgo: null, vigenteDesde: null });
      // Nunca puntos ni notas.
      expect(JSON.stringify(rA.filas)).not.toMatch(/obtenidos|maximoAlcanzable|noEvaluados|puntos/);
      // La coordinación ve lo mismo; el filtro por nivel.
      expect((await consultar('riesgos', { cursoId: ids.cursoA }, coord)).filas).toHaveLength(2);
      expect((await consultar('riesgos', { cursoId: ids.cursoA, estado: 'alto' }, admin)).total).toBe(1);
      expect((await consultar('riesgos', { cursoId: ids.cursoA, estado: 'sin-calcular' }, admin)).total).toBe(1);
      expect((await consultar('riesgos', { cursoId: ids.cursoA, estado: 'medio' }, admin)).total).toBe(0);
      // T1 (curso completo) ve el nivel del curso; T2 solo alcanza Metodología (Bajo): su nivel se deriva de esa asignatura y su filtro, también.
      const t1 = await consultar('riesgos', { cursoId: ids.cursoA }, tutor.t1);
      expect(t1.filas.find((f) => String(f.apellidos).includes(nombre('E1')))).toMatchObject({ nivel: 'Alto' });
      const t2 = await consultar('riesgos', { cursoId: ids.cursoA }, tutor.t2);
      const t2e1 = t2.filas.find((f) => String(f.apellidos).includes(nombre('E1')))!;
      expect(t2e1).toMatchObject({ nivel: 'Bajo', asignaturasEnRiesgo: null });
      expect(JSON.stringify(t2.filas)).not.toContain('Redacción');
      expect((await consultar('riesgos', { cursoId: ids.cursoA, estado: 'alto' }, tutor.t2)).total).toBe(0);
      expect((await consultar('riesgos', { cursoId: ids.cursoA, estado: 'alto' }, tutor.t1)).total).toBe(1);
      expect((await consultar('riesgos', { cursoId: ids.cursoA, estado: 'bajo' }, tutor.t2)).filas).toHaveLength(1);
      expect((await consultar('riesgos', {}, tutor.t4)).total).toBe(0);
      // Con retiradas se agrega E3 como «Sin calcular» (las retiradas no se calculan, D-415).
      const conRetiradas = await consultar('riesgos', { cursoId: ids.cursoA, incluirRetiradas: true }, admin);
      expect(conRetiradas.total).toBe(3);
      expect(conRetiradas.filas.find((f) => String(f.apellidos).includes(nombre('E3')))).toMatchObject({ nivel: 'Sin calcular' });
    });

    it('consultar no escribe: no cambian ni la auditoría, ni los cierres, ni el seguimiento, ni los avisos', async () => {
      const cuentas = async () => ({
        auditoria: await prisma.auditoria.count(),
        cierres: await prisma.cierreCalificacion.count(),
        resultados: await prisma.resultadoCierre.count(),
        registros: await prisma.registroSeguimiento.count(),
        compromisos: await prisma.compromiso.count(),
        historialCompromisos: await prisma.historialCompromiso.count(),
        calificaciones: await prisma.calificacionEvaluacion.count(),
        eventos: await prisma.eventoNotificacion.count(),
        asignaciones: await prisma.asignacionTutor.count(),
        matriculas: await prisma.matricula.count(),
      });
      const antes = await cuentas();
      for (const tipo of ['cursos', 'estudiantes', 'actividades', 'evaluaciones', 'calificaciones', 'seguimiento', 'riesgos', 'tutores'] as const) {
        await consultar(tipo, {}, admin);
        await consultar(tipo, {}, tutor.t1);
      }
      expect(await cuentas()).toEqual(antes);
    });

    it('datos mínimos (D-351): ningún reporte nuevo trae teléfono, observaciones, textos libres ni identificación del tutor', async () => {
      const salida: string[] = [];
      for (const tipo of TIPOS_REPORTE.filter((t) => ['cursos', 'estudiantes', 'actividades', 'evaluaciones', 'seguimiento', 'tutores'].includes(t))) {
        salida.push(JSON.stringify(await consultar(tipo, { tamano: 100 }, coord)));
      }
      for (const tipo of ['cursos', 'estudiantes', 'actividades', 'evaluaciones', 'calificaciones', 'seguimiento', 'tutores'] as const) {
        salida.push(JSON.stringify(await consultar(tipo, { tamano: 100 }, tutor.t1)));
      }
      const todo = salida.join('\n');
      for (const prohibido of [TELEFONO, TEXTO_INTERNO, OBSERVACION, MOTIVO_LIBRE]) expect([prohibido, todo.includes(prohibido)]).toEqual([prohibido, false]);
      // La identificación solo en el reporte de estudiantes de la gestión.
      const delTutor = salida.slice(6).join('\n');
      for (const cedula of CEDULAS) expect(delTutor.includes(cedula)).toBe(false);
    });
  });
});

import type { Prisma } from '../../generated/prisma/client.js';
import { vistaRiesgo, type AudienciaRiesgo } from '../../seguimiento/riesgo-vista.js';
import { dondeRiesgo, opcionesDeTutor } from '../../seguimiento/seguimiento.service.js';
import { estaVencido } from '../../seguimiento/reglas.js';
import { ETIQUETA_ASIGNACION } from '../etiquetas.js';
import type { Consulta } from '../tipos.js';
import { dondeCursos, dondeMatriculasDeCursos, nombreCompleto, vistaFechaDeInstante, vistaFechaHora } from './comun.js';

// =============================================================================== 13. Seguimiento académico

/**
 * Conteos factuales por estudiante (D-285: sin umbrales ni riesgo). Sin observaciones internas ni descripciones (D-351): solo cantidades y la
 * fecha del último contacto. Los indicadores salen de `IndicadoresService` (el tutor, solo de las asignaturas que alcanza, D-282); la
 * coordinación ve lo mismo que en la lista de seguimiento de gestión.
 */
export const seguimiento: Consulta = async (ctx) => {
  const { prisma } = ctx;
  const where = dondeMatriculasDeCursos(ctx);
  const [total, matriculas] = await Promise.all([
    prisma.matricula.count({ where }),
    prisma.matricula.findMany({
      where,
      select: { id: true, estudiante: { select: { nombres: true, apellidos: true } }, convocatoria: { select: { curso: { select: { id: true, nombre: true } } } } },
      orderBy: [{ estudiante: { apellidos: 'asc' } }, { estudiante: { nombres: 'asc' } }, { id: 'asc' }],
      skip: ctx.skip,
      take: ctx.take,
    }),
  ]);
  if (!matriculas.length) return { total, filas: [] };
  const ids = matriculas.map((m) => m.id);
  const [registros, compromisos] = await Promise.all([
    prisma.registroSeguimiento.groupBy({ by: ['matriculaId', 'tipo'], where: { matriculaId: { in: ids }, anuladoEn: null, tipo: { in: ['contacto_tutoria', 'seguimiento'] } }, _count: { _all: true }, _max: { fechaContacto: true } }),
    prisma.compromiso.findMany({ where: { matriculaId: { in: ids }, estado: { in: ['pendiente', 'cumplido', 'no_cumplido'] } }, select: { matriculaId: true, estado: true, fechaLimite: true } }),
  ]);
  const opciones = ctx.cursosTutor ? opcionesDeTutor(ctx.cursosTutor) : {};
  const indicadores = await ctx.servicios.indicadores.deMatriculas(
    matriculas.flatMap((m) => (m.convocatoria.curso ? [{ matriculaId: m.id, cursoId: m.convocatoria.curso.id }] : [])),
    opciones,
    ctx.ahora,
  );
  return {
    total,
    filas: matriculas.map((m) => {
      const registro = (tipo: 'contacto_tutoria' | 'seguimiento') => registros.find((r) => r.matriculaId === m.id && r.tipo === tipo);
      const propios = compromisos.filter((c) => c.matriculaId === m.id);
      const pendientes = propios.filter((c) => c.estado === 'pendiente');
      const i = indicadores.get(m.id);
      return {
        apellidos: m.estudiante.apellidos,
        nombres: m.estudiante.nombres,
        curso: m.convocatoria.curso?.nombre ?? null,
        contactos: registro('contacto_tutoria')?._count._all ?? 0,
        seguimientos: registro('seguimiento')?._count._all ?? 0,
        compromisosPendientes: pendientes.length,
        compromisosVencidos: pendientes.filter((c) => estaVencido('pendiente', c.fechaLimite, ctx.ahora)).length,
        compromisosCumplidos: propios.filter((c) => c.estado === 'cumplido').length,
        compromisosNoCumplidos: propios.filter((c) => c.estado === 'no_cumplido').length,
        ultimoContacto: vistaFechaHora(registro('contacto_tutoria')?._max.fechaContacto),
        actividadesVencidasSinEntrega: i?.actividadesVencidas.cantidad ?? null,
        notasBajoMinimo: i?.calificacionesBajoMinimo.cantidad ?? null,
        notasBajoMinimoProvisionales: i?.calificacionesBajoMinimo.provisionales ?? null,
      };
    }),
  };
};

// =============================================================================== 14. Riesgos

/** Etiqueta del nivel en el reporte. */
const ETIQUETA_NIVEL: Record<string, string> = { alto: 'Alto', medio: 'Medio', bajo: 'Bajo', 'sin-calcular': 'Sin calcular' };

/**
 * Riesgo académico por estudiante (D-421, D-415): nivel, asignaturas en riesgo, explicación y desde cuándo vige. Sin notas ni puntos: así lo ve cada
 * ámbito igual que en la lista de seguimiento. El tutor ve el nivel calculado SOLO con las asignaturas que alcanza (por eso su filtro por nivel se
 * aplica después de derivarlo); la coordinación y la administración, el nivel del curso. Las matrículas retiradas no se calculan.
 */
export const riesgos: Consulta = async (ctx) => {
  const { prisma, filtros } = ctx;
  const tutor = ctx.quien.tipo === 'tutor';
  const nivelFiltrado = filtros.estado;
  const base = dondeMatriculasDeCursos(ctx);
  const where: Prisma.MatriculaWhereInput = nivelFiltrado && !tutor ? { AND: [base, dondeRiesgo(nivelFiltrado as 'alto' | 'medio' | 'bajo' | 'sin-calcular')] } : base;
  const consulta = {
    where,
    select: {
      id: true,
      estado: true,
      estudiante: { select: { nombres: true, apellidos: true } },
      riesgoActual: { select: { nivel: true, indicadores: true, versionCriterios: true, calculadoEn: true } },
      convocatoria: { select: { curso: { select: { id: true, nombre: true } } } },
    },
    orderBy: [{ estudiante: { apellidos: 'asc' } }, { estudiante: { nombres: 'asc' } }, { id: 'asc' }],
  } satisfies Prisma.MatriculaFindManyArgs;
  // El filtro del tutor es sobre su nivel derivado: se leen todas las suyas y se pagina en memoria.
  const enMemoria = tutor && !!nivelFiltrado;
  const [total, matriculas] = await Promise.all([enMemoria ? Promise.resolve(0) : prisma.matricula.count({ where }), prisma.matricula.findMany({ ...consulta, ...(!enMemoria && { skip: ctx.skip, take: ctx.take }) })]);
  if (!matriculas.length) return { total: enMemoria ? 0 : total, filas: [] };

  const cursoIds = [...new Set(matriculas.flatMap((m) => (m.convocatoria.curso ? [m.convocatoria.curso.id] : [])))];
  const nombres = new Map((await prisma.asignatura.findMany({ where: { cursoId: { in: cursoIds } }, select: { id: true, nombre: true } })).map((a) => [a.id, a.nombre]));
  const opciones = ctx.cursosTutor ? opcionesDeTutor(ctx.cursosTutor) : {};
  const audiencia: AudienciaRiesgo = tutor ? 'tutor' : ctx.quien.tipo === 'coordinador' ? 'coordinador' : 'administrador';
  const filas = matriculas.map((m) => {
    const riesgo = vistaRiesgo(m.riesgoActual, { audiencia, nombres, permitidas: m.convocatoria.curso ? (opciones.asignaturasPermitidas?.(m.convocatoria.curso.id) ?? null) : null, retirada: m.estado === 'retirada' });
    const enRiesgo = riesgo.asignaturas.filter((a) => a.nivel === 'alto' || a.nivel === 'medio').map((a) => `${a.nombre} (${ETIQUETA_NIVEL[a.nivel]})`);
    return {
      nivel: riesgo.nivel ?? 'sin-calcular',
      fila: {
        apellidos: m.estudiante.apellidos,
        nombres: m.estudiante.nombres,
        curso: m.convocatoria.curso?.nombre ?? null,
        nivel: `${ETIQUETA_NIVEL[riesgo.nivel ?? 'sin-calcular']}${riesgo.pocosDatos ? ' (pocos datos)' : ''}`,
        asignaturasEnRiesgo: enRiesgo.length ? enRiesgo.join('; ') : null,
        explicacion: riesgo.explicacion,
        vigenteDesde: riesgo.vigenteDesde,
      },
    };
  });
  if (!enMemoria) return { total, filas: filas.map((f) => f.fila) };
  const filtradas = filas.filter((f) => f.nivel === nivelFiltrado);
  return { total: filtradas.length, filas: filtradas.slice(ctx.skip, ctx.skip + ctx.take).map((f) => f.fila) };
};

// =============================================================================== 15. Tutores y asignaciones

/** La administración y la coordinación ven las asignaciones de sus cursos; el tutor, solo las suyas, en los cursos donde tiene asignación activa (D-356). */
export const tutores: Consulta = async (ctx) => {
  const { prisma, filtros } = ctx;
  const where: Prisma.AsignacionTutorWhereInput = {
    AND: [
      { curso: dondeCursos(ctx) },
      ctx.quien.tipo === 'tutor' ? { tutorId: ctx.quien.usuarioId } : {},
      filtros.estado ? { estado: filtros.estado as 'activa' | 'suspendida' | 'finalizada' } : {},
    ],
  };
  const [total, filas] = await Promise.all([
    prisma.asignacionTutor.count({ where }),
    prisma.asignacionTutor.findMany({
      where,
      select: {
        estado: true,
        fechaInicio: true,
        fechaFin: true,
        tutor: { select: { nombres: true, apellidos: true, correo: true } },
        curso: { select: { nombre: true } },
        asignatura: { select: { nombre: true } },
      },
      orderBy: [{ tutor: { apellidos: 'asc' } }, { tutor: { nombres: 'asc' } }, { curso: { nombre: 'asc' } }, { asignatura: { nombre: 'asc' } }, { id: 'asc' }],
      skip: ctx.skip,
      take: ctx.take,
    }),
  ]);
  return {
    total,
    filas: filas.map((a) => ({
      tutor: nombreCompleto(a.tutor),
      correo: a.tutor.correo,
      curso: a.curso.nombre,
      asignatura: a.asignatura?.nombre ?? 'Curso completo',
      estado: ETIQUETA_ASIGNACION[a.estado],
      desde: vistaFechaDeInstante(a.fechaInicio),
      hasta: vistaFechaDeInstante(a.fechaFin),
    })),
  };
};

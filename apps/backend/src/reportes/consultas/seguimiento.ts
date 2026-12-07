import type { Prisma } from '../../generated/prisma/client.js';
import { opcionesDeTutor } from '../../seguimiento/seguimiento.service.js';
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

/** §23: los criterios de riesgo siguen pendientes; el reporte es un aviso, sin filas (el aviso lo da la definición). */
export const riesgos: Consulta = async () => ({ total: 0, filas: [] });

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

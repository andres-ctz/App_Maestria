import type { Prisma } from '../../generated/prisma/client.js';
import { CONVOCATORIAS_POR_ESTADO_CURSO, ETIQUETA_ESTADO_CURSO, estadoDeCurso, matriculasVisibles, type EstadoCurso } from '../../cursos/estado.js';
import { ETIQUETA_MATRICULA, ETIQUETA_MODALIDAD_ACTIVIDAD, ETIQUETA_PUBLICACION } from '../etiquetas.js';
import { promedioFinalCurso } from '../../calificaciones/reglas.js';
import type { Consulta, FilaReporte } from '../tipos.js';
import { dondeAsignaturas, dondeCursos, dondeMatriculasDeCursos, tutorAlcanza, vistaFechaHora } from './comun.js';

const dosDecimales = (n: string | number | null | undefined): number | null => (n === null || n === undefined ? null : Number(Number(n).toFixed(2)));
const textoOrdenado = (a: string, b: string) => a.localeCompare(b, 'es');

// =============================================================================== 8. Cursos

export const cursos: Consulta = async (ctx) => {
  const { prisma, filtros } = ctx;
  const where: Prisma.CursoWhereInput = {
    AND: [
      dondeCursos(ctx),
      filtros.periodoId ? { convocatoria: { periodoId: filtros.periodoId } } : {},
      filtros.estado ? { convocatoria: { estado: { in: CONVOCATORIAS_POR_ESTADO_CURSO[filtros.estado as EstadoCurso] } } } : {},
    ],
  };
  const [total, filas] = await Promise.all([
    prisma.curso.count({ where }),
    prisma.curso.findMany({
      where,
      select: {
        id: true,
        nombre: true,
        convocatoriaId: true,
        convocatoria: { select: { estado: true, programa: { select: { nombre: true } }, periodo: { select: { nombre: true } } } },
        _count: { select: { modulos: true, asignaturas: true } },
      },
      orderBy: [{ creadoEn: 'desc' }, { id: 'asc' }],
      skip: ctx.skip,
      take: ctx.take,
    }),
  ]);
  if (!filas.length) return { total, filas: [] };
  const [matriculas, asignaciones] = await Promise.all([
    prisma.matricula.groupBy({ by: ['convocatoriaId', 'estado'], where: { convocatoriaId: { in: filas.map((c) => c.convocatoriaId) } }, _count: { _all: true } }),
    prisma.asignacionTutor.findMany({ where: { cursoId: { in: filas.map((c) => c.id) }, estado: 'activa' }, select: { cursoId: true, tutorId: true } }),
  ]);
  const matriculasDe = (convocatoriaId: string, estado: 'vigente' | 'finalizada' | 'retirada') => matriculas.find((m) => m.convocatoriaId === convocatoriaId && m.estado === estado)?._count._all ?? 0;
  return {
    total,
    filas: filas.map((c) => {
      const alcanzada = ctx.cursosTutor?.get(c.id);
      return {
        programa: c.convocatoria.programa.nombre,
        periodo: c.convocatoria.periodo.nombre,
        curso: c.nombre,
        estado: ETIQUETA_ESTADO_CURSO[estadoDeCurso(c.convocatoria.estado)],
        modulos: c._count.modulos,
        // El tutor cuenta solo las asignaturas que alcanza.
        asignaturas: alcanzada && !alcanzada.completo ? alcanzada.asignaturaIds.length : c._count.asignaturas,
        matriculasVigentes: matriculasDe(c.convocatoriaId, 'vigente'),
        matriculasFinalizadas: matriculasDe(c.convocatoriaId, 'finalizada'),
        matriculasRetiradas: matriculasDe(c.convocatoriaId, 'retirada'),
        tutores: new Set(asignaciones.filter((a) => a.cursoId === c.id).map((a) => a.tutorId)).size,
      };
    }),
  };
};

// =============================================================================== 9. Estudiantes

export const estudiantes: Consulta = async (ctx) => {
  const { prisma } = ctx;
  const where = dondeMatriculasDeCursos(ctx);
  const gestion = ctx.quien.tipo !== 'tutor';
  const [total, filas] = await Promise.all([
    prisma.matricula.count({ where }),
    prisma.matricula.findMany({
      where,
      select: {
        estado: true,
        // El tutor nunca recibe la identificación (D-351): ni siquiera se lee.
        estudiante: { select: { nombres: true, apellidos: true, correo: true, numeroIdentificacion: gestion } },
        convocatoria: {
          select: {
            programa: { select: { codigo: true } },
            curso: { select: { id: true, nombre: true, asignaturas: { select: { id: true, nombre: true }, orderBy: [{ orden: 'asc' }, { nombre: 'asc' }, { id: 'asc' }] } } },
          },
        },
      },
      orderBy: [{ estudiante: { apellidos: 'asc' } }, { estudiante: { nombres: 'asc' } }, { id: 'asc' }],
      skip: ctx.skip,
      take: ctx.take,
    }),
  ]);
  return {
    total,
    filas: filas.map((m) => {
      const curso = m.convocatoria.curso;
      const visibles = curso?.asignaturas.filter((a) => !ctx.cursosTutor || tutorAlcanza(ctx, curso.id, a.id)) ?? [];
      return {
        apellidos: m.estudiante.apellidos,
        nombres: m.estudiante.nombres,
        ...(gestion && { identificacion: (m.estudiante as { numeroIdentificacion?: string }).numeroIdentificacion ?? null }),
        correo: m.estudiante.correo,
        programa: m.convocatoria.programa.codigo,
        curso: curso?.nombre ?? null,
        estadoMatricula: ETIQUETA_MATRICULA[m.estado],
        asignaturas: visibles.map((a) => a.nombre).join('; ') || null,
      };
    }),
  };
};

// =============================================================================== 10. Actividades

export const actividades: Consulta = async (ctx) => {
  const { prisma, filtros } = ctx;
  const where: Prisma.ActividadWhereInput = { AND: [{ asignatura: dondeAsignaturas(ctx) }, filtros.estado ? { estado: filtros.estado as 'borrador' | 'publicada' } : {}] };
  const [total, filas] = await Promise.all([
    prisma.actividad.count({ where }),
    prisma.actividad.findMany({
      where,
      select: {
        id: true,
        titulo: true,
        estado: true,
        modalidad: true,
        fechaPublicacion: true,
        vencimientoVigente: true,
        asignatura: { select: { nombre: true, curso: { select: { nombre: true, convocatoria: { select: { id: true, estado: true } } } } } },
        conjunto: { select: { grupos: { where: { archivadoEn: null }, select: { id: true } } } },
        ponderaciones: { where: { retiradaEn: null }, select: { puntos: true } },
      },
      orderBy: [{ asignatura: { cursoId: 'asc' } }, { asignatura: { orden: 'asc' } }, { asignatura: { nombre: 'asc' } }, { fechaPublicacion: 'asc' }, { id: 'asc' }],
      skip: ctx.skip,
      take: ctx.take,
    }),
  ]);
  if (!filas.length) return { total, filas: [] };
  const convocatoriaIds = [...new Set(filas.map((a) => a.asignatura.curso.convocatoria.id))];
  const [entregas, matriculas] = await Promise.all([
    prisma.entrega.findMany({
      where: { actividadId: { in: filas.map((a) => a.id) }, intentos: { some: {} } },
      select: {
        actividadId: true,
        matriculaId: true,
        grupoId: true,
        intentos: { select: { numero: true }, orderBy: { numero: 'desc' }, take: 1 },
        calificacion: { select: { intento: { select: { numero: true } } } },
      },
    }),
    prisma.matricula.findMany({ where: { convocatoriaId: { in: convocatoriaIds }, estado: { in: ['vigente', 'finalizada'] } }, select: { id: true, convocatoriaId: true, estado: true } }),
  ]);
  return {
    total,
    filas: filas.map((a) => {
      const convocatoria = a.asignatura.curso.convocatoria;
      const grupal = a.modalidad === 'grupal';
      // Mismos sujetos que la lista de actividades: matrículas visibles del curso (individual) o grupos sin archivar (grupal).
      const visible = matriculasVisibles(estadoDeCurso(convocatoria.estado));
      const sujetos = new Set(grupal ? (a.conjunto?.grupos ?? []).map((g) => g.id) : matriculas.filter((m) => m.convocatoriaId === convocatoria.id && m.estado === visible).map((m) => m.id));
      const recibidas = entregas.filter((e) => e.actividadId === a.id && sujetos.has((grupal ? e.grupoId : e.matriculaId) ?? ''));
      // D-216: por revisar = sin calificación o con un intento posterior al que cuenta (solo actividades publicadas).
      const porRevisar = a.estado === 'publicada' ? recibidas.filter((e) => !e.calificacion || ((e.calificacion.intento?.numero ?? null) !== null && e.intentos[0]!.numero > e.calificacion.intento!.numero)).length : 0;
      const puntos = a.ponderaciones.reduce((suma, p) => suma + Number(p.puntos), 0);
      return {
        curso: a.asignatura.curso.nombre,
        asignatura: a.asignatura.nombre,
        actividad: a.titulo,
        modalidad: ETIQUETA_MODALIDAD_ACTIVIDAD[a.modalidad],
        estado: ETIQUETA_PUBLICACION[a.estado],
        apertura: vistaFechaHora(a.fechaPublicacion),
        cierre: vistaFechaHora(a.vencimientoVigente),
        entregasRecibidas: recibidas.length,
        porRevisar,
        calificadas: recibidas.filter((e) => e.calificacion).length,
        sinEntrega: Math.max(sujetos.size - recibidas.length, 0),
        // D-267: una actividad sin ponderación no aporta a la nota; se dice con esas palabras.
        ponderacion: a.ponderaciones.length ? `${puntos.toFixed(2)} puntos` : 'Sin ponderación',
      };
    }),
  };
};

// =============================================================================== 11. Evaluaciones

export const evaluaciones: Consulta = async (ctx) => {
  const { prisma, filtros } = ctx;
  const where: Prisma.EvaluacionWhereInput = { AND: [{ asignatura: dondeAsignaturas(ctx) }, filtros.estado ? { estado: filtros.estado as 'borrador' | 'publicada' } : {}] };
  const [total, filas] = await Promise.all([
    prisma.evaluacion.count({ where }),
    prisma.evaluacion.findMany({
      where,
      select: {
        id: true,
        titulo: true,
        estado: true,
        invalidadaEn: true,
        fechaApertura: true,
        cierreVigente: true,
        asignatura: { select: { nombre: true, curso: { select: { nombre: true } } } },
      },
      orderBy: [{ asignatura: { cursoId: 'asc' } }, { asignatura: { orden: 'asc' } }, { asignatura: { nombre: 'asc' } }, { fechaApertura: 'asc' }, { id: 'asc' }],
      skip: ctx.skip,
      take: ctx.take,
    }),
  ]);
  if (!filas.length) return { total, filas: [] };
  const ids = filas.map((e) => e.id);
  // Intentos finalizados de matrículas no retiradas; «por revisar» = estudiantes con un intento con abiertas pendientes y sin calificación.
  const [finalizados, pendientes, calificadas] = await Promise.all([
    prisma.intentoEvaluacion.groupBy({ by: ['evaluacionId'], where: { evaluacionId: { in: ids }, estado: 'finalizado', matricula: { estado: { not: 'retirada' } } }, _count: { _all: true } }),
    prisma.intentoEvaluacion.findMany({ where: { evaluacionId: { in: ids }, estado: 'finalizado', pendienteRevision: true, matricula: { estado: { not: 'retirada' } } }, select: { evaluacionId: true, matriculaId: true } }),
    prisma.calificacionEvaluacion.findMany({ where: { evaluacionId: { in: ids } }, select: { evaluacionId: true, matriculaId: true } }),
  ]);
  const conNota = new Set(calificadas.map((c) => `${c.evaluacionId}|${c.matriculaId}`));
  // Las estadísticas de D-239…D-242 (las mismas que ve el tutor), calculadas por lotes de las evaluaciones publicadas de la página.
  const resumenes = await ctx.servicios.estadisticas.resumenesDeEvaluaciones(filas.filter((e) => e.estado === 'publicada').map((e) => e.id), ctx.ahora);
  const filasSalida: FilaReporte[] = [];
  for (const e of filas) {
    const resumen = resumenes.get(e.id) ?? null;
    filasSalida.push({
      curso: e.asignatura.curso.nombre,
      asignatura: e.asignatura.nombre,
      evaluacion: e.titulo,
      estado: e.invalidadaEn ? 'Invalidada' : ETIQUETA_PUBLICACION[e.estado],
      apertura: vistaFechaHora(e.fechaApertura),
      cierre: vistaFechaHora(e.cierreVigente),
      intentosFinalizados: finalizados.find((g) => g.evaluacionId === e.id)?._count._all ?? 0,
      porRevisar: new Set(pendientes.filter((p) => p.evaluacionId === e.id && !conNota.has(`${e.id}|${p.matriculaId}`)).map((p) => p.matriculaId)).size,
      promedio: dosDecimales(resumen?.promedio),
      masAlta: dosDecimales(resumen?.notaMaxima),
      masBaja: dosDecimales(resumen?.notaMinima),
      aprobados: resumen?.aprobados ?? null,
      noAprobados: resumen?.noAprobados ?? null,
      noRendidas: resumen?.noRendidas ?? null,
      provisional: resumen ? (resumen.provisional ? 'Provisional' : 'Definitiva') : null,
    });
  }
  return { total, filas: filasSalida };
};

// =============================================================================== 12. Calificaciones

/** D-419: el tutor no ve el promedio final ni el resultado del curso (incluye asignaturas ajenas, D-356). */
const RESULTADO_CURSO_NO_DISPONIBLE = 'No disponible';
const MOTIVO_SIN_NOTA = { 'plan-incompleto': 'plan incompleto', pendientes: 'elementos pendientes' } as const;

/**
 * Una fila por asignatura y estudiante (matrículas vigentes y finalizadas, como el cálculo). La paginación recorre las asignaturas en orden
 * y solo calcula las que caen en la página. Si la asignatura tiene un cierre vigente se informa su resultado inmutable (Cerrada o Publicada
 * vN); si no, la nota provisional que calcula el módulo de calificaciones. P3: nota mínima 70. `resultadoCurso` (D-387, D-418, D-419): promedio
 * final y «Aprobado / No aprobado» solo con todos los cierres del curso publicados; la administración lo ve, el tutor ve «No disponible».
 */
export const calificaciones: Consulta = async (ctx) => {
  const { prisma, filtros } = ctx;
  const asignaturas = await prisma.asignatura.findMany({
    where: dondeAsignaturas(ctx),
    select: { id: true, nombre: true, cursoId: true, curso: { select: { nombre: true, convocatoriaId: true } } },
    orderBy: [{ cursoId: 'asc' }, { orden: 'asc' }, { nombre: 'asc' }, { id: 'asc' }],
  });
  const cierres = asignaturas.length
    ? await prisma.cierreCalificacion.findMany({ where: { asignaturaId: { in: asignaturas.map((a) => a.id) }, estado: { in: ['cerrado', 'publicado'] } }, select: { id: true, asignaturaId: true, numero: true, estado: true } })
    : [];
  const vigente = new Map(cierres.map((c) => [c.asignaturaId, c]));
  // La situación es de la asignatura: sin cierre vigente es provisional.
  const situacion = (asignaturaId: string) => vigente.get(asignaturaId)?.estado === 'publicado' ? 'publicada' : vigente.has(asignaturaId) ? 'cerrada' : 'provisional';
  const incluidas = asignaturas.filter((a) => !filtros.estado || situacion(a.id) === filtros.estado);

  const convocatoriaIds = [...new Set(incluidas.map((a) => a.curso.convocatoriaId))];
  const conteo = convocatoriaIds.length ? await prisma.matricula.groupBy({ by: ['convocatoriaId'], where: { convocatoriaId: { in: convocatoriaIds }, estado: { in: ['vigente', 'finalizada'] } }, _count: { _all: true } }) : [];
  const n = (convocatoriaId: string) => conteo.find((c) => c.convocatoriaId === convocatoriaId)?._count._all ?? 0;
  const total = incluidas.reduce((suma, a) => suma + n(a.curso.convocatoriaId), 0);

  // Resultado del curso por matrícula, una consulta por curso de la página (solo la administración).
  const porCurso = new Map<string, Map<string, string>>();
  const resultadosDelCurso = async (cursoId: string, convocatoriaId: string) => {
    const guardado = porCurso.get(cursoId);
    if (guardado) return guardado;
    const [delCurso, matriculas] = await Promise.all([
      prisma.asignatura.findMany({ where: { cursoId }, select: { id: true } }),
      prisma.matricula.findMany({ where: { convocatoriaId, estado: { in: ['vigente', 'finalizada'] } }, select: { id: true } }),
    ]);
    const publicados = await prisma.cierreCalificacion.findMany({
      where: { asignaturaId: { in: delCurso.map((x) => x.id) }, estado: 'publicado' },
      select: { asignaturaId: true, resultados: { select: { matriculaId: true, notaFinal: true, aprobado: true } } },
    });
    const mapa = new Map<string, string>();
    for (const m of matriculas) {
      const r = promedioFinalCurso(delCurso.map((x) => publicados.find((c) => c.asignaturaId === x.id)?.resultados.find((y) => y.matriculaId === m.id) ?? null));
      mapa.set(m.id, r.promedio ? `${r.promedio.toFixed(2).replace('.', ',')} · ${r.aprobado ? 'Aprobado' : 'No aprobado'}` : r.motivo === 'sin-asignaturas' ? 'Sin asignaturas' : `Pendiente (${r.publicadas} de ${r.total})`);
    }
    porCurso.set(cursoId, mapa);
    return mapa;
  };

  const filas: FilaReporte[] = [];
  let inicio = 0;
  for (const a of incluidas) {
    const cantidad = n(a.curso.convocatoriaId);
    const desde = Math.max(ctx.skip - inicio, 0);
    const hasta = Math.min(ctx.skip + ctx.take - inicio, cantidad);
    inicio += cantidad;
    if (hasta <= desde) continue;
    const cierre = vigente.get(a.id);
    let propias: Array<FilaReporte & { matriculaId: string }>;
    if (cierre) {
      const [matriculas, resultados] = await Promise.all([
        prisma.matricula.findMany({ where: { convocatoriaId: a.curso.convocatoriaId, estado: { in: ['vigente', 'finalizada'] } }, select: { id: true, estudiante: { select: { nombres: true, apellidos: true } } } }),
        prisma.resultadoCierre.findMany({ where: { cierreId: cierre.id }, select: { matriculaId: true, notaFinal: true, aprobado: true } }),
      ]);
      const resultadoDe = new Map(resultados.map((r) => [r.matriculaId, r]));
      const etiqueta = `${cierre.estado === 'publicado' ? 'Publicada' : 'Cerrada'} v${cierre.numero}`;
      propias = matriculas
        .sort((x, y) => textoOrdenado(`${x.estudiante.apellidos} ${x.estudiante.nombres}`, `${y.estudiante.apellidos} ${y.estudiante.nombres}`) || textoOrdenado(x.id, y.id))
        .map((m) => {
          const r = resultadoDe.get(m.id);
          return { matriculaId: m.id, apellidos: m.estudiante.apellidos, nombres: m.estudiante.nombres, nota: r ? dosDecimales(r.notaFinal.toFixed(2)) : null, aprobado: r ? (r.aprobado ? 'Sí' : 'No') : null, situacion: etiqueta };
        });
    } else {
      const quien = ctx.quien.tipo === 'tutor' ? ({ tipo: 'tutor', usuarioId: ctx.quien.usuarioId } as const) : ({ tipo: 'admin' } as const);
      const vista = await ctx.servicios.calculo.ver(quien, a.id, ctx.ahora);
      propias = vista.estudiantes.map((e) => ({
        matriculaId: e.matriculaId,
        apellidos: e.estudiante.apellidos,
        nombres: e.estudiante.nombres,
        nota: dosDecimales(e.notaProvisional),
        aprobado: e.aprobado === null ? null : e.aprobado ? 'Sí' : 'No',
        situacion: e.motivoSinNota ? `Provisional (${MOTIVO_SIN_NOTA[e.motivoSinNota]})` : 'Provisional',
      }));
    }
    const resultados = ctx.quien.tipo === 'tutor' ? null : await resultadosDelCurso(a.cursoId, a.curso.convocatoriaId);
    for (const { matriculaId, ...fila } of propias.slice(desde, hasta)) {
      filas.push({ curso: a.curso.nombre, asignatura: a.nombre, ...fila, resultadoCurso: resultados ? (resultados.get(matriculaId) ?? RESULTADO_CURSO_NO_DISPONIBLE) : RESULTADO_CURSO_NO_DISPONIBLE });
    }
  }
  return { total, filas };
};

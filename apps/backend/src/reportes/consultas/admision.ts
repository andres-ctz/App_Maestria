import type { EstadoMatricula, EstadoPostulacion, Prisma } from '../../generated/prisma/client.js';
import { ORDEN_LISTA } from '../../admisiones/admisiones.service.js';
import { diaDelLimite } from '../../admisiones/fechas.js';
import { zonaInstitucional } from '../../comun/zona-horaria.js';
import { ETIQUETA_ESTADO } from '../../convocatorias/convocatorias.service.js';
import { dondeMatriculas } from '../../matriculas/matriculas.service.js';
import { dondePostulaciones } from '../../postulaciones/postulaciones.service.js';
import { RESULTADOS_ADMISION } from '../definiciones.js';
import { ETIQUETA_CATALOGO, ETIQUETA_MATRICULA, ETIQUETA_MODALIDAD, ETIQUETA_OFERTA, ETIQUETA_ORIGEN_CUPO, ETIQUETA_POSTULACION, ETIQUETA_SITUACION_DOCUMENTO, type SituacionDocumento } from '../etiquetas.js';
import { rangoFecha, rangoInstante } from '../filtros.js';
import type { Consulta, FilaReporte } from '../tipos.js';
import { condicionPrograma, cuposPorConvocatoria, disponibles, nombreCompleto, vistaFecha, vistaFechaHora } from './comun.js';

const sinCoincidencia = { total: 0, filas: [] as FilaReporte[] };

// =============================================================================== 1. Programas

export const programas: Consulta = async (ctx) => {
  const { prisma, filtros } = ctx;
  const where: Prisma.ProgramaWhereInput = {
    ...(ctx.alcance && { id: { in: ctx.alcance } }),
    ...(filtros.facultadId && { facultadId: filtros.facultadId }),
    ...(filtros.estado && { estado: filtros.estado as 'activo' | 'inactivo' }),
  };
  const [total, filas] = await Promise.all([
    prisma.programa.count({ where }),
    prisma.programa.findMany({
      where,
      select: {
        id: true,
        codigo: true,
        nombre: true,
        estado: true,
        modalidad: true,
        duracionValor: true,
        duracionUnidad: true,
        facultad: { select: { nombre: true } },
        _count: { select: { periodos: true } },
        coordinadores: { where: { estado: 'activa' }, select: { coordinador: { select: { nombres: true, apellidos: true } } }, orderBy: [{ coordinador: { apellidos: 'asc' } }, { id: 'asc' }] },
      },
      orderBy: [{ nombre: 'asc' }, { id: 'asc' }],
      skip: ctx.skip,
      take: ctx.take,
    }),
  ]);
  const porEstado = filas.length
    ? await prisma.convocatoria.groupBy({ by: ['programaId', 'estado'], where: { programaId: { in: filas.map((p) => p.id) } }, _count: { _all: true } })
    : [];
  return {
    total,
    filas: filas.map((p) => {
      const propias = porEstado.filter((x) => x.programaId === p.id);
      const unidad = p.duracionUnidad === 'meses' ? (p.duracionValor === 1 ? 'mes' : 'meses') : p.duracionValor === 1 ? 'período' : 'períodos';
      return {
        codigo: p.codigo,
        nombre: p.nombre,
        facultad: p.facultad.nombre,
        estado: ETIQUETA_CATALOGO[p.estado],
        modalidad: ETIQUETA_MODALIDAD[p.modalidad],
        duracion: p.duracionValor && p.duracionUnidad ? `${p.duracionValor} ${unidad}` : null,
        periodos: p._count.periodos,
        coordinadores: p.coordinadores.map((a) => nombreCompleto(a.coordinador)).join('; ') || null,
        convocatorias: propias.reduce((s, x) => s + x._count._all, 0),
        convocatoriasPorEstado: propias.map((x) => `${ETIQUETA_ESTADO[x.estado]}: ${x._count._all}`).join('; ') || null,
      };
    }),
  };
};

// =============================================================================== 2. Convocatorias

export const convocatorias: Consulta = async (ctx) => {
  const { prisma, filtros } = ctx;
  const apertura = rangoFecha(filtros);
  const programa = condicionPrograma(ctx);
  const where: Prisma.ConvocatoriaWhereInput = {
    ...(programa && { programaId: programa }),
    ...(filtros.periodoId && { periodoId: filtros.periodoId }),
    ...(filtros.estado && { estado: filtros.estado as never }),
    ...(apertura && { aperturaPostulaciones: apertura }),
  };
  const [total, filas] = await Promise.all([
    prisma.convocatoria.count({ where }),
    prisma.convocatoria.findMany({
      where,
      select: {
        id: true,
        nombre: true,
        estado: true,
        aperturaPostulaciones: true,
        cierrePostulaciones: true,
        cupos: true,
        programa: { select: { codigo: true, nombre: true } },
        periodo: { select: { nombre: true } },
      },
      orderBy: [{ creadoEn: 'desc' }, { id: 'asc' }],
      skip: ctx.skip,
      take: ctx.take,
    }),
  ]);
  const ids = filas.map((c) => c.id);
  const [porEstado, cupos] = await Promise.all([
    ids.length ? prisma.postulacion.groupBy({ by: ['convocatoriaId', 'estado'], where: { convocatoriaId: { in: ids }, estado: { not: 'borrador' } }, _count: { _all: true } }) : [],
    cuposPorConvocatoria(prisma, ids, ctx.ahora),
  ]);
  return {
    total,
    filas: filas.map((c) => {
      const n = (estado: EstadoPostulacion) => porEstado.find((x) => x.convocatoriaId === c.id && x.estado === estado)?._count._all ?? 0;
      const k = cupos.get(c.id)!;
      return {
        codigoPrograma: c.programa.codigo,
        programa: c.programa.nombre,
        periodo: c.periodo.nombre,
        nombre: c.nombre,
        estado: ETIQUETA_ESTADO[c.estado],
        apertura: vistaFecha(c.aperturaPostulaciones),
        cierre: vistaFecha(c.cierrePostulaciones),
        cupos: c.cupos,
        postulaciones: porEstado.filter((x) => x.convocatoriaId === c.id).reduce((s, x) => s + x._count._all, 0),
        recibidas: n('recibida'),
        enRevision: n('en_revision'),
        pendientesCorreccion: n('pendiente_correccion'),
        validadas: n('validada'),
        admitidas: n('admitida'),
        noAdmitidas: n('no_admitida'),
        listaEspera: n('lista_espera'),
        cuposAsignados: k.asignados,
        cuposReservados: k.reservados,
        cuposDisponibles: disponibles(c.cupos, k),
      };
    }),
  };
};

// =============================================================================== 3. Postulaciones

export const postulaciones: Consulta = async (ctx) => {
  const { prisma, filtros } = ctx;
  const programa = condicionPrograma(ctx);
  const enviada = rangoInstante(filtros);
  const where: Prisma.PostulacionWhereInput = {
    AND: [
      dondePostulaciones({ convocatoriaId: filtros.convocatoriaId, estado: filtros.estado as EstadoPostulacion | undefined }, ctx.alcance),
      programa ? { convocatoria: { programaId: programa } } : {},
      enviada ? { enviadaEn: enviada } : {},
    ],
  };
  const [total, filas] = await Promise.all([
    prisma.postulacion.count({ where }),
    prisma.postulacion.findMany({
      where,
      select: {
        estado: true,
        enviadaEn: true,
        convocatoria: { select: { nombre: true, programa: { select: { codigo: true } }, requisitos: { where: { obligatorio: true }, select: { id: true } } } },
        postulante: { select: { nombres: true, apellidos: true, correo: true, numeroIdentificacion: true } },
        documentos: { select: { requisitoId: true, estado: true } },
      },
      orderBy: [{ enviadaEn: 'asc' }, { id: 'asc' }],
      skip: ctx.skip,
      take: ctx.take,
    }),
  ]);
  return {
    total,
    filas: filas.map((p) => {
      const obligatorios = new Set(p.convocatoria.requisitos.map((r) => r.id));
      return {
        apellidos: p.postulante.apellidos,
        nombres: p.postulante.nombres,
        identificacion: p.postulante.numeroIdentificacion,
        correo: p.postulante.correo,
        programa: p.convocatoria.programa.codigo,
        convocatoria: p.convocatoria.nombre,
        estado: ETIQUETA_POSTULACION[p.estado],
        enviadaEn: vistaFechaHora(p.enviadaEn),
        documentosAprobados: p.documentos.filter((d) => obligatorios.has(d.requisitoId) && d.estado === 'aprobado').length,
        documentosObligatorios: obligatorios.size,
      };
    }),
  };
};

// =============================================================================== 4. Documentos pendientes

/** Postulaciones cuyos documentos todavía se revisan o se corrigen (las demás ya no tienen documentos «pendientes»). */
const ESTADOS_EN_REVISION: EstadoPostulacion[] = ['recibida', 'en_revision', 'pendiente_correccion'];

/**
 * Una fila por documento obligatorio no aprobado. Faltan documentos que ni siquiera existen como fila (se crean al subir el primer
 * archivo), así que el cruce postulación × requisito se arma en memoria sobre las postulaciones en revisión de la convocatoria o programa
 * consultado; el conjunto está acotado por ese alcance (D-347).
 *
 * Por qué no se pagina en la base: el número de filas por postulación depende de los requisitos obligatorios sin documento aprobado, y eso
 * no se puede contar en SQL sin las filas inexistentes; el `total` exacto y el corte de página exigen el cruce. Cota: postulaciones en
 * revisión de las convocatorias del alcance (sin filtro de convocatoria, las de su programa) × requisitos obligatorios (decenas), y solo
 * se leen los campos necesarios (un archivo y una revisión por documento).
 */
export const documentosPendientes: Consulta = async (ctx) => {
  const { prisma, filtros } = ctx;
  const programa = condicionPrograma(ctx);
  const postulaciones = await prisma.postulacion.findMany({
    where: {
      estado: { in: ESTADOS_EN_REVISION },
      ...(filtros.convocatoriaId && { convocatoriaId: filtros.convocatoriaId }),
      ...(programa && { convocatoria: { programaId: programa } }),
    },
    select: {
      estado: true,
      postulante: { select: { nombres: true, apellidos: true, numeroIdentificacion: true } },
      convocatoria: {
        select: {
          nombre: true,
          programa: { select: { codigo: true } },
          requisitos: { where: { obligatorio: true }, select: { id: true, tipoDocumento: { select: { nombre: true } } }, orderBy: [{ orden: 'asc' }, { id: 'asc' }] },
        },
      },
      documentos: {
        select: {
          requisitoId: true,
          estado: true,
          archivos: { where: { vigente: true }, select: { id: true }, take: 1 },
          revisiones: { select: { creadoEn: true }, orderBy: [{ creadoEn: 'desc' }, { id: 'desc' }], take: 1 },
        },
      },
    },
    orderBy: [{ enviadaEn: 'asc' }, { id: 'asc' }],
  });
  const filas: FilaReporte[] = [];
  for (const p of postulaciones) {
    for (const r of p.convocatoria.requisitos) {
      const d = p.documentos.find((x) => x.requisitoId === r.id);
      const tieneArchivo = !!d && d.archivos.length > 0;
      if (tieneArchivo && d.estado === 'aprobado') continue;
      const situacion: SituacionDocumento = !tieneArchivo ? 'sin_archivo' : d.estado === 'rechazado' ? 'rechazado' : 'pendiente';
      filas.push({
        apellidos: p.postulante.apellidos,
        nombres: p.postulante.nombres,
        identificacion: p.postulante.numeroIdentificacion,
        programa: p.convocatoria.programa.codigo,
        convocatoria: p.convocatoria.nombre,
        estadoPostulacion: ETIQUETA_POSTULACION[p.estado],
        requisito: r.tipoDocumento.nombre,
        situacion: ETIQUETA_SITUACION_DOCUMENTO[situacion],
        ultimaRevision: vistaFechaHora(d?.revisiones[0]?.creadoEn),
      });
    }
  }
  return { total: filas.length, filas: filas.slice(ctx.skip, ctx.skip + ctx.take) };
};

// =============================================================================== 5. Admisiones

export const admisiones: Consulta = async (ctx) => {
  const { prisma, filtros } = ctx;
  const programa = condicionPrograma(ctx);
  const fecha = rangoInstante(filtros);
  // La fecha del resultado es la de la última transición de la postulación a su estado actual (historial, §6.3).
  const porResultado = (r: EstadoPostulacion): Prisma.PostulacionWhereInput => ({ estado: r, ...(fecha && { historial: { some: { estadoNuevo: r, creadoEn: fecha } } }) });
  const where: Prisma.PostulacionWhereInput = {
    AND: [
      filtros.resultado ? porResultado(filtros.resultado as EstadoPostulacion) : { OR: RESULTADOS_ADMISION.map(porResultado) },
      filtros.convocatoriaId ? { convocatoriaId: filtros.convocatoriaId } : {},
      programa ? { convocatoria: { programaId: programa } } : {},
    ],
  };
  const [total, filas] = await Promise.all([
    prisma.postulacion.count({ where }),
    prisma.postulacion.findMany({
      where,
      select: {
        estado: true,
        convocatoriaId: true,
        convocatoria: { select: { nombre: true, cupos: true, programa: { select: { codigo: true } } } },
        postulante: { select: { nombres: true, apellidos: true, numeroIdentificacion: true } },
        historial: {
          where: { estadoNuevo: { in: [...RESULTADOS_ADMISION] } },
          select: { estadoNuevo: true, creadoEn: true, actor: { select: { nombres: true, apellidos: true } } },
          orderBy: [{ creadoEn: 'desc' }, { id: 'desc' }],
        },
        asignaciones: { where: { liberadaEn: null }, select: { ofertaId: true }, take: 1 },
      },
      orderBy: [{ convocatoria: { nombre: 'asc' } }, { convocatoriaId: 'asc' }, { postulante: { apellidos: 'asc' } }, { postulante: { nombres: 'asc' } }, { id: 'asc' }],
      skip: ctx.skip,
      take: ctx.take,
    }),
  ]);
  const cupos = await cuposPorConvocatoria(prisma, [...new Set(filas.map((p) => p.convocatoriaId))], ctx.ahora);
  return {
    total,
    filas: filas.map((p) => {
      const decision = p.historial.find((h) => h.estadoNuevo === p.estado);
      const k = cupos.get(p.convocatoriaId)!;
      const asignacion = p.estado === 'admitida' ? p.asignaciones[0] : undefined;
      return {
        programa: p.convocatoria.programa.codigo,
        convocatoria: p.convocatoria.nombre,
        apellidos: p.postulante.apellidos,
        nombres: p.postulante.nombres,
        identificacion: p.postulante.numeroIdentificacion,
        resultado: ETIQUETA_POSTULACION[p.estado],
        fecha: vistaFechaHora(decision?.creadoEn),
        // Sin actor = cambio automático del sistema (D-034).
        responsable: decision ? (decision.actor ? nombreCompleto(decision.actor) : 'Sistema') : null,
        origenCupo: asignacion ? ETIQUETA_ORIGEN_CUPO[asignacion.ofertaId ? 'oferta' : 'directo'] : null,
        cupos: p.convocatoria.cupos,
        cuposAsignados: k.asignados,
        cuposReservados: k.reservados,
        cuposDisponibles: disponibles(p.convocatoria.cupos, k),
      };
    }),
  };
};

// =============================================================================== 6. Listas de espera

/**
 * Solo lectura (D-347): NO usa `AdmisionesService.resumen`, que antes de leer marca como vencidas las ofertas caducadas.
 * Una oferta pendiente con la fecha límite cumplida se muestra «Vencida» (estado efectivo); el temporizador la actualizará.
 */
export const listasEspera: Consulta = async (ctx) => {
  const { prisma, filtros } = ctx;
  const programa = condicionPrograma(ctx);
  const where: Prisma.PostulacionWhereInput = {
    estado: 'lista_espera',
    ...(filtros.convocatoriaId && { convocatoriaId: filtros.convocatoriaId }),
    ...(programa && { convocatoria: { programaId: programa } }),
  };
  const [total, filas] = await Promise.all([
    prisma.postulacion.count({ where }),
    prisma.postulacion.findMany({
      where,
      select: {
        id: true,
        convocatoriaId: true,
        validadaEn: true,
        convocatoria: { select: { nombre: true, programa: { select: { codigo: true } } } },
        postulante: { select: { nombres: true, apellidos: true, numeroIdentificacion: true } },
      },
      orderBy: [{ convocatoria: { nombre: 'asc' } }, { convocatoriaId: 'asc' }, ...ORDEN_LISTA],
      skip: ctx.skip,
      take: ctx.take,
    }),
  ]);
  if (!filas.length) return sinCoincidencia;
  const convocatoriaIds = [...new Set(filas.map((p) => p.convocatoriaId))];
  // La posición cuenta toda la lista de la convocatoria, no solo la página (D-053).
  const [lista, ofertas] = await Promise.all([
    prisma.postulacion.findMany({ where: { convocatoriaId: { in: convocatoriaIds }, estado: 'lista_espera' }, select: { id: true, convocatoriaId: true }, orderBy: [...ORDEN_LISTA] }),
    prisma.ofertaVacante.findMany({
      where: { postulacionId: { in: filas.map((p) => p.id) } },
      select: { postulacionId: true, estado: true, fechaLimite: true },
      orderBy: [{ enviadaEn: 'desc' }, { id: 'desc' }],
    }),
  ]);
  const posiciones = new Map<string, number>();
  const contador = new Map<string, number>();
  for (const p of lista) {
    const n = (contador.get(p.convocatoriaId) ?? 0) + 1;
    contador.set(p.convocatoriaId, n);
    posiciones.set(p.id, n);
  }
  return {
    total,
    filas: filas.map((p) => {
      const propias = ofertas.filter((o) => o.postulacionId === p.id);
      // Estado efectivo sin escribir: pendiente con la fecha límite cumplida = vencida (misma regla que `vencer`).
      const efectiva = (o: (typeof propias)[number]) => (o.estado === 'pendiente' && o.fechaLimite.getTime() <= ctx.ahora.getTime() ? 'vencida' : o.estado);
      const abierta = propias.find((o) => o.estado === 'pendiente');
      // La pendiente ya caducada cuenta también como vencida (coherente con su etiqueta «Vencida»); las demás solo cuentan cerradas.
      const cuenta = (estado: 'rechazada' | 'vencida' | 'anulada') => propias.filter((o) => efectiva(o) === estado).length;
      return {
        programa: p.convocatoria.programa.codigo,
        convocatoria: p.convocatoria.nombre,
        posicion: posiciones.get(p.id)!,
        apellidos: p.postulante.apellidos,
        nombres: p.postulante.nombres,
        identificacion: p.postulante.numeroIdentificacion,
        validadaEn: vistaFechaHora(p.validadaEn),
        ofertaPendiente: abierta ? ETIQUETA_OFERTA[efectiva(abierta)] : null,
        fechaLimite: abierta ? vistaFecha(new Date(`${diaDelLimite(abierta.fechaLimite, zonaInstitucional())}T00:00:00Z`)) : null,
        ofertasRechazadas: cuenta('rechazada'),
        ofertasVencidas: cuenta('vencida'),
        ofertasAnuladas: cuenta('anulada'),
      };
    }),
  };
};

// =============================================================================== 7. Matrículas

export const matriculas: Consulta = async (ctx) => {
  const { prisma, filtros } = ctx;
  const programa = condicionPrograma(ctx);
  const matriculada = rangoInstante(filtros);
  const where: Prisma.MatriculaWhereInput = {
    AND: [
      dondeMatriculas({ convocatoriaId: filtros.convocatoriaId, estado: filtros.estado as EstadoMatricula | undefined }, ctx.alcance),
      programa ? { convocatoria: { programaId: programa } } : {},
      matriculada ? { matriculadaEn: matriculada } : {},
    ],
  };
  const [total, filas] = await Promise.all([
    prisma.matricula.count({ where }),
    prisma.matricula.findMany({
      where,
      select: {
        estado: true,
        matriculadaEn: true,
        retiradaEn: true,
        finalizadaEn: true,
        // El código de verificación del comprobante no sale en los reportes (D-351).
        convocatoria: { select: { nombre: true, programa: { select: { codigo: true } } } },
        estudiante: { select: { nombres: true, apellidos: true, correo: true, numeroIdentificacion: true } },
      },
      orderBy: [{ matriculadaEn: 'desc' }, { id: 'asc' }],
      skip: ctx.skip,
      take: ctx.take,
    }),
  ]);
  return {
    total,
    filas: filas.map((m) => ({
      apellidos: m.estudiante.apellidos,
      nombres: m.estudiante.nombres,
      identificacion: m.estudiante.numeroIdentificacion,
      correo: m.estudiante.correo,
      programa: m.convocatoria.programa.codigo,
      convocatoria: m.convocatoria.nombre,
      estado: ETIQUETA_MATRICULA[m.estado],
      matriculadaEn: vistaFechaHora(m.matriculadaEn),
      retiradaEn: vistaFechaHora(m.retiradaEn),
      finalizadaEn: vistaFechaHora(m.finalizadaEn),
    })),
  };
};

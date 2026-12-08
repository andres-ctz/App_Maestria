import { Prisma } from '../generated/prisma/client.js';
import { redondearNota, sumarPuntos } from '../calificaciones/reglas.js';

/**
 * Riesgo académico (§13.3, §13.4; D-389…D-399). Funciones puras: reciben los datos ya cargados y no tocan la base. Los criterios están versionados
 * («v1-puntos-alcanzables»); cada cambio de criterio sube la versión y el historial (solo inserción) conserva lo calculado con las anteriores.
 */
export type NivelRiesgo = 'bajo' | 'medio' | 'alto';
/** Nivel de una asignatura: `sin-calcular` cuando no hay base (plan incompleto). */
export type NivelAsignatura = NivelRiesgo | 'sin-calcular';

export const VERSION_CRITERIOS_V1 = 'v1-puntos-alcanzables';
/** D-390: hasta que esté evaluado este porcentaje del plan no se marca «Medio». */
export const PORCENTAJE_MINIMO_EVALUADO = 15;

/** Lo que el riesgo necesita saber de una asignatura para una matrícula (solo notas publicadas, D-389). */
export interface DatosRiesgoAsignatura {
  asignaturaId: string;
  /** Plan completo y sin puntos liberados pendientes (P1): si no, «Sin calcular». */
  planCompleto: boolean;
  /** Suma de los puntos de las categorías del plan (100 en los planes completos). */
  totalPuntos: Prisma.Decimal;
  /** Puntos de los elementos con nota publicada para la matrícula («Sin entrega» y «No rendida» cuentan como 0). */
  evaluados: Prisma.Decimal;
  /** Puntos que el estudiante obtuvo en lo evaluado (Σ nota × puntos / 100). */
  obtenidos: Prisma.Decimal;
  /** Puntos aún no evaluados: sin publicar o publicados sin nota para esta matrícula (D-395). */
  noEvaluados: Prisma.Decimal;
  /** D-397: resultado de su cierre publicado, si lo hay. */
  cierrePublicado: { aprobado: boolean } | null;
  notaMinima: number;
}

export interface DatosRiesgoMatricula {
  asignaturas: DatosRiesgoAsignatura[];
}

/** Indicadores guardados (JSON estable, sin fechas ni nombres): lo que se compara para decidir si hay una fila nueva. */
export interface IndicadoresAsignatura {
  asignaturaId: string;
  nivel: NivelAsignatura;
  /** Solo con nivel «bajo»: menos del 15 % evaluado (D-390). */
  pocosDatos: boolean;
  planCompleto: boolean;
  total: string;
  evaluados: string;
  obtenidos: string;
  noEvaluados: string;
  /** Nota máxima alcanzable (obtenidos + no evaluados, sobre 100, redondeada como la nota final, D-396); nulo si no se calcula. */
  alcanzable: string | null;
  notaMinima: number;
  cierre: 'aprobada' | 'no-aprobada' | null;
}

export interface IndicadoresRiesgo {
  /** D-416: puntos evaluados sobre el total de las asignaturas con plan completo; el porcentaje se deriva al leer. */
  progreso: { evaluados: string; total: string };
  asignaturas: IndicadoresAsignatura[];
}

export interface ResultadoRiesgo {
  /** Nulo: «Sin calcular» (ninguna asignatura con base). */
  nivel: NivelRiesgo | null;
  /** Texto neutral del curso, sin notas ni nombres (los nombres se agregan al leer, según quién lee). */
  explicacion: string;
  indicadores: IndicadoresRiesgo;
}

export interface CriteriosRiesgo {
  version: string;
  evaluar(datos: DatosRiesgoMatricula): ResultadoRiesgo;
}

const CIEN = new Prisma.Decimal(100);
const ORDEN: Record<NivelRiesgo, number> = { bajo: 0, medio: 1, alto: 2 };

const f2 = (d: Prisma.Decimal) => d.toFixed(2);
const f4 = (d: Prisma.Decimal) => d.toFixed(4);

/** Nivel de una asignatura (D-389, D-390, D-396, D-397). */
export function evaluarAsignatura(d: DatosRiesgoAsignatura): IndicadoresAsignatura {
  const base = {
    asignaturaId: d.asignaturaId,
    planCompleto: d.planCompleto,
    total: f2(d.totalPuntos),
    evaluados: f2(d.evaluados),
    obtenidos: f4(d.obtenidos),
    noEvaluados: f2(d.noEvaluados),
    notaMinima: d.notaMinima,
  };
  const cierre = d.cierrePublicado ? (d.cierrePublicado.aprobado ? ('aprobada' as const) : ('no-aprobada' as const)) : null;
  // D-397: con el cierre publicado manda su resultado.
  if (cierre) return { ...base, nivel: cierre === 'aprobada' ? 'bajo' : 'alto', pocosDatos: false, alcanzable: null, cierre };
  if (!d.planCompleto || d.totalPuntos.lte(0)) return { ...base, nivel: 'sin-calcular', pocosDatos: false, alcanzable: null, cierre };

  // Nota máxima alcanzable sobre 100, redondeada como la nota final (D-396).
  const alcanzable = redondearNota(d.obtenidos.plus(d.noEvaluados).times(CIEN).dividedBy(d.totalPuntos));
  if (alcanzable.lt(d.notaMinima)) return { ...base, nivel: 'alto', pocosDatos: false, alcanzable: f2(alcanzable), cierre };
  // D-390: con menos del 15 % evaluado no se marca «Medio» (se muestra «Bajo» con «pocos datos»).
  const suficiente = d.evaluados.times(CIEN).gte(d.totalPuntos.times(PORCENTAJE_MINIMO_EVALUADO));
  if (!suficiente) return { ...base, nivel: 'bajo', pocosDatos: true, alcanzable: f2(alcanzable), cierre };
  // «Medio» compara con decimales exactos: rendimiento en lo evaluado por debajo de la nota mínima (70 %).
  const medio = d.obtenidos.times(CIEN).lt(d.evaluados.times(d.notaMinima));
  return { ...base, nivel: medio ? 'medio' : 'bajo', pocosDatos: false, alcanzable: f2(alcanzable), cierre };
}

/** Explicación neutral de una asignatura (sin notas ni puntos): para quien no ve los números. */
export function explicacionAsignatura(a: Pick<IndicadoresAsignatura, 'nivel' | 'pocosDatos' | 'cierre'>): string {
  if (a.nivel === 'sin-calcular') return 'El plan de calificación de la asignatura todavía no está completo, así que no se puede calcular.';
  if (a.nivel === 'alto') {
    return a.cierre === 'no-aprobada'
      ? 'El resultado publicado de la asignatura no alcanza la nota mínima.'
      : 'Con lo que queda por evaluar ya no es posible alcanzar la nota mínima.';
  }
  if (a.nivel === 'medio') return 'Todavía es posible alcanzar la nota mínima, pero el rendimiento en lo evaluado está por debajo de lo esperado.';
  if (a.cierre === 'aprobada') return 'La asignatura está aprobada en el resultado publicado.';
  return a.pocosDatos ? 'Todavía hay pocos datos: se ha evaluado una parte pequeña de la asignatura.' : 'El rendimiento en lo evaluado alcanza lo esperado.';
}

/**
 * Explicación de una asignatura para la coordinación (D-424, P4 pendiente): una por nivel, sin indicar si el nivel viene del resultado publicado
 * ni qué asignatura está aprobada.
 */
export function explicacionGenericaAsignatura(nivel: NivelAsignatura): string {
  if (nivel === 'sin-calcular') return 'No se puede calcular el riesgo de la asignatura todavía.';
  if (nivel === 'alto') return 'En esta asignatura no se alcanza o ya no es posible alcanzar la nota mínima.';
  if (nivel === 'medio') return 'Todavía es posible alcanzar la nota mínima, pero el rendimiento está por debajo de lo esperado.';
  return 'Riesgo bajo en esta asignatura.';
}

/** Texto del curso a partir del peor nivel; no lleva nombres ni notas. */
function explicacionCurso(nivel: NivelRiesgo | null, hayAsignaturas: boolean, soloPocosDatos: boolean): string {
  if (nivel === 'alto') return 'Riesgo alto: en al menos una asignatura no se alcanza o ya no es posible alcanzar la nota mínima.';
  if (nivel === 'medio') return 'Riesgo medio: todavía es posible alcanzar la nota mínima, pero el rendimiento en lo evaluado está por debajo de lo esperado en al menos una asignatura.';
  if (nivel === 'bajo') return soloPocosDatos ? 'Riesgo bajo: todavía hay pocos datos para valorar el rendimiento.' : 'Riesgo bajo: el rendimiento en lo evaluado alcanza lo esperado.';
  return hayAsignaturas ? 'Sin calcular: ninguna asignatura tiene el plan de calificación completo.' : 'Sin calcular: el curso no tiene asignaturas.';
}

/** Nivel del conjunto de asignaturas dado (el peor de las calculables; ninguna calculable: nulo) y su explicación. Sirve al cálculo y a quien lee solo una parte. */
export function nivelDeAsignaturas(asignaturas: IndicadoresAsignatura[]): { nivel: NivelRiesgo | null; pocosDatos: boolean; explicacion: string } {
  const calculables = asignaturas.filter((a) => a.nivel !== 'sin-calcular') as Array<IndicadoresAsignatura & { nivel: NivelRiesgo }>;
  const nivel = calculables.reduce<NivelRiesgo | null>((peor, a) => (peor === null || ORDEN[a.nivel] > ORDEN[peor] ? a.nivel : peor), null);
  const pocosDatos = nivel === 'bajo' && calculables.every((a) => a.cierre === null && a.pocosDatos);
  return { nivel, pocosDatos, explicacion: explicacionCurso(nivel, asignaturas.length > 0, pocosDatos) };
}

/** Criterios v1 (D-389…D-397): el nivel del curso es el peor de sus asignaturas calculables; sin ninguna, «Sin calcular» (nivel nulo). */
export const CRITERIOS_V1: CriteriosRiesgo = {
  version: VERSION_CRITERIOS_V1,
  evaluar(datos) {
    const asignaturas = datos.asignaturas.map(evaluarAsignatura).sort((a, b) => (a.asignaturaId < b.asignaturaId ? -1 : a.asignaturaId > b.asignaturaId ? 1 : 0));
    const { nivel, explicacion } = nivelDeAsignaturas(asignaturas);
    const conPlan = datos.asignaturas.filter((a) => a.planCompleto && a.totalPuntos.gt(0));
    return {
      nivel,
      explicacion,
      indicadores: {
        progreso: { evaluados: f2(sumarPuntos(conPlan.map((a) => a.evaluados))), total: f2(sumarPuntos(conPlan.map((a) => a.totalPuntos))) },
        asignaturas,
      },
    };
  },
};

/** Criterios vigentes: los que usan el recálculo y el comando de carga. */
export const CRITERIOS_RIESGO_VIGENTES: CriteriosRiesgo = CRITERIOS_V1;

/** D-416: porcentaje de progreso (0 a 100, un decimal) o nulo si no hay asignaturas con plan completo. */
export function porcentajeDeProgreso(p: IndicadoresRiesgo['progreso']): number | null {
  const total = new Prisma.Decimal(p.total);
  if (total.lte(0)) return null;
  return Number(new Prisma.Decimal(p.evaluados).times(CIEN).dividedBy(total).toDecimalPlaces(1, Prisma.Decimal.ROUND_HALF_UP).toFixed(1));
}

/** Objeto con las claves ordenadas a todos los niveles: la misma forma venga de donde venga (jsonb reordena las claves). */
export function canonico(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map(canonico);
  if (valor && typeof valor === 'object') {
    return Object.fromEntries(
      Object.entries(valor as Record<string, unknown>)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => [k, canonico(v)]),
    );
  }
  return valor;
}

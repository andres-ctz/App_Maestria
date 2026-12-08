import { fechaHoraVista, type FechaHoraVista } from '../comun/zona-horaria.js';
import { explicacionAsignatura, explicacionGenericaAsignatura, nivelDeAsignaturas, porcentajeDeProgreso, type IndicadoresAsignatura, type IndicadoresRiesgo, type NivelAsignatura, type NivelRiesgo } from './riesgo.js';

/**
 * Quién lee el riesgo (D-415): el estudiante ve su nivel y sus puntos; el tutor, el nivel calculado SOLO con las asignaturas que alcanza (y sus
 * puntos); la coordinación, el nivel y la explicación sin puntos; la administración, todo.
 */
export type AudienciaRiesgo = 'estudiante' | 'tutor' | 'coordinador' | 'administrador';

export interface FilaRiesgo {
  nivel: NivelRiesgo | null;
  indicadores: unknown;
  versionCriterios: string;
  calculadoEn: Date;
}

export interface AsignaturaRiesgoVista {
  asignaturaId: string;
  nombre: string;
  nivel: NivelAsignatura;
  pocosDatos: boolean;
  explicacion: string;
  /** Ausente para la coordinación (D-415). `maximoAlcanzable`: nota máxima que aún puede obtener, sobre 100. */
  puntos?: { total: string; evaluados: string; obtenidos: string; noEvaluados: string; maximoAlcanzable: string | null; notaMinima: number };
}

export interface RiesgoVista {
  /** `evaluado`: hay nivel; `sin-calcular`: sin base (plan incompleto, sin evaluación o matrícula retirada). */
  estado: 'evaluado' | 'sin-calcular';
  nivel: NivelRiesgo | null;
  /** Nivel «bajo» con menos del 15 % evaluado en todas las asignaturas (D-390). */
  pocosDatos: boolean;
  explicacion: string;
  vigenteDesde: FechaHoraVista | null;
  version: string | null;
  /** D-416 (estudiante y administración): puntos evaluados sobre el total de las asignaturas con plan completo. */
  progreso?: { puntosEvaluados: string; puntosTotales: string; porcentaje: number | null };
  asignaturas: AsignaturaRiesgoVista[];
}

export interface OpcionesVistaRiesgo {
  audiencia: AudienciaRiesgo;
  /** Nombres de las asignaturas del curso. */
  nombres: Map<string, string>;
  /** Solo el tutor: las asignaturas que alcanza (`null`: todas). */
  permitidas?: Set<string> | null;
  /** D-415: las matrículas retiradas no se calculan. */
  retirada?: boolean;
}

const SIN_CALCULAR = (explicacion: string): RiesgoVista => ({ estado: 'sin-calcular', nivel: null, pocosDatos: false, explicacion, vigenteDesde: null, version: null, asignaturas: [] });

/** Proyecta la evaluación vigente al alcance de quien lee. Función pura. */
export function vistaRiesgo(fila: FilaRiesgo | null, o: OpcionesVistaRiesgo): RiesgoVista {
  if (o.retirada) return SIN_CALCULAR('La matrícula está retirada: no se calcula el riesgo.');
  if (!fila) return SIN_CALCULAR('Todavía no hay información suficiente para calcular el riesgo.');
  const indicadores = fila.indicadores as IndicadoresRiesgo;
  const visibles = (indicadores.asignaturas ?? []).filter((a) => !o.permitidas || o.permitidas.has(a.asignaturaId));
  const { nivel, pocosDatos, explicacion } = nivelDeAsignaturas(visibles);
  const todas = indicadores.asignaturas ?? [];
  const cubreTodo = !o.permitidas || todas.every((a) => o.permitidas!.has(a.asignaturaId));
  const conPuntos = o.audiencia !== 'coordinador';
  const asignaturas = visibles
    .map((a): AsignaturaRiesgoVista => ({
      asignaturaId: a.asignaturaId,
      nombre: o.nombres.get(a.asignaturaId) ?? '',
      nivel: a.nivel,
      pocosDatos: a.pocosDatos,
      explicacion: conPuntos ? explicacionAsignatura(a) : explicacionGenericaAsignatura(a.nivel),
      ...(conPuntos && { puntos: puntosDe(a) }),
    }))
    .sort((x, y) => x.nombre.localeCompare(y.nombre, 'es') || (x.asignaturaId < y.asignaturaId ? -1 : 1));
  const conProgreso = o.audiencia === 'estudiante' || o.audiencia === 'administrador';
  return {
    estado: nivel === null ? 'sin-calcular' : 'evaluado',
    nivel,
    pocosDatos,
    explicacion,
    // D-424: el tutor que no alcanza todo el curso no ve la fecha ni la versión de la evaluación del curso (reflejan asignaturas ajenas).
    vigenteDesde: cubreTodo ? fechaHoraVista(fila.calculadoEn) : null,
    version: cubreTodo ? fila.versionCriterios : null,
    ...(conProgreso && { progreso: { puntosEvaluados: indicadores.progreso.evaluados, puntosTotales: indicadores.progreso.total, porcentaje: porcentajeDeProgreso(indicadores.progreso) } }),
    asignaturas,
  };
}

function puntosDe(a: IndicadoresAsignatura) {
  return { total: a.total, evaluados: a.evaluados, obtenidos: a.obtenidos, noEvaluados: a.noEvaluados, maximoAlcanzable: a.alcanzable, notaMinima: a.notaMinima };
}

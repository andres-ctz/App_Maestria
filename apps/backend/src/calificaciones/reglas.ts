import { Prisma } from '../generated/prisma/client.js';

/** Suma exacta de puntos con Prisma.Decimal (sin errores de coma flotante): 6,67 + 6,67 + 6,66 = 20. */
export function sumarPuntos(puntos: Array<Prisma.Decimal | string | number>): Prisma.Decimal {
  return puntos.reduce<Prisma.Decimal>((total, p) => total.plus(new Prisma.Decimal(p)), new Prisma.Decimal(0));
}

export const TOTAL_PUNTOS = new Prisma.Decimal(100);

export function sumaEs100(puntos: Array<Prisma.Decimal | string | number>): boolean {
  return sumarPuntos(puntos).equals(TOTAL_PUNTOS);
}

/** Nombres de categoría repetidos, sin distinguir mayúsculas ni espacios sobrantes. Devuelve los nombres repetidos. */
export function nombresRepetidos(nombres: string[]): string[] {
  const vistos = new Set<string>();
  const repetidos = new Set<string>();
  for (const nombre of nombres) {
    const clave = nombre.trim().replace(/\s+/g, ' ').toLowerCase();
    if (vistos.has(clave)) repetidos.add(nombre.trim());
    vistos.add(clave);
  }
  return [...repetidos];
}

// ================================================================================ plan y ponderaciones (§12.2, D-265, P1)

/** Una ponderación vigente vista desde el cálculo: `invalidada` es el estado de su evaluación (las actividades no se invalidan). */
export interface PonderacionParaCalculo {
  puntos: Prisma.Decimal | string | number;
  invalidada: boolean;
}

export interface ResumenCategoria {
  puntos: Prisma.Decimal;
  /** Σ de las ponderaciones vigentes cuyo elemento NO está invalidado. */
  usados: Prisma.Decimal;
  /** Σ de las ponderaciones vigentes de evaluaciones invalidadas (P1: no se redistribuyen). */
  liberados: Prisma.Decimal;
  /** puntos − usados: lo que el tutor puede asignar (incluye los puntos liberados). */
  disponibles: Prisma.Decimal;
  /** Puntos liberados que aún nadie reasignó: min(liberados, disponibles). */
  liberadosPendientes: Prisma.Decimal;
}

export function resumirCategoria(puntosCategoria: Prisma.Decimal | string | number, ponderaciones: PonderacionParaCalculo[]): ResumenCategoria {
  const puntos = new Prisma.Decimal(puntosCategoria);
  const usados = sumarPuntos(ponderaciones.filter((p) => !p.invalidada).map((p) => p.puntos));
  const liberados = sumarPuntos(ponderaciones.filter((p) => p.invalidada).map((p) => p.puntos));
  const disponibles = puntos.minus(usados);
  const liberadosPendientes = Prisma.Decimal.max(Prisma.Decimal.min(liberados, disponibles), 0);
  return { puntos, usados, liberados, disponibles, liberadosPendientes };
}

/** Plan completo: toda categoría con los puntos usados iguales a los suyos y sin puntos liberados pendientes. */
export function planCompleto(categorias: ResumenCategoria[]): boolean {
  return categorias.length > 0 && categorias.every((c) => c.usados.equals(c.puntos) && c.liberadosPendientes.isZero());
}

export type ErrorAsignacion = { error: 'categoria-agotada' | 'excede-categoria'; disponibles: Prisma.Decimal };

/**
 * ¿Caben `puntosNuevos` en una categoría? `disponibles` ya debe descontar lo demás (al editar, sin contar la propia ponderación).
 * Agotada: no queda nada; excede: queda algo pero menos de lo pedido.
 */
export function comprobarAsignacion(disponibles: Prisma.Decimal, puntosNuevos: Prisma.Decimal | string | number): ErrorAsignacion | null {
  if (disponibles.lte(0)) return { error: 'categoria-agotada', disponibles: Prisma.Decimal.max(disponibles, 0) };
  if (new Prisma.Decimal(puntosNuevos).gt(disponibles)) return { error: 'excede-categoria', disponibles };
  return null;
}

/** D-265: puntos mayores que 0 y hasta 100, con a lo sumo 2 decimales. */
export function puntosValidos(puntos: Prisma.Decimal | string | number): boolean {
  const p = new Prisma.Decimal(puntos);
  return p.gt(0) && p.lte(100) && p.decimalPlaces() <= 2;
}

// ================================================================================ cálculo provisional (§12.3, §12.4, §12.9; D-268…D-271, P1)

/** D-271: la nota de la asignatura se redondea a 2 decimales, mitad hacia arriba. */
export function redondearNota(nota: Prisma.Decimal): Prisma.Decimal {
  return nota.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

/** La nota de un integrante en una actividad: su ajuste individual si lo tiene (D-167), si no la resultante (misma regla que `notaDeIntegrante`). */
export function notaDeActividad(nota: Prisma.Decimal | string | number, notaAjustada: Prisma.Decimal | string | number | null): Prisma.Decimal {
  return new Prisma.Decimal(notaAjustada ?? nota);
}

/** La nota de un estudiante en una evaluación: la del intento que cuenta; «No rendida» vale 0. */
export function notaDeEvaluacion(c: { noRendida: boolean; nota: Prisma.Decimal | string | number }): Prisma.Decimal {
  return c.noRendida ? new Prisma.Decimal(0) : new Prisma.Decimal(c.nota);
}

/** Aporte de un elemento a la nota de la asignatura: nota × puntos / 100 (exacto, sin redondear). */
export function aporteDe(nota: Prisma.Decimal, puntos: Prisma.Decimal | string | number): Prisma.Decimal {
  return nota.times(new Prisma.Decimal(puntos)).dividedBy(100);
}

export type MotivoSinNota = 'plan-incompleto' | 'pendientes';

/**
 * Nota de la asignatura: Σ aportes redondeada. Solo con el plan completo (si no, nula: `plan-incompleto`) y con todos los aportes conocidos
 * (un aporte nulo es un elemento pendiente, no un 0: `pendientes`).
 */
export function notaDeAsignatura(x: { planCompleto: boolean; aportes: Array<Prisma.Decimal | null> }): { nota: Prisma.Decimal | null; motivo: MotivoSinNota | null } {
  if (!x.planCompleto) return { nota: null, motivo: 'plan-incompleto' };
  const conocidos = x.aportes.filter((a): a is Prisma.Decimal => a !== null);
  if (conocidos.length !== x.aportes.length) return { nota: null, motivo: 'pendientes' };
  return { nota: redondearNota(sumarPuntos(conocidos)), motivo: null };
}

/** Aprobado: la nota (ya redondeada) es al menos la mínima (P3: `notaMinimaPara`). */
export function esAprobada(nota: Prisma.Decimal, notaMinima: number): boolean {
  return nota.gte(notaMinima);
}

/** P1: la redistribución de los puntos liberados no está decidida; la interfaz queda lista y solo existe `ninguna`. */
export interface EstrategiaRedistribucion {
  readonly codigo: 'ninguna';
  /** Puntos liberados que siguen sin reasignar tras aplicar la estrategia. */
  puntosSinReasignar(liberadosPendientes: Prisma.Decimal): Prisma.Decimal;
}

export const SIN_REDISTRIBUCION: EstrategiaRedistribucion = { codigo: 'ninguna', puntosSinReasignar: (liberados) => liberados };

export type CodigoPrecondicion = 'curso-no-admite' | 'plan-incompleto' | 'puntos-liberados' | 'elementos-sin-publicar' | 'por-revisar' | 'plazos-pendientes';

export interface ElementoRef {
  tipo: 'actividad' | 'evaluacion';
  id: string;
  titulo: string;
}

export interface MotivoPrecondicion {
  codigo: CodigoPrecondicion;
  texto: string;
  /** Cuántos elementos, revisiones o solicitudes afecta (nulo si no aplica). */
  cantidad: number | null;
  elementos: ElementoRef[];
}

export interface DatosPrecondiciones {
  /** D-269: solo En curso o Finalizado admiten el cierre. */
  cursoAdmite: boolean;
  etiquetaCurso: string;
  planCompleto: boolean;
  liberadosPendientes: Prisma.Decimal;
  estrategia?: EstrategiaRedistribucion;
  sinPublicar: ElementoRef[];
  /** Elementos de la asignatura con algo en la bandeja «Por revisar» y cuántas revisiones. */
  porRevisar: Array<{ elemento: ElementoRef; cantidad: number }>;
  /** Elementos ponderados con solicitudes de plazo pendientes o cierres efectivos futuros. */
  plazosPendientes: Array<{ elemento: ElementoRef; cantidad: number }>;
}

/** §12.4: lista de motivos que impiden cerrar, en orden estable. `puedeCerrar` es que no haya ninguno. */
export function precondicionesDeCierre(x: DatosPrecondiciones): { puedeCerrar: boolean; motivos: MotivoPrecondicion[] } {
  const motivos: MotivoPrecondicion[] = [];
  if (!x.cursoAdmite) {
    motivos.push({ codigo: 'curso-no-admite', texto: `Con el curso en estado «${x.etiquetaCurso}» no se pueden cerrar las calificaciones: solo En curso o Finalizado.`, cantidad: null, elementos: [] });
  }
  if (!x.planCompleto) {
    motivos.push({ codigo: 'plan-incompleto', texto: 'El plan de calificación no está completo: cada categoría debe usar todos sus puntos.', cantidad: null, elementos: [] });
  }
  const sinReasignar = (x.estrategia ?? SIN_REDISTRIBUCION).puntosSinReasignar(x.liberadosPendientes);
  if (sinReasignar.gt(0)) {
    motivos.push({
      codigo: 'puntos-liberados',
      texto: `Hay ${sinReasignar.toFixed(2)} puntos liberados sin reasignar; la redistribución automática está pendiente de definición institucional (§23).`,
      cantidad: null,
      elementos: [],
    });
  }
  if (x.sinPublicar.length) {
    motivos.push({ codigo: 'elementos-sin-publicar', texto: `${x.sinPublicar.length} elemento(s) ponderado(s) con calificaciones sin publicar.`, cantidad: x.sinPublicar.length, elementos: x.sinPublicar });
  }
  if (x.porRevisar.length) {
    const total = x.porRevisar.reduce((s, r) => s + r.cantidad, 0);
    motivos.push({ codigo: 'por-revisar', texto: `${total} elemento(s) por revisar en la bandeja «Por revisar».`, cantidad: total, elementos: x.porRevisar.map((r) => r.elemento) });
  }
  if (x.plazosPendientes.length) {
    const total = x.plazosPendientes.reduce((s, r) => s + r.cantidad, 0);
    motivos.push({ codigo: 'plazos-pendientes', texto: `${total} solicitud(es) de plazo pendiente(s) o plazo(s) todavía abierto(s) en elementos ponderados.`, cantidad: total, elementos: x.plazosPendientes.map((r) => r.elemento) });
  }
  return { puedeCerrar: motivos.length === 0, motivos };
}

// ================================================================================ promedio final del curso (§12.8; D-387, D-418)

export type MotivoSinPromedio = 'sin-asignaturas' | 'asignaturas-sin-publicar';

export interface ResultadoCurso {
  /** Promedio simple de las notas finales publicadas, 2 decimales (mitad hacia arriba); `null` si aún no hay promedio. */
  promedio: Prisma.Decimal | null;
  /** D-387 (opción B): aprobado solo si TODAS las asignaturas están aprobadas; `null` mientras no haya promedio. */
  aprobado: boolean | null;
  motivo: MotivoSinPromedio | null;
  /** Asignaturas con cierre publicado y resultado de la matrícula (n de m). */
  publicadas: number;
  total: number;
}

/**
 * Promedio final del curso (D-387, D-418). `asignaturas` trae una entrada por asignatura del curso: su resultado publicado o `null` si aún
 * no tiene (sin cierre publicado o sin resultado de la matrícula). Se promedian las notas finales ya redondeadas (D-271); la aprobación de
 * cada asignatura es la guardada en su cierre (con la nota mínima de entonces), no se recalcula.
 */
export function promedioFinalCurso(asignaturas: Array<{ notaFinal: Prisma.Decimal | string | number; aprobado: boolean } | null>): ResultadoCurso {
  const total = asignaturas.length;
  const publicadas = asignaturas.filter((a) => a !== null) as Array<{ notaFinal: Prisma.Decimal | string | number; aprobado: boolean }>;
  if (total === 0) return { promedio: null, aprobado: null, motivo: 'sin-asignaturas', publicadas: 0, total: 0 };
  if (publicadas.length < total) return { promedio: null, aprobado: null, motivo: 'asignaturas-sin-publicar', publicadas: publicadas.length, total };
  const suma = sumarPuntos(publicadas.map((a) => new Prisma.Decimal(a.notaFinal)));
  return { promedio: redondearNota(suma.dividedBy(total)), aprobado: publicadas.every((a) => a.aprobado), motivo: null, publicadas: publicadas.length, total };
}

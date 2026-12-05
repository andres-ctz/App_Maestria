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

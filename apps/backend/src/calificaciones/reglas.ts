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

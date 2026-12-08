/**
 * Tamaño máximo por archivo en MB. Debe coincidir con `ARCHIVO_TAMANO_MAXIMO_MB` del backend (que lo aplica de verdad);
 * aquí solo sirve para avisar antes de enviar y para dimensionar las subidas. Se lee de `NEXT_PUBLIC_ARCHIVO_TAMANO_MAXIMO_MB`
 * (entero de 1 a 100; si falta o no es válido, 20).
 */
export function leerTamanoMaximoMb(valor: string | undefined): number {
  const n = Number(valor)
  return Number.isInteger(n) && n >= 1 && n <= 100 ? n : 20
}

export const TAMANO_MAXIMO_MB = leerTamanoMaximoMb(process.env.NEXT_PUBLIC_ARCHIVO_TAMANO_MAXIMO_MB)

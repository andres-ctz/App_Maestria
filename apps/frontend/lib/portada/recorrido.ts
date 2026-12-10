/** Lógica del recorrido «Cómo postular»: qué paso está activo según el clic, los botones o el desplazamiento. */

/** Mantiene el índice dentro de 0…total-1. */
export function limitarPaso(indice: number, total: number): number {
  if (total <= 0) return 0
  return Math.min(Math.max(Math.trunc(indice), 0), total - 1)
}

/** Paso anterior (-1) o siguiente (+1); no da la vuelta. */
export function moverPaso(actual: number, total: number, delta: number): number {
  return limitarPaso(actual + delta, total)
}

/** Paso que corresponde a un progreso de 0 a 1: cada paso ocupa un tramo igual del recorrido. */
export function pasoPorProgreso(progreso: number, total: number): number {
  if (!Number.isFinite(progreso)) return 0
  return limitarPaso(Math.floor(progreso * total), total)
}

/** Progreso (0 a 1) al que hay que llevar la página para que el paso `indice` quede activo, en el centro de su tramo. */
export function progresoParaPaso(indice: number, total: number): number {
  return (limitarPaso(indice, total) + 0.5) / Math.max(total, 1)
}

/**
 * Progreso del desplazamiento dentro de una pista con contenido fijo (`sticky`).
 * `arriba` es la posición de la pista respecto de la ventana; `tope` es donde se fija el contenido; el recorrido útil es
 * la altura de la pista menos la del contenido fijo.
 */
export function progresoDePista(arriba: number, altoPista: number, altoFijo: number, tope: number): number {
  const recorrido = altoPista - altoFijo
  if (recorrido <= 0) return 0
  return Math.min(Math.max((tope - arriba) / recorrido, 0), 1)
}

/** Clave de tecla de flecha → desplazamiento de paso (la flecha arriba/abajo no cambia de paso en una fila horizontal). */
export function deltaDeTeclaPaso(tecla: string): -1 | 1 | null {
  if (tecla === "ArrowLeft") return -1
  if (tecla === "ArrowRight") return 1
  return null
}

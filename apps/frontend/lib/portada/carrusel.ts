/** Lógica de los carruseles de la portada, sin DOM: qué diapositiva es la actual y qué hace cada tecla. */

/** Índice de la diapositiva cuyo inicio queda más cerca del desplazamiento actual. */
export function indiceMasCercano(desplazamiento: number, inicios: number[]): number {
  let mejor = 0
  let distancia = Infinity
  inicios.forEach((inicio, i) => {
    const d = Math.abs(inicio - desplazamiento)
    if (d < distancia) {
      distancia = d
      mejor = i
    }
  })
  return mejor
}

/** Diapositiva destino al mover `delta`; con `circular` da la vuelta, si no se detiene en los extremos. */
export function indiceDestino(actual: number, total: number, delta: number, circular = false): number {
  if (total <= 0) return 0
  const nuevo = actual + delta
  if (circular) return ((nuevo % total) + total) % total
  return Math.min(Math.max(nuevo, 0), total - 1)
}

export type AccionTecla = { tipo: "mover"; delta: -1 | 1 } | { tipo: "inicio" } | { tipo: "fin" }

/** Teclas del carrusel: flechas horizontales, Inicio y Fin. */
export function accionDeTecla(tecla: string): AccionTecla | null {
  switch (tecla) {
    case "ArrowLeft":
      return { tipo: "mover", delta: -1 }
    case "ArrowRight":
      return { tipo: "mover", delta: 1 }
    case "Home":
      return { tipo: "inicio" }
    case "End":
      return { tipo: "fin" }
    default:
      return null
  }
}

/** Con el carrusel en el extremo, ¿se puede ir hacia un lado? (margen de 2 px por el redondeo de subpíxeles) */
export function limitesDeDesplazamiento(desplazamiento: number, visible: number, total: number): { anterior: boolean; siguiente: boolean } {
  return { anterior: desplazamiento > 2, siguiente: desplazamiento + visible < total - 2 }
}

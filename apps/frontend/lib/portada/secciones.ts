/** Secciones de la portada que enlaza su barra de navegación. */
export const seccionesPortada = [
  { id: "institucion", etiqueta: "Institución" },
  { id: "convocatorias", etiqueta: "Convocatorias" },
  { id: "como-postular", etiqueta: "Cómo postular" },
  { id: "preguntas", etiqueta: "Preguntas" },
] as const

export type IdSeccion = (typeof seccionesPortada)[number]["id"]

/**
 * Sección visible: la última cuyo borde superior ya pasó la línea de lectura (`umbral`, en px desde el borde superior de la
 * ventana). Si todavía no se llegó a ninguna (la portada, arriba), no hay sección activa.
 */
export function seccionActiva(posiciones: { id: string; arriba: number }[], umbral: number): string | null {
  let activa: string | null = null
  for (const p of posiciones) if (p.arriba <= umbral) activa = p.id
  return activa
}

/** Secciones que no están en la barra pero cortan la cuenta: pasada una de ellas, ningún enlace queda marcado. */
export const seccionesSinEnlace = ["testimonios"] as const

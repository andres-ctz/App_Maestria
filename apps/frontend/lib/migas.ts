/** Etiquetas de las migas de pan para segmentos que son identificadores (cuid o UUID), sin llamar a la API. */

/** Un segmento «parece un id» si es un UUID o una cadena larga con dígitos (cuid); las palabras de las rutas nunca lo son. */
export function pareceId(segmento: string): boolean {
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(segmento)) return true
  return segmento.length >= 12 && /\d/.test(segmento) && /^[a-z0-9_-]+$/i.test(segmento)
}

const ETIQUETA_PADRE: Record<string, string> = {
  actividades: "Actividad",
  evaluaciones: "Evaluación",
  intentos: "Intento",
  estudiantes: "Estudiante",
  asignaturas: "Asignatura",
  cursos: "Curso",
  grupos: "Grupo",
  calificaciones: "Calificaciones",
  matriculas: "Matrícula",
  postulaciones: "Postulación",
  convocatorias: "Convocatoria",
  programas: "Programa",
  usuarios: "Usuario",
  auditoria: "Registro",
}

/** En las rutas del tutor el primer id es la asignatura y el segundo el elemento (actividad, evaluación). */
const POR_ASIGNATURA = new Set(["actividades", "evaluaciones", "grupos", "calificaciones"])

/** Etiqueta genérica del segmento `indice` si es un id; `undefined` si es una palabra. */
export function etiquetaId(segmentos: string[], indice: number): string | undefined {
  if (!pareceId(segmentos[indice])) return undefined
  let k = 1
  let j = indice - 1
  while (j >= 0 && pareceId(segmentos[j])) {
    k++
    j--
  }
  const padre = j >= 0 ? segmentos[j] : ""
  if (segmentos[0] === "tutor" && POR_ASIGNATURA.has(padre)) return k === 1 ? "Asignatura" : (ETIQUETA_PADRE[padre] ?? "Detalle")
  if (k === 1) return ETIQUETA_PADRE[padre] ?? "Detalle"
  return "Detalle"
}

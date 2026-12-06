import { getEstudiante } from "@/lib/mock-data"
import type { ModoAuth } from "@/lib/auth/constants"

/**
 * Decide si «Mi curso» parte de datos de ejemplo: solo en modo demostración. Con el backend la página no toca
 * `lib/mock-data` (la matrícula y el seguimiento son reales) y, sin matrícula, muestra un estado vacío.
 */
export function estudianteDeEjemplo(modo: ModoAuth, cuentaId: string, buscar: typeof getEstudiante = getEstudiante) {
  return modo === "demo" ? (buscar(cuentaId) ?? null) : null
}

/** Primer nombre de la cuenta para el saludo. */
export const primerNombre = (nombre: string) => nombre.trim().split(/\s+/)[0] || "estudiante"

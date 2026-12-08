/**
 * Nota mínima de aprobación en la escala institucional de 0 a 100 (D-014, D-015). Es la misma constante que usa el frontend
 * (`apps/frontend/lib/config/calificaciones.ts`); sigue pendiente confirmar si puede variar por programa o asignatura.
 */
export const NOTA_MINIMA_APROBACION = 70;

/**
 * Nota mínima de aprobación de una asignatura. P3 sigue pendiente (puede variar por programa): hasta que se decida devuelve la constante
 * institucional. Cada cierre deberá guardar la nota mínima que usó.
 */
export function notaMinimaPara(_asignaturaId: string): number {
  return NOTA_MINIMA_APROBACION;
}

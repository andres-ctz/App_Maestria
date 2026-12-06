import type { EstadoConvocatoria } from '../generated/prisma/client.js';

/** Estado del curso, derivado del estado de su convocatoria (D-077). No se guarda. */
export type EstadoCurso = 'en_preparacion' | 'en_curso' | 'finalizado' | 'suspendido' | 'cancelado';

export const ETIQUETA_ESTADO_CURSO: Record<EstadoCurso, string> = {
  en_preparacion: 'En preparación',
  en_curso: 'En curso',
  finalizado: 'Finalizado',
  suspendido: 'Suspendido',
  cancelado: 'Cancelado',
};

/** Estados de convocatoria que corresponden a cada estado de curso (también sirve para filtrar). */
export const CONVOCATORIAS_POR_ESTADO_CURSO: Record<EstadoCurso, EstadoConvocatoria[]> = {
  en_preparacion: ['borrador', 'programada', 'abierta', 'preparacion'],
  en_curso: ['en_curso'],
  finalizado: ['cerrada'],
  suspendido: ['suspendida'],
  cancelado: ['cancelada'],
};

export function estadoDeCurso(estado: EstadoConvocatoria): EstadoCurso {
  switch (estado) {
    case 'borrador':
    case 'programada':
    case 'abierta':
    case 'preparacion':
      return 'en_preparacion';
    case 'en_curso':
      return 'en_curso';
    case 'cerrada':
      return 'finalizado';
    case 'suspendida':
      return 'suspendido';
    case 'cancelada':
      return 'cancelado';
  }
}

/**
 * Cuánto se puede editar la estructura según el estado de la convocatoria (D-080):
 * - `libre`: crear, renombrar, ordenar, mover y quitar.
 * - `parcial` (En curso): solo crear y editar nombre, descripción y orden; no se quita ni se mueve.
 * - `lectura`: cerrada, cancelada y suspendida; la estructura no se toca.
 */
export type EdicionEstructura = 'libre' | 'parcial' | 'lectura';

export function edicionDeEstructura(estado: EstadoConvocatoria): EdicionEstructura {
  switch (estado) {
    case 'borrador':
    case 'programada':
    case 'abierta':
    case 'preparacion':
      return 'libre';
    case 'en_curso':
      return 'parcial';
    case 'cerrada':
    case 'cancelada':
    case 'suspendida':
      return 'lectura';
  }
}

/** D-094 y D-100: en un curso Finalizado el tutor ve las matrículas Finalizadas; si no, las Vigentes. */
export function matriculasVisibles(estado: string): 'vigente' | 'finalizada' {
  return estado === 'finalizado' ? 'finalizada' : 'vigente';
}

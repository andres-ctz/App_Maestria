import type { IndicadoresMatricula } from './indicadores.service.js';

/**
 * Riesgo académico (§13.3, §13.4): estructura PREPARADA e inactiva. Los umbrales, criterios y frecuencia son una decisión pendiente del
 * Documento Maestro (§23): aquí no se define ninguno. El registro de criterios vigentes está VACÍO y no hay forma de editarlo por la API (§13.4).
 */
export type NivelRiesgo = 'bajo' | 'medio' | 'alto';

export interface ResultadoRiesgo {
  nivel: NivelRiesgo;
  explicacion: string;
}

/** Criterios versionados: función pura de los indicadores factuales (fase C). `null`: sin base para evaluar a esa matrícula. */
export interface CriteriosRiesgo {
  version: string;
  evaluar(indicadores: IndicadoresMatricula): ResultadoRiesgo | null;
}

/** Criterios vigentes: ninguno hasta que la institución los defina (equivalente a SIN_REDISTRIBUCION en calificaciones/reglas.ts). */
export const CRITERIOS_RIESGO_VIGENTES: CriteriosRiesgo | null = null;

export const RIESGO_PENDIENTE = { estado: 'pendiente-definicion-institucional', nivel: null } as const;

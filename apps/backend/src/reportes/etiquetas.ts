import type { EstadoAsignacion, EstadoCatalogo, EstadoMatricula, EstadoOferta, EstadoPostulacion, Modalidad } from '../generated/prisma/client.js';

/** Nombres de los estados tal como aparecen en el Documento Maestro (mapa único de los reportes, §17). */
export const ETIQUETA_POSTULACION: Record<EstadoPostulacion, string> = {
  borrador: 'Borrador',
  recibida: 'Recibida',
  en_revision: 'En revisión',
  pendiente_correccion: 'Pendiente de corrección',
  validada: 'Validada',
  admitida: 'Admitida',
  no_admitida: 'No admitida',
  lista_espera: 'Lista de espera',
};

export const ETIQUETA_MATRICULA: Record<EstadoMatricula, string> = { vigente: 'Vigente', finalizada: 'Finalizada', retirada: 'Retirada' };
export const ETIQUETA_CATALOGO: Record<EstadoCatalogo, string> = { activo: 'Activo', inactivo: 'Inactivo' };
export const ETIQUETA_ASIGNACION: Record<EstadoAsignacion, string> = { activa: 'Activa', suspendida: 'Suspendida', finalizada: 'Finalizada' };
export const ETIQUETA_MODALIDAD: Record<Modalidad, string> = { presencial: 'Presencial', virtual: 'Virtual', hibrida: 'Híbrida' };
export const ETIQUETA_MODALIDAD_ACTIVIDAD = { individual: 'Individual', grupal: 'Grupal' } as const;
export const ETIQUETA_PUBLICACION = { borrador: 'Borrador', publicada: 'Publicada' } as const;
export const ETIQUETA_OFERTA: Record<EstadoOferta, string> = { pendiente: 'Pendiente', aceptada: 'Aceptada', rechazada: 'Rechazada', vencida: 'Vencida', anulada: 'Anulada' };

/** Situación de un documento obligatorio de una postulación (reporte «Documentos pendientes»). */
export const ETIQUETA_SITUACION_DOCUMENTO = { sin_archivo: 'Sin archivo', pendiente: 'Pendiente de revisión', rechazado: 'Rechazado' } as const;
export type SituacionDocumento = keyof typeof ETIQUETA_SITUACION_DOCUMENTO;

export const ETIQUETA_ORIGEN_CUPO = { directo: 'Directo', oferta: 'Oferta de vacante' } as const;

/** Opciones de filtro (`valor` y `etiqueta`) a partir de un mapa de etiquetas. */
export function opcionesDe(etiquetas: Record<string, string>, solo?: readonly string[]): { valor: string; etiqueta: string }[] {
  return Object.entries(etiquetas)
    .filter(([valor]) => !solo || solo.includes(valor))
    .map(([valor, etiqueta]) => ({ valor, etiqueta }));
}

import type { FechaHoraVista } from '../../comun/zona-horaria.js';
import type { IdentidadDocumentos } from '../../institucion/identidad.js';
import type { Columna } from '../definiciones.js';
import type { FilaReporte } from '../tipos.js';

export type FormatoExportacion = 'xlsx' | 'pdf';
export const FORMATOS_EXPORTACION: readonly FormatoExportacion[] = ['xlsx', 'pdf'];

/** Límites técnicos de filas por archivo (D-349). No son objetivos de rendimiento (§23). */
export const LIMITE_FILAS: Record<FormatoExportacion, number> = { xlsx: 10_000, pdf: 2_000 };

export const TIPO_MIME: Record<FormatoExportacion, string> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
};

/** Identificación del archivo (D-348, §17.3). */
export interface MetadatosExportacion {
  titulo: string;
  /** Id del evento de auditoría `reporte.exportado`. */
  identificador: string;
  generadoPor: string;
  rol: string;
  generadoEn: FechaHoraVista;
  alcance: string;
  /** Filtros aplicados con etiquetas legibles. */
  filtros: { etiqueta: string; valor: string }[];
  filas: number;
  pendientes: string[];
}

export interface DatosExportacion {
  meta: MetadatosExportacion;
  columnas: Columna[];
  filas: FilaReporte[];
  /** Identidad vigente al exportar (D-370). Sin ella el archivo sale sin cabecera institucional. */
  institucion?: IdentidadDocumentos;
}

/** Nombre de archivo (D-350): `reporte-<tipo>-<AAAAMMDD>-<HHmm>.<ext>`, hora de Guayaquil, solo ASCII y sin datos personales. */
export function nombreArchivo(tipo: string, generadoEn: FechaHoraVista, formato: FormatoExportacion): string {
  const [dia, hora] = generadoEn.local.split('T') as [string, string];
  return `reporte-${tipo}-${dia.replaceAll('-', '')}-${hora.replace(':', '')}.${formato}`;
}

/** Texto de una celda para el PDF: fechas DD/MM/AAAA, notas con 2 decimales y coma decimal (85,50). */
export function textoCelda(columna: Columna, valor: FilaReporte[string]): string {
  if (valor === null || valor === undefined) return '';
  if (typeof valor === 'number') return columna.tipo === 'nota' ? valor.toFixed(2).replace('.', ',') : String(valor);
  if (typeof valor === 'string') return valor;
  return valor.texto;
}

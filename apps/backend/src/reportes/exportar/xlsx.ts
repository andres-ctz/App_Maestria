import { NOMBRE_PRODUCTO_PREDETERMINADO } from '../../comun/marca.js';
import ExcelJS from 'exceljs';
import type { Columna } from '../definiciones.js';
import type { FilaReporte } from '../tipos.js';
import type { DatosExportacion } from './comun.js';
import { etiquetaZona } from '../../comun/zona-horaria.js';

/**
 * Evita la inyección de fórmulas (OWASP «CSV injection»): un texto que empieza por = + - @ tabulación o retorno de carro se guarda como
 * texto (cadena compartida, nunca `formula`) con formato de celda «@», sin apóstrofo visible. exceljs 4.4.0 no admite `quotePrefix`
 * (ni en sus tipos ni al escribir `styles.xml`), así que el formato de texto es la defensa disponible. Números y fechas no se tocan.
 */
export function empiezaComoFormula(texto: string): boolean {
  return /^[=+\-@\t\r]/.test(texto);
}

const FORMATO_TEXTO = '@';

const FORMATO_FECHA = 'dd/mm/yyyy';
const FORMATO_FECHA_HORA = 'dd/mm/yyyy hh:mm';

/** Instante UTC con los componentes de la fecha local: Excel no guarda zona, así que se escribe la hora de pared de Guayaquil. */
function comoFechaExcel(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(iso);
  if (!m) return null;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] ?? 0), Number(m[5] ?? 0)));
}

function valorCelda(columna: Columna, valor: FilaReporte[string]): { valor: ExcelJS.CellValue; formato?: string } {
  if (valor === null || valor === undefined) return { valor: null };
  if (typeof valor === 'number') return { valor, formato: columna.tipo === 'nota' ? '0.00' : undefined };
  if (typeof valor === 'string') return { valor, formato: empiezaComoFormula(valor) ? FORMATO_TEXTO : undefined };
  const fecha = comoFechaExcel(columna.tipo === 'fechaHora' && 'local' in valor ? valor.local : valor.iso);
  if (!fecha) return { valor: valor.texto, formato: empiezaComoFormula(valor.texto) ? FORMATO_TEXTO : undefined };
  return { valor: fecha, formato: columna.tipo === 'fechaHora' ? FORMATO_FECHA_HORA : FORMATO_FECHA };
}

/** XLSX con la hoja «Información» (D-348) y la hoja «Datos». Texto siempre como texto: nunca se escribe una fórmula. */
export async function generarXlsx(datos: DatosExportacion): Promise<Buffer> {
  const { meta, columnas, filas, institucion } = datos;
  const libro = new ExcelJS.Workbook();
  libro.creator = institucion?.nombre ?? NOMBRE_PRODUCTO_PREDETERMINADO;
  libro.created = new Date(meta.generadoEn.iso);

  const info = libro.addWorksheet('Información');
  info.columns = [{ width: 28 }, { width: 80 }];
  const lineas: [string, string | number][] = [
    ...(institucion ? ([['Institución', institucion.nombre], ...(institucion.unidad ? [['Unidad', institucion.unidad]] : [])] as [string, string][]) : []),
    ['Reporte', meta.titulo],
    ['Identificador de exportación', meta.identificador],
    ['Generado por', meta.generadoPor],
    ['Rol', meta.rol],
    [`Fecha y hora (${etiquetaZona()})`, meta.generadoEn.texto],
    ['Alcance', meta.alcance],
    ['Filtros aplicados', meta.filtros.length ? '' : 'Ninguno'],
    ...meta.filtros.map((f): [string, string] => [`   ${f.etiqueta}`, f.valor]),
    ['Número de filas', meta.filas],
    ...meta.pendientes.map((p): [string, string] => ['Aviso', p]),
  ];
  for (const [clave, valor] of lineas) {
    const fila = info.addRow([clave, valor]);
    for (const n of [1, 2]) if (typeof fila.getCell(n).value === 'string' && empiezaComoFormula(fila.getCell(n).value as string)) fila.getCell(n).numFmt = FORMATO_TEXTO;
    fila.getCell(1).font = { bold: true };
    fila.getCell(2).alignment = { wrapText: true, vertical: 'top', horizontal: 'left' };
  }

  const hoja = libro.addWorksheet('Datos', { views: [{ state: 'frozen', ySplit: 1 }] });
  hoja.columns = columnas.map((c) => ({ width: Math.min(50, Math.max(12, c.etiqueta.length + 2)) }));
  const cabecera = hoja.addRow(columnas.map((c) => c.etiqueta));
  cabecera.font = { bold: true };
  const anchos = columnas.map((c) => c.etiqueta.length + 2);
  for (const f of filas) {
    const fila = hoja.addRow([]);
    columnas.forEach((c, i) => {
      const { valor, formato } = valorCelda(c, f[c.clave] ?? null);
      const celda = fila.getCell(i + 1);
      celda.value = valor;
      if (formato) celda.numFmt = formato;
      const largo = typeof valor === 'string' ? valor.length : valor instanceof Date ? 16 : String(valor ?? '').length;
      if (largo + 2 > (anchos[i] ?? 0)) anchos[i] = largo + 2;
    });
  }
  columnas.forEach((_, i) => {
    hoja.getColumn(i + 1).width = Math.min(50, Math.max(10, anchos[i] ?? 10));
  });
  if (columnas.length) hoja.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columnas.length } };

  return Buffer.from(await libro.xlsx.writeBuffer());
}

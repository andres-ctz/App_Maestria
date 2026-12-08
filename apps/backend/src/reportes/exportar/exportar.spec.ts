import { inflateSync } from 'node:zlib';
import ExcelJS from 'exceljs';
import { fechaHoraVista } from '../../comun/zona-horaria.js';
import type { Columna } from '../definiciones.js';
import { LIMITE_FILAS, nombreArchivo, type DatosExportacion } from './comun.js';
import { generarPdf } from './pdf.js';
import { generarXlsx, empiezaComoFormula } from './xlsx.js';

const columnas: Columna[] = [
  { clave: 'nombre', etiqueta: 'Nombre', tipo: 'texto' },
  { clave: 'fecha', etiqueta: 'Fecha', tipo: 'fecha' },
  { clave: 'cuando', etiqueta: 'Cuándo', tipo: 'fechaHora' },
  { clave: 'nota', etiqueta: 'Nota', tipo: 'nota' },
  { clave: 'cantidad', etiqueta: 'Cantidad', tipo: 'entero' },
];

// 05/12/2026 23:30 en Guayaquil = 06/12/2026 04:30 UTC.
const generadoEn = fechaHoraVista(new Date('2026-12-06T04:30:00Z'));

const datos = (filas: DatosExportacion['filas'], cols: Columna[] = columnas): DatosExportacion => ({
  meta: {
    titulo: 'Reporte de prueba',
    identificador: 'evento-abc123',
    generadoPor: 'Rosa Salazar',
    rol: 'Administrador',
    generadoEn,
    alcance: 'Institucional',
    filtros: [{ etiqueta: 'Programa', valor: 'ZR1 · Programa de prueba' }],
    filas: filas.length,
    pendientes: ['Riesgo: pendiente de definición institucional.'],
  },
  columnas: cols,
  filas,
});

/** Texto del PDF: descomprime los flujos y decodifica las cadenas hexadecimales de las fuentes estándar. */
function textoDePdf(pdf: Buffer): string {
  const crudo = pdf.toString('latin1');
  let salida = '';
  for (const m of crudo.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let contenido: string;
    try {
      contenido = inflateSync(Buffer.from(m[1]!, 'latin1')).toString('latin1');
    } catch {
      contenido = m[1]!;
    }
    for (const h of contenido.matchAll(/<([0-9a-fA-F]+)>/g)) salida += Buffer.from(h[1]!, 'hex').toString('latin1');
    salida += '\n';
  }
  return salida;
}

describe('nombre de archivo (D-350)', () => {
  it('usa la hora de Guayaquil, no la UTC, y solo ASCII', () => {
    expect(nombreArchivo('postulaciones', generadoEn, 'xlsx')).toBe('reporte-postulaciones-20261205-2330.xlsx');
    expect(nombreArchivo('documentos-pendientes', generadoEn, 'pdf')).toBe('reporte-documentos-pendientes-20261205-2330.pdf');
  });

  it('los límites de filas son los de D-349', () => {
    expect(LIMITE_FILAS).toEqual({ xlsx: 10_000, pdf: 2_000 });
  });
});

describe('neutralizar fórmulas', () => {
  it('detecta los textos que empiezan por = + - @ tabulación o retorno de carro', () => {
    for (const peligroso of ['=1+1', '+SUMA(A1)', '-2+3', '@SUMA(1)', '\tcmd', '\rcmd']) expect(empiezaComoFormula(peligroso)).toBe(true);
    for (const seguro of ['Ana', 'a=b', '12', '']) expect(empiezaComoFormula(seguro)).toBe(false);
  });
});

describe('XLSX', () => {
  async function leer(buffer: Buffer) {
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(buffer as never);
    return libro;
  }

  it('tiene la hoja «Información» con la identificación y la hoja «Datos» con fechas reales y notas con 2 decimales', async () => {
    const buffer = await generarXlsx(
      datos([{ nombre: 'Ana Paredes', fecha: { iso: '2026-11-05', texto: '05/11/2026' }, cuando: fechaHoraVista(new Date('2026-12-06T04:30:00Z')), nota: 85.5, cantidad: 3 }]),
    );
    const libro = await leer(buffer);
    expect(libro.worksheets.map((h) => h.name)).toEqual(['Información', 'Datos']);
    const info = libro.getWorksheet('Información')!;
    const lineas = new Map<string, unknown>();
    info.eachRow((f) => lineas.set(String(f.getCell(1).value).trim(), f.getCell(2).value));
    expect(lineas.get('Reporte')).toBe('Reporte de prueba');
    expect(lineas.get('Identificador de exportación')).toBe('evento-abc123');
    expect(lineas.get('Generado por')).toBe('Rosa Salazar');
    expect(lineas.get('Rol')).toBe('Administrador');
    expect(lineas.get('Fecha y hora (hora de Ecuador)')).toBe('05/12/2026 23:30');
    expect(lineas.get('Alcance')).toBe('Institucional');
    expect(lineas.get('Programa')).toBe('ZR1 · Programa de prueba');
    expect(lineas.get('Número de filas')).toBe(1);

    const datosHoja = libro.getWorksheet('Datos')!;
    expect(datosHoja.getRow(1).values).toEqual([undefined, 'Nombre', 'Fecha', 'Cuándo', 'Nota', 'Cantidad']);
    const fila = datosHoja.getRow(2);
    expect(fila.getCell(2).value).toEqual(new Date('2026-11-05T00:00:00Z'));
    expect(fila.getCell(2).numFmt).toBe('dd/mm/yyyy');
    // La hora de pared de Guayaquil (05/12 23:30), no la de UTC.
    expect(fila.getCell(3).value).toEqual(new Date('2026-12-05T23:30:00Z'));
    expect(fila.getCell(3).numFmt).toBe('dd/mm/yyyy hh:mm');
    expect(fila.getCell(4).value).toBe(85.5);
    expect(fila.getCell(4).numFmt).toBe('0.00');
    expect(fila.getCell(5).value).toBe(3);
  });

  it('guarda como texto (sin apóstrofo visible) las fórmulas en los datos y en la información', async () => {
    const d = datos([{ nombre: '=HYPERLINK("http://x.example")', fecha: null, cuando: null, nota: null, cantidad: null }, { nombre: '@cmd', fecha: null, cuando: null, nota: null, cantidad: null }]);
    d.meta.generadoPor = '=1+1';
    const libro = await leer(await generarXlsx(d));
    const hoja = libro.getWorksheet('Datos')!;
    expect(hoja.getRow(2).getCell(1).value).toBe('=HYPERLINK("http://x.example")');
    expect(hoja.getRow(2).getCell(1).numFmt).toBe('@');
    expect(hoja.getRow(3).getCell(1).value).toBe('@cmd');
    expect(hoja.getRow(3).getCell(1).numFmt).toBe('@');
    expect(typeof hoja.getRow(2).getCell(1).value).toBe('string');
    let generado = '';
    libro.getWorksheet('Información')!.eachRow((f) => {
      if (f.getCell(1).value === 'Generado por') generado = String(f.getCell(2).value);
    });
    expect(generado).toBe('=1+1');
  });
});

describe('PDF', () => {
  it('empieza por %PDF y lleva el identificador, el título y «Página X de Y»', async () => {
    const pdf = await generarPdf(datos([{ nombre: 'Ana Paredes', fecha: { iso: '2026-11-05', texto: '05/11/2026' }, cuando: null, nota: 7, cantidad: 1 }]));
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
    const texto = textoDePdf(pdf);
    expect(texto).toContain('evento-abc123');
    expect(texto).toContain('Reporte de prueba');
    expect(texto).toContain('Rosa Salazar');
    expect(texto).toContain('05/12/2026 23:30');
    expect(texto).toContain('Ana Paredes');
    expect(texto).toContain('05/11/2026');
    expect(texto).toContain('7,00');
    expect(texto).toContain('Página 1 de 1');
  });

  it('con muchas filas pagina, repite la cabecera y numera «Página n de m»', async () => {
    const filas = Array.from({ length: 150 }, (_, i) => ({ nombre: `Persona ${i}`, fecha: null, cuando: null, nota: i, cantidad: i }));
    const pdf = await generarPdf(datos(filas));
    const paginas = (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;
    expect(paginas).toBeGreaterThan(2);
    const texto = textoDePdf(pdf);
    expect(texto).toContain(`Página ${paginas} de ${paginas}`);
    expect((texto.match(/Nombre/g) ?? []).length).toBe(paginas);
    expect(texto).toContain('Persona 149');
  });

  it('el pie con un nombre institucional de 150 caracteres no genera páginas extra ni se sale del ancho', async () => {
    const d = { ...datos([{ nombre: 'Ana Paredes', fecha: null, cuando: null, nota: 7, cantidad: 1 }]), institucion: { nombre: 'N'.repeat(150), unidad: null, textoDocumentos: null, logotipoPng: null } };
    const pdf = await generarPdf(d);
    expect((pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length).toBe(1);
    expect(textoDePdf(pdf)).not.toContain(' · Reporte de prueba · evento-abc123');
  });
});

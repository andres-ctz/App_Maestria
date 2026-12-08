import { inflateSync } from 'node:zlib';
import ExcelJS from 'exceljs';
import sharp from 'sharp';
import { fechaHoraVista } from '../comun/zona-horaria.js';
import { generarComprobante } from '../matriculas/comprobante.js';
import type { DatosExportacion } from '../reportes/exportar/comun.js';
import { generarPdf } from '../reportes/exportar/pdf.js';
import { generarXlsx } from '../reportes/exportar/xlsx.js';
import type { IdentidadDocumentos } from './identidad.js';

/** Texto del PDF: descomprime los flujos y decodifica las cadenas hexadecimales de las fuentes estándar. */
function textoDePdf(pdf: Buffer): string {
  let salida = '';
  for (const m of pdf.toString('latin1').matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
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

const imagenes = (pdf: Buffer) => pdf.toString('latin1').match(/\/Subtype \/Image/g)?.length ?? 0;

async function identidad(conLogotipo: boolean): Promise<IdentidadDocumentos> {
  return {
    nombre: 'Universidad Nacional de Prueba',
    unidad: 'Escuela de Posgrado',
    textoDocumentos: 'Documento emitido por el sistema de cursos preparatorios.',
    logotipoPng: conLogotipo ? await sharp({ create: { width: 400, height: 100, channels: 4, background: { r: 10, g: 60, b: 100, alpha: 1 } } }).png().toBuffer() : null,
  };
}

const comprobante = (institucion?: IdentidadDocumentos) =>
  generarComprobante({
    codigo: 'ABCDEFGH23456789',
    estudiante: { nombres: 'Valeria', apellidos: 'Gutiérrez', identificacion: '9900000009' },
    programa: 'Programa de prueba',
    convocatoria: 'Convocatoria de prueba',
    matriculadaEn: new Date('2026-12-05T15:00:00Z'),
    urlVerificacion: 'http://localhost:3000/verificar/ABCD-EFGH-2345-6789',
    zona: 'America/Guayaquil',
    institucion,
  });

const datos = (institucion?: IdentidadDocumentos): DatosExportacion => ({
  meta: {
    titulo: 'Reporte de prueba',
    identificador: 'evento-abc123',
    generadoPor: 'Rosa Salazar',
    rol: 'Administrador',
    generadoEn: fechaHoraVista(new Date('2026-12-06T04:30:00Z')),
    alcance: 'Institucional',
    filtros: [],
    filas: 1,
    pendientes: [],
  },
  columnas: [{ clave: 'nombre', etiqueta: 'Nombre', tipo: 'texto' }],
  filas: [{ nombre: 'Fila 1' }],
  institucion,
});

describe('identidad institucional en los documentos (D-370)', () => {
  it('el comprobante lleva logotipo, nombre, unidad y texto para documentos; el autor es la institución', async () => {
    const pdf = await comprobante(await identidad(true));
    const texto = textoDePdf(pdf);
    expect(texto).toContain('Universidad Nacional de Prueba');
    expect(texto).toContain('Escuela de Posgrado');
    expect(texto).toContain('Documento emitido por el sistema de cursos preparatorios.');
    expect(texto).toContain('Comprobante de matrícula');
    expect(imagenes(pdf)).toBeGreaterThan(imagenes(await comprobante(await identidad(false)))); // el QR y, además, el logotipo
    expect(pdf.toString('latin1')).toContain('obj\n(Universidad Nacional de Prueba)\nendobj'); // Author del diccionario de información
  });

  it('sin logotipo el comprobante lleva solo el nombre, y sin identidad sale como antes', async () => {
    const sinLogo = await comprobante(await identidad(false));
    expect(textoDePdf(sinLogo)).toContain('Universidad Nacional de Prueba');
    const sinIdentidad = await comprobante();
    expect(textoDePdf(sinIdentidad)).not.toContain('Universidad Nacional de Prueba');
    expect(textoDePdf(sinIdentidad)).toContain('Comprobante de matrícula');
  });

  it('un cambio posterior de la identidad no altera un comprobante ya generado, y uno nuevo lleva la identidad nueva', async () => {
    const antes = await comprobante(await identidad(false));
    const nueva = { ...(await identidad(false)), nombre: 'Instituto Nuevo de Prueba' };
    const despues = await comprobante(nueva);
    expect(textoDePdf(antes)).toContain('Universidad Nacional de Prueba');
    expect(textoDePdf(antes)).not.toContain('Instituto Nuevo');
    expect(textoDePdf(despues)).toContain('Instituto Nuevo de Prueba');
  });

  it('el PDF de un reporte lleva la cabecera con logotipo y el nombre en el pie', async () => {
    const pdf = await generarPdf(datos(await identidad(true)));
    const texto = textoDePdf(pdf);
    expect(texto).toContain('Universidad Nacional de Prueba');
    expect(texto).toContain('Escuela de Posgrado');
    expect(texto).toContain('Universidad Nacional de Prueba · Reporte de prueba · evento-abc123 · Página 1 de 1');
    expect(texto).toContain('Documento emitido por el sistema de cursos preparatorios.');
    expect(imagenes(pdf)).toBeGreaterThan(0);
    expect(textoDePdf(await generarPdf(datos()))).not.toContain('Universidad Nacional de Prueba');
  });

  it('el XLSX lleva nombre y unidad al inicio de la hoja «Información» y el nombre como creador', async () => {
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(await generarXlsx(datos(await identidad(true))));
    const hoja = libro.getWorksheet('Información')!;
    expect([hoja.getRow(1).getCell(1).value, hoja.getRow(1).getCell(2).value]).toEqual(['Institución', 'Universidad Nacional de Prueba']);
    expect([hoja.getRow(2).getCell(1).value, hoja.getRow(2).getCell(2).value]).toEqual(['Unidad', 'Escuela de Posgrado']);
    expect(hoja.getRow(3).getCell(1).value).toBe('Reporte');
    expect(libro.creator).toBe('Universidad Nacional de Prueba');
    const sin = new ExcelJS.Workbook();
    await sin.xlsx.load(await generarXlsx(datos()));
    expect(sin.getWorksheet('Información')!.getRow(1).getCell(1).value).toBe('Reporte');
  });
});

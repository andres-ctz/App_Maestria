import { NOMBRE_PRODUCTO_PREDETERMINADO } from '../../comun/marca.js';
import PDFDocument from 'pdfkit';
import { dibujarCabeceraInstitucional } from '../../institucion/identidad.js';
import type { Columna } from '../definiciones.js';
import { textoCelda, type DatosExportacion } from './comun.js';
import { etiquetaZona } from '../../comun/zona-horaria.js';

const MARGEN = 36;
const TAMANO_TEXTO = 7.5;
const RELLENO = 3;
/** A partir de este número de columnas la página sale en horizontal. */
const COLUMNAS_PARA_HORIZONTAL = 6;

/** Peso relativo de una columna según su tipo y el largo de sus textos (acotado: ninguna columna acapara la tabla). */
function pesos(columnas: Columna[], filas: DatosExportacion['filas']): number[] {
  return columnas.map((c) => {
    if (c.tipo === 'fecha') return 9;
    if (c.tipo === 'fechaHora') return 12;
    if (c.tipo === 'entero' || c.tipo === 'nota') return 7;
    const muestra = filas.slice(0, 200).map((f) => textoCelda(c, f[c.clave] ?? null).length);
    const medio = muestra.length ? muestra.reduce((a, b) => a + b, 0) / muestra.length : 0;
    return Math.min(30, Math.max(8, c.etiqueta.length * 0.8, medio));
  });
}

/**
 * PDF (A4, Helvetica): cabecera de identificación en la primera página (D-348), tabla con la cabecera repetida en cada página y
 * pie «<título> · <identificador> · Página n de m». Horizontal si hay muchas columnas.
 */
export async function generarPdf(datos: DatosExportacion): Promise<Buffer> {
  const { meta, columnas, filas, institucion } = datos;
  const doc = new PDFDocument({
    size: 'A4',
    layout: columnas.length > COLUMNAS_PARA_HORIZONTAL ? 'landscape' : 'portrait',
    margin: MARGEN,
    bufferPages: true,
    info: { Title: meta.titulo, Author: institucion?.nombre ?? NOMBRE_PRODUCTO_PREDETERMINADO, Subject: `Exportación ${meta.identificador}` },
  });
  const trozos: Buffer[] = [];
  doc.on('data', (t: Buffer) => trozos.push(t));
  const terminado = new Promise<Buffer>((resolver, rechazar) => {
    doc.on('end', () => resolver(Buffer.concat(trozos)));
    doc.on('error', rechazar);
  });

  const ancho = doc.page.width - MARGEN * 2;
  const limiteInferior = () => doc.page.height - MARGEN - 18;

  // Cabecera institucional (D-370) e identificación del reporte (D-348).
  const yTitulo = institucion ? dibujarCabeceraInstitucional(doc, institucion, MARGEN, MARGEN, ancho) : MARGEN;
  doc.font('Helvetica-Bold').fontSize(15).text(meta.titulo, MARGEN, yTitulo, { width: ancho });
  doc.moveDown(0.3).font('Helvetica').fontSize(8.5);
  const datosMeta: [string, string][] = [
    ['Identificador de exportación', meta.identificador],
    ['Generado por', `${meta.generadoPor} (${meta.rol})`],
    [`Fecha y hora (${etiquetaZona()})`, meta.generadoEn.texto],
    ['Alcance', meta.alcance],
    ['Filtros aplicados', meta.filtros.length ? meta.filtros.map((f) => `${f.etiqueta}: ${f.valor}`).join(' · ') : 'Ninguno'],
    ['Número de filas', String(meta.filas)],
    ...meta.pendientes.map((p): [string, string] => ['Aviso', p]),
  ];
  for (const [clave, valor] of datosMeta) {
    doc.font('Helvetica-Bold').text(`${clave}: `, { continued: true, width: ancho }).font('Helvetica').text(valor, { width: ancho });
  }
  doc.moveDown(0.8);

  // Tabla.
  const p = pesos(columnas, filas);
  const suma = p.reduce((a, b) => a + b, 0) || 1;
  const anchos = p.map((x) => (x / suma) * ancho);
  const x0 = (i: number) => MARGEN + anchos.slice(0, i).reduce((a, b) => a + b, 0);

  const altoFila = (textos: string[], negrita: boolean) => {
    doc.font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(TAMANO_TEXTO);
    return Math.max(...textos.map((t, i) => doc.heightOfString(t, { width: (anchos[i] ?? 10) - RELLENO * 2 })), TAMANO_TEXTO) + RELLENO * 2;
  };
  const dibujarFila = (textos: string[], y: number, alto: number, cabecera: boolean) => {
    if (cabecera) doc.save().rect(MARGEN, y, ancho, alto).fill('#e5e7eb').restore();
    doc.fillColor('#111827').font(cabecera ? 'Helvetica-Bold' : 'Helvetica').fontSize(TAMANO_TEXTO);
    textos.forEach((t, i) => doc.text(t, x0(i) + RELLENO, y + RELLENO, { width: (anchos[i] ?? 10) - RELLENO * 2, lineBreak: true }));
    doc.save().lineWidth(0.3).strokeColor('#9ca3af').moveTo(MARGEN, y + alto).lineTo(MARGEN + ancho, y + alto).stroke().restore();
  };

  const etiquetas = columnas.map((c) => c.etiqueta);
  let y = doc.y;
  const cabecera = () => {
    const alto = altoFila(etiquetas, true);
    dibujarFila(etiquetas, y, alto, true);
    y += alto;
  };
  if (y + altoFila(etiquetas, true) + 20 > limiteInferior()) {
    doc.addPage();
    y = MARGEN;
  }
  cabecera();
  for (const fila of filas) {
    const textos = columnas.map((c) => textoCelda(c, fila[c.clave] ?? null));
    const alto = altoFila(textos, false);
    if (y + alto > limiteInferior()) {
      doc.addPage();
      y = MARGEN;
      cabecera();
    }
    dibujarFila(textos, y, alto, false);
    y += alto;
  }
  if (!filas.length) {
    doc.font('Helvetica-Oblique').fontSize(9).text('Sin filas con estos filtros.', MARGEN, y + 6, { width: ancho });
  }

  // Pie en todas las páginas: se escribe sobre el margen inferior sin provocar otra página.
  const { start, count } = doc.bufferedPageRange();
  for (let i = start; i < start + count; i += 1) {
    doc.switchToPage(i);
    const inferior = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    const prefijo = institucion ? `${institucion.nombre} · ` : '';
    doc.font('Helvetica').fontSize(7.5).fillColor('#4b5563').text(`${prefijo}${meta.titulo} · ${meta.identificador} · Página ${i - start + 1} de ${count}`, MARGEN, doc.page.height - MARGEN + 6, {
      width: ancho,
      height: 9,
      align: 'center',
      ellipsis: true,
    });
    if (institucion?.textoDocumentos) {
      doc.text(institucion.textoDocumentos, MARGEN, doc.page.height - MARGEN + 16, { width: ancho, height: 9, align: 'center', ellipsis: true });
    }
    doc.page.margins.bottom = inferior;
  }
  doc.end();
  return terminado;
}

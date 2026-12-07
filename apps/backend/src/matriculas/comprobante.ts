import { NOMBRE_PRODUCTO_PREDETERMINADO, SUBTITULO_COMPROBANTE } from '../comun/marca.js';
import { randomBytes } from 'node:crypto';
import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { dibujarCabeceraInstitucional, type IdentidadDocumentos } from '../institucion/identidad.js';

/** Alfabeto Crockford en mayúsculas: sin I, L, O ni U (se confunden con 1, 0 y V). */
const ALFABETO = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const LARGO_CODIGO = 16;
const FORMATO_CODIGO = /^[0-9A-HJKMNP-TV-Z]{16}$/;

/**
 * Código aleatorio de verificación (D-066): 80 bits de `crypto.randomBytes`, 16 caracteres
 * Crockford. Se guarda sin guiones; `formatearCodigo` lo muestra en grupos de 4.
 */
export function nuevoCodigo(): string {
  const bytes = randomBytes(10);
  let acumulado = 0n;
  for (const b of bytes) acumulado = (acumulado << 8n) | BigInt(b);
  let codigo = '';
  for (let i = 0; i < LARGO_CODIGO; i += 1) {
    codigo = ALFABETO[Number(acumulado & 31n)]! + codigo;
    acumulado >>= 5n;
  }
  return codigo;
}

export function formatearCodigo(codigo: string): string {
  return codigo.match(/.{1,4}/g)?.join('-') ?? codigo;
}

/** Quita guiones y espacios, pasa a mayúsculas y aplica las equivalencias de Crockford (O→0, I y L→1). */
export function normalizarCodigo(entrada: string): string {
  return entrada
    .replace(/[\s-]/g, '')
    .toUpperCase()
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
}

export function codigoValido(normalizado: string): boolean {
  return FORMATO_CODIGO.test(normalizado);
}

export function formatoFecha(fecha: Date, zona: string): string {
  return new Intl.DateTimeFormat('es-EC', { timeZone: zona, day: '2-digit', month: '2-digit', year: 'numeric' }).format(fecha);
}

export interface DatosComprobante {
  /** Código sin guiones. */
  codigo: string;
  estudiante: { nombres: string; apellidos: string; identificacion: string };
  programa: string;
  convocatoria: string;
  matriculadaEn: Date;
  urlVerificacion: string;
  zona: string;
  /** Identidad vigente al generarse (D-370). Sin ella el comprobante sale sin cabecera institucional. */
  institucion?: IdentidadDocumentos;
}

/** Comprobante de matrícula en PDF (A4, Helvetica) con QR hacia la verificación pública (D-066, D-022). */
export async function generarComprobante(datos: DatosComprobante): Promise<Buffer> {
  const qr = await QRCode.toBuffer(datos.urlVerificacion, { type: 'png', margin: 1, width: 240, errorCorrectionLevel: 'M' });
  const doc = new PDFDocument({
    size: 'A4',
    margin: 56,
    info: { Title: 'Comprobante de matrícula', Author: datos.institucion?.nombre ?? NOMBRE_PRODUCTO_PREDETERMINADO, Subject: `Matrícula ${formatearCodigo(datos.codigo)}` },
  });
  const partes: Buffer[] = [];
  const fin = new Promise<Buffer>((resolver, rechazar) => {
    doc.on('data', (p: Buffer) => partes.push(p));
    doc.on('end', () => resolver(Buffer.concat(partes)));
    doc.on('error', rechazar);
  });

  if (datos.institucion) doc.y = dibujarCabeceraInstitucional(doc, datos.institucion, 56, 56, doc.page.width - 112);
  doc.font('Helvetica-Bold').fontSize(20).fillColor('#000000').text('Comprobante de matrícula', 56, doc.y, { align: 'center', width: doc.page.width - 112 });
  doc.moveDown(0.3).font('Helvetica').fontSize(11).fillColor('#555555').text(SUBTITULO_COMPROBANTE, { align: 'center' });
  doc.moveDown(2).fillColor('#000000');

  const campo = (etiqueta: string, valor: string) => {
    doc.font('Helvetica').fontSize(9).fillColor('#555555').text(etiqueta.toUpperCase());
    doc.font('Helvetica-Bold').fontSize(13).fillColor('#000000').text(valor);
    doc.moveDown(0.8);
  };
  campo('Estudiante', `${datos.estudiante.nombres} ${datos.estudiante.apellidos}`);
  campo('Identificación', datos.estudiante.identificacion);
  campo('Programa', datos.programa);
  campo('Convocatoria', datos.convocatoria);
  campo('Fecha de matrícula', formatoFecha(datos.matriculadaEn, datos.zona));
  campo('Código de verificación', formatearCodigo(datos.codigo));

  doc.moveDown(1);
  const y = doc.y;
  doc.image(qr, 56, y, { width: 110 });
  doc
    .font('Helvetica')
    .fontSize(10)
    .fillColor('#333333')
    .text('Escanea el código QR o abre el enlace para comprobar que esta matrícula es auténtica. La verificación no muestra datos personales.', 180, y + 6, { width: 360 })
    .moveDown(0.5)
    .fontSize(9)
    .fillColor('#555555')
    .text(datos.urlVerificacion, { width: 360 });

  if (datos.institucion?.textoDocumentos) {
    // Pie: se escribe sobre el margen inferior sin provocar otra página.
    const inferior = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(8).fillColor('#4b5563').text(datos.institucion.textoDocumentos, 56, doc.page.height - 56 - 12, { width: doc.page.width - 112, align: 'center', height: 24, ellipsis: true });
    doc.page.margins.bottom = inferior;
  }

  doc.end();
  return fin;
}

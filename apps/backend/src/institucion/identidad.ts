import type PDFDocument from 'pdfkit';

/** Identidad institucional que llevan los documentos al generarse (§3.1, D-370). */
export interface IdentidadDocumentos {
  nombre: string;
  unidad: string | null;
  textoDocumentos: string | null;
  /** PNG derivado (máx. 512×512) o `null` si no hay logotipo. */
  logotipoPng: Buffer | null;
}

/** Alto máximo del logotipo en los PDF, en puntos (D-370). */
export const ALTO_LOGOTIPO_PDF = 48;
const ANCHO_MAXIMO_LOGOTIPO_PDF = 150;

/**
 * Dibuja la cabecera institucional (logotipo, nombre y unidad) desde `(x, y)` y devuelve la `y` donde sigue el contenido.
 * El logotipo conserva sus proporciones: cabe en 48 pt de alto.
 */
export function dibujarCabeceraInstitucional(doc: InstanceType<typeof PDFDocument>, identidad: IdentidadDocumentos, x: number, y: number, ancho: number): number {
  let xTexto = x;
  let alto = 0;
  if (identidad.logotipoPng) {
    try {
      doc.image(identidad.logotipoPng, x, y, { fit: [ANCHO_MAXIMO_LOGOTIPO_PDF, ALTO_LOGOTIPO_PDF] });
      // Dimensiones del PNG (cabecera IHDR) para colocar el texto a su derecha.
      const ancho0 = identidad.logotipoPng.readUInt32BE(16);
      const alto0 = identidad.logotipoPng.readUInt32BE(20);
      const escala = Math.min(ANCHO_MAXIMO_LOGOTIPO_PDF / ancho0, ALTO_LOGOTIPO_PDF / alto0);
      xTexto = x + ancho0 * escala + 10;
      alto = alto0 * escala;
    } catch {
      // Un logotipo ilegible no impide emitir el documento.
    }
  }
  doc.fillColor('#111827').font('Helvetica-Bold').fontSize(12).text(identidad.nombre, xTexto, y + 2, { width: x + ancho - xTexto });
  if (identidad.unidad) doc.font('Helvetica').fontSize(9).fillColor('#4b5563').text(identidad.unidad, xTexto, doc.y, { width: x + ancho - xTexto });
  const finTexto = doc.y;
  const fin = Math.max(y + alto, finTexto) + 8;
  doc.save().lineWidth(0.5).strokeColor('#9ca3af').moveTo(x, fin).lineTo(x + ancho, fin).stroke().restore();
  doc.fillColor('#000000');
  return fin + 10;
}

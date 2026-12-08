/**
 * Validación de archivos (§15.2, §15.3): extensión permitida, tipo MIME coherente y firma real del
 * contenido. El tamaño (D-049) y el antivirus (D-050) se comprueban en ArchivosService.
 */

import { DECLARACION_XML } from '../institucion/svg.js';

export const FORMATOS = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'jpg', 'jpeg', 'png', 'zip', 'svg'] as const;
export type Formato = (typeof FORMATOS)[number];

/** Postulaciones (§6): lista original, con ZIP y sin PowerPoint. */
export const FORMATOS_POSTULACION: readonly Formato[] = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'jpg', 'jpeg', 'png', 'zip'];
/** Actividades y entregas (D-137): PDF, Word, Excel, PowerPoint, JPG y PNG; sin ZIP. */
export const FORMATOS_ENTREGA: readonly Formato[] = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'jpg', 'jpeg', 'png'];

/** Logotipo institucional (§3.2, D-364): PNG, JPG y SVG. `svg` solo existe aquí: no entra en ninguna otra lista. */
export const FORMATOS_LOGOTIPO: readonly Formato[] = ['png', 'jpg', 'jpeg', 'svg'];

/** Tipo MIME que se guarda para cada formato, y los que el navegador puede declarar. */
const MIME: Record<Formato, { canonico: string; aceptados: string[] }> = {
  pdf: { canonico: 'application/pdf', aceptados: ['application/pdf'] },
  doc: { canonico: 'application/msword', aceptados: ['application/msword'] },
  docx: {
    canonico: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    aceptados: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  },
  xls: { canonico: 'application/vnd.ms-excel', aceptados: ['application/vnd.ms-excel'] },
  xlsx: {
    canonico: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    aceptados: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  },
  jpg: { canonico: 'image/jpeg', aceptados: ['image/jpeg', 'image/pjpeg'] },
  jpeg: { canonico: 'image/jpeg', aceptados: ['image/jpeg', 'image/pjpeg'] },
  ppt: { canonico: 'application/vnd.ms-powerpoint', aceptados: ['application/vnd.ms-powerpoint'] },
  pptx: {
    canonico: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    aceptados: ['application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  },
  png: { canonico: 'image/png', aceptados: ['image/png'] },
  zip: { canonico: 'application/zip', aceptados: ['application/zip', 'application/x-zip-compressed'] },
  svg: { canonico: 'image/svg+xml', aceptados: ['image/svg+xml'] },
};

/** Algunos navegadores declaran un tipo genérico; en ese caso decide la firma del contenido. */
const MIME_GENERICOS = ['application/octet-stream', ''];

const empiezaCon = (b: Buffer, firma: number[]) => b.length >= firma.length && firma.every((byte, i) => b[i] === byte);

const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];
const ZIP = [0x50, 0x4b, 0x03, 0x04];
const ZIP_VACIO = [0x50, 0x4b, 0x05, 0x06];
const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]; // Office 97-2003 (doc, xls)

/** SVG: texto UTF-8 que, tras BOM, espacios, una declaración `<?xml …?>` estricta opcional y comentarios, empieza por `<svg`. Lineal. */
export function esSvg(b: Buffer): boolean {
  const inicio = b.subarray(0, 4096);
  if (inicio.includes(0)) return false;
  let t = inicio.toString('utf8').replace(/^\uFEFF/, '').replace(DECLARACION_XML, '');
  for (;;) {
    t = t.trimStart();
    if (!t.startsWith('<!--')) break;
    const fin = t.indexOf('-->', 4);
    if (fin === -1 || t.startsWith('>', 4) || t.startsWith('->', 4)) return false;
    t = t.slice(fin + 3);
  }
  return /^<svg[\s>]/.test(t);
}

function esZip(b: Buffer): boolean {
  return empiezaCon(b, ZIP) || empiezaCon(b, ZIP_VACIO);
}

/** Los documentos de Office modernos son ZIP con una carpeta propia: word/ o xl/. */
function contiene(b: Buffer, texto: string): boolean {
  return b.includes(Buffer.from(texto, 'latin1'));
}

function firmaCoincide(formato: Formato, b: Buffer): boolean {
  switch (formato) {
    case 'pdf':
      return empiezaCon(b, PDF);
    case 'png':
      return empiezaCon(b, PNG);
    case 'jpg':
    case 'jpeg':
      return empiezaCon(b, JPEG);
    case 'doc':
    case 'xls':
    case 'ppt':
      return empiezaCon(b, OLE);
    case 'docx':
      return esZip(b) && contiene(b, '[Content_Types].xml') && contiene(b, 'word/');
    case 'xlsx':
      return esZip(b) && contiene(b, '[Content_Types].xml') && contiene(b, 'xl/');
    case 'pptx':
      return esZip(b) && contiene(b, '[Content_Types].xml') && contiene(b, 'ppt/');
    case 'zip':
      return esZip(b);
    case 'svg':
      return esSvg(b);
  }
}

export function extension(nombre: string): string {
  const punto = nombre.lastIndexOf('.');
  return punto > 0 ? nombre.slice(punto + 1).toLowerCase() : '';
}

export type ResultadoValidacion =
  | { ok: true; formato: Formato; tipoMime: string }
  | { ok: false; error: 'formato-no-permitido' | 'tipo-incoherente' | 'firma-incoherente'; mensaje: string };

export function validarContenido(
  nombre: string,
  mimeDeclarado: string,
  contenido: Buffer,
  permitidos: readonly Formato[] = FORMATOS_POSTULACION,
): ResultadoValidacion {
  const ext = extension(nombre);
  if (!(permitidos as readonly string[]).includes(ext)) {
    return {
      ok: false,
      error: 'formato-no-permitido',
      mensaje: permitidos.includes('svg')
        ? 'Formato no permitido. Usa PNG, JPG o SVG.'
        : permitidos.includes('zip') ? 'Formato no permitido. Usa PDF, Word, Excel, JPG, PNG o ZIP.' : 'Formato no permitido. Usa PDF, Word, Excel, PowerPoint, JPG o PNG.',
    };
  }
  const formato = ext as Formato;
  const mime = mimeDeclarado.trim().toLowerCase();
  if (!MIME_GENERICOS.includes(mime) && !MIME[formato].aceptados.includes(mime)) {
    return { ok: false, error: 'tipo-incoherente', mensaje: 'El tipo del archivo no coincide con su extensión.' };
  }
  if (!firmaCoincide(formato, contenido)) {
    return { ok: false, error: 'firma-incoherente', mensaje: 'El contenido del archivo no corresponde a su extensión o está dañado.' };
  }
  return { ok: true, formato, tipoMime: MIME[formato].canonico };
}

export function tipoMimeDe(formato: string): string {
  return MIME[formato as Formato]?.canonico ?? 'application/octet-stream';
}

/** Nombre seguro para la descarga: sin rutas ni caracteres de control. */
export function nombreSeguro(nombre: string): string {
  const base = nombre.split(/[\\/]/).pop() ?? 'archivo';
  // eslint-disable-next-line no-control-regex
  const limpio = base.replace(/[\u0000-\u001f\u007f"]/g, '').trim().slice(0, 200);
  return limpio || 'archivo';
}

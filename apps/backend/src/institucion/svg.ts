/**
 * Lista blanca estricta para el logotipo en SVG (D-364, D-377). Se RECHAZA, no se limpia: ante la duda el archivo no entra.
 * Solo formas, degradados y recortes; nada de texto, estilos en elementos, imágenes, enlaces, animaciones ni referencias externas.
 * Luego `sharp` lo rasteriza a PNG y el SVG original nunca se sirve.
 */

const ELEMENTOS = new Set(['svg', 'g', 'defs', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'linearGradient', 'radialGradient', 'stop', 'clipPath']);

const ATRIBUTOS = new Set([
  'xmlns', 'xmlns:xlink', 'version', 'viewBox', 'width', 'height', 'preserveAspectRatio', 'id', 'class', 'style', 'transform',
  'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'fx', 'fy', 'd', 'points',
  'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'stroke-opacity',
  'stroke-dasharray', 'stroke-dashoffset', 'opacity', 'clip-path', 'clip-rule', 'clipPathUnits',
  'offset', 'stop-color', 'stop-opacity', 'gradientUnits', 'gradientTransform', 'spreadMethod', 'href', 'xlink:href',
]);

const XMLNS: Record<string, string> = { xmlns: 'http://www.w3.org/2000/svg', 'xmlns:xlink': 'http://www.w3.org/1999/xlink' };
const MAX_ELEMENTOS = 5000;
const MAX_PROFUNDIDAD = 32;
const ETIQUETA = /<(\/?)([A-Za-z][A-Za-z0-9:_.-]*)((?:\s+[^\s=/>"'<]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>/y;
const ATRIBUTO = /([^\s=/>"'<]+)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/g;

/** Única declaración XML admitida: versión 1.0/1.1, codificación UTF-8 (sin distinguir mayúsculas) y `standalone` opcional. */
export const DECLARACION_XML = /^\s*<\?xml\s+version=(?:"1\.[01]"|'1\.[01]')(?:\s+encoding=(?:"[Uu][Tt][Ff]-8"|'[Uu][Tt][Ff]-8'))?(?:\s+standalone=(?:"(?:yes|no)"|'(?:yes|no)'))?\s*\?>/;

/**
 * Quita los comentarios XML en una sola pasada lineal (indexOf, sin expresiones con retroceso).
 * Devuelve `null` si hay un comentario sin cerrar o mal formado (`<!-->`, `<!--->`).
 */
export function quitarComentarios(texto: string): string | null {
  const partes: string[] = [];
  let i = 0;
  for (;;) {
    const ini = texto.indexOf('<!--', i);
    if (ini === -1) {
      partes.push(texto.slice(i));
      return partes.join('');
    }
    if (texto.startsWith('>', ini + 4) || texto.startsWith('->', ini + 4)) return null;
    const fin = texto.indexOf('-->', ini + 4);
    if (fin === -1) return null;
    partes.push(texto.slice(i, ini));
    i = fin + 3;
  }
}

export type ResultadoSvg = { ok: true } | { ok: false; motivo: string };

const no = (motivo: string): ResultadoSvg => ({ ok: false, motivo });

/** `url(...)` solo con una referencia interna `#id`. */
function urlsInternas(valor: string): boolean {
  const usos = valor.match(/url\s*\(/gi)?.length ?? 0;
  const internos = valor.match(/url\(\s*(?:#[A-Za-z0-9_.:-]+|'#[A-Za-z0-9_.:-]+'|"#[A-Za-z0-9_.:-]+")\s*\)/g)?.length ?? 0;
  return usos === internos;
}

function valorSeguro(atributo: string, valor: string): string | null {
  if (valor.includes('&')) return 'contiene entidades';
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(valor)) return 'contiene caracteres de control';
  if (atributo in XMLNS) return valor === XMLNS[atributo] ? null : 'declara un espacio de nombres no permitido';
  if (atributo === 'href' || atributo === 'xlink:href') return /^#[A-Za-z0-9_.:-]+$/.test(valor) ? null : 'tiene un enlace que no es interno';
  if (!urlsInternas(valor)) return 'tiene una referencia externa';
  if (/javascript\s*:|data\s*:|@import|expression\s*\(|\\|\/\*/i.test(valor)) return 'contiene contenido activo';
  return null;
}

/** Devuelve `{ ok: true }` si el SVG cumple la lista blanca; si no, el motivo para mostrarlo a la persona. */
export function validarSvg(contenido: Buffer): ResultadoSvg {
  let texto = contenido.toString('utf8');
  if (texto.includes('�') || texto.includes('\0')) return no('no es texto UTF-8 válido');
  texto = texto.replace(/^﻿/, '');
  // Declaración XML inicial y comentarios: lo único que puede haber fuera de las etiquetas permitidas.
  const sinDeclaracion = texto.replace(DECLARACION_XML, '');
  const sinComentarios = quitarComentarios(sinDeclaracion);
  if (sinComentarios === null) return no('tiene un comentario sin cerrar o mal formado');
  texto = sinComentarios;
  if (/<!/.test(texto)) return no('contiene DOCTYPE, entidades o CDATA');
  if (/<\?/.test(texto)) return no('contiene instrucciones de procesamiento');
  if (/xi:include/i.test(texto)) return no('contiene inclusiones externas');

  const pila: string[] = [];
  let elementos = 0;
  let raiz = false;
  let i = 0;
  while (i < texto.length) {
    const menor = texto.indexOf('<', i);
    const intermedio = texto.slice(i, menor === -1 ? texto.length : menor);
    if (intermedio.trim() !== '') return no('contiene texto (el logotipo no puede llevar texto: conviértelo a trazados)');
    if (menor === -1) break;
    ETIQUETA.lastIndex = menor;
    const m = ETIQUETA.exec(texto);
    if (!m) return no('no es un SVG bien formado');
    const [, cierra, nombre, atributos, autocierre] = m as unknown as [string, string, string, string, string];
    i = ETIQUETA.lastIndex;
    if (!ELEMENTOS.has(nombre)) return no(`usa el elemento «${nombre}», que no está permitido`);
    if (cierra) {
      if (pila.pop() !== nombre || atributos.trim() !== '' || autocierre) return no('no es un SVG bien formado');
      continue;
    }
    elementos += 1;
    if (elementos > MAX_ELEMENTOS) return no('tiene demasiados elementos');
    if (!pila.length) {
      if (nombre !== 'svg' || raiz) return no('debe tener un único elemento raíz «svg»');
      raiz = true;
    } else if (pila[0] !== 'svg') {
      return no('no es un SVG bien formado');
    }
    const vistos = new Set<string>();
    for (const a of atributos.matchAll(ATRIBUTO)) {
      const clave = a[1]!;
      if (vistos.has(clave)) return no(`repite el atributo «${clave}»`);
      vistos.add(clave);
      if (/^on/i.test(clave)) return no('contiene manejadores de eventos (on*)');
      if (!ATRIBUTOS.has(clave)) return no(`usa el atributo «${clave}», que no está permitido`);
      const problema = valorSeguro(clave, a[2] ?? a[3] ?? '');
      if (problema) return no(`el atributo «${clave}» ${problema}`);
    }
    if (!autocierre) {
      pila.push(nombre);
      if (pila.length > MAX_PROFUNDIDAD) return no('tiene demasiados niveles anidados');
    }
  }
  if (!raiz || pila.length) return no('no es un SVG bien formado');
  return { ok: true };
}

import Joi from 'joi';
import { desfase } from '../admisiones/fechas.js';

/** Zona por defecto cuando no se define `TIME_ZONE`. */
export const ZONA_INSTITUCIONAL = 'America/Guayaquil';

/** Etiqueta por defecto de la zona, para los textos de cara a la persona. */
export const ETIQUETA_ZONA_PREDETERMINADA = 'hora de Ecuador';

/**
 * Zona de la institución (D-379). Lee `process.env` en cada llamada: el `ConfigModule` carga el `.env` después de importar los módulos,
 * así que una constante evaluada al importar ignoraría `TIME_ZONE`.
 */
export function zonaInstitucional(): string {
  return process.env.TIME_ZONE || ZONA_INSTITUCIONAL;
}

/** Texto de la zona en la interfaz y los documentos (p. ej. «hora de Ecuador»); se define con `ETIQUETA_ZONA_HORARIA`. */
export function etiquetaZona(): string {
  return process.env.ETIQUETA_ZONA_HORARIA || ETIQUETA_ZONA_PREDETERMINADA;
}

/** `true` si `Intl.DateTimeFormat` acepta la zona (validación de `TIME_ZONE`). */
export function zonaValida(zona: string): boolean {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: zona });
    return true;
  } catch {
    return false;
  }
}

/** Validación de `TIME_ZONE` en el arranque (la usa `app.module.ts`). */
export const ESQUEMA_ZONA_HORARIA = Joi.string()
  .default(ZONA_INSTITUCIONAL)
  .custom((valor: string, ayuda) => (zonaValida(valor) ? valor : ayuda.error('any.invalid')))
  .messages({ 'any.invalid': 'TIME_ZONE debe ser una zona horaria válida (por ejemplo America/Guayaquil).' });

/** Validación de `ETIQUETA_ZONA_HORARIA` (opcional). */
export const ESQUEMA_ETIQUETA_ZONA = Joi.string().trim().min(1).max(60).optional();

/** Fecha-hora local sin desfase: AAAA-MM-DDTHH:mm (lo que envía el frontend). */
export const REGEX_FECHA_HORA_LOCAL = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Instante (UTC) que corresponde a una fecha-hora local `AAAA-MM-DDTHH:mm` en la zona dada. Devuelve `null` si el texto no
 * tiene ese formato o la fecha no existe (31/02, etc.). No admite desfase en el texto: la zona la fija el servidor.
 */
export function instanteEnZona(local: string, zona: string = zonaInstitucional()): Date | null {
  if (!REGEX_FECHA_HORA_LOCAL.test(local)) return null;
  const [fecha, hora] = local.split('T') as [string, string];
  const [a, m, d] = fecha.split('-').map(Number) as [number, number, number];
  const [h, min] = hora.split(':').map(Number) as [number, number];
  const objetivo = Date.UTC(a, m - 1, d, h, min);
  const comprobado = new Date(objetivo);
  if (comprobado.getUTCFullYear() !== a || comprobado.getUTCMonth() !== m - 1 || comprobado.getUTCDate() !== d) return null;
  let instante = objetivo;
  // Dos pasadas bastan, incluso si el desfase cambia ese día.
  for (let i = 0; i < 2; i += 1) instante = objetivo - desfase(instante, zona);
  return new Date(instante);
}

/** Fin del día de una fecha `@db.Date` (medianoche UTC) en la zona dada: las 00:00 del día siguiente en esa zona. */
export function finDelDiaEnZona(fechaFin: Date, zona: string = zonaInstitucional()): Date {
  const siguiente = new Date(fechaFin.getTime() + 86_400_000).toISOString().slice(0, 10);
  return instanteEnZona(`${siguiente}T00:00`, zona)!;
}

function partes(instante: Date, zona: string) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(instante);
  const v = (t: string) => p.find((x) => x.type === t)!.value;
  return { a: v('year'), m: v('month'), d: v('day'), h: v('hour'), min: v('minute') };
}

/** «DD/MM/AAAA HH:mm» en la zona dada. */
export function textoEnZona(instante: Date, zona: string = zonaInstitucional()): string {
  const { a, m, d, h, min } = partes(instante, zona);
  return `${d}/${m}/${a} ${h}:${min}`;
}

/** «AAAA-MM-DDTHH:mm» local en la zona dada (para rellenar un campo datetime-local). */
export function localEnZona(instante: Date, zona: string = zonaInstitucional()): string {
  const { a, m, d, h, min } = partes(instante, zona);
  return `${a}-${m}-${d}T${h}:${min}`;
}

/** Instante con su texto local, como lo devuelve la API. */
export interface FechaHoraVista {
  /** ISO 8601 (UTC). */
  iso: string;
  /** DD/MM/AAAA HH:mm, hora de la institución. */
  texto: string;
  /** AAAA-MM-DDTHH:mm, hora de la institución (para editar). */
  local: string;
}

export function fechaHoraVista(instante: Date, zona: string = zonaInstitucional()): FechaHoraVista {
  return { iso: instante.toISOString(), texto: textoEnZona(instante, zona), local: localEnZona(instante, zona) };
}

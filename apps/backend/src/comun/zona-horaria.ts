import { desfase } from '../admisiones/fechas.js';

export const ZONA_INSTITUCIONAL = 'America/Guayaquil';

/** Fecha-hora local sin desfase: AAAA-MM-DDTHH:mm (lo que envía el frontend). */
export const REGEX_FECHA_HORA_LOCAL = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Instante (UTC) que corresponde a una fecha-hora local `AAAA-MM-DDTHH:mm` en la zona dada. Devuelve `null` si el texto no
 * tiene ese formato o la fecha no existe (31/02, etc.). No admite desfase en el texto: la zona la fija el servidor.
 */
export function instanteEnZona(local: string, zona: string = ZONA_INSTITUCIONAL): Date | null {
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
export function finDelDiaEnZona(fechaFin: Date, zona: string = ZONA_INSTITUCIONAL): Date {
  const siguiente = new Date(fechaFin.getTime() + 86_400_000).toISOString().slice(0, 10);
  return instanteEnZona(`${siguiente}T00:00`, zona)!;
}

function partes(instante: Date, zona: string) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(instante);
  const v = (t: string) => p.find((x) => x.type === t)!.value;
  return { a: v('year'), m: v('month'), d: v('day'), h: v('hour'), min: v('minute') };
}

/** «DD/MM/AAAA HH:mm» en la zona dada. */
export function textoEnZona(instante: Date, zona: string = ZONA_INSTITUCIONAL): string {
  const { a, m, d, h, min } = partes(instante, zona);
  return `${d}/${m}/${a} ${h}:${min}`;
}

/** «AAAA-MM-DDTHH:mm» local en la zona dada (para rellenar un campo datetime-local). */
export function localEnZona(instante: Date, zona: string = ZONA_INSTITUCIONAL): string {
  const { a, m, d, h, min } = partes(instante, zona);
  return `${a}-${m}-${d}T${h}:${min}`;
}

/** Instante con su texto local, como lo devuelve la API. */
export interface FechaHoraVista {
  /** ISO 8601 (UTC). */
  iso: string;
  /** DD/MM/AAAA HH:mm, hora de Ecuador. */
  texto: string;
  /** AAAA-MM-DDTHH:mm, hora de Ecuador (para editar). */
  local: string;
}

export function fechaHoraVista(instante: Date, zona: string = ZONA_INSTITUCIONAL): FechaHoraVista {
  return { iso: instante.toISOString(), texto: textoEnZona(instante, zona), local: localEnZona(instante, zona) };
}

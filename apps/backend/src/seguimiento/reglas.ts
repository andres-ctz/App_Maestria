import { finDelDiaEnZona } from '../comun/zona-horaria.js';
import type { EstadoCurso } from '../cursos/estado.js';

export type TipoRegistro = 'contacto_tutoria' | 'seguimiento' | 'observacion';
export type EstadoCompromiso = 'pendiente' | 'cumplido' | 'no_cumplido' | 'cancelado';

export const LONGITUD_MAXIMA_TEXTO = 2000;
export const LONGITUD_MINIMA_MOTIVO = 3;
/** Margen para el reloj al comprobar que la fecha de un contacto no es futura (igual que el disparador de la base). */
export const MARGEN_FECHA_FUTURA_MS = 60_000;

/** D-281: «Vencido» no se guarda; un compromiso pendiente vence al terminar el día de su fecha límite en America/Guayaquil. */
export function estaVencido(estado: EstadoCompromiso, fechaLimite: Date, ahora: Date): boolean {
  return estado === 'pendiente' && ahora.getTime() >= finDelDiaEnZona(fechaLimite).getTime();
}

/** D-284: se escribe con el curso En curso o Finalizado; los demás estados que dejan entrar al tutor son de solo lectura. */
export function cursoPermiteEscribir(estado: EstadoCurso): boolean {
  return estado === 'en_curso' || estado === 'finalizado';
}

/** D-281: solo se sale de «pendiente»; «no cumplido» y «cancelado» exigen motivo. Devuelve el código del error o `null`. */
export function validarCambioEstado(actual: EstadoCompromiso, nuevo: EstadoCompromiso, motivo: string | null): 'transicion-invalida' | 'motivo-obligatorio' | null {
  if (actual !== 'pendiente' || nuevo === 'pendiente') return 'transicion-invalida';
  if ((nuevo === 'no_cumplido' || nuevo === 'cancelado') && (motivo === null || motivo.length < LONGITUD_MINIMA_MOTIVO)) return 'motivo-obligatorio';
  return null;
}

/** D-279: el contacto de tutoría lleva medio y resultado; los demás tipos no. */
export function validarDatosDeTipo(tipo: TipoRegistro, medio: unknown, resultado: unknown): string | null {
  if (tipo === 'contacto_tutoria') return medio && resultado ? null : 'El contacto de tutoría necesita medio y resultado.';
  return medio || resultado ? 'Solo el contacto de tutoría lleva medio y resultado.' : null;
}

export function esFutura(fecha: Date, ahora: Date): boolean {
  return fecha.getTime() > ahora.getTime() + MARGEN_FECHA_FUTURA_MS;
}

/** Fecha de hoy en la zona institucional como AAAA-MM-DD. */
export function hoyEnZona(ahora: Date, zona = 'America/Guayaquil'): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora);
}

/** AAAA-MM-DD a DD/MM/AAAA. */
export function fechaTexto(iso: string): string {
  const [a, m, d] = iso.split('-');
  return `${d}/${m}/${a}`;
}

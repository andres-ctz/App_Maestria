import { disponibilidadPara, estadoParaEstudiante, plazoEfectivo, visibleParaEstudiante, calificacionQueCuenta, type EstadoActividad, type EstadoParaEstudiante } from '../actividades/reglas.js';
import { finDelDiaEnZona, zonaInstitucional } from '../comun/zona-horaria.js';
import { disponibilidadParaEstudiante, cierreEfectivo, type DisponibilidadEvaluacion } from '../evaluaciones/reglas.js';
import { notaDeActividad } from '../calificaciones/reglas.js';
import type { Prisma } from '../generated/prisma/client.js';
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
export function hoyEnZona(ahora: Date, zona: string = zonaInstitucional()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora);
}

/** AAAA-MM-DD a DD/MM/AAAA. */
export function fechaTexto(iso: string): string {
  const [a, m, d] = iso.split('-');
  return `${d}/${m}/${a}`;
}

// ================================================================================ indicadores (§13.2; D-285, D-286)
// Conteos factuales calculados al consultar: sin umbrales ni niveles de riesgo (§23 pendiente) y sin guardar nada.

/** Estado de una actividad para UNA matrícula: su plazo efectivo (con concesiones) y, si hay entrega propia o de su grupo, «entregada». */
export function estadoDeActividadParaMatricula(
  a: { estado: EstadoActividad; fechaPublicacion: Date; vencimientoVigente: Date },
  concesiones: Date[],
  intentosUsados: number,
  ahora: Date,
): { visible: boolean; estado: EstadoParaEstudiante; plazo: Date } {
  const plazo = plazoEfectivo(a, concesiones);
  const d = disponibilidadPara(a, plazo, ahora);
  return { visible: visibleParaEstudiante(d), estado: estadoParaEstudiante(d, intentosUsados), plazo };
}

export type EstadoEvaluacionParaMatricula = 'rendida' | 'sin_rendir' | 'pendiente';

/**
 * Estado de una evaluación para UNA matrícula con SU cierre efectivo: «No rendida» marcada por el tutor es sin rendir; con algún intento o una
 * calificación es rendida (los intentos que llegan aquí son solo los finalizados: uno en curso no cuenta); sin nada y ya cerrada es sin rendir; si no, pendiente.
 */
export function estadoDeEvaluacionParaMatricula(
  e: { estado: 'borrador' | 'publicada'; fechaApertura: Date; cierreVigente: Date },
  fechasConcedidas: Date[],
  intentos: number,
  calificacion: { noRendida: boolean } | null,
  ahora: Date,
): { visible: boolean; estado: EstadoEvaluacionParaMatricula; cierre: Date; disponibilidad: DisponibilidadEvaluacion } {
  const cierre = cierreEfectivo(e, fechasConcedidas);
  const disponibilidad = disponibilidadParaEstudiante(e, fechasConcedidas, ahora);
  const visible = disponibilidad === 'abierta' || disponibilidad === 'cerrada';
  let estado: EstadoEvaluacionParaMatricula;
  if (calificacion?.noRendida) estado = 'sin_rendir';
  else if (intentos > 0 || calificacion) estado = 'rendida';
  else estado = disponibilidad === 'cerrada' ? 'sin_rendir' : 'pendiente';
  return { visible, estado, cierre, disponibilidad };
}

/** P3: bajo el mínimo es estrictamente menor (69,99 sí; 70 no). La nota llega ya redondeada a 2 decimales. */
export function estaBajoMinimo(nota: Prisma.Decimal, notaMinima: number): boolean {
  return nota.lt(notaMinima);
}

/** Nota de una actividad para una matrícula: la calificación que cuenta (D-160) con su ajuste individual (D-167); `null` si no figura en ninguna. */
export function notaDeActividadParaMatricula(
  filas: Array<{ calificacionId: string; sinEntrega: boolean; enviadoEn: Date | null; nota: Prisma.Decimal | string | number; notaAjustada: Prisma.Decimal | string | number | null }>,
): Prisma.Decimal | null {
  const elegida = calificacionQueCuenta(filas);
  return elegida ? notaDeActividad(elegida.nota, elegida.notaAjustada) : null;
}

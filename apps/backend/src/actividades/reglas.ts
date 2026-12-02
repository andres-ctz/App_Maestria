import { estadoDeCurso } from '../cursos/estado.js';
import type { EstadoConvocatoria } from '../generated/prisma/client.js';

/**
 * Reglas puras de actividades y entregas (§10). Son el ÚNICO lugar donde se decide la disponibilidad, el plazo, los intentos y
 * qué se puede editar: la vista y el envío las usan igual. Todo se calcula con las fechas y el reloj que recibe quien llama.
 */

export type EstadoActividad = 'borrador' | 'publicada';
export type ModalidadActividad = 'individual' | 'grupal';

/** Lo que la actividad es en un instante: borrador, programada (publicada pero aún no visible), abierta o cerrada. */
export type Disponibilidad = 'borrador' | 'programada' | 'abierta' | 'cerrada';

export interface FechasActividad {
  estado: EstadoActividad;
  fechaPublicacion: Date;
  /** Fin del plazo general (D-135). Abierta en [publicación, vencimiento). */
  fechaVencimiento: Date;
}

export function disponibilidad(a: FechasActividad, ahora: Date): Disponibilidad {
  if (a.estado === 'borrador') return 'borrador';
  const t = ahora.getTime();
  if (t < a.fechaPublicacion.getTime()) return 'programada';
  if (t < a.fechaVencimiento.getTime()) return 'abierta';
  return 'cerrada';
}

/**
 * Plazo que rige para quien entrega. En la fase A es el vencimiento de la actividad; las extensiones y reaperturas de la fase C
 * lo cambiarán aquí y en ningún otro sitio: la vista y el envío usan SOLO esta función.
 */
export function plazoEfectivo(a: Pick<FechasActividad, 'fechaVencimiento'>, _entrega?: { id: string } | null): Date {
  return a.fechaVencimiento;
}

/** Intentos que tiene permitidos quien entrega (fase C podrá sumar los de una reapertura). */
export function intentosPermitidos(a: { intentosMaximos: number }, _entrega?: { id: string } | null): number {
  return a.intentosMaximos;
}

export type EstadoParaEstudiante = 'pendiente' | 'entregada' | 'vencida';

/** D-139: con algún intento enviado, «entregada»; sin intentos, «vencida» si el plazo pasó y «pendiente» si no. */
export function estadoParaEstudiante(d: Disponibilidad, intentosUsados: number): EstadoParaEstudiante {
  if (intentosUsados > 0) return 'entregada';
  return d === 'cerrada' ? 'vencida' : 'pendiente';
}

/** Lo que el estudiante puede ver: nada de borradores ni de lo programado (D-139, D-142). */
export function visibleParaEstudiante(d: Disponibilidad): boolean {
  return d === 'abierta' || d === 'cerrada';
}

export interface PermisosEdicion {
  /** Antes de ser visible: todo se edita. */
  libre: boolean;
  /** D-153: tras publicar, editar exige motivo. */
  motivoObligatorio: boolean;
  /** Fechas: solo antes de ser visible; después son reaperturas o extensiones (fase C, D-134). */
  fechas: boolean;
  /** Modalidad y conjunto de grupos: antes de ser visible, o publicada sin entregas (D-143). */
  modalidadYConjunto: boolean;
  /** Bajar los intentos permitidos: igual que la modalidad. Subirlos siempre se puede. */
  bajarIntentos: boolean;
  /** Título, descripción, instrucciones y adjuntos: siempre (D-143), con historial. */
  textos: true;
}

/** D-143 (concreta D-134). `tieneIntentos`: la actividad ya recibió algún intento. */
export function edicionPermitida(a: FechasActividad, ahora: Date, tieneIntentos: boolean): PermisosEdicion {
  const d = disponibilidad(a, ahora);
  const libre = d === 'borrador' || d === 'programada';
  return {
    libre,
    motivoObligatorio: a.estado === 'publicada',
    fechas: libre,
    modalidadYConjunto: libre || !tieneIntentos,
    bajarIntentos: libre || !tieneIntentos,
    textos: true,
  };
}

/** D-140: con el curso En preparación o En curso se gestionan las actividades; Suspendido o Finalizado solo se consultan. */
export type GestionActividades = 'gestion' | 'lectura' | 'sin_acceso';

export function gestionActividades(estado: EstadoConvocatoria): GestionActividades {
  switch (estadoDeCurso(estado)) {
    case 'en_preparacion':
    case 'en_curso':
      return 'gestion';
    case 'suspendido':
    case 'finalizado':
      return 'lectura';
    case 'cancelado':
      return 'sin_acceso';
  }
}

/** D-140: solo se entrega con el curso En curso. */
export function admiteEntregas(estado: EstadoConvocatoria): boolean {
  return estadoDeCurso(estado) === 'en_curso';
}

/** Motivo por el que hoy no se puede entregar (null si se puede), para la vista del estudiante. */
export type MotivoSinEntrega = 'borrador' | 'programada' | 'cerrada' | 'curso-no-iniciado' | 'curso-solo-lectura' | 'intentos-agotados';

export function motivoSinEntrega(
  d: Disponibilidad,
  estadoConvocatoria: EstadoConvocatoria,
  intentosUsados: number,
  permitidos: number,
): MotivoSinEntrega | null {
  if (d === 'borrador' || d === 'programada' || d === 'cerrada') return d;
  const curso = estadoDeCurso(estadoConvocatoria);
  if (curso === 'en_preparacion') return 'curso-no-iniciado';
  if (curso !== 'en_curso') return 'curso-solo-lectura';
  if (intentosUsados >= permitidos) return 'intentos-agotados';
  return null;
}

// ================================================================================ calificación (fase B, D-160…D-167)

/** D-166: se califica con el curso En curso o Finalizado; Suspendido y En preparación solo se consultan; Cancelado, D-159. */
export type GestionCalificaciones = 'gestion' | 'lectura' | 'sin_acceso';

export function gestionCalificaciones(estado: EstadoConvocatoria): GestionCalificaciones {
  switch (estadoDeCurso(estado)) {
    case 'en_curso':
    case 'finalizado':
      return 'gestion';
    case 'en_preparacion':
    case 'suspendido':
      return 'lectura';
    case 'cancelado':
      return 'sin_acceso';
  }
}

/** D-163: de 0 a 100 con hasta 2 decimales. Trabaja en centésimas para no arrastrar errores de coma flotante. */
export function notaValida(n: unknown): n is number {
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 100) return false;
  return Math.abs(Math.round(n * 100) - n * 100) < 1e-6;
}

/** Puntos de penalización válidos: más de 0 y hasta 100, con hasta 2 decimales (0 quita la penalización). */
export function penalizacionValida(n: unknown): n is number {
  return notaValida(n);
}

/** §10.6: la nota resultante es la original menos la penalización, nunca por debajo de 0 (en centésimas). */
export function notaResultante(original: number, penalizacion: number): number {
  return Math.max(Math.round(original * 100) - Math.round(penalizacion * 100), 0) / 100;
}

/** Una calificación en la que figura el estudiante, para decidir cuál cuenta (D-160). */
export interface CandidataNota {
  calificacionId: string;
  sinEntrega: boolean;
  /** Instante del intento que cuenta (nulo en «Sin entrega»). */
  enviadoEn: Date | null;
}

/**
 * D-160 (§10.8): si el estudiante figura en calificaciones de dos grupos, conserva la del grupo anterior, es decir, la entrega real
 * cuyo intento que cuenta se envió primero. «Sin entrega» solo cuenta si no hay ninguna entrega real.
 */
export function calificacionQueCuenta<T extends CandidataNota>(candidatas: T[]): T | null {
  const reales = candidatas.filter((c) => !c.sinEntrega && c.enviadoEn);
  if (reales.length) {
    return [...reales].sort((a, b) => a.enviadoEn!.getTime() - b.enviadoEn!.getTime() || a.calificacionId.localeCompare(b.calificacionId))[0]!;
  }
  return candidatas[0] ?? null;
}

/** La nota de un integrante: su ajuste individual si lo tiene (D-167), si no la resultante de la calificación. */
export function notaDeIntegrante(nota: number, notaAjustada: number | null): number {
  return notaAjustada ?? nota;
}

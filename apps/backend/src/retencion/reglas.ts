import { localEnZona, zonaInstitucional } from '../comun/zona-horaria.js';

/**
 * Reglas puras de la retención de datos (§15.6, §23; D-394, D-400…D-414). No tocan la base: las usan la vista previa y la tarea,
 * así lo que se muestra es lo que se borra.
 */

export type EstadoPostulacionRetencion = 'borrador' | 'recibida' | 'en_revision' | 'pendiente_correccion' | 'validada' | 'admitida' | 'no_admitida' | 'lista_espera';
export type EstadoConvocatoriaRetencion = 'borrador' | 'programada' | 'abierta' | 'preparacion' | 'en_curso' | 'cerrada' | 'suspendida' | 'cancelada';

export interface Plazos {
  documentosAnios: number | null;
  anonimizacionAnios: number | null;
  auditoriaAnios: number | null;
  sesionesDias: number | null;
  notificacionesMeses: number | null;
}

export type ClavePlazo = keyof Plazos;

/** Rangos de D-401: mínimo y máximo de cada plazo. */
export const RANGOS: Record<ClavePlazo, { min: number; max: number; unidad: 'años' | 'días' | 'meses' }> = {
  documentosAnios: { min: 1, max: 20, unidad: 'años' },
  anonimizacionAnios: { min: 1, max: 20, unidad: 'años' },
  auditoriaAnios: { min: 5, max: 50, unidad: 'años' },
  sesionesDias: { min: 30, max: 3650, unidad: 'días' },
  notificacionesMeses: { min: 1, max: 120, unidad: 'meses' },
};

/** Valores propuestos en D-394; la instalación no los aplica: parte sin plazos (conservar todo). */
export const SUGERIDOS: Plazos = { documentosAnios: 2, anonimizacionAnios: 2, auditoriaAnios: 5, sesionesDias: 90, notificacionesMeses: 12 };

/** Etiquetas de cada plazo para los mensajes. */
export const ETIQUETAS_PLAZO: Record<ClavePlazo, string> = {
  documentosAnios: 'documentos de postulaciones',
  anonimizacionAnios: 'anonimización',
  auditoriaAnios: 'auditoría',
  sesionesDias: 'sesiones',
  notificacionesMeses: 'notificaciones',
};

/** Tokens de cuenta usados o vencidos hace más de estos días se borran junto con las sesiones (D-407). */
export const DIAS_TOKENS_CUENTA = 90;
/** Filas por transacción (D-406). */
export const LOTE = 200;
/** Máximo de filas por tipo en una ejecución: lo que falte sigue al día siguiente (D-406). */
export const TOPE_POR_EJECUCION = 5000;
/** Hora local (zona institucional) desde la que corre la tarea diaria (D-406). */
export const HORA_INICIO = 3;
/** Días que se reintenta borrar el contenido de un archivo ya marcado como eliminado. */
export const DIAS_REINTENTO_CONTENIDO = 30;

/** Mensajes de error de los plazos (vacío si son válidos). `null` = conservar siempre. */
export function validarPlazos(p: Plazos): string[] {
  const errores: string[] = [];
  for (const clave of Object.keys(RANGOS) as ClavePlazo[]) {
    const v = p[clave];
    if (v === null) continue;
    const { min, max, unidad } = RANGOS[clave];
    if (!Number.isInteger(v) || v < min || v > max) errores.push(`El plazo de ${ETIQUETAS_PLAZO[clave]} debe ser un número entero de ${min} a ${max} ${unidad}.`);
  }
  if (p.anonimizacionAnios !== null) {
    if (p.documentosAnios === null) errores.push('Para anonimizar hay que fijar también el plazo de los documentos: la anonimización no puede ocurrir antes que su borrado.');
    else if (p.anonimizacionAnios < p.documentosAnios) errores.push('La anonimización no puede ocurrir antes que el borrado de los documentos.');
  }
  return errores;
}

// ------------------------------------------------------------------------------- fechas

/** Instante `ahora` menos `n` años (calendario, en UTC). */
export function restarAnios(ahora: Date, n: number): Date {
  const d = new Date(ahora.getTime());
  d.setUTCFullYear(d.getUTCFullYear() - n);
  return d;
}

/** Instante `ahora` menos `n` meses (calendario, en UTC; el día se ajusta al último del mes si no existe). */
export function restarMeses(ahora: Date, n: number): Date {
  const d = new Date(ahora.getTime());
  const dia = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - n);
  const ultimo = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(dia, ultimo));
  return d;
}

export function restarDias(ahora: Date, n: number): Date {
  return new Date(ahora.getTime() - n * 86_400_000);
}

/** Día local `AAAA-MM-DD` y hora local (0–23) del instante en la zona institucional. */
export function diaYHoraLocal(ahora: Date, zona: string = zonaInstitucional()): { dia: string; hora: number } {
  const local = localEnZona(ahora, zona);
  return { dia: local.slice(0, 10), hora: Number(local.slice(11, 13)) };
}

/** La tarea corre desde las 03:00 locales y una sola vez por día local (D-406). `ultimoDia` es `AAAA-MM-DD` o nulo. */
export function debeEjecutarse(ahora: Date, ultimoDia: string | null, zona: string = zonaInstitucional()): { ejecutar: boolean; dia: string } {
  const { dia, hora } = diaYHoraLocal(ahora, zona);
  return { ejecutar: hora >= HORA_INICIO && (ultimoDia === null || ultimoDia < dia), dia };
}

// ------------------------------------------------------------------------------- postulaciones (D-402, D-403)

export interface DatosPostulacion {
  estado: EstadoPostulacionRetencion;
  enviadaEn: Date | null;
  creadoEn: Date;
  /** Fecha del último cambio de estado (historial); nula si no hay. */
  ultimoCambioEn: Date | null;
  /** Con matrícula (de cualquier estado) la postulación y sus documentos de admisión se conservan siempre. */
  tieneMatricula: boolean;
  convocatoria: { estado: EstadoConvocatoriaRetencion; cerradaEn: Date | null; canceladaEn: Date | null; actualizadoEn: Date };
}

/**
 * ¿Cuenta como «no admitida o desistida» (D-402)? No existe el estado «desistida» (D-016): son las no admitidas de convocatorias cerradas o
 * canceladas, cualquier postulación de una convocatoria cancelada, las admitidas que nunca llegaron a matrícula y los borradores nunca enviados
 * de convocatorias cerradas. Con matrícula, nunca.
 */
export function esNoAdmitidaODesistida(p: DatosPostulacion): boolean {
  if (p.tieneMatricula) return false;
  const estadoConvocatoria = p.convocatoria.estado;
  if (estadoConvocatoria === 'cancelada') return true;
  if (estadoConvocatoria !== 'cerrada') return false;
  switch (p.estado) {
    case 'no_admitida':
    case 'admitida':
      return true;
    case 'borrador':
      return p.enviadaEn === null;
    default:
      return false;
  }
}

/** Desde cuándo corre el plazo (D-403): la fecha más tardía entre el último cambio de estado y el cierre o la cancelación de la convocatoria. */
export function fechaReferencia(p: DatosPostulacion): Date {
  const c = p.convocatoria;
  const cierre = c.estado === 'cancelada' ? (c.canceladaEn ?? c.actualizadoEn) : (c.cerradaEn ?? c.actualizadoEn);
  const cambio = p.ultimoCambioEn ?? p.creadoEn;
  return cambio.getTime() > cierre.getTime() ? cambio : cierre;
}

/** Cumple D-402 y su fecha de referencia es anterior al corte. */
export function postulacionVencida(p: DatosPostulacion, corte: Date): boolean {
  return esNoAdmitidaODesistida(p) && fechaReferencia(p).getTime() < corte.getTime();
}

// ------------------------------------------------------------------------------- anonimización

export interface DatosCuenta {
  protegida: boolean;
  anonimizadoEn: Date | null;
  roles: string[];
  matriculas: number;
  postulaciones: DatosPostulacion[];
}

/**
 * Anonimización automática (D-405): solo cuentas con el único rol de postulante, no protegidas, sin ninguna matrícula, con al menos una
 * postulación, todas dentro de D-402 y vencidas (la más reciente ya pasó el plazo).
 */
export function anonimizableAutomaticamente(u: DatosCuenta, corte: Date): boolean {
  return (
    !u.protegida &&
    u.anonimizadoEn === null &&
    u.roles.length === 1 &&
    u.roles[0] === 'postulante' &&
    u.matriculas === 0 &&
    u.postulaciones.length > 0 &&
    u.postulaciones.every((p) => postulacionVencida(p, corte))
  );
}

export interface DatosPedido {
  protegida: boolean;
  anonimizadoEn: Date | null;
  roles: string[];
  matriculasVigentes: number;
  postulacionesEnCurso: number;
}

export interface Impedimento {
  codigo: 'ya-anonimizada' | 'cuenta-protegida' | 'rol-institucional' | 'matricula-vigente' | 'postulacion-en-curso';
  mensaje: string;
}

/** ¿La postulación sigue en un proceso abierto (D-411)? Los borradores y las no admitidas no; con oferta pendiente, sí. */
export function postulacionEnCurso(p: { estado: EstadoPostulacionRetencion; tieneMatricula: boolean; ofertaPendiente: boolean; convocatoriaEstado: EstadoConvocatoriaRetencion }): boolean {
  if (p.convocatoriaEstado === 'cancelada') return false;
  if (p.ofertaPendiente) return true;
  switch (p.estado) {
    case 'borrador':
    case 'no_admitida':
      return false;
    case 'admitida':
      return !p.tieneMatricula && p.convocatoriaEstado !== 'cerrada';
    default:
      return true;
  }
}

/** Motivos por los que NO se puede anonimizar por pedido (D-411). Vacío = se puede. */
export function impedimentosPedido(u: DatosPedido): Impedimento[] {
  const impedimentos: Impedimento[] = [];
  if (u.anonimizadoEn) impedimentos.push({ codigo: 'ya-anonimizada', mensaje: 'La cuenta ya está anonimizada.' });
  if (u.protegida) impedimentos.push({ codigo: 'cuenta-protegida', mensaje: 'Las cuentas administrativas protegidas no se anonimizan.' });
  if (u.roles.some((r) => r !== 'postulante')) {
    impedimentos.push({ codigo: 'rol-institucional', mensaje: 'La cuenta tiene un rol institucional (administrador, coordinador o tutor). El tratamiento del personal está pendiente de decisión.' });
  }
  if (u.matriculasVigentes > 0) impedimentos.push({ codigo: 'matricula-vigente', mensaje: 'La persona tiene una matrícula vigente. Anonimiza cuando el curso haya terminado o la matrícula se haya retirado.' });
  if (u.postulacionesEnCurso > 0) impedimentos.push({ codigo: 'postulacion-en-curso', mensaje: 'La persona tiene una postulación en curso o una oferta de vacante pendiente. Espera a que se resuelva.' });
  return impedimentos;
}

/** Datos que sustituyen a los personales de una cuenta anonimizada (D-405). */
export function datosAnonimizados(id: string) {
  return {
    nombres: 'Persona',
    apellidos: 'anonimizada',
    // Dominio reservado (RFC 6761): nunca recibe correo. Cumple el CHECK de correo en minúsculas porque el id es un cuid.
    correo: `anonimizado-${id}@anonimizado.invalid`,
    numeroIdentificacion: `ANON-${id}`,
    telefono: '—',
    fechaNacimiento: null,
    direccion: null,
    contrasenaHash: null,
    correoVerificadoEn: null,
    ultimoAccesoEn: null,
    estado: 'inactivo' as const,
  };
}

/** Nombre neutro de un archivo cuyo contenido se borró (D-404). */
export function nombreArchivoEliminado(formato: string): string {
  const extension = formato.toLowerCase().replace(/[^a-z0-9]/g, '');
  return extension ? `documento-eliminado.${extension}` : 'documento-eliminado';
}

/** La confirmación del pedido debe ser la identificación de la persona (sin distinguir mayúsculas ni espacios de los extremos). */
export function confirmacionValida(confirmacion: string, numeroIdentificacion: string): boolean {
  return confirmacion.trim().toLowerCase() === numeroIdentificacion.trim().toLowerCase();
}

/** Lo que no alcanza la anonimización (D-412): se muestra al administrador antes de confirmar. */
export const LIMITES_ANONIMIZACION: readonly string[] = [
  'La auditoría conserva el nombre y el correo de quien realizó cada acción hasta que se purgue (su purga no está activa en esta versión).',
  'Los textos libres del historial de postulaciones, de las decisiones de admisión y de otros registros inalterables no se modifican.',
  'Las entregas de actividades ya enviadas se conservan tal como se entregaron.',
  'Los PDF y hojas de cálculo ya descargados, los correos ya enviados y las copias de seguridad no se pueden alcanzar.',
];

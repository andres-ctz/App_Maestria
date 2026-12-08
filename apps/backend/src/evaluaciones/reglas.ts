import { randomInt } from 'node:crypto';
import { admiteEntregas, gestionActividades, notaValida, type GestionActividades } from '../actividades/reglas.js';
import { estadoDeCurso } from '../cursos/estado.js';
import type { EstadoConvocatoria } from '../generated/prisma/client.js';

/**
 * Reglas puras de las evaluaciones en línea (§11, fases A y B). Son el ÚNICO lugar donde se decide la disponibilidad, el límite de un
 * intento, la puntuación y la navegación: la vista y las escrituras las usan igual, con las fechas y el reloj que recibe quien llama.
 * El estado del curso reutiliza las reglas de actividades (D-184): se gestiona En preparación o En curso, se rinde solo En curso y se
 * califica En curso o Finalizado (esto último, en la fase B).
 */

export type EstadoEvaluacion = 'borrador' | 'publicada';
/** `respuesta_corta` y `respuesta_larga` son las abiertas (fase B): se revisan siempre a mano (D-194). */
export type TipoPregunta = 'seleccion_unica' | 'seleccion_multiple' | 'verdadero_falso' | 'respuesta_corta' | 'respuesta_larga';
export type Navegacion = 'libre' | 'secuencial';
export type MomentoRevision = 'al_enviar' | 'al_cierre' | 'al_publicar' | 'nunca';
/** `sistema`: el curso pasó a Suspendido, Finalizado o Cancelado con el intento en curso (D-207). `invalidacion`: D-251. */
export type OrigenFin = 'estudiante' | 'tiempo' | 'cierre_general' | 'sistema' | 'invalidacion';

/** Lo que la evaluación es en un instante: borrador, programada (publicada pero aún sin abrir), abierta o cerrada. */
export type DisponibilidadEvaluacion = 'borrador' | 'programada' | 'abierta' | 'cerrada';

export interface FechasEvaluacion {
  estado: EstadoEvaluacion;
  /** Desde cuándo la ve el estudiante (D-189). */
  fechaPublicacion: Date;
  fechaApertura: Date;
  /** Cierre general vigente (sube con las reaperturas «para todos»; el de cada estudiante es `cierreEfectivo`). */
  cierreVigente: Date;
}

/** Abierta en [apertura, cierre general vigente). */
export function disponibilidadEvaluacion(e: Pick<FechasEvaluacion, 'estado' | 'fechaApertura' | 'cierreVigente'>, ahora: Date): DisponibilidadEvaluacion {
  if (e.estado === 'borrador') return 'borrador';
  const t = ahora.getTime();
  if (t < e.fechaApertura.getTime()) return 'programada';
  if (t < e.cierreVigente.getTime()) return 'abierta';
  return 'cerrada';
}

/**
 * Fase D (D-245, D-246). Cierre que rige para UN estudiante: el mayor entre el cierre general vigente y las fechas que se le concedieron
 * (extensiones y reaperturas aprobadas «seleccionados» cuyo destinatario es su matrícula). Nada se acorta (D-174). La vista del estudiante,
 * el inicio y el cierre automático de un intento usan SOLO esta función.
 */
export function cierreEfectivo(e: Pick<FechasEvaluacion, 'cierreVigente'>, fechasConcedidas: Date[] = []): Date {
  let cierre = e.cierreVigente;
  for (const f of fechasConcedidas) if (f.getTime() > cierre.getTime()) cierre = f;
  return cierre;
}

/** Duración que rige para un estudiante: la de la evaluación más la MAYOR concesión de «más tiempo» aprobada (D-246; no se suman). */
export function duracionEfectiva(duracionMinutos: number, minutosConcedidos: number[] = []): number {
  return duracionMinutos + minutosConcedidos.reduce((mayor, m) => Math.max(mayor, m), 0);
}

/** La disponibilidad como la vive un estudiante: con SU cierre efectivo. */
export function disponibilidadParaEstudiante(e: Pick<FechasEvaluacion, 'estado' | 'fechaApertura' | 'cierreVigente'>, fechasConcedidas: Date[], ahora: Date): DisponibilidadEvaluacion {
  return disponibilidadEvaluacion({ ...e, cierreVigente: cierreEfectivo(e, fechasConcedidas) }, ahora);
}

/** D-189: el estudiante ve la evaluación publicada desde su fecha de publicación (aunque aún no abra). */
export function visibleParaEstudiante(e: Pick<FechasEvaluacion, 'estado' | 'fechaPublicacion'>, ahora: Date): boolean {
  return e.estado === 'publicada' && ahora.getTime() >= e.fechaPublicacion.getTime();
}

/** §11.5: el tiempo efectivo es el menor entre inicio + duración y el cierre. Con la duración y el cierre EFECTIVOS del estudiante (fase D). */
export function limiteDelIntento(inicio: Date, duracionEfectivaMinutos: number, cierreDelEstudiante: Date): Date {
  return new Date(Math.min(inicio.getTime() + duracionEfectivaMinutos * 60_000, cierreDelEstudiante.getTime()));
}

/**
 * D-247: nuevo límite de un intento en curso tras una concesión aprobada, o null si no cambia: solo al alza y solo si el intento no ha
 * vencido (uno vencido ya se cerró o se cerrará con su límite).
 */
export function limiteAmpliado(actual: Date, inicio: Date, duracionEfectivaMinutos: number, cierreDelEstudiante: Date, ahora: Date): Date | null {
  if (intentoVencido(actual, ahora)) return null;
  const nuevo = limiteDelIntento(inicio, duracionEfectivaMinutos, cierreDelEstudiante);
  return nuevo.getTime() > actual.getTime() ? nuevo : null;
}

/** D-192: sin margen; con el instante igual al límite el intento ya venció. */
export function intentoVencido(limiteEn: Date, ahora: Date): boolean {
  return ahora.getTime() >= limiteEn.getTime();
}

/**
 * El barrido solo cierra lo vencido hace al menos este margen: una escritura recibida antes del límite alcanza a confirmarse. Cubre el
 * análisis de ClamAV de una subida de adjuntos (hasta 30 s, `archivos.service.ts`) más 5 s.
 */
export const MARGEN_BARRIDO_MS = 35_000;

/** Por qué se cierra un intento vencido: llegó su cierre (el efectivo del estudiante, fase D), o se agotó su duración. */
export function origenDeCierreAutomatico(limiteEn: Date, cierreDelEstudiante: Date, finDeDuracion?: Date): OrigenFin {
  // Un límite anterior a inicio + duración lo puso un cierre (aunque luego se reabriera): no se agotó la duración.
  if (finDeDuracion && limiteEn.getTime() < finDeDuracion.getTime()) return 'cierre_general';
  return limiteEn.getTime() >= cierreDelEstudiante.getTime() ? 'cierre_general' : 'tiempo';
}

// ================================================================================ puntuación

const centesimas = (n: number) => Math.round(n * 100);

/**
 * Puntos de una pregunta cerrada (D-193): selección única y verdadero/falso exactos; selección múltiple TODO O NADA (el conjunto
 * elegido debe ser exactamente el de las correctas). Sin respuesta, 0. Trabaja en centésimas.
 */
export function puntuarCerrada(tipo: TipoPregunta, correctas: string[], elegidas: string[], puntos: number): { puntos: number; correcta: boolean } {
  const unicas = new Set(elegidas);
  const esCorrecta = unicas.size > 0 && unicas.size === correctas.length && correctas.every((c) => unicas.has(c)) && (tipo === 'seleccion_multiple' || unicas.size === 1);
  return { puntos: esCorrecta ? centesimas(puntos) / 100 : 0, correcta: esCorrecta };
}

/** D-195: puntos obtenidos / puntos posibles × 100, con 2 decimales (0 si no hay puntos posibles; nunca fuera de 0–100). */
export function notaSobre100(obtenidos: number, posibles: number): number {
  const p = centesimas(posibles);
  if (p <= 0) return 0;
  const nota = Math.round((centesimas(obtenidos) * 10_000) / p) / 100;
  const acotada = Math.min(Math.max(nota, 0), 100);
  return notaValida(acotada) ? acotada : Math.round(acotada * 100) / 100;
}

export function sumarPuntos(valores: number[]): number {
  return valores.reduce((a, v) => a + centesimas(v), 0) / 100;
}

// ================================================================================ envío y navegación

export function esRespondida(opcionesElegidas: string[] | undefined | null): boolean {
  return !!opcionesElegidas && opcionesElegidas.length > 0;
}

export function esAbierta(tipo: TipoPregunta): boolean {
  return tipo === 'respuesta_corta' || tipo === 'respuesta_larga';
}

/** D-210 (provisionales): respuesta corta hasta 500 caracteres y larga hasta 20 000. */
export const MAX_TEXTO_CORTA = 500;
export const MAX_TEXTO_LARGA = 20_000;

export function maximoDeTexto(tipo: TipoPregunta): number {
  return tipo === 'respuesta_corta' ? MAX_TEXTO_CORTA : MAX_TEXTO_LARGA;
}

/** Adjuntos que admite una pregunta abierta (D-209), fijos con la versión. */
export interface ConfigAdjuntos {
  formatos: string[];
  tamanoMaximoMb: number;
  maxArchivos: number;
}

export function configAdjuntos(v: { permiteAdjuntos: boolean; formatosAdjuntos: string[]; tamanoMaximoMb: number | null; maxAdjuntos: number | null }): ConfigAdjuntos | null {
  if (!v.permiteAdjuntos || v.tamanoMaximoMb === null || v.maxAdjuntos === null) return null;
  return { formatos: [...v.formatosAdjuntos], tamanoMaximoMb: v.tamanoMaximoMb, maxArchivos: v.maxAdjuntos };
}

/**
 * ¿Está respondida la pregunta? Cerrada: con alguna opción. Abierta: con texto (no vacío) o al menos un adjunto vigente (D-210).
 * Rige para las obligatorias (D-191, D-208) y para saber qué abiertas quedan por revisar.
 */
export function respondidaDe(tipo: TipoPregunta, r: { opcionesElegidas?: string[] | null; texto?: string | null; adjuntosVigentes?: number } | null | undefined): boolean {
  if (!r) return false;
  if (esAbierta(tipo)) return !!r.texto?.trim() || (r.adjuntosVigentes ?? 0) > 0;
  return esRespondida(r.opcionesElegidas);
}

/** §11.8: el envío manual exige responder las obligatorias; el cierre automático no. Devuelve las que faltan (posiciones mostradas). */
export function obligatoriasSinResponder(preguntas: { ordenMostrado: number; obligatoria: boolean; respondida: boolean }[]): number[] {
  return preguntas.filter((p) => p.obligatoria && !p.respondida).map((p) => p.ordenMostrado);
}

export function puedeEnviar(preguntas: { ordenMostrado: number; obligatoria: boolean; respondida: boolean }[]): boolean {
  return obligatoriasSinResponder(preguntas).length === 0;
}

/** Navegación secuencial (§11.7): solo se responde la pregunta actual y no se vuelve atrás. La libre permite cualquiera. */
export function puedeResponder(navegacion: Navegacion, preguntaActual: number, ordenMostrado: number): boolean {
  return navegacion === 'libre' || ordenMostrado === preguntaActual;
}

/** D-191: en la navegación secuencial una obligatoria sin responder impide avanzar. */
export type MotivoSinAvance = 'navegacion-libre' | 'ultima-pregunta' | 'obligatoria-sin-responder';

export function motivoSinAvance(
  navegacion: Navegacion,
  actual: { ordenMostrado: number; obligatoria: boolean; respondida: boolean },
  totalPreguntas: number,
): MotivoSinAvance | null {
  if (navegacion !== 'secuencial') return 'navegacion-libre';
  if (actual.ordenMostrado >= totalPreguntas) return 'ultima-pregunta';
  if (actual.obligatoria && !actual.respondida) return 'obligatoria-sin-responder';
  return null;
}

// ================================================================================ revisión del estudiante (D-196)

/**
 * ¿Ya puede ver el estudiante lo que configuró el tutor? Solo con el intento finalizado. `al_enviar` siempre; `al_cierre` con el cierre
 * general ya pasado (D-260: el MAYOR cierre efectivo de todas las matrículas visibles; quien llama pasa esa disponibilidad); `al_publicar` cuando el tutor ya publicó las calificaciones de la evaluación (D-197); `nunca` jamás.
 */
export function revisionVisible(momento: MomentoRevision, intentoFinalizado: boolean, disponibilidad: DisponibilidadEvaluacion, calificacionesPublicadas = false): boolean {
  if (!intentoFinalizado) return false;
  if (momento === 'al_enviar') return true;
  if (momento === 'al_cierre') return disponibilidad === 'cerrada';
  if (momento === 'al_publicar') return calificacionesPublicadas;
  return false;
}

/**
 * D-205: con `al_enviar` las respuestas correctas solo se ven cuando el estudiante ya no puede hacer más intentos: la evaluación cerró,
 * o agotó los intentos y no tiene ninguno en curso. Respuestas y aciertos con `al_enviar` sí se ven tras cada envío.
 */
export function correctasVisibles(
  momento: MomentoRevision,
  intentoFinalizado: boolean,
  disponibilidad: DisponibilidadEvaluacion,
  intentos: { usados: number; maximos: number; enCurso: boolean },
  calificacionesPublicadas = false,
  /** D-260: disponibilidad con el mayor cierre efectivo de todos (para `al_cierre`); por omisión, la del propio estudiante. */
  disponibilidadGlobal: DisponibilidadEvaluacion = disponibilidad,
): boolean {
  if (momento !== 'al_enviar') return revisionVisible(momento, intentoFinalizado, disponibilidadGlobal, calificacionesPublicadas);
  if (!intentoFinalizado) return false;
  return disponibilidad === 'cerrada' || (intentos.usados >= intentos.maximos && !intentos.enCurso);
}

// ================================================================================ revisión y calificación (fase B)

/** Puntos de una pregunta de un intento finalizado: los de la pregunta, la puntuación manual (si hay) y la automática del cierre. */
export interface PuntosDePregunta {
  puntos: number;
  /** Revisión de una abierta o ajuste de una cerrada (D-194, D-199). */
  manual: number | null;
  /** Lo que dejó el cierre: cerradas puntuadas; abiertas sin responder, 0; abiertas respondidas, nulo (por revisar). */
  automatico: number | null;
}

/** Puntos efectivos: la puntuación manual manda; si no la hay, la automática; nulo = pendiente de revisión. */
export function puntosEfectivos(p: Pick<PuntosDePregunta, 'manual' | 'automatico'>): number | null {
  return p.manual ?? p.automatico;
}

export interface ResumenDePuntos {
  /** Suma de los puntos ya definidos (los pendientes no suman). */
  obtenidos: number;
  posibles: number;
  /** Abiertas respondidas todavía sin revisar. */
  pendientes: number;
  /** Solo sin pendientes (D-195); con pendientes, nulo («Pendiente de revisión»). */
  notaFinal: number | null;
  /** Con los pendientes como 0: es la nota automática del cierre mientras no se revisa nada. */
  notaParcial: number;
}

export function resumirPuntos(preguntas: PuntosDePregunta[]): ResumenDePuntos {
  const efectivos = preguntas.map(puntosEfectivos);
  const obtenidos = sumarPuntos(efectivos.filter((e): e is number => e !== null));
  const posibles = sumarPuntos(preguntas.map((p) => p.puntos));
  const pendientes = efectivos.filter((e) => e === null).length;
  const notaParcial = notaSobre100(obtenidos, posibles);
  return { obtenidos, posibles, pendientes, notaFinal: pendientes === 0 ? notaParcial : null, notaParcial };
}

/** Puntos manuales: de 0 a los de la pregunta, con hasta 2 decimales. */
export function puntosManualValidos(puntos: unknown, maximo: number): puntos is number {
  if (typeof puntos !== 'number' || !Number.isFinite(puntos) || puntos < 0 || centesimas(puntos) > centesimas(maximo)) return false;
  return Math.abs(centesimas(puntos) - puntos * 100) < 1e-6;
}

/**
 * Estado de un estudiante en la evaluación para el tutor. `calificada` y `no_rendida` salen de su calificación; sin ella, un intento en
 * curso, con abiertas por revisar (del último intento finalizado) o listo para calificar; sin intentos, «sin rendir».
 */
export type EstadoCalificacionEstudiante = 'sin_rendir' | 'en_curso' | 'por_revisar' | 'sin_calificar' | 'calificada' | 'no_rendida';

export function estadoDeEstudiante(x: { calificacion: { noRendida: boolean } | null; enCurso: boolean; finalizados: number; pendientesDelUltimo: number }): EstadoCalificacionEstudiante {
  if (x.calificacion) return x.calificacion.noRendida ? 'no_rendida' : 'calificada';
  if (x.enCurso) return 'en_curso';
  if (x.finalizados === 0) return 'sin_rendir';
  return x.pendientesDelUltimo > 0 ? 'por_revisar' : 'sin_calificar';
}

/**
 * Bloqueos de la publicación de calificaciones (D-197, D-211, D-212, D-254), en el orden en que se informan. `solicitudes-plazo-pendientes`:
 * hay solicitudes de plazo sin resolver; `plazos-individuales-abiertos`: algún estudiante tiene un cierre efectivo futuro.
 */
export type BloqueoPublicacion =
  | 'no-publicada'
  | 'ya-publicadas'
  | 'evaluacion-no-cerrada'
  | 'solicitudes-plazo-pendientes'
  | 'plazos-individuales-abiertos'
  | 'intentos-en-curso'
  | 'estudiantes-sin-calificar'
  | 'sin-calificaciones';

/** Cuántos de los cierres efectivos (uno por estudiante) están todavía por llegar. */
export function cierresFuturos(cierresEfectivos: Date[], ahora: Date): number {
  return cierresEfectivos.filter((c) => c.getTime() > ahora.getTime()).length;
}

export function bloqueoDePublicacion(x: {
  estado: EstadoEvaluacion;
  publicadasEn: Date | null;
  disponibilidad: DisponibilidadEvaluacion;
  enCurso: number;
  sinCalificar: number;
  calificaciones: number;
  /** D-254: solicitudes de plazo pendientes y estudiantes con cierre efectivo futuro (por omisión, ninguno). */
  solicitudesPendientes?: number;
  cierresEfectivosFuturos?: number;
}): BloqueoPublicacion | null {
  if (x.estado !== 'publicada') return 'no-publicada';
  if (x.publicadasEn) return 'ya-publicadas';
  if (x.disponibilidad !== 'cerrada') return 'evaluacion-no-cerrada';
  if ((x.solicitudesPendientes ?? 0) > 0) return 'solicitudes-plazo-pendientes';
  if ((x.cierresEfectivosFuturos ?? 0) > 0) return 'plazos-individuales-abiertos';
  if (x.enCurso > 0) return 'intentos-en-curso';
  if (x.sinCalificar > 0) return 'estudiantes-sin-calificar';
  if (x.calificaciones === 0) return 'sin-calificaciones';
  return null;
}

// ================================================================================ edición y estado del curso

export interface PermisosEdicionEvaluacion {
  /** Antes de ser visible: todo se edita. */
  libre: boolean;
  /** Tras publicar, editar exige motivo (como D-156). */
  motivoObligatorio: boolean;
  /** Fechas: solo antes de ser visible; después son extensiones o reaperturas (fase D). */
  fechas: boolean;
  /** Preguntas, puntos, navegación y duración: antes de ser visible o sin intentos. */
  estructura: boolean;
  bajarIntentos: boolean;
}

export function edicionPermitida(e: Pick<FechasEvaluacion, 'estado' | 'fechaPublicacion' | 'fechaApertura' | 'cierreVigente'>, ahora: Date, tieneIntentos: boolean): PermisosEdicionEvaluacion {
  const visible = visibleParaEstudiante(e, ahora);
  const libre = !visible;
  return { libre, motivoObligatorio: e.estado === 'publicada', fechas: libre, estructura: !tieneIntentos, bajarIntentos: !tieneIntentos };
}

/** D-184: como en las actividades (En preparación o En curso se gestiona; Suspendido y Finalizado, solo consulta; Cancelado, D-159). */
export function gestionEvaluaciones(estado: EstadoConvocatoria): GestionActividades {
  return gestionActividades(estado);
}

/** Motivo por el que hoy no se puede iniciar un intento (null si se puede). Se rinde solo con el curso En curso (D-184). */
export type MotivoSinInicio = 'invalidada' | 'borrador' | 'programada' | 'cerrada' | 'curso-no-iniciado' | 'curso-solo-lectura' | 'intentos-agotados';

export function motivoSinInicio(d: DisponibilidadEvaluacion, estadoConvocatoria: EstadoConvocatoria, intentosUsados: number, permitidos: number, invalidada = false): MotivoSinInicio | null {
  if (invalidada) return 'invalidada';
  if (d === 'borrador' || d === 'programada' || d === 'cerrada') return d;
  if (!admiteEntregas(estadoConvocatoria)) return estadoDeCurso(estadoConvocatoria) === 'en_preparacion' ? 'curso-no-iniciado' : 'curso-solo-lectura';
  if (intentosUsados >= permitidos) return 'intentos-agotados';
  return null;
}

// ================================================================================ preguntas al azar (fase C, D-233…D-238)

/** D-190, D-236: tope de lo que ve el estudiante (fijas + suma de cantidades) y de preguntas entre todos los grupos. */
export const MAX_PREGUNTAS_VISTAS = 100;
export const MAX_PREGUNTAS_EN_GRUPOS = 300;

export interface EstructuraDeEvaluacion {
  /** Puntos de cada pregunta fija. */
  fijas: { puntos: number }[];
  /** Cada grupo al azar: salen `cantidad` preguntas de `disponibles`, con `puntos` cada una. */
  grupos: { cantidad: number; puntos: number; disponibles: number }[];
}

/** Lo que ve el estudiante: fijas + Σ cantidades. ÚNICA fuente de `totalPreguntas` y `puntosTotales` (resumen, detalle y rendición). */
export function totalesDeEvaluacion(e: Pick<EstructuraDeEvaluacion, 'fijas'> & { grupos: { cantidad: number; puntos: number }[] }): { totalPreguntas: number; puntosTotales: number } {
  return {
    totalPreguntas: e.fijas.length + e.grupos.reduce((a, g) => a + g.cantidad, 0),
    puntosTotales: sumarPuntos([...e.fijas.map((f) => f.puntos), ...e.grupos.flatMap((g) => Array.from({ length: g.cantidad }, () => g.puntos))]),
  };
}

export type ErrorDeEstructura = 'grupo-cantidad-invalida' | 'grupo-insuficiente' | 'demasiadas-preguntas' | 'demasiadas-en-grupos';

/** Primer error de la estructura (el servicio lo convierte en un 400 con ese código), o null si es válida. */
export function errorDeEstructura(e: EstructuraDeEvaluacion): ErrorDeEstructura | null {
  if (e.grupos.some((g) => !Number.isInteger(g.cantidad) || g.cantidad < 1 || g.cantidad > MAX_PREGUNTAS_VISTAS)) return 'grupo-cantidad-invalida';
  if (e.grupos.some((g) => g.disponibles < g.cantidad)) return 'grupo-insuficiente';
  if (e.fijas.length + e.grupos.reduce((a, g) => a + g.cantidad, 0) > MAX_PREGUNTAS_VISTAS) return 'demasiadas-preguntas';
  if (e.grupos.reduce((a, g) => a + g.disponibles, 0) > MAX_PREGUNTAS_EN_GRUPOS) return 'demasiadas-en-grupos';
  return null;
}

/** Sortea `cantidad` elementos distintos de `candidatos` (Fisher–Yates parcial). `azar(n)` devuelve un entero en [0, n). */
export function sortear<T>(candidatos: readonly T[], cantidad: number, azar: (maximoExclusivo: number) => number = randomInt): T[] {
  const a = [...candidatos];
  const n = Math.min(Math.max(cantidad, 0), a.length);
  for (let i = 0; i < n; i += 1) {
    const j = i + azar(a.length - i);
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a.slice(0, n);
}

// ================================================================================ estadísticas (fase C, §11.14, D-239…D-241)

export type ClaseDeRespuesta = 'correcta' | 'parcial' | 'incorrecta' | 'sin_responder' | 'por_revisar';

/**
 * D-241: correcta = puntos completos; parcial = entre 0 y los completos; incorrecta = respondida con 0; sin responder aparte; una abierta
 * respondida sin puntos definidos queda por revisar. `efectivo` es la puntuación manual si existe, si no la automática (nulo = sin revisar).
 */
export function clasificarRespuesta(x: { respondida: boolean; efectivo: number | null; posibles: number }): ClaseDeRespuesta {
  if (!x.respondida) return 'sin_responder';
  if (x.efectivo === null) return 'por_revisar';
  const e = centesimas(x.efectivo);
  if (e >= centesimas(x.posibles)) return 'correcta';
  return e > 0 ? 'parcial' : 'incorrecta';
}

export interface ConteoDePregunta {
  presentada: number;
  correctas: number;
  parciales: number;
  incorrectas: number;
  sinResponder: number;
  porRevisar: number;
  /** Media de los puntos efectivos definidos (2 decimales); nulo si ninguno está definido. */
  puntosMedios: number | null;
  /** Correctas / evaluadas (todas menos las por revisar); nulo sin evaluadas. */
  tasaAcierto: number | null;
  /** (Incorrectas + sin responder) / evaluadas; nulo sin evaluadas. */
  tasaError: number | null;
}

/** Cuenta las filas agrupadas (misma pregunta, misma respuesta, mismos puntos) y calcula las tasas con 4 decimales (D-241). */
export function resumirPregunta(filas: { respondida: boolean; efectivo: number | null; posibles: number; cuantas: number }[]): ConteoDePregunta {
  const c = { presentada: 0, correctas: 0, parciales: 0, incorrectas: 0, sinResponder: 0, porRevisar: 0 };
  let suma = 0;
  let definidos = 0;
  for (const f of filas) {
    c.presentada += f.cuantas;
    const clase = clasificarRespuesta(f);
    if (clase === 'correcta') c.correctas += f.cuantas;
    else if (clase === 'parcial') c.parciales += f.cuantas;
    else if (clase === 'incorrecta') c.incorrectas += f.cuantas;
    else if (clase === 'sin_responder') c.sinResponder += f.cuantas;
    else c.porRevisar += f.cuantas;
    if (f.efectivo !== null) {
      suma += centesimas(f.efectivo) * f.cuantas;
      definidos += f.cuantas;
    }
  }
  const evaluadas = c.presentada - c.porRevisar;
  const tasa = (n: number) => (evaluadas > 0 ? Math.round((n / evaluadas) * 10_000) / 10_000 : null);
  return { ...c, puntosMedios: definidos > 0 ? Math.round(suma / definidos) / 100 : null, tasaAcierto: tasa(c.correctas), tasaError: tasa(c.incorrectas + c.sinResponder) };
}

export const TAMANO_RANKING = 5;

/**
 * D-241: «Más errores» y «Más aciertos» se ordenan por tasa, no por conteo; solo entran las que tienen al menos un error (o acierto).
 * Empates: más evaluadas primero y luego el orden de aparición (estable).
 */
export function ranking<T extends { tasaAcierto: number | null; tasaError: number | null; presentada: number; porRevisar: number }>(preguntas: T[], por: 'errores' | 'aciertos', tamano = TAMANO_RANKING): T[] {
  const tasa = (p: T) => (por === 'errores' ? p.tasaError : p.tasaAcierto);
  return preguntas
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => (tasa(p) ?? 0) > 0)
    .sort((a, b) => tasa(b.p)! - tasa(a.p)! || b.p.presentada - b.p.porRevisar - (a.p.presentada - a.p.porRevisar) || a.i - b.i)
    .slice(0, tamano)
    .map(({ p }) => p);
}

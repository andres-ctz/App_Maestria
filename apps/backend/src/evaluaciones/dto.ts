import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateIf, ValidateNested } from 'class-validator';
import { MAX_DESTINATARIOS_PLAZO, MAX_MOTIVO_PLAZO } from '../actividades/dto.js';
import { etiquetaZona, REGEX_FECHA_HORA_LOCAL } from '../comun/zona-horaria.js';
import { MAX_PREGUNTAS_EN_GRUPOS } from './reglas.js';

/** Límites de D-190 y de las preguntas (las cotas de texto son provisionales, como D-146). */
export const MAX_TITULO = 200;
export const MAX_INSTRUCCIONES = 10_000;
export const MAX_ENUNCIADO = 5000;
export const MAX_TEXTO_OPCION = 1000;
export const MAX_OPCIONES = 10;
export const MAX_TEMA = 100;
export const MAX_PREGUNTAS_EVALUACION = 100;
export const MAX_DURACION_MINUTOS = 480;
export const MAX_INTENTOS = 10;
/** D-209: adjuntos de las abiertas, de 1 a 20 MB y de 1 a 5 archivos. */
export const MAX_TAMANO_ADJUNTO_MB = 20;
export const MAX_ADJUNTOS_RESPUESTA = 5;
/** Cotas provisionales (como D-146): respuesta modelo de una abierta y comentarios de la revisión (D-215). */
export const MAX_RESPUESTA_MODELO = 5000;
export const MAX_COMENTARIO_PREGUNTA = 2000;
export const MAX_RETROALIMENTACION_EVALUACION = 5000;

const MENSAJE_FECHA = (): string => `La fecha y hora debe tener el formato AAAA-MM-DDTHH:mm (${etiquetaZona()}, sin desfase).`;
export const TIPOS_PREGUNTA = ['seleccion_unica', 'seleccion_multiple', 'verdadero_falso', 'respuesta_corta', 'respuesta_larga'] as const;
const MOMENTOS = ['al_enviar', 'al_cierre', 'al_publicar', 'nunca'] as const;

export class TemaDto {
  @IsString()
  @MinLength(1, { message: 'Escribe el nombre del tema.' })
  @MaxLength(MAX_TEMA)
  nombre!: string;
}

export class OpcionDto {
  @IsString()
  @MinLength(1, { message: 'Cada opción necesita texto.' })
  @MaxLength(MAX_TEXTO_OPCION)
  texto!: string;

  @IsBoolean()
  correcta!: boolean;
}

/** Adjuntos que admite una pregunta abierta (D-209): formatos de D-137, tamaño máximo en MB y cuántos archivos por respuesta. */
export class AdjuntosPreguntaDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Elige al menos un formato.' })
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(10, { each: true })
  formatos!: string[];

  @Type(() => Number)
  @IsInt({ message: 'El tamaño máximo debe ser un entero de MB.' })
  @Min(1, { message: 'El tamaño mínimo es de 1 MB.' })
  @Max(MAX_TAMANO_ADJUNTO_MB, { message: `El tamaño máximo es de ${MAX_TAMANO_ADJUNTO_MB} MB.` })
  tamanoMaximoMb!: number;

  @Type(() => Number)
  @IsInt({ message: 'La cantidad de archivos debe ser un entero.' })
  @Min(1, { message: 'Admite al menos 1 archivo.' })
  @Max(MAX_ADJUNTOS_RESPUESTA, { message: `Como mucho ${MAX_ADJUNTOS_RESPUESTA} archivos por respuesta.` })
  maxArchivos!: number;
}

/** Crear o editar una pregunta (PUT: crea una versión nueva con todos los datos). El tipo no cambia al editar. */
export class PreguntaDto {
  @IsIn(TIPOS_PREGUNTA, { message: 'El tipo de pregunta no es válido.' })
  tipo!: (typeof TIPOS_PREGUNTA)[number];

  @IsString()
  @MinLength(1, { message: 'Escribe el enunciado.' })
  @MaxLength(MAX_ENUNCIADO)
  enunciado!: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  temaId?: string | null;

  /** Verdadero/falso no lleva opciones: solo `verdadera` (la respuesta correcta). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_OPCIONES)
  @ValidateNested({ each: true })
  @Type(() => OpcionDto)
  opciones?: OpcionDto[];

  @IsOptional()
  @IsBoolean()
  verdadera?: boolean;

  /** Solo en las abiertas (D-209): sin él (o nulo) la pregunta no admite adjuntos. */
  @IsOptional()
  @ValidateNested()
  @Type(() => AdjuntosPreguntaDto)
  adjuntos?: AdjuntosPreguntaDto | null;

  /** Solo en las abiertas (D-214): opcional; el estudiante la ve según «ver las correctas». */
  @IsOptional()
  @IsString()
  @MaxLength(MAX_RESPUESTA_MODELO)
  respuestaModelo?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  motivo?: string | null;
}

export class CopiarPreguntasDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  preguntaIds!: string[];
}

export class EvaluacionDto {
  @IsString()
  @MinLength(1, { message: 'Escribe el título.' })
  @MaxLength(MAX_TITULO)
  titulo!: string;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_INSTRUCCIONES)
  instrucciones?: string | null;

  @Matches(REGEX_FECHA_HORA_LOCAL, { message: MENSAJE_FECHA })
  fechaPublicacion!: string;

  @Matches(REGEX_FECHA_HORA_LOCAL, { message: MENSAJE_FECHA })
  fechaApertura!: string;

  @Matches(REGEX_FECHA_HORA_LOCAL, { message: MENSAJE_FECHA })
  fechaCierre!: string;

  @Type(() => Number)
  @IsInt({ message: 'La duración debe ser un entero de minutos.' })
  @Min(1, { message: 'La duración mínima es de 1 minuto.' })
  @Max(MAX_DURACION_MINUTOS, { message: `La duración máxima es de ${MAX_DURACION_MINUTOS} minutos.` })
  duracionMinutos!: number;

  @Type(() => Number)
  @IsInt({ message: 'Los intentos deben ser un entero.' })
  @Min(1, { message: 'Debe haber al menos 1 intento.' })
  @Max(MAX_INTENTOS, { message: `Como mucho ${MAX_INTENTOS} intentos.` })
  intentosMaximos!: number;

  @IsIn(['libre', 'secuencial'], { message: 'La navegación debe ser libre o secuencial.' })
  navegacion!: 'libre' | 'secuencial';

  @IsOptional()
  @IsBoolean()
  ordenAleatorioPreguntas?: boolean;

  @IsOptional()
  @IsBoolean()
  ordenAleatorioOpciones?: boolean;

  @IsOptional()
  @IsIn(MOMENTOS)
  verRespuestas?: (typeof MOMENTOS)[number];

  @IsOptional()
  @IsIn(MOMENTOS)
  verAciertos?: (typeof MOMENTOS)[number];

  @IsOptional()
  @IsIn(MOMENTOS)
  verCorrectas?: (typeof MOMENTOS)[number];

  /** Obligatorio al editar una evaluación ya publicada (como D-156). */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  motivo?: string | null;

  /** D-253: solo al crear. La evaluación a la que sustituye (invalidada, de la misma asignatura). */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  sustituyeAId?: string | null;
}

/** D-250: invalidar exige el motivo (3 a 2000 caracteres). */
export class InvalidarEvaluacionDto {
  @IsString()
  @MinLength(3, { message: 'Escribe el motivo.' })
  @MaxLength(2000)
  motivo!: string;
}

export class MotivoDto {
  @IsString()
  @MinLength(3, { message: 'Escribe el motivo.' })
  @MaxLength(500)
  motivo!: string;
}

/**
 * Un elemento de la evaluación (fase C, D-233): una pregunta fija (`tipo: 'pregunta'`, con `preguntaId`) o un grupo al azar
 * (`tipo: 'grupo'`, con `cantidad` y su origen: `preguntaIds` o `temaId`). Los campos de uno que llegan en el otro los rechaza el servicio.
 * La lista es ordenada: la posición es el orden y se comparte entre fijas y grupos.
 */
export class ElementoEvaluacionDto {
  @IsIn(['pregunta', 'grupo'], { message: 'El tipo de elemento debe ser «pregunta» o «grupo».' })
  tipo!: 'pregunta' | 'grupo';

  /** Solo en una pregunta fija. */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  preguntaId?: string;

  /** Fija: puntos de la pregunta. Grupo: puntos de CADA pregunta que salga. */
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Los puntos admiten hasta 2 decimales.' })
  @Min(0.01, { message: 'Los puntos deben ser mayores que 0.' })
  @Max(9999.99)
  puntos!: number;

  /** Fija: obligatoria. Grupo: obligatoria para todas las preguntas que salgan (D-238). */
  @IsOptional()
  @IsBoolean()
  obligatoria?: boolean;

  /** Solo en un grupo: nombre opcional (hasta 100 caracteres). */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  nombre?: string | null;

  /** Solo en un grupo: con `preguntaIds`, el tema de donde salió la lista (informativo); sin ellos, el servidor fija la lista con las preguntas no archivadas del tema (D-234). */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  temaId?: string | null;

  /** Solo en un grupo: la lista de preguntas del grupo. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_PREGUNTAS_EN_GRUPOS, { message: `Entre todos los grupos hay como mucho ${MAX_PREGUNTAS_EN_GRUPOS} preguntas.` })
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  preguntaIds?: string[];

  /** Solo en un grupo: cuántas preguntas sortea cada intento (de 1 a 100). */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'La cantidad debe ser un entero.' })
  @Min(1, { message: 'El grupo debe sortear al menos una pregunta.' })
  @Max(MAX_PREGUNTAS_EVALUACION, { message: `Un grupo sortea como mucho ${MAX_PREGUNTAS_EVALUACION} preguntas.` })
  cantidad?: number;
}

/**
 * Lista ordenada completa de los elementos de la evaluación. Es obligatoria.
 */
export class PreguntasEvaluacionDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_PREGUNTAS_EVALUACION, { message: `Una evaluación admite como mucho ${MAX_PREGUNTAS_EVALUACION} elementos.` })
  @ValidateNested({ each: true })
  @Type(() => ElementoEvaluacionDto)
  elementos?: ElementoEvaluacionDto[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  motivo?: string | null;
}

/**
 * Respuesta del estudiante: `opcionIds` en las cerradas y `texto` en las abiertas (D-210). El servicio exige el campo que corresponde
 * al tipo de la pregunta y rechaza el otro.
 */
export class RespuestaDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_OPCIONES)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  opcionIds?: string[];

  @IsOptional()
  @IsString()
  // Sin cota aquí: la longitud (en puntos de código, tras recortar) y su código `texto-demasiado-largo` los decide el servicio según el
  // tipo de pregunta; el cuerpo de la petición ya está acotado por el límite de Express.
  texto?: string;
}

/** Puntos manuales de una pregunta de un intento finalizado (D-194, D-199) y su comentario (D-215). */
export class PuntuacionDto {
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Los puntos admiten hasta 2 decimales.' })
  @Min(0, { message: 'Los puntos no pueden ser negativos.' })
  @Max(9999.99)
  puntos!: number;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_COMENTARIO_PREGUNTA)
  comentario?: string | null;

  /** Obligatorio en los ajustes de cerradas (D-199) y en todo cambio posterior a la publicación (D-197). */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  motivo?: string | null;
}

/** Confirma el intento que cuenta de un estudiante y su retroalimentación general (D-198, D-215). */
export class CalificarEvaluacionDto {
  @IsString()
  @MaxLength(40)
  intentoId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_RETROALIMENTACION_EVALUACION)
  retroalimentacion?: string | null;

  /** Obligatorio al cambiar el intento que cuenta (D-198) y en todo cambio posterior a la publicación (D-197). */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  motivo?: string | null;
}

/** «No rendida» (D-216): a una matrícula o a todas las que no rindieron. */
export class NoRendidaDto {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  matriculaId?: string;

  @IsOptional()
  @IsBoolean()
  todos?: boolean;

  /** Obligatorio si las calificaciones ya están publicadas (D-197). */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  motivo?: string | null;
}

/** Motivo opcional (obligatorio solo si la evaluación ya está publicada: lo exige el servicio). */
export class MotivoOpcionalDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  motivo?: string | null;
}

// ------------------------------------------------------------------------------- plazos (fase D, D-245…D-248)

/** Máximo de minutos adicionales de «más tiempo» (D-246): igual que la duración máxima de una evaluación. */
export const MAX_MINUTOS_ADICIONALES = 480;

/**
 * Solicitud o concesión directa de un plazo en una evaluación (D-245). Extensión: solo para estudiantes seleccionados; reapertura: para
 * todos o para seleccionados (D-172); `tiempo` («más tiempo», D-246): solo seleccionados, con `minutosAdicionales` y SIN fecha. Los
 * destinatarios son siempre matrículas (D-183).
 */
export class SolicitudPlazoEvaluacionDto {
  @IsIn(['extension', 'reapertura', 'tiempo'], { message: 'El tipo debe ser extension, reapertura o tiempo.' })
  tipo!: 'extension' | 'reapertura' | 'tiempo';

  @IsIn(['todos', 'seleccionados'], { message: 'El alcance debe ser todos o seleccionados.' })
  alcance!: 'todos' | 'seleccionados';

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_DESTINATARIOS_PLAZO)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  matriculaIds?: string[];

  /** Obligatoria salvo en `tiempo` (que no lleva fecha). */
  @ValidateIf((o: SolicitudPlazoEvaluacionDto) => o.tipo !== 'tiempo')
  @Matches(REGEX_FECHA_HORA_LOCAL, { message: MENSAJE_FECHA })
  nuevaFecha?: string;

  /** Solo en `tiempo`: de 1 a 480 minutos. */
  @ValidateIf((o: SolicitudPlazoEvaluacionDto) => o.tipo === 'tiempo')
  @Type(() => Number)
  @IsInt({ message: 'Los minutos adicionales deben ser un entero.' })
  @Min(1, { message: 'Los minutos adicionales deben ser de 1 a 480.' })
  @Max(MAX_MINUTOS_ADICIONALES, { message: 'Los minutos adicionales deben ser de 1 a 480.' })
  minutosAdicionales?: number;

  @IsString()
  @MinLength(3, { message: 'Escribe el motivo.' })
  @MaxLength(MAX_MOTIVO_PLAZO)
  motivo!: string;
}

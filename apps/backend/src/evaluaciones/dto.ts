import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { REGEX_FECHA_HORA_LOCAL } from '../comun/zona-horaria.js';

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

const MENSAJE_FECHA = 'La fecha y hora debe tener el formato AAAA-MM-DDTHH:mm (hora de Ecuador, sin desfase).';
export const TIPOS_PREGUNTA = ['seleccion_unica', 'seleccion_multiple', 'verdadero_falso'] as const;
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
}

export class MotivoDto {
  @IsString()
  @MinLength(3, { message: 'Escribe el motivo.' })
  @MaxLength(500)
  motivo!: string;
}

export class PreguntaDeEvaluacionDto {
  @IsString()
  @MaxLength(40)
  preguntaId!: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Los puntos admiten hasta 2 decimales.' })
  @Min(0.01, { message: 'Los puntos deben ser mayores que 0.' })
  @Max(9999.99)
  puntos!: number;

  @IsOptional()
  @IsBoolean()
  obligatoria?: boolean;
}

/** Lista ordenada completa de las preguntas de la evaluación (la posición en la lista es el orden). */
export class PreguntasEvaluacionDto {
  @IsArray()
  @ArrayMaxSize(MAX_PREGUNTAS_EVALUACION, { message: `Una evaluación admite como mucho ${MAX_PREGUNTAS_EVALUACION} preguntas.` })
  @ValidateNested({ each: true })
  @Type(() => PreguntaDeEvaluacionDto)
  preguntas!: PreguntaDeEvaluacionDto[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  motivo?: string | null;
}

export class RespuestaDto {
  @IsArray()
  @ArrayMaxSize(MAX_OPCIONES)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  opcionIds!: string[];
}

/** Motivo opcional (obligatorio solo si la evaluación ya está publicada: lo exige el servicio). */
export class MotivoOpcionalDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  motivo?: string | null;
}

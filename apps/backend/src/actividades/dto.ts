import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { REGEX_FECHA_HORA_LOCAL } from '../comun/zona-horaria.js';

/** Límites de D-146 (provisional). */
export const MAX_TITULO = 200;
export const MAX_DESCRIPCION = 2000;
export const MAX_INSTRUCCIONES = 10_000;
export const MAX_COMENTARIO = 2000;
export const MAX_INTENTOS = 10;
export const MAX_ADJUNTOS = 10;
/** D-137: hasta 5 archivos por intento. */
export const MAX_ARCHIVOS_INTENTO = 5;

const MENSAJE_FECHA = 'La fecha y hora debe tener el formato AAAA-MM-DDTHH:mm (hora de Ecuador, sin desfase).';

/**
 * Crear y editar (PUT: se envían todos los datos; lo que no se envía —descripción, instrucciones, conjunto— se quita, como en D-125).
 * Las fechas son fecha-hora LOCAL sin desfase: el servidor las interpreta en America/Guayaquil.
 */
export class ActividadDto {
  @IsString()
  @MinLength(1, { message: 'Escribe el título.' })
  @MaxLength(MAX_TITULO)
  titulo!: string;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_DESCRIPCION)
  descripcion?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_INSTRUCCIONES)
  instrucciones?: string | null;

  @Matches(REGEX_FECHA_HORA_LOCAL, { message: MENSAJE_FECHA })
  fechaPublicacion!: string;

  @Matches(REGEX_FECHA_HORA_LOCAL, { message: MENSAJE_FECHA })
  fechaVencimiento!: string;

  @Type(() => Number)
  @IsInt({ message: 'Los intentos deben ser un entero.' })
  @Min(1, { message: 'Debe haber al menos 1 intento.' })
  @Max(MAX_INTENTOS, { message: `Como mucho ${MAX_INTENTOS} intentos.` })
  intentosMaximos!: number;

  @IsIn(['individual', 'grupal'], { message: 'La modalidad debe ser individual o grupal.' })
  modalidad!: 'individual' | 'grupal';

  /** Obligatorio si la modalidad es grupal; no se admite en la individual. Nunca da alcance por sí solo. */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  conjuntoId?: string | null;

  /** Obligatorio al editar una actividad ya publicada (D-153). */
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

/** Campos de texto del envío (multipart junto a los archivos, D-150). */
export class EnviarIntentoDto {
  @IsOptional()
  @IsString()
  @MaxLength(MAX_COMENTARIO)
  comentario?: string;

  /** Intentos usados que el estudiante veía al abrir el diálogo (D-144): si cambiaron, 409 «intentos-cambiaron». */
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_INTENTOS)
  intentosVistos!: number;
}

/** Motivo del cambio de adjuntos: obligatorio tras publicar (D-153), lo comprueba el servicio. */
export class AdjuntoCambioDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  motivo?: string;
}

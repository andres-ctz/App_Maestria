import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { etiquetaZona, REGEX_FECHA_HORA_LOCAL } from '../comun/zona-horaria.js';

/** Límites de D-146 (provisional). */
export const MAX_TITULO = 200;
export const MAX_DESCRIPCION = 2000;
export const MAX_INSTRUCCIONES = 10_000;
export const MAX_COMENTARIO = 2000;
export const MAX_INTENTOS = 10;
export const MAX_ADJUNTOS = 10;
/** D-137: hasta 5 archivos por intento. */
export const MAX_ARCHIVOS_INTENTO = 5;

const MENSAJE_FECHA = (): string => `La fecha y hora debe tener el formato AAAA-MM-DDTHH:mm (${etiquetaZona()}, sin desfase).`;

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

// ================================================================================ calificación (fase B)

/** D-165: comentario de retroalimentación y archivos. */
export const MAX_RETROALIMENTACION = 5000;
export const MAX_ARCHIVOS_RETROALIMENTACION = 5;

const MENSAJE_NOTA = 'La nota va de 0 a 100, con hasta 2 decimales.';

/** Calificar (PUT): el intento que cuenta (D-164), la nota original y el comentario. Sin comentario, se quita. */
export class CalificarDto {
  @IsString()
  @MaxLength(40)
  intentoId!: string;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false }, { message: MENSAJE_NOTA })
  @Min(0, { message: MENSAJE_NOTA })
  @Max(100, { message: MENSAJE_NOTA })
  nota!: number;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_RETROALIMENTACION)
  retroalimentacion?: string | null;

  /** Obligatorio tras publicar, al cambiar de intento o al reemplazar un «Sin entrega» (D-161, D-164); lo comprueba el servicio. */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  motivo?: string | null;
}

/** §10.6: penalización en puntos, siempre con motivo. 0 la quita. */
export class PenalizacionDto {
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false }, { message: 'La penalización va de 0 a 100 puntos, con hasta 2 decimales.' })
  @Min(0, { message: 'La penalización no puede ser negativa.' })
  @Max(100, { message: 'La penalización va de 0 a 100 puntos.' })
  puntos!: number;

  @IsString()
  @MinLength(3, { message: 'Escribe el motivo.' })
  @MaxLength(500)
  motivo!: string;
}

/** D-167: nota individual en una actividad grupal; `nota: null` quita el ajuste. Siempre con justificación. */
export class AjusteDto {
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false }, { message: MENSAJE_NOTA })
  @Min(0, { message: MENSAJE_NOTA })
  @Max(100, { message: MENSAJE_NOTA })
  nota?: number | null;

  @IsString()
  @MinLength(3, { message: 'Escribe la justificación.' })
  @MaxLength(500)
  justificacion!: string;
}

/** D-162: «Sin entrega» para todos los que faltan o para un sujeto (matrícula en la individual, grupo en la grupal). */
export class SinEntregaDto {
  @IsOptional()
  @IsBoolean()
  todos?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  matriculaId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  grupoId?: string;
}

// ================================================================================ plazos: extensiones y reaperturas (fase C)

/** Destinatarios como mucho por solicitud (matrículas o grupos de un curso). */
export const MAX_DESTINATARIOS_PLAZO = 500;
export const MAX_MOTIVO_PLAZO = 2000;

/**
 * Solicitud de plazo (tutor) o concesión directa (coordinador y administrador). La fecha es LOCAL sin desfase (America/Guayaquil).
 * D-172: una extensión es solo para seleccionados; una reapertura puede ser para todos o para seleccionados. Con «seleccionados» se
 * envían `matriculaIds` (actividad individual) o `grupoIds` (grupal), según la modalidad; con «todos», ninguno.
 */
export class SolicitudPlazoDto {
  @IsIn(['extension', 'reapertura'], { message: 'El tipo debe ser extension o reapertura.' })
  tipo!: 'extension' | 'reapertura';

  @IsIn(['todos', 'seleccionados'], { message: 'El alcance debe ser todos o seleccionados.' })
  alcance!: 'todos' | 'seleccionados';

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_DESTINATARIOS_PLAZO)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  matriculaIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_DESTINATARIOS_PLAZO)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  grupoIds?: string[];

  @Matches(REGEX_FECHA_HORA_LOCAL, { message: MENSAJE_FECHA })
  nuevaFecha!: string;

  @IsString()
  @MinLength(3, { message: 'Escribe el motivo.' })
  @MaxLength(MAX_MOTIVO_PLAZO)
  motivo!: string;
}

/** Aprobar (motivo opcional) o rechazar (motivo obligatorio, lo exige el servicio). */
export class ResolucionPlazoDto {
  @IsOptional()
  @IsString()
  @MaxLength(MAX_MOTIVO_PLAZO)
  motivo?: string | null;
}

export class FiltroSolicitudesPlazoDto {
  @IsOptional()
  @IsIn(['pendiente', 'aprobada', 'rechazada', 'cancelada'], { message: 'El estado no es válido.' })
  estado?: 'pendiente' | 'aprobada' | 'rechazada' | 'cancelada';
}

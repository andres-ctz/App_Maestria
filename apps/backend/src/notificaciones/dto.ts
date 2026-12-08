import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, MaxLength, Max, Min, ValidateNested } from 'class-validator';

export class FiltroNotificacionesDto {
  @IsOptional()
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean({ message: 'soloNoLeidas debe ser true o false.' })
  soloNoLeidas?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  pagina?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  tamano?: number;
}

const CATEGORIAS_VALIDAS = ['postulaciones_nuevas', 'documentos_pendientes', 'solicitudes_correccion', 'cambios_estado_postulacion', 'admisiones', 'matriculas', 'vencimientos', 'actividades_nuevas', 'entregas_pendientes', 'calificaciones', 'publicacion_resultados', 'seguimiento_academico', 'compromisos', 'eventos_relevantes_curso'] as const;
const CANALES_VALIDOS = ['interna', 'correo'] as const;
const ESTADOS_VALIDOS = ['pendiente', 'enviado', 'fallido', 'omitido'] as const;

/** Filtros del historial (§14.5). Las fechas son AAAA-MM-DD en la zona institucional. */
export class FiltroHistorialDto {
  /** Texto parcial del correo, los nombres o los apellidos del destinatario. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  usuario?: string;

  @IsOptional()
  @IsIn(CATEGORIAS_VALIDAS, { message: 'Categoría no válida.' })
  categoria?: (typeof CATEGORIAS_VALIDAS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(60)
  tipo?: string;

  @IsOptional()
  @IsIn(CANALES_VALIDOS, { message: 'Canal no válido.' })
  canal?: (typeof CANALES_VALIDOS)[number];

  @IsOptional()
  @IsIn(ESTADOS_VALIDOS, { message: 'Estado no válido.' })
  estado?: (typeof ESTADOS_VALIDOS)[number];

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'desde debe ser AAAA-MM-DD.' })
  desde?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'hasta debe ser AAAA-MM-DD.' })
  hasta?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  pagina?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  tamano?: number;
}

export class PreferenciaItemDto {
  @IsString()
  categoria!: string;

  @IsString()
  canal!: string;

  @IsBoolean({ message: 'activo debe ser true o false.' })
  activo!: boolean;
}

export class ActualizarPreferenciasDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(60)
  @ValidateNested({ each: true })
  @Type(() => PreferenciaItemDto)
  preferencias!: PreferenciaItemDto[];
}

export class ConfiguracionItemDto {
  @IsString()
  categoria!: string;

  @IsBoolean({ message: 'activo debe ser true o false.' })
  activo!: boolean;
}

export class ActualizarConfiguracionDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => ConfiguracionItemDto)
  categorias!: ConfiguracionItemDto[];
}

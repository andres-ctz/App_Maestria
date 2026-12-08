import { Type } from 'class-transformer';
import { IsIn, IsInt, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

export const TIPOS_REGISTRO = ['contacto_tutoria', 'seguimiento', 'observacion'] as const;
export const MEDIOS_CONTACTO = ['presencial', 'videollamada', 'llamada', 'correo', 'mensaje'] as const;
export const RESULTADOS_CONTACTO = ['contactado', 'no_contesta'] as const;
export const NIVELES_FILTRO_RIESGO = ['alto', 'medio', 'bajo', 'sin-calcular'] as const;
export const ESTADOS_NUEVOS_COMPROMISO = ['cumplido', 'no_cumplido', 'cancelado'] as const;

const FECHA_HORA = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export class RegistroSeguimientoDto {
  @IsIn(TIPOS_REGISTRO, { message: 'El tipo debe ser contacto_tutoria, seguimiento u observacion.' })
  tipo!: (typeof TIPOS_REGISTRO)[number];

  @IsOptional()
  @IsIn(MEDIOS_CONTACTO, { message: 'El medio debe ser presencial, videollamada, llamada, correo o mensaje.' })
  medio?: (typeof MEDIOS_CONTACTO)[number];

  @IsOptional()
  @IsIn(RESULTADOS_CONTACTO, { message: 'El resultado debe ser contactado o no_contesta.' })
  resultado?: (typeof RESULTADOS_CONTACTO)[number];

  /** AAAA-MM-DDTHH:mm en la hora de Ecuador. */
  @IsString()
  @Matches(FECHA_HORA, { message: 'La fecha y hora del contacto deben ser AAAA-MM-DDTHH:mm.' })
  fechaContacto!: string;

  @IsString()
  @MinLength(1, { message: 'Escribe la descripción.' })
  @MaxLength(2000)
  descripcion!: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  asignaturaId?: string;
}

export class CompromisoDto {
  @IsString()
  @MinLength(1, { message: 'Escribe la descripción.' })
  @MaxLength(2000)
  descripcion!: string;

  /** AAAA-MM-DD. */
  @IsString()
  @Matches(FECHA, { message: 'La fecha límite debe ser AAAA-MM-DD.' })
  fechaLimite!: string;

  /** Registro de la misma matrícula que originó el compromiso. */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  registroId?: string;
}

export class CambiarEstadoCompromisoDto {
  @IsIn(ESTADOS_NUEVOS_COMPROMISO, { message: 'El estado debe ser cumplido, no_cumplido o cancelado.' })
  estado!: (typeof ESTADOS_NUEVOS_COMPROMISO)[number];

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  motivo?: string;
}

export class AnularRegistroDto {
  @IsString()
  @MinLength(1, { message: 'Escribe el motivo.' })
  @MaxLength(2000)
  motivo!: string;

  /** Registro corregido que sustituye al anulado (D-280). */
  @IsOptional()
  @IsObject({ message: 'El reemplazo debe ser un registro.' })
  @ValidateNested()
  @Type(() => RegistroSeguimientoDto)
  reemplazo?: RegistroSeguimientoDto;
}

export class FiltroSeguimientoTutorDto {
  @IsOptional()
  @IsString()
  @MaxLength(60)
  cursoId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  asignaturaId?: string;

  @IsOptional()
  @IsIn(['true', 'false'], { message: 'incluirRetiradas debe ser true o false.' })
  incluirRetiradas?: string;

  /** Nivel de riesgo (D-415): el del curso para la gestión; el calculado con sus asignaturas para el tutor. */
  @IsOptional()
  @IsIn(NIVELES_FILTRO_RIESGO, { message: 'El nivel de riesgo debe ser alto, medio, bajo o sin-calcular.' })
  riesgo?: (typeof NIVELES_FILTRO_RIESGO)[number];
}

export class FiltroSeguimientoGestionDto {
  @IsOptional()
  @IsString()
  @MaxLength(60)
  programaId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  convocatoriaId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  cursoId?: string;

  @IsOptional()
  @IsIn(['true', 'false'], { message: 'incluirRetiradas debe ser true o false.' })
  incluirRetiradas?: string;

  /** Nivel de riesgo (D-415): el del curso para la gestión; el calculado con sus asignaturas para el tutor. */
  @IsOptional()
  @IsIn(NIVELES_FILTRO_RIESGO, { message: 'El nivel de riesgo debe ser alto, medio, bajo o sin-calcular.' })
  riesgo?: (typeof NIVELES_FILTRO_RIESGO)[number];

  /** Paginación simple (por defecto página 1 y 50 por página; máximo 200). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  pagina?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  tamano?: number;
}

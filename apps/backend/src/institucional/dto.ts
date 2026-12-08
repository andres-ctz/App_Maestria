import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import { Modalidad, UnidadDuracion } from '../generated/prisma/enums.js';

const CODIGO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,29}$/;
const MENSAJE_CODIGO = 'El código admite de 1 a 30 letras, números, puntos, guiones o guiones bajos, sin espacios.';
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export class FiltroEstadoDto {
  @IsOptional()
  @IsIn(['activo', 'inactivo'])
  estado?: 'activo' | 'inactivo';

  @IsOptional()
  @IsString()
  @MaxLength(100)
  busqueda?: string;
}

export class MotivoDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  motivo?: string;
}

/** Desactivar un período o cambiar una asignación exige motivo (D-043, §2.4). */
export class MotivoObligatorioDto {
  @IsString()
  @MinLength(3, { message: 'Escribe el motivo.' })
  @MaxLength(500)
  motivo!: string;
}

/** Reasignar el coordinador de un programa exige el motivo (§2.5). */
export class ReasignarCoordinadorDto {
  @IsString()
  @MinLength(1)
  coordinadorId!: string;

  @IsString()
  @MinLength(3, { message: 'Escribe el motivo.' })
  @MaxLength(500)
  motivo!: string;
}

export class FacultadDto {
  @Matches(CODIGO, { message: MENSAJE_CODIGO })
  codigo!: string;

  @IsString()
  @MinLength(1, { message: 'Escribe el nombre.' })
  @MaxLength(150)
  nombre!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  descripcion?: string | null;
}

export class ProgramaDto {
  @Matches(CODIGO, { message: MENSAJE_CODIGO })
  codigo!: string;

  @IsString()
  @MinLength(1, { message: 'Escribe el nombre oficial.' })
  @MaxLength(200)
  nombre!: string;

  @IsString()
  @MinLength(1, { message: 'Elige la facultad.' })
  facultadId!: string;

  @IsIn(Object.values(Modalidad), { message: 'Elige la modalidad: presencial, virtual o híbrida.' })
  modalidad!: Modalidad;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  descripcion?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  informacionAcademica?: string | null;

  /** Duración opcional: número y unidad van juntos (D-044). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(120)
  duracionValor?: number | null;

  @ValidateIf((o: ProgramaDto) => o.duracionValor != null)
  @IsIn(Object.values(UnidadDuracion), { message: 'Indica si la duración es en meses o en períodos.' })
  duracionUnidad?: UnidadDuracion | null;
}

export class PeriodoDto {
  @Matches(CODIGO, { message: MENSAJE_CODIGO })
  codigo!: string;

  @IsString()
  @MinLength(1, { message: 'Escribe el nombre.' })
  @MaxLength(150)
  nombre!: string;

  @Matches(FECHA, { message: 'La fecha de inicio debe tener el formato AAAA-MM-DD.' })
  fechaInicio!: string;

  @Matches(FECHA, { message: 'La fecha de fin debe tener el formato AAAA-MM-DD.' })
  fechaFin!: string;
}

export class AsignarCoordinadorDto {
  @IsString()
  @MinLength(1)
  coordinadorId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  motivo?: string;
}

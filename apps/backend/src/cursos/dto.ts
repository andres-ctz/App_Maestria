import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { Type } from 'class-transformer';

export const ESTADOS_CURSO = ['en_preparacion', 'en_curso', 'finalizado', 'suspendido', 'cancelado'] as const;

export class FiltroCursosDto {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  programaId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  periodoId?: string;

  @IsOptional()
  @IsIn(ESTADOS_CURSO, { message: 'El estado debe ser en_preparacion, en_curso, finalizado, suspendido o cancelado.' })
  estado?: (typeof ESTADOS_CURSO)[number];
}

export class CursoDto {
  @IsString()
  @MinLength(1, { message: 'Escribe el nombre.' })
  @MaxLength(200)
  nombre!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  descripcion?: string | null;
}

export class ModuloDto {
  @IsString()
  @MinLength(1, { message: 'Escribe el nombre.' })
  @MaxLength(200)
  nombre!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  descripcion?: string | null;

  /** Si falta, al crear va al final y al editar no cambia. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100_000)
  orden?: number;
}

export class AsignaturaDto extends ModuloDto {
  /** Módulo del mismo curso. `null` la deja como asignatura directa del curso; si falta, al editar no cambia. */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  moduloId?: string | null;
}

export class AsignarTutorDto {
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  tutorId!: string;

  /** Sin asignatura (falta o `null`), la asignación es del curso completo (D-085). */
  @IsOptional()
  @IsString()
  @MaxLength(40)
  asignaturaId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  motivo?: string;
}

/** Reasignar: finaliza la asignación y crea otra igual para otro tutor; el motivo es obligatorio (D-093). */
export class ReasignarTutorDto {
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  nuevoTutorId!: string;

  @IsString()
  @MinLength(3, { message: 'Escribe el motivo.' })
  @MaxLength(500)
  motivo!: string;
}

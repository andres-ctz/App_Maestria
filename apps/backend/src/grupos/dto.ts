import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const MENSAJE_FECHA = 'La fecha debe tener el formato AAAA-MM-DD.';
/** Tope de grupos por conjunto y de capacidad por grupo: evita entradas absurdas, no es una regla del Documento Maestro. */
export const MAX_GRUPOS = 50;
export const MAX_CAPACIDAD = 1000;

export class GrupoDto {
  /** Al agregar un grupo, si falta se llama «Grupo N». */
  @IsOptional()
  @IsString()
  @MinLength(1, { message: 'Escribe el nombre.' })
  @MaxLength(100)
  nombre?: string;

  @Type(() => Number)
  @IsInt({ message: 'La capacidad máxima debe ser un entero.' })
  @Min(1, { message: 'La capacidad máxima debe ser de 1 o más.' })
  @Max(MAX_CAPACIDAD)
  capacidadMaxima!: number;

  /** Opcional; entre 1 y la máxima. Al editar, si falta o es `null` se quita (D-106). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_CAPACIDAD)
  capacidadMinima?: number | null;
}

/** Edición de un grupo: el nombre es obligatorio. */
export class EditarGrupoDto extends GrupoDto {
  @IsString()
  @MinLength(1, { message: 'Escribe el nombre.' })
  @MaxLength(100)
  declare nombre: string;
}

export class CrearConjuntoDto {
  @IsString()
  @MinLength(1, { message: 'Escribe el nombre.' })
  @MaxLength(200)
  nombre!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  descripcion?: string | null;

  @IsIn(['manual', 'inscripcion'], { message: 'El modo debe ser manual o inscripcion.' })
  modo!: 'manual' | 'inscripcion';

  /** Grupos con nombre y capacidad propios. Si falta, se crean `cantidadGrupos` grupos «Grupo 1…N» con la misma capacidad. */
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_GRUPOS)
  @ValidateNested({ each: true })
  @Type(() => GrupoDto)
  grupos?: GrupoDto[];

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_GRUPOS)
  cantidadGrupos?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_CAPACIDAD)
  capacidadMaxima?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_CAPACIDAD)
  capacidadMinima?: number;

  /** Solo en el modo inscripción (D-105, D-117). */
  @IsOptional()
  @Matches(FECHA, { message: MENSAJE_FECHA })
  fechaLimiteInscripcion?: string | null;
}

/** Edición del conjunto: reemplaza nombre, descripción y fecha límite (si falta, se quita). El modo no cambia (D-116). */
export class EditarConjuntoDto {
  @IsString()
  @MinLength(1, { message: 'Escribe el nombre.' })
  @MaxLength(200)
  nombre!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  descripcion?: string | null;

  @IsOptional()
  @Matches(FECHA, { message: MENSAJE_FECHA })
  fechaLimiteInscripcion?: string | null;
}

export class AbrirInscripcionDto {
  /** Si falta, se conserva la actual; `null` la quita. */
  @IsOptional()
  @Matches(FECHA, { message: MENSAJE_FECHA })
  fechaLimiteInscripcion?: string | null;
}

export class AsignarIntegranteDto {
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  matriculaId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  motivo?: string;
}

export class MoverIntegranteDto {
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  grupoDestinoId!: string;

  @IsString()
  @MinLength(3, { message: 'Escribe el motivo.' })
  @MaxLength(500)
  motivo!: string;
}

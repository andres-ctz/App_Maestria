import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { EstadoConvocatoria, Modalidad, VisibilidadDocumento } from '../generated/prisma/enums.js';

const CODIGO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,29}$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const MENSAJE_FECHA = 'Las fechas deben tener el formato AAAA-MM-DD.';

/** Cadena vacía o ausente → null: la fecha se puede dejar sin definir en Borrador. */
const fechaOpcional = () => Transform(({ value }: { value: unknown }) => (value === '' || value === undefined ? null : value));

export class TipoDocumentoDto {
  @Matches(CODIGO, { message: 'El código admite de 1 a 30 letras, números, puntos, guiones o guiones bajos, sin espacios.' })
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

export class FiltroConvocatoriasDto {
  @IsOptional()
  @IsIn(Object.values(EstadoConvocatoria))
  estado?: EstadoConvocatoria;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  programaId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  busqueda?: string;
}

export class ConvocatoriaDto {
  @IsString()
  @MinLength(1, { message: 'Escribe el nombre.' })
  @MaxLength(200)
  nombre!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  descripcion?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  informacionPublica?: string | null;

  @IsString()
  @MinLength(1, { message: 'Elige el programa.' })
  programaId!: string;

  @IsString()
  @MinLength(1, { message: 'Elige el período.' })
  periodoId!: string;

  @fechaOpcional()
  @IsOptional()
  @Matches(FECHA, { message: MENSAJE_FECHA })
  aperturaPostulaciones?: string | null;

  @fechaOpcional()
  @IsOptional()
  @Matches(FECHA, { message: MENSAJE_FECHA })
  cierrePostulaciones?: string | null;

  @fechaOpcional()
  @IsOptional()
  @Matches(FECHA, { message: MENSAJE_FECHA })
  fechaInicio?: string | null;

  @fechaOpcional()
  @IsOptional()
  @Matches(FECHA, { message: MENSAJE_FECHA })
  fechaFin?: string | null;

  @Type(() => Number)
  @IsInt({ message: 'Los cupos deben ser un número entero.' })
  @Min(1, { message: 'Debe haber al menos un cupo.' })
  @Max(10000)
  cupos!: number;

  /** Período adicional de revisión (D-028). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(90, { message: 'El período adicional de revisión admite de 0 a 90 días.' })
  diasRevision?: number;
}

export class RequisitoDto {
  @IsString()
  @MinLength(1, { message: 'Elige el tipo de documento.' })
  tipoDocumentoId!: string;

  @IsOptional()
  @IsBoolean()
  obligatorio?: boolean;

  @IsOptional()
  @IsBoolean()
  variosArchivos?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  indicaciones?: string | null;
}

export class FiltroCatalogoDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  busqueda?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  facultadId?: string;

  @IsOptional()
  @IsIn(Object.values(Modalidad))
  modalidad?: Modalidad;

  @IsOptional()
  @IsIn(['proximamente', 'abierta', 'preparacion', 'en_curso', 'cerrada'])
  estado?: 'proximamente' | 'abierta' | 'preparacion' | 'en_curso' | 'cerrada';
}

/** Documento de la convocatoria (D-316): título hasta 200 y descripción hasta 1000 caracteres. */
export class CrearDocumentoDto {
  @IsString()
  @MinLength(1, { message: 'Escribe el título del documento.' })
  @MaxLength(200)
  titulo!: string;

  @IsIn(Object.values(VisibilidadDocumento), { message: 'Elige si el documento es público o privado.' })
  visibilidad!: VisibilidadDocumento;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  descripcion?: string;
}

export class EditarDocumentoDto {
  @IsOptional()
  @IsString()
  @MinLength(1, { message: 'Escribe el título del documento.' })
  @MaxLength(200)
  titulo?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  descripcion?: string | null;

  @IsOptional()
  @IsIn(Object.values(VisibilidadDocumento))
  visibilidad?: VisibilidadDocumento;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  orden?: number;
}

export class FiltroDocumentosDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => value === 'true' || value === true)
  @IsBoolean()
  archivados?: boolean;
}

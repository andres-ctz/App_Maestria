import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const IDENTIFICADOR = /^[A-Za-z0-9_-]{1,40}$/;
const MENSAJE_ID = 'El identificador no es válido.';

export const TAMANO_POR_DEFECTO = 50;
export const TAMANO_MAXIMO = 100;

/**
 * Filtros y paginación de los reportes (§17.2, D-347). Todos son opcionales: cada reporte admite solo algunos
 * (los que declara su definición) y rechaza el resto con 400. Las fechas son AAAA-MM-DD en America/Guayaquil.
 */
export class FiltroReporteDto {
  @IsOptional()
  @Matches(IDENTIFICADOR, { message: MENSAJE_ID })
  programaId?: string;

  @IsOptional()
  @Matches(IDENTIFICADOR, { message: MENSAJE_ID })
  convocatoriaId?: string;

  @IsOptional()
  @Matches(IDENTIFICADOR, { message: MENSAJE_ID })
  periodoId?: string;

  @IsOptional()
  @Matches(IDENTIFICADOR, { message: MENSAJE_ID })
  facultadId?: string;

  @IsOptional()
  @Matches(IDENTIFICADOR, { message: MENSAJE_ID })
  cursoId?: string;

  @IsOptional()
  @Matches(IDENTIFICADOR, { message: MENSAJE_ID })
  asignaturaId?: string;

  /** Estado del reporte (la lista cerrada la valida el servicio según el reporte). */
  @IsOptional()
  @IsString()
  @MaxLength(30)
  estado?: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  resultado?: string;

  @IsOptional()
  @Matches(FECHA, { message: 'La fecha inicial debe tener el formato AAAA-MM-DD.' })
  desde?: string;

  @IsOptional()
  @Matches(FECHA, { message: 'La fecha final debe tener el formato AAAA-MM-DD.' })
  hasta?: string;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean({ message: 'Indica true o false.' })
  incluirRetiradas?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'La página debe ser un entero.' })
  @Min(1)
  @Max(1_000_000)
  pagina?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'El tamaño de página debe ser un entero.' })
  @Min(1)
  @Max(TAMANO_MAXIMO)
  tamano?: number;
}

/** Exportación (§17.3): los mismos filtros que la consulta, sin paginación, más el formato. */
export class ExportarReporteDto extends FiltroReporteDto {
  @IsIn(['xlsx', 'pdf'], { message: 'El formato debe ser xlsx o pdf.' })
  formato!: 'xlsx' | 'pdf';
}

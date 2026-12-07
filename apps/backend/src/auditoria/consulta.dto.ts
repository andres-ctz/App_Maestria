import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { ACCIONES_AUDITORIA, CATEGORIAS_AUDITORIA, RECURSOS_AUDITORIA } from './catalogo.js';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const IDENTIFICADOR = /^[A-Za-z0-9_-]{1,40}$/;

/** Filtros de la consulta de auditoría (§16.1, D-332, D-341). Todos opcionales; las fechas son AAAA-MM-DD en America/Guayaquil. */
export class FiltroAuditoriaDto {
  @IsOptional()
  @Matches(FECHA, { message: 'La fecha inicial debe tener el formato AAAA-MM-DD.' })
  desde?: string;

  @IsOptional()
  @Matches(FECHA, { message: 'La fecha final debe tener el formato AAAA-MM-DD.' })
  hasta?: string;

  @IsOptional()
  @IsIn(Object.keys(CATEGORIAS_AUDITORIA), { message: 'La categoría no existe.' })
  categoria?: string;

  @IsOptional()
  @IsIn(Object.keys(ACCIONES_AUDITORIA), { message: 'La acción no existe.' })
  accion?: string;

  @IsOptional()
  @IsIn(Object.keys(RECURSOS_AUDITORIA), { message: 'El recurso no existe.' })
  recurso?: string;

  @IsOptional()
  @Matches(IDENTIFICADOR, { message: 'El identificador del recurso no es válido.' })
  recursoId?: string;

  @IsOptional()
  @Matches(IDENTIFICADOR, { message: 'El identificador del programa no es válido.' })
  programaId?: string;

  /** Correo exacto de quien actuó (D-341). */
  @IsOptional()
  @IsString()
  @MaxLength(254)
  actor?: string;

  @IsOptional()
  @IsIn(['usuario', 'sistema'], { message: 'El origen debe ser «usuario» o «sistema».' })
  origen?: 'usuario' | 'sistema';

  @IsOptional()
  @IsString()
  @MaxLength(200)
  cursor?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'El tamaño de página debe ser un entero.' })
  @Min(1)
  @Max(100)
  tamano?: number;
}

import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';

const recortar = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/**
 * Reemplazo completo de la configuración de retención (D-400, D-401): un plazo ausente o nulo significa «conservar siempre». Solo se
 * comprueba el tipo; los rangos y la coherencia entre plazos los valida `validarPlazos` con mensajes en español.
 */
export class ActualizarRetencionDto {
  @Type(() => Number)
  @IsInt({ message: 'Indica la versión de la configuración que leíste.' })
  @Min(1)
  version!: number;

  @IsBoolean({ message: 'Indica si la retención se aplica.' })
  aplicar!: boolean;

  @IsOptional()
  @IsInt({ message: 'El plazo de los documentos debe ser un número entero de años.' })
  documentosAnios?: number | null;

  @IsOptional()
  @IsInt({ message: 'El plazo de anonimización debe ser un número entero de años.' })
  anonimizacionAnios?: number | null;

  @IsOptional()
  @IsInt({ message: 'El plazo de la auditoría debe ser un número entero de años.' })
  auditoriaAnios?: number | null;

  @IsOptional()
  @IsInt({ message: 'El plazo de las sesiones debe ser un número entero de días.' })
  sesionesDias?: number | null;

  @IsOptional()
  @IsInt({ message: 'El plazo de las notificaciones debe ser un número entero de meses.' })
  notificacionesMeses?: number | null;
}

/** Pedido de eliminación (D-411): motivo y confirmación escribiendo la identificación de la persona. */
export class AnonimizarDto {
  @Transform(recortar)
  @IsString({ message: 'Escribe el motivo del pedido.' })
  @MinLength(1, { message: 'Escribe el motivo del pedido.' })
  @MaxLength(500, { message: 'El motivo admite hasta 500 caracteres.' })
  motivo!: string;

  @Transform(recortar)
  @IsString({ message: 'Escribe la identificación de la persona para confirmar.' })
  @MinLength(1, { message: 'Escribe la identificación de la persona para confirmar.' })
  @MaxLength(100)
  confirmacion!: string;
}

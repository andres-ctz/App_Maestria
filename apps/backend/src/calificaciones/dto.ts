import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsNumber, IsOptional, IsString, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

export class CategoriaPlantillaDto {
  @IsString()
  @MinLength(1, { message: 'Escribe el nombre de la categoría.' })
  @MaxLength(100)
  nombre!: string;

  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Los puntos admiten hasta dos decimales.' })
  @Min(0.01, { message: 'Los puntos deben ser mayores que 0.' })
  @Max(100, { message: 'Los puntos no pueden superar 100.' })
  puntos!: number;
}

export class PlantillaCalificacionDto {
  @IsString()
  @MinLength(1, { message: 'Escribe el nombre de la plantilla.' })
  @MaxLength(100)
  nombre!: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Añade al menos una categoría.' })
  @ArrayMaxSize(20, { message: 'Una plantilla admite hasta 20 categorías.' })
  @ValidateNested({ each: true })
  @Type(() => CategoriaPlantillaDto)
  categorias!: CategoriaPlantillaDto[];
}

export class AsignarPlantillaDto {
  @IsString()
  @MinLength(1, { message: 'Elige una plantilla.' })
  @MaxLength(60)
  plantillaId!: string;
}

export class PuntosPonderacionDto {
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Los puntos admiten hasta dos decimales.' })
  @Min(0.01, { message: 'Los puntos deben ser mayores que 0.' })
  @Max(100, { message: 'Los puntos no pueden superar 100.' })
  puntos!: number;
}

export class CrearPonderacionDto extends PuntosPonderacionDto {
  @IsString()
  @MaxLength(60)
  categoriaPlanId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  actividadId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  evaluacionId?: string;
}

export class EditarPonderacionDto extends PuntosPonderacionDto {
  @IsOptional()
  @IsString()
  @MaxLength(60)
  categoriaPlanId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  motivo?: string;
}

export class RetirarPonderacionDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  motivo?: string;
}

export class ReabrirCierreDto {
  @IsOptional()
  @IsString()
  @MaxLength(5000)
  motivo?: string;
}

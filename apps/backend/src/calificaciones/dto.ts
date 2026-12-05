import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsNumber, IsString, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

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

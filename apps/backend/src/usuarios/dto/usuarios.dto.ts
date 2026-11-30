import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { EstadoUsuario, Rol } from '../../generated/prisma/enums.js';

export class ListarUsuariosDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  busqueda?: string;

  @IsOptional()
  @IsEnum(Rol)
  rol?: Rol;

  @IsOptional()
  @IsIn(Object.values(EstadoUsuario))
  estado?: EstadoUsuario;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  pagina?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  tamano?: number;
}

export class ActualizarRolesDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'La cuenta debe tener al menos un rol.' })
  @ArrayMaxSize(4)
  @ArrayUnique()
  @IsEnum(Rol, { each: true, message: 'Rol no válido.' })
  roles!: Rol[];
}

export class CambioEstadoDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  motivo?: string;
}

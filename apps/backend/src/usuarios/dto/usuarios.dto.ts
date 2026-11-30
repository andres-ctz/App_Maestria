import { Type } from 'class-transformer';
import {
  IsEmail,
  Matches,
  MinLength,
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

/** Alta institucional (§2.6): datos requeridos de §2.7 y los roles que asigna el administrador. */
export class CrearUsuarioDto {
  @IsIn(['cedula', 'pasaporte'], { message: 'Elige cédula o pasaporte.' })
  tipoIdentificacion!: 'cedula' | 'pasaporte';

  @IsString()
  @MinLength(5, { message: 'Escribe el número de identificación.' })
  @MaxLength(20)
  numeroIdentificacion!: string;

  @IsString()
  @MinLength(1, { message: 'Escribe los nombres.' })
  @MaxLength(100)
  nombres!: string;

  @IsString()
  @MinLength(1, { message: 'Escribe los apellidos.' })
  @MaxLength(100)
  apellidos!: string;

  @IsEmail({}, { message: 'Escribe un correo electrónico válido.' })
  @MaxLength(254)
  correo!: string;

  @IsString()
  @Matches(/^\+?[0-9][0-9 ()-]{6,19}$/, { message: 'Escribe un número de teléfono válido.' })
  telefono!: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'La cuenta debe tener al menos un rol.' })
  @ArrayMaxSize(4)
  @ArrayUnique()
  @IsEnum(Rol, { each: true, message: 'Rol no válido.' })
  roles!: Rol[];
}

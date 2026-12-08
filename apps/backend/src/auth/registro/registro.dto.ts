import { IsEmail, IsIn, IsString, Matches, MaxLength, MinLength } from 'class-validator';

/** Registro público: solo crea cuentas de postulante (§2.6). No acepta roles. */
export class RegistroDto {
  @IsIn(['cedula', 'pasaporte'], { message: 'Elige cédula o pasaporte.' })
  tipoIdentificacion!: 'cedula' | 'pasaporte';

  @IsString()
  @MinLength(5, { message: 'Escribe tu número de identificación.' })
  @MaxLength(20)
  numeroIdentificacion!: string;

  @IsString()
  @MinLength(1, { message: 'Escribe tus nombres.' })
  @MaxLength(100)
  nombres!: string;

  @IsString()
  @MinLength(1, { message: 'Escribe tus apellidos.' })
  @MaxLength(100)
  apellidos!: string;

  @IsEmail({}, { message: 'Escribe un correo electrónico válido.' })
  @MaxLength(254)
  correo!: string;

  @IsString()
  @Matches(/^\+?[0-9][0-9 ()-]{6,19}$/, { message: 'Escribe un número de teléfono válido.' })
  telefono!: string;

  // La política (8 caracteres, mayúsculas, minúsculas y números) se comprueba en el servicio.
  @IsString()
  @MaxLength(128)
  contrasena!: string;
}

export class TokenDto {
  @IsString()
  @MinLength(20)
  @MaxLength(200)
  token!: string;
}

export class ReenvioDto {
  @IsEmail({}, { message: 'Escribe un correo electrónico válido.' })
  @MaxLength(254)
  correo!: string;
}

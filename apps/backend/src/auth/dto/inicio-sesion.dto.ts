import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class InicioSesionDto {
  @IsEmail({}, { message: 'Escribe un correo electrónico válido.' })
  @MaxLength(254)
  correo!: string;

  // Aquí no se aplica la política de contraseñas: solo se compara con el hash guardado.
  @IsString()
  @MinLength(1, { message: 'Escribe tu contraseña.' })
  @MaxLength(128)
  contrasena!: string;
}

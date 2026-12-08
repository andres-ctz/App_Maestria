import { IsEmail, IsOptional, IsString, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';

/** Mismo formato de teléfono que el registro de postulantes y el alta institucional. */
const TELEFONO = /^\+?[0-9][0-9 ()-]{6,19}$/;
const MENSAJE_TELEFONO = 'Escribe un número de teléfono válido.';

/** «Mi perfil» (D-425): solo estos tres campos; nombres, identificación y correo no se editan aquí. */
export class ActualizarPerfilDto {
  @IsString()
  @Matches(TELEFONO, { message: MENSAJE_TELEFONO })
  telefono!: string;

  /** AAAA-MM-DD o null. La existencia de la fecha y que no sea futura se comprueban en el servicio. */
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Escribe una fecha válida.' })
  fechaNacimiento!: string | null;

  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(300, { message: 'La dirección admite hasta 300 caracteres.' })
  direccion!: string | null;
}

export class ContactoEmergenciaDto {
  @IsString()
  @MinLength(1, { message: 'Escribe el nombre del contacto.' })
  @MaxLength(100)
  nombre!: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  parentesco?: string | null;

  @IsString()
  @Matches(TELEFONO, { message: MENSAJE_TELEFONO })
  telefono!: string;

  @IsOptional()
  @ValidateIf((_o, v) => v !== null && v !== '')
  @IsEmail({}, { message: 'Escribe un correo electrónico válido.' })
  @MaxLength(254)
  correo?: string | null;
}

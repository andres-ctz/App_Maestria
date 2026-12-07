import { Transform, Type } from 'class-transformer';
import { IsEmail, IsInt, IsOptional, IsString, IsUrl, Matches, MaxLength, MinLength, Min } from 'class-validator';

/** Recorta espacios; un texto opcional vacío se guarda como nulo. */
const recortar = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const recortarOVacio = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const t = value.trim();
  return t === '' ? null : t;
};
/** El esquema de una URL no distingue mayúsculas: «HTTPS://» se guarda como «https://» (el CHECK de la base exige minúsculas). */
const sitioWebNormalizado = ({ value }: { value: unknown }) => {
  const v = recortarOVacio({ value });
  return typeof v === 'string' ? v.replace(/^https:\/\//i, 'https://') : v;
};

/** Versión que la persona leyó: toda escritura la exige (D-375). */
export class VersionDto {
  @Type(() => Number)
  @IsInt({ message: 'Indica la versión de la configuración que leíste.' })
  @Min(1)
  version!: number;
}

/** Datos institucionales (§3.1, D-362). Es un reemplazo completo: lo que no se envía queda vacío. */
export class ActualizarDatosDto extends VersionDto {
  @Transform(recortar)
  @IsString({ message: 'Escribe el nombre de la institución.' })
  @MinLength(2, { message: 'El nombre debe tener al menos 2 caracteres.' })
  @MaxLength(150, { message: 'El nombre admite hasta 150 caracteres.' })
  nombre!: string;

  @IsOptional()
  @Transform(recortarOVacio)
  @IsString()
  @MaxLength(150, { message: 'La unidad admite hasta 150 caracteres.' })
  unidad?: string | null;

  @IsOptional()
  @Transform(recortarOVacio)
  @IsEmail({}, { message: 'Escribe un correo válido.' })
  @MaxLength(254, { message: 'El correo admite hasta 254 caracteres.' })
  correo?: string | null;

  @IsOptional()
  @Transform(recortarOVacio)
  @Matches(/^\+?[0-9 ()-]{7,20}$/, { message: 'El teléfono admite de 7 a 20 caracteres: números, espacios, paréntesis, guiones y un «+» inicial.' })
  telefono?: string | null;

  @IsOptional()
  @Transform(recortarOVacio)
  @IsString()
  @MaxLength(300, { message: 'La dirección admite hasta 300 caracteres.' })
  direccion?: string | null;

  @IsOptional()
  @Transform(sitioWebNormalizado)
  @Matches(/^https:\/\//, { message: 'El sitio web debe ser una dirección que empiece por https://.' })
  @IsUrl({ protocols: ['https'], require_protocol: true, require_tld: true, disallow_auth: true }, { message: 'El sitio web debe ser una dirección que empiece por https://.' })
  @MaxLength(300, { message: 'El sitio web admite hasta 300 caracteres.' })
  sitioWeb?: string | null;

  @IsOptional()
  @Transform(recortarOVacio)
  @IsString()
  @MaxLength(300, { message: 'El texto para documentos admite hasta 300 caracteres.' })
  textoDocumentos?: string | null;
}

/** `?v=` de la URL pública del logotipo. */
export class ConsultaLogotipoDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  v!: number;
}

const COLOR = /^#[0-9a-fA-F]{6}$/;
/** Se guarda en minúsculas; vacío = predeterminado (nulo). */
const colorNormalizado = ({ value }: { value: unknown }) => {
  const v = recortarOVacio({ value });
  return typeof v === 'string' ? v.toLowerCase() : v;
};

/** Colores institucionales (§3.3, D-386). Reemplazo completo: lo que no se envía vuelve al tema predeterminado. */
export class ActualizarColoresDto extends VersionDto {
  @IsOptional()
  @Transform(colorNormalizado)
  @Matches(COLOR, { message: 'El color principal debe tener el formato #rrggbb.' })
  colorPrincipal?: string | null;

  @IsOptional()
  @Transform(colorNormalizado)
  @Matches(COLOR, { message: 'El color de acento debe tener el formato #rrggbb.' })
  colorAcento?: string | null;
}

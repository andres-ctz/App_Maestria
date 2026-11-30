import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { ResultadoAdmision } from '../generated/prisma/enums.js';

export class DecisionDto {
  @IsIn(Object.values(ResultadoAdmision), { message: 'La decisión debe ser admitida, no admitida o lista de espera.' })
  resultado!: ResultadoAdmision;

  /** Obligatoria al no admitir y al cambiar una decisión ya tomada (D-056). */
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  observaciones?: string;
}

export class OfertaDto {
  /** Último día para responder (D-059). */
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'La fecha límite debe tener el formato AAAA-MM-DD.' })
  fechaLimite!: string;

  /** Obligatorio si se ofrece a alguien que no es el primero de la lista (D-053). */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  motivoSalto?: string;
}

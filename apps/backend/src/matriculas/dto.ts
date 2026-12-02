import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { EstadoMatricula } from '../generated/prisma/enums.js';

export class RegistrarMatriculaDto {
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  postulacionId!: string;
}

export class FiltroCandidatasDto {
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  convocatoriaId!: string;
}

export class FiltroMatriculasDto {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  convocatoriaId?: string;

  @IsOptional()
  @IsIn(Object.values(EstadoMatricula), { message: 'El estado debe ser vigente, finalizada o retirada.' })
  estado?: EstadoMatricula;
}

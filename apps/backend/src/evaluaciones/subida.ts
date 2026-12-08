import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { CalificacionesEvaluacionService } from './calificaciones.service.js';
import { RendicionService } from './rendicion.service.js';

/**
 * Guardias de las subidas de las evaluaciones: se ejecutan ANTES de multer, así una petición que se va a rechazar no se recibe.
 * Multer, los límites y el borrado de temporales son los de las actividades (`../actividades/subida.ts`).
 */

/** Estudiante: intento propio en curso y sin vencer, curso En curso, pregunta que admite adjuntos y navegación (D-192, D-200). */
@Injectable()
export class GuardiaSubidaRespuesta implements CanActivate {
  constructor(private readonly rendicion: RendicionService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<SolicitudAutenticada>();
    await this.rendicion.comprobarSubidaPrevia(req.usuario.id, String(req.params.intentoId), String(req.params.preguntaIntentoId), new Date());
    return true;
  }
}

/** Tutor: alcance sobre la evaluación de la calificación y estado del curso que admite calificar. */
@Injectable()
export class GuardiaSubidaRetroalimentacionEvaluacion implements CanActivate {
  constructor(private readonly calificaciones: CalificacionesEvaluacionService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<SolicitudAutenticada>();
    await this.calificaciones.comprobarCalificacionPrevia(req.usuario.id, String(req.params.calificacionId));
    return true;
  }
}

import { Body, Controller, Get, Header, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { RequiereRoles, RolesGuard } from '../auth/roles.guard.js';
import { SesionGuard } from '../auth/sesion.guard.js';
import { actor, alcance } from '../cursos/cursos.controller.js';
import { ProgramasService } from '../institucional/programas.service.js';
import { SolicitudPlazoEvaluacionDto } from './dto.js';
import { PlazosEvaluacionService } from './plazos-evaluacion.service.js';

const SIN_CACHE = ['Cache-Control', 'private, no-store'] as const;

/**
 * Reaperturas, extensiones y «más tiempo» de las evaluaciones, lado del tutor (D-245): consulta y solicita. NUNCA concede ni aprueba. Cancelar
 * una solicitud propia usa la ruta común `POST /tutor/solicitudes-plazo/:id/cancelar` (actividades). El alcance sale de la sesión.
 */
@Controller('tutor')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('tutor')
export class TutorPlazosEvaluacionController {
  constructor(private readonly plazos: PlazosEvaluacionService) {}

  @Get('evaluaciones/:id/plazos')
  @Header(...SIN_CACHE)
  deEvaluacion(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return this.plazos.deEvaluacion(id, { tipo: 'tutor', usuarioId: s.usuario.id });
  }

  @Post('evaluaciones/:id/solicitudes-plazo')
  solicitar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: SolicitudPlazoEvaluacionDto) {
    return this.plazos.solicitar(actor(s), id, dto);
  }
}

/**
 * Lado de administración (administrador global y coordinador de sus programas): consulta y concede directamente. Aprobar, rechazar y listar
 * usan las rutas comunes `POST /solicitudes-plazo/:id/aprobar|rechazar` y `GET /solicitudes-plazo` (actividades).
 */
@Controller()
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador', 'coordinador')
export class GestionPlazosEvaluacionController {
  constructor(
    private readonly plazos: PlazosEvaluacionService,
    private readonly programas: ProgramasService,
  ) {}

  @Get('evaluaciones/:id/plazos')
  @Header(...SIN_CACHE)
  async deEvaluacion(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return this.plazos.deEvaluacion(id, { tipo: 'gestion', usuarioId: s.usuario.id, programas: await alcance(s, this.programas) });
  }

  /** Concesión directa (D-168): nace aprobada. */
  @Post('evaluaciones/:id/concesiones-plazo')
  async conceder(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: SolicitudPlazoEvaluacionDto) {
    return this.plazos.conceder(actor(s), await alcance(s, this.programas), id, dto);
  }
}

import { Controller, Get, Param, Req, UseGuards } from '@nestjs/common';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { RequiereRoles, RolesGuard } from '../auth/roles.guard.js';
import { SesionGuard } from '../auth/sesion.guard.js';
import { CalculoCalificacionesService } from './calculo.service.js';

/** Vista previa provisional de las notas de la asignatura del tutor (§12.3, §12.4). Lo que no alcanza es 404; el coordinador no entra (P4). */
@Controller('tutor/asignaturas')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('tutor')
export class TutorCalculoCalificacionesController {
  constructor(private readonly calculo: CalculoCalificacionesService) {}

  @Get(':asignaturaId/calificaciones')
  async ver(@Req() s: SolicitudAutenticada, @Param('asignaturaId') asignaturaId: string) {
    return this.calculo.ver({ tipo: 'tutor', usuarioId: s.usuario.id }, asignaturaId);
  }
}

/** Lo mismo para el administrador (solo lectura). */
@Controller('admin/asignaturas')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador')
export class AdminCalculoCalificacionesController {
  constructor(private readonly calculo: CalculoCalificacionesService) {}

  @Get(':asignaturaId/calificaciones')
  async ver(@Param('asignaturaId') asignaturaId: string) {
    return this.calculo.ver({ tipo: 'admin' }, asignaturaId);
  }
}

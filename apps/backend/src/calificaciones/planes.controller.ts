import { Body, Controller, Get, HttpCode, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { RequiereRoles, RolesGuard } from '../auth/roles.guard.js';
import { SesionGuard } from '../auth/sesion.guard.js';
import { AsignarPlantillaDto, CrearPonderacionDto, EditarPonderacionDto, RetirarPonderacionDto } from './dto.js';
import { PlanesCalificacionService, type Quien } from './planes.service.js';
import type { Actor } from './plantillas.service.js';

function actor(solicitud: SolicitudAutenticada): Actor {
  return { id: solicitud.usuario.id, direccionIp: solicitud.ip };
}

/**
 * Plan de calificación y ponderaciones que gestiona el tutor (§12.2). El alcance sale de la sesión: lo que no alcanza es un 404; el
 * coordinador no entra (P4: 403 por el rol).
 */
@Controller('tutor')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('tutor')
export class TutorPlanCalificacionController {
  constructor(private readonly planes: PlanesCalificacionService) {}

  private quien(s: SolicitudAutenticada): Quien {
    return { tipo: 'tutor', usuarioId: s.usuario.id };
  }

  @Get('asignaturas/:asignaturaId/plan')
  async plan(@Req() s: SolicitudAutenticada, @Param('asignaturaId') asignaturaId: string) {
    return this.planes.ver(this.quien(s), asignaturaId);
  }

  @Put('asignaturas/:asignaturaId/plan')
  async asignarPlantilla(@Req() s: SolicitudAutenticada, @Param('asignaturaId') asignaturaId: string, @Body() dto: AsignarPlantillaDto) {
    return this.planes.asignarPlantilla(actor(s), this.quien(s), asignaturaId, dto.plantillaId);
  }

  @Post('asignaturas/:asignaturaId/ponderaciones')
  async crearPonderacion(@Req() s: SolicitudAutenticada, @Param('asignaturaId') asignaturaId: string, @Body() dto: CrearPonderacionDto) {
    return this.planes.crearPonderacion(actor(s), asignaturaId, dto);
  }

  @Put('ponderaciones/:id')
  async editarPonderacion(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: EditarPonderacionDto) {
    return this.planes.editarPonderacion(actor(s), id, dto);
  }

  @Post('ponderaciones/:id/retirar')
  @HttpCode(200)
  async retirarPonderacion(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: RetirarPonderacionDto) {
    return this.planes.retirarPonderacion(actor(s), id, dto.motivo);
  }
}

/** Plan de la asignatura para el administrador: lectura y elección de plantilla (D-264). No pondera. */
@Controller('admin/asignaturas')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador')
export class AdminPlanCalificacionController {
  constructor(private readonly planes: PlanesCalificacionService) {}

  @Get(':asignaturaId/plan')
  async plan(@Param('asignaturaId') asignaturaId: string) {
    return this.planes.ver({ tipo: 'admin' }, asignaturaId);
  }

  @Put(':asignaturaId/plan')
  async asignarPlantilla(@Req() s: SolicitudAutenticada, @Param('asignaturaId') asignaturaId: string, @Body() dto: AsignarPlantillaDto) {
    return this.planes.asignarPlantilla(actor(s), { tipo: 'admin' }, asignaturaId, dto.plantillaId);
  }
}

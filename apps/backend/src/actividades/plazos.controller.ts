import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { RequiereRoles, RolesGuard } from '../auth/roles.guard.js';
import { SesionGuard } from '../auth/sesion.guard.js';
import { actor, alcance } from '../cursos/cursos.controller.js';
import { ProgramasService } from '../institucional/programas.service.js';
import { FiltroSolicitudesPlazoDto, ResolucionPlazoDto, SolicitudPlazoDto } from './dto.js';
import { PlazosService } from './plazos.service.js';

/**
 * Extensiones y reaperturas, lado del tutor (D-168): consulta, solicita y cancela las suyas. NUNCA concede ni aprueba: eso es de
 * administración. El alcance sale siempre de la sesión y lo que no alcanza es un 404.
 */
@Controller('tutor')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('tutor')
export class TutorPlazosController {
  constructor(private readonly plazos: PlazosService) {}

  @Get('actividades/:id/plazos')
  deActividad(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return this.plazos.deActividad(id, { tipo: 'tutor', usuarioId: s.usuario.id });
  }

  @Post('actividades/:id/solicitudes-plazo')
  solicitar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: SolicitudPlazoDto) {
    return this.plazos.solicitar(actor(s), id, dto);
  }

  @Post('solicitudes-plazo/:id/cancelar')
  @HttpCode(200)
  cancelar(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return this.plazos.cancelar(actor(s), id);
  }
}

/** Extensiones y reaperturas, lado de administración: el administrador (global) y el coordinador (sus programas). */
@Controller()
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador', 'coordinador')
export class GestionPlazosController {
  constructor(
    private readonly plazos: PlazosService,
    private readonly programas: ProgramasService,
  ) {}

  @Get('solicitudes-plazo')
  async listar(@Req() s: SolicitudAutenticada, @Query() filtro: FiltroSolicitudesPlazoDto) {
    return this.plazos.listar(await alcance(s, this.programas), filtro.estado, s.usuario.id);
  }

  @Get('actividades/:id/plazos')
  async deActividad(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return this.plazos.deActividad(id, { tipo: 'gestion', usuarioId: s.usuario.id, programas: await alcance(s, this.programas) });
  }

  @Post('solicitudes-plazo/:id/aprobar')
  @HttpCode(200)
  async aprobar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: ResolucionPlazoDto) {
    return this.plazos.aprobar(actor(s), await alcance(s, this.programas), id, dto);
  }

  @Post('solicitudes-plazo/:id/rechazar')
  @HttpCode(200)
  async rechazar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: ResolucionPlazoDto) {
    return this.plazos.rechazar(actor(s), await alcance(s, this.programas), id, dto);
  }

  /** Concesión directa (D-168): nace aprobada. */
  @Post('actividades/:id/concesiones-plazo')
  async conceder(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: SolicitudPlazoDto) {
    return this.plazos.conceder(actor(s), await alcance(s, this.programas), id, dto);
  }
}

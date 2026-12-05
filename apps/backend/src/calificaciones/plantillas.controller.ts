import { Body, Controller, Get, HttpCode, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { RequiereRoles, RolesGuard } from '../auth/roles.guard.js';
import { SesionGuard } from '../auth/sesion.guard.js';
import { PlantillaCalificacionDto } from './dto.js';
import { PlantillasCalificacionService, type Actor } from './plantillas.service.js';

function actor(solicitud: SolicitudAutenticada): Actor {
  return { id: solicitud.usuario.id, direccionIp: solicitud.ip };
}

/** Plantillas institucionales de calificación (§12.1). Solo el administrador; el coordinador y el tutor no entran (P4). */
@Controller('admin/plantillas-calificacion')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador')
export class PlantillasCalificacionController {
  constructor(private readonly plantillas: PlantillasCalificacionService) {}

  @Get()
  async listar() {
    return { plantillas: await this.plantillas.listar() };
  }

  @Get(':id')
  async obtener(@Param('id') id: string) {
    return { plantilla: await this.plantillas.obtener(id) };
  }

  @Post()
  async crear(@Req() solicitud: SolicitudAutenticada, @Body() dto: PlantillaCalificacionDto) {
    return { plantilla: await this.plantillas.crear(actor(solicitud), dto) };
  }

  @Put(':id')
  async editar(@Req() solicitud: SolicitudAutenticada, @Param('id') id: string, @Body() dto: PlantillaCalificacionDto) {
    return { plantilla: await this.plantillas.editar(actor(solicitud), id, dto) };
  }

  @Post(':id/activar')
  @HttpCode(200)
  async activar(@Req() solicitud: SolicitudAutenticada, @Param('id') id: string) {
    return { plantilla: await this.plantillas.activar(actor(solicitud), id) };
  }

  @Post(':id/desactivar')
  @HttpCode(200)
  async desactivar(@Req() solicitud: SolicitudAutenticada, @Param('id') id: string) {
    return { plantilla: await this.plantillas.desactivar(actor(solicitud), id) };
  }
}

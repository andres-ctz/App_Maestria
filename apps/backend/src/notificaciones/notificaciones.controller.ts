import { Controller, Get, HttpCode, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { RequiereRoles, RolesGuard } from '../auth/roles.guard.js';
import { SesionGuard } from '../auth/sesion.guard.js';
import { FiltroHistorialDto, FiltroNotificacionesDto } from './dto.js';
import { NotificacionesService } from './notificaciones.service.js';

/** Bandeja de la persona autenticada: cualquier rol, cada quien solo lo suyo (la identidad sale de la sesión). */
@Controller('notificaciones')
@UseGuards(SesionGuard)
export class NotificacionesController {
  constructor(private readonly notificaciones: NotificacionesService) {}

  @Get()
  listar(@Req() s: SolicitudAutenticada, @Query() filtros: FiltroNotificacionesDto) {
    return this.notificaciones.listar(s.usuario.id, filtros);
  }

  /** Historial de envíos (§14.5): solo administrador. */
  @Get('historial')
  @UseGuards(RolesGuard)
  @RequiereRoles('administrador')
  historial(@Query() filtros: FiltroHistorialDto) {
    return this.notificaciones.historial(filtros);
  }

  @Get('contador')
  contador(@Req() s: SolicitudAutenticada) {
    return this.notificaciones.contador(s.usuario.id);
  }

  @Post(':id/abrir')
  @HttpCode(200)
  abrir(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return this.notificaciones.abrir(s.usuario.id, id);
  }
}

import { Body, Controller, Get, HttpCode, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { RequiereRoles, RolesGuard } from '../auth/roles.guard.js';
import { SesionGuard } from '../auth/sesion.guard.js';
import { ActualizarConfiguracionDto, ActualizarPreferenciasDto, FiltroHistorialDto, FiltroNotificacionesDto } from './dto.js';
import { NotificacionesService } from './notificaciones.service.js';
import { PreferenciasNotificacionService } from './preferencias.service.js';

/** Bandeja de la persona autenticada: cualquier rol, cada quien solo lo suyo (la identidad sale de la sesión). */
@Controller('notificaciones')
@UseGuards(SesionGuard)
export class NotificacionesController {
  constructor(
    private readonly notificaciones: NotificacionesService,
    private readonly preferencias: PreferenciasNotificacionService,
  ) {}

  /** Preferencias de la propia persona por categoría y canal (§14.4). */
  @Get('preferencias')
  verPreferencias(@Req() s: SolicitudAutenticada) {
    return this.preferencias.preferencias(s.usuario.id);
  }

  @Put('preferencias')
  guardarPreferencias(@Req() s: SolicitudAutenticada, @Body() dto: ActualizarPreferenciasDto) {
    return this.preferencias.actualizarPreferencias(s.usuario.id, dto);
  }

  /** Configuración institucional por categoría (§14.3): solo administrador. */
  @Get('configuracion')
  @UseGuards(RolesGuard)
  @RequiereRoles('administrador')
  verConfiguracion() {
    return this.preferencias.configuracion();
  }

  @Put('configuracion')
  @UseGuards(RolesGuard)
  @RequiereRoles('administrador')
  guardarConfiguracion(@Req() s: SolicitudAutenticada, @Body() dto: ActualizarConfiguracionDto) {
    return this.preferencias.actualizarConfiguracion({ id: s.usuario.id, direccionIp: s.ip }, dto);
  }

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

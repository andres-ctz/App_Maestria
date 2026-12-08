import { Body, Controller, Get, HttpCode, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { RequiereRoles, RolesGuard } from '../auth/roles.guard.js';
import { SesionGuard } from '../auth/sesion.guard.js';
import { AnonimizacionService } from './anonimizacion.service.js';
import { AnonimizarDto, ActualizarRetencionDto } from './dto.js';
import { RetencionService } from './retencion.service.js';

const actor = (s: SolicitudAutenticada) => ({ id: s.usuario.id, direccionIp: s.ip });
const ESCRITURA = { default: { limit: 20, ttl: 60_000 } };
const CONSULTA_PESADA = { default: { limit: 20, ttl: 60_000 } };

/** Configuración de la retención (D-400): solo el administrador. Toda escritura exige la versión leída. */
@Controller('retencion')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador')
export class RetencionController {
  constructor(private readonly retencion: RetencionService) {}

  @Get()
  ver() {
    return this.retencion.ver();
  }

  @Put()
  @UseGuards(ThrottlerGuard)
  @Throttle(ESCRITURA)
  actualizar(@Req() s: SolicitudAutenticada, @Body() dto: ActualizarRetencionDto) {
    return this.retencion.actualizar(actor(s), dto);
  }

  /** D-413: qué se borraría hoy con los plazos guardados. No modifica nada. */
  @Get('previsualizacion')
  @UseGuards(ThrottlerGuard)
  @Throttle(CONSULTA_PESADA)
  previsualizar() {
    return this.retencion.previsualizar();
  }
}

/** Pedido de eliminación de datos personales (D-411): solo el administrador. */
@Controller('usuarios')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador')
export class AnonimizacionController {
  constructor(private readonly anonimizacion: AnonimizacionService) {}

  /** Qué se haría y qué lo impide, sin modificar nada. */
  @Get(':id/anonimizacion')
  @UseGuards(ThrottlerGuard)
  @Throttle(CONSULTA_PESADA)
  diagnosticar(@Param('id') id: string) {
    return this.anonimizacion.diagnosticar(id);
  }

  @Post(':id/anonimizar')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  anonimizar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: AnonimizarDto) {
    return this.anonimizacion.anonimizarPorPedido(actor(s), id, dto);
  }
}

import { Body, Controller, Get, HttpCode, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import type { SolicitudAutenticada } from '../../auth/auth.types.js';
import { SesionGuard } from '../../auth/sesion.guard.js';
import type { Actor } from '../usuarios.service.js';
import { ActualizarPerfilDto, ContactoEmergenciaDto } from './mi-cuenta.dto.js';
import { MiCuentaService } from './mi-cuenta.service.js';

function actor(s: SolicitudAutenticada): Actor {
  return { id: s.usuario.id, direccionIp: s.ip };
}

/** «Mi perfil» (D-425): cualquier rol con sesión. La persona sale de la sesión, nunca de la URL ni del cuerpo. */
@Controller('mi-cuenta')
@UseGuards(SesionGuard)
export class MiCuentaController {
  constructor(private readonly miCuenta: MiCuentaService) {}

  @Get()
  obtener(@Req() s: SolicitudAutenticada) {
    return this.miCuenta.obtener(s.usuario.id);
  }

  @Put()
  actualizar(@Req() s: SolicitudAutenticada, @Body() dto: ActualizarPerfilDto) {
    return this.miCuenta.actualizarPerfil(actor(s), dto);
  }

  @Post('contactos-emergencia')
  crearContacto(@Req() s: SolicitudAutenticada, @Body() dto: ContactoEmergenciaDto) {
    return this.miCuenta.crearContacto(actor(s), dto);
  }

  @Put('contactos-emergencia/:id')
  actualizarContacto(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: ContactoEmergenciaDto) {
    return this.miCuenta.actualizarContacto(actor(s), id, dto);
  }

  @Post('contactos-emergencia/:id/quitar')
  @HttpCode(204)
  async quitarContacto(@Req() s: SolicitudAutenticada, @Param('id') id: string): Promise<void> {
    await this.miCuenta.quitarContacto(actor(s), id);
  }
}

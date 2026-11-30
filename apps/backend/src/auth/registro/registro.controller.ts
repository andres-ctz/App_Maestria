import { Body, Controller, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';
import { RegistroDto, ReenvioDto, TokenDto } from './registro.dto.js';
import { RegistroService } from './registro.service.js';

/** Rutas públicas del registro de postulantes (§2.6). Con límite de peticiones por IP. */
@Controller('auth')
@UseGuards(ThrottlerGuard)
export class RegistroController {
  constructor(private readonly registro: RegistroService) {}

  @Post('registro')
  @HttpCode(202)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  registrar(@Body() dto: RegistroDto, @Req() solicitud: Request) {
    return this.registro.registrar(dto, solicitud.ip);
  }

  @Post('verificar-correo')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  verificar(@Body() dto: TokenDto) {
    return this.registro.verificarCorreo(dto.token);
  }

  @Post('reenviar-verificacion')
  @HttpCode(202)
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  reenviar(@Body() dto: ReenvioDto) {
    return this.registro.reenviarVerificacion(dto.correo);
  }
}

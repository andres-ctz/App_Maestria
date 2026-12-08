import { Body, Controller, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import type { Request } from 'express';
import { ContrasenaService } from './contrasena.service.js';

export class RecuperacionDto {
  @IsEmail({}, { message: 'Escribe un correo electrónico válido.' })
  @MaxLength(254)
  correo!: string;
}

export class NuevaContrasenaDto {
  @IsString()
  @MinLength(20)
  @MaxLength(200)
  token!: string;

  @IsString()
  @MaxLength(128)
  contrasena!: string;
}

/** Rutas públicas de contraseñas (§2.8), con límite de peticiones por IP. */
@Controller('auth')
@UseGuards(ThrottlerGuard)
export class ContrasenaController {
  constructor(private readonly contrasenas: ContrasenaService) {}

  @Post('recuperar-contrasena')
  @HttpCode(202)
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  recuperar(@Body() dto: RecuperacionDto) {
    return this.contrasenas.solicitarRecuperacion(dto.correo);
  }

  @Post('nueva-contrasena')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  establecer(@Body() dto: NuevaContrasenaDto, @Req() solicitud: Request) {
    return this.contrasenas.establecer(dto.token, dto.contrasena, solicitud.ip);
  }
}

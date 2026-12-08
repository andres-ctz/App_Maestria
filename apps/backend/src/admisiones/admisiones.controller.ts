import { Body, Controller, Get, HttpCode, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { RequiereRoles, RolesGuard } from '../auth/roles.guard.js';
import { SesionGuard } from '../auth/sesion.guard.js';
import { MotivoObligatorioDto } from '../institucional/dto.js';
import { ProgramasService } from '../institucional/programas.service.js';
import type { Actor } from '../usuarios/usuarios.service.js';
import { AdmisionesService } from './admisiones.service.js';
import { DecisionDto, OfertaDto } from './dto.js';

function actor(s: SolicitudAutenticada): Actor {
  return { id: s.usuario.id, direccionIp: s.ip };
}

/** Admisiones, lista de espera y ofertas (§7): el administrador (global, D-037) y el coordinador (sus programas). */
@Controller('admisiones')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador', 'coordinador')
export class AdmisionesController {
  constructor(
    private readonly admisiones: AdmisionesService,
    private readonly programas: ProgramasService,
  ) {}

  private async alcance(s: SolicitudAutenticada): Promise<string[] | undefined> {
    return s.usuario.roles.includes('administrador') ? undefined : this.programas.programasDeCoordinador(s.usuario.id);
  }

  @Get('convocatorias/:id')
  async resumen(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { admisiones: await this.admisiones.resumen(id, await this.alcance(s)) };
  }

  @Post('postulaciones/:id/decision')
  @HttpCode(200)
  async decidir(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: DecisionDto) {
    return { decision: await this.admisiones.decidir(actor(s), id, dto, await this.alcance(s)) };
  }

  @Get('postulaciones/:id/decisiones')
  async decisiones(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { decisiones: await this.admisiones.decisiones(id, await this.alcance(s)) };
  }

  @Post('postulaciones/:id/ofertas')
  async ofrecer(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: OfertaDto) {
    return { oferta: await this.admisiones.ofrecer(actor(s), id, dto, await this.alcance(s)) };
  }

  @Post('ofertas/:id/anular')
  @HttpCode(200)
  async anular(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: MotivoObligatorioDto) {
    return { oferta: await this.admisiones.anular(actor(s), id, dto.motivo, await this.alcance(s)) };
  }
}

/** Ofertas de vacante del propio postulante (§7.4, D-019). */
@Controller('mis-ofertas')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('postulante')
export class MisOfertasController {
  constructor(private readonly admisiones: AdmisionesService) {}

  @Get()
  listar(@Req() s: SolicitudAutenticada) {
    return this.admisiones.misOfertas(s.usuario.id);
  }

  @Post(':id/aceptar')
  @HttpCode(200)
  async aceptar(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { oferta: await this.admisiones.aceptar(actor(s), id) };
  }

  @Post(':id/rechazar')
  @HttpCode(200)
  async rechazar(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { oferta: await this.admisiones.rechazar(actor(s), id) };
  }
}

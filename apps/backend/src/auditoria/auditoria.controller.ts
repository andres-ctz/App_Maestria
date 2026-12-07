import { Controller, Get, Param, Query, Req, UseGuards } from '@nestjs/common';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { RequiereRoles, RolesGuard } from '../auth/roles.guard.js';
import { SesionGuard } from '../auth/sesion.guard.js';
import { alcance } from '../cursos/cursos.controller.js';
import { ProgramasService } from '../institucional/programas.service.js';
import { FiltroAuditoriaDto } from './consulta.dto.js';
import { AuditoriaConsultaService } from './consulta.service.js';

/**
 * Consulta de la auditoría (§16, §2.3): administración ve todo; el coordinador, solo su ámbito (D-326).
 * Solo lectura y sin auditar la consulta (D-338): no hay rutas de escritura.
 */
@Controller('auditoria')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador', 'coordinador')
export class AuditoriaController {
  constructor(
    private readonly consulta: AuditoriaConsultaService,
    private readonly programas: ProgramasService,
  ) {}

  @Get('catalogo')
  async catalogo(@Req() s: SolicitudAutenticada) {
    return this.consulta.catalogo(await alcance(s, this.programas));
  }

  @Get()
  async listar(@Req() s: SolicitudAutenticada, @Query() filtros: FiltroAuditoriaDto) {
    return this.consulta.listar(await alcance(s, this.programas), filtros);
  }

  @Get(':id')
  async detalle(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { evento: await this.consulta.detalle(await alcance(s, this.programas), id) };
  }
}

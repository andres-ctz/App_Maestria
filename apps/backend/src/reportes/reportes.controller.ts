import { Controller, Get, NotFoundException, Param, Query, Req, UseGuards } from '@nestjs/common';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { RequiereRoles, RolesGuard } from '../auth/roles.guard.js';
import { SesionGuard } from '../auth/sesion.guard.js';
import { alcance } from '../cursos/cursos.controller.js';
import { ProgramasService } from '../institucional/programas.service.js';
import { esTipoReporte, type TipoReporte } from './definiciones.js';
import { FiltroReporteDto } from './dto.js';
import { ReportesService } from './reportes.service.js';
import type { Quien } from './tipos.js';

function tipoDe(valor: string): TipoReporte {
  if (!esTipoReporte(valor)) throw new NotFoundException({ error: 'no-encontrado', mensaje: 'El reporte no existe.' });
  return valor;
}

/** Reportes de gestión (§17.2): la administración ve todo; la coordinación, solo sus programas. */
@Controller('reportes')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador', 'coordinador')
export class ReportesController {
  constructor(
    private readonly reportes: ReportesService,
    private readonly programas: ProgramasService,
  ) {}

  private async quien(s: SolicitudAutenticada): Promise<Quien> {
    const programas = await alcance(s, this.programas);
    return programas === undefined ? { tipo: 'admin' } : { tipo: 'coordinador', programas };
  }

  @Get()
  async catalogo(@Req() s: SolicitudAutenticada) {
    return this.reportes.catalogo(await this.quien(s));
  }

  @Get(':tipo')
  async consultar(@Req() s: SolicitudAutenticada, @Param('tipo') tipo: string, @Query() filtros: FiltroReporteDto) {
    return this.reportes.consultar(tipoDe(tipo), filtros, await this.quien(s));
  }
}

/** Reportes del tutor: solo sus cursos y asignaturas con asignación activa, sin comparaciones con otros (D-356). */
@Controller('tutor/reportes')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('tutor')
export class TutorReportesController {
  constructor(private readonly reportes: ReportesService) {}

  @Get()
  catalogo(@Req() s: SolicitudAutenticada) {
    return this.reportes.catalogo({ tipo: 'tutor', usuarioId: s.usuario.id });
  }

  @Get(':tipo')
  consultar(@Req() s: SolicitudAutenticada, @Param('tipo') tipo: string, @Query() filtros: FiltroReporteDto) {
    return this.reportes.consultar(tipoDe(tipo), filtros, { tipo: 'tutor', usuarioId: s.usuario.id });
  }
}

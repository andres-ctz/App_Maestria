import { Body, Controller, Get, HttpCode, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { RequiereRoles, RolesGuard } from '../auth/roles.guard.js';
import { SesionGuard } from '../auth/sesion.guard.js';
import type { Actor } from '../usuarios/usuarios.service.js';
import { AsignarCoordinadorDto, FacultadDto, FiltroEstadoDto, MotivoDto, MotivoObligatorioDto, PeriodoDto, ProgramaDto, ReasignarCoordinadorDto } from './dto.js';
import { FacultadesService } from './facultades.service.js';
import { PeriodosService } from './periodos.service.js';
import { ProgramasService } from './programas.service.js';

function actor(s: SolicitudAutenticada): Actor {
  return { id: s.usuario.id, direccionIp: s.ip };
}

class FiltroProgramasDto extends FiltroEstadoDto {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  facultadId?: string;
}

/** Facultades (§4.1): solo el administrador. */
@Controller('facultades')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador')
export class FacultadesController {
  constructor(private readonly facultades: FacultadesService) {}

  @Get()
  listar(@Query() filtros: FiltroEstadoDto) {
    return this.facultades.listar(filtros);
  }

  @Post()
  async crear(@Req() s: SolicitudAutenticada, @Body() dto: FacultadDto) {
    return { facultad: await this.facultades.crear(actor(s), dto) };
  }

  @Put(':id')
  async editar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: FacultadDto) {
    return { facultad: await this.facultades.editar(actor(s), id, dto) };
  }

  @Post(':id/activar')
  @HttpCode(200)
  async activar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: MotivoDto) {
    return { facultad: await this.facultades.cambiarEstado(actor(s), id, 'activo', dto.motivo) };
  }

  @Post(':id/desactivar')
  @HttpCode(200)
  async desactivar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: MotivoDto) {
    return { facultad: await this.facultades.cambiarEstado(actor(s), id, 'inactivo', dto.motivo) };
  }
}

/**
 * Programas (§4.2, D-024). Consultan el administrador (todos) y el coordinador (solo los de sus
 * asignaciones activas). El coordinador edita sus programas (D-045); el resto de escrituras son del administrador.
 */
@Controller('programas')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador', 'coordinador')
export class ProgramasController {
  constructor(private readonly programas: ProgramasService) {}

  private async alcance(s: SolicitudAutenticada): Promise<string[] | undefined> {
    return s.usuario.roles.includes('administrador') ? undefined : this.programas.programasDeCoordinador(s.usuario.id);
  }

  @Get()
  async listar(@Req() s: SolicitudAutenticada, @Query() filtros: FiltroProgramasDto) {
    return this.programas.listar(filtros, await this.alcance(s));
  }

  @Get(':id')
  async detalle(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { programa: await this.programas.buscar(id, await this.alcance(s)) };
  }

  @Post()
  @RequiereRoles('administrador')
  async crear(@Req() s: SolicitudAutenticada, @Body() dto: ProgramaDto) {
    return { programa: await this.programas.crear(actor(s), dto) };
  }

  /** El coordinador edita sus programas, pero no cambia el código ni la facultad (D-045). */
  @Put(':id')
  async editar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: ProgramaDto) {
    return { programa: await this.programas.editar(actor(s), id, dto, await this.alcance(s)) };
  }

  @Post(':id/activar')
  @HttpCode(200)
  @RequiereRoles('administrador')
  async activar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: MotivoDto) {
    return { programa: await this.programas.cambiarEstado(actor(s), id, 'activo', dto.motivo) };
  }

  @Post(':id/desactivar')
  @HttpCode(200)
  @RequiereRoles('administrador')
  async desactivar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: MotivoDto) {
    return { programa: await this.programas.cambiarEstado(actor(s), id, 'inactivo', dto.motivo) };
  }

  @Post(':id/periodos/:periodoId')
  @HttpCode(200)
  @RequiereRoles('administrador')
  async asociarPeriodo(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Param('periodoId') periodoId: string) {
    return { programa: await this.programas.asociarPeriodo(actor(s), id, periodoId) };
  }

  @Post(':id/periodos/:periodoId/quitar')
  @HttpCode(200)
  @RequiereRoles('administrador')
  async desasociarPeriodo(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Param('periodoId') periodoId: string) {
    return { programa: await this.programas.desasociarPeriodo(actor(s), id, periodoId) };
  }

  @Post(':id/coordinadores')
  @RequiereRoles('administrador')
  async asignarCoordinador(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: AsignarCoordinadorDto) {
    return { programa: await this.programas.asignarCoordinador(actor(s), id, dto.coordinadorId, dto.motivo) };
  }
}

/** Cambios de estado de las asignaciones de coordinadores (§2.4): solo el administrador. */
@Controller('asignaciones-coordinador')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador')
export class AsignacionesController {
  constructor(private readonly programas: ProgramasService) {}

  @Post(':id/reasignar')
  @HttpCode(200)
  async reasignar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: ReasignarCoordinadorDto) {
    return this.programas.reasignarCoordinador(actor(s), id, dto.coordinadorId, dto.motivo);
  }

  @Post(':id/suspender')
  @HttpCode(200)
  async suspender(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: MotivoObligatorioDto) {
    return { programa: await this.programas.cambiarAsignacion(actor(s), id, 'suspender', dto.motivo) };
  }

  @Post(':id/reactivar')
  @HttpCode(200)
  async reactivar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: MotivoObligatorioDto) {
    return { programa: await this.programas.cambiarAsignacion(actor(s), id, 'reactivar', dto.motivo) };
  }

  @Post(':id/finalizar')
  @HttpCode(200)
  async finalizar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: MotivoObligatorioDto) {
    return { programa: await this.programas.cambiarAsignacion(actor(s), id, 'finalizar', dto.motivo) };
  }
}

/** Períodos (§4.3). El coordinador consulta los activos de sus programas (§4.4). */
@Controller('periodos')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador', 'coordinador')
export class PeriodosController {
  constructor(
    private readonly periodos: PeriodosService,
    private readonly programas: ProgramasService,
  ) {}

  @Get()
  async listar(@Req() s: SolicitudAutenticada, @Query() filtros: FiltroEstadoDto) {
    const alcance = s.usuario.roles.includes('administrador') ? undefined : await this.programas.programasDeCoordinador(s.usuario.id);
    return this.periodos.listar(filtros, alcance);
  }

  @Post()
  @RequiereRoles('administrador')
  async crear(@Req() s: SolicitudAutenticada, @Body() dto: PeriodoDto) {
    return { periodo: await this.periodos.crear(actor(s), dto) };
  }

  @Put(':id')
  @RequiereRoles('administrador')
  async editar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: PeriodoDto) {
    return { periodo: await this.periodos.editar(actor(s), id, dto) };
  }

  @Post(':id/activar')
  @HttpCode(200)
  @RequiereRoles('administrador')
  async activar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: MotivoDto) {
    return { periodo: await this.periodos.cambiarEstado(actor(s), id, 'activo', dto.motivo) };
  }

  @Post(':id/desactivar')
  @HttpCode(200)
  @RequiereRoles('administrador')
  async desactivar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: MotivoObligatorioDto) {
    return { periodo: await this.periodos.cambiarEstado(actor(s), id, 'inactivo', dto.motivo) };
  }
}

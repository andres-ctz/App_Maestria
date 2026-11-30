import { Body, Controller, Get, HttpCode, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { RequiereRoles, RolesGuard } from '../auth/roles.guard.js';
import { SesionGuard } from '../auth/sesion.guard.js';
import { FiltroEstadoDto, MotivoDto, MotivoObligatorioDto } from '../institucional/dto.js';
import { ProgramasService } from '../institucional/programas.service.js';
import type { Actor } from '../usuarios/usuarios.service.js';
import { CatalogoService } from './catalogo.service.js';
import { ConvocatoriasService, type Transicion } from './convocatorias.service.js';
import { ConvocatoriaDto, FiltroCatalogoDto, FiltroConvocatoriasDto, RequisitoDto, TipoDocumentoDto } from './dto.js';
import { TiposDocumentoService } from './tipos-documento.service.js';

function actor(s: SolicitudAutenticada): Actor {
  return { id: s.usuario.id, direccionIp: s.ip };
}

/** Tipos de documento (D-023): el administrador los gestiona; el coordinador los consulta. */
@Controller('tipos-documento')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador', 'coordinador')
export class TiposDocumentoController {
  constructor(private readonly tipos: TiposDocumentoService) {}

  @Get()
  async listar(@Query() filtros: FiltroEstadoDto) {
    return { tiposDocumento: await this.tipos.listar(filtros) };
  }

  @Post()
  @RequiereRoles('administrador')
  async crear(@Req() s: SolicitudAutenticada, @Body() dto: TipoDocumentoDto) {
    return { tipoDocumento: await this.tipos.crear(actor(s), dto) };
  }

  @Put(':id')
  @RequiereRoles('administrador')
  async editar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: TipoDocumentoDto) {
    return { tipoDocumento: await this.tipos.editar(actor(s), id, dto) };
  }

  @Post(':id/activar')
  @HttpCode(200)
  @RequiereRoles('administrador')
  async activar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: MotivoDto) {
    return { tipoDocumento: await this.tipos.cambiarEstado(actor(s), id, 'activo', dto.motivo) };
  }

  @Post(':id/desactivar')
  @HttpCode(200)
  @RequiereRoles('administrador')
  async desactivar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: MotivoDto) {
    return { tipoDocumento: await this.tipos.cambiarEstado(actor(s), id, 'inactivo', dto.motivo) };
  }
}

/**
 * Convocatorias (§5). El coordinador solo ve y gestiona las de sus programas (asignación activa).
 * Suspender, reanudar, cancelar y duplicar son solo del administrador (D-036).
 */
@Controller('convocatorias')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador', 'coordinador')
export class ConvocatoriasController {
  constructor(
    private readonly convocatorias: ConvocatoriasService,
    private readonly programas: ProgramasService,
  ) {}

  private async alcance(s: SolicitudAutenticada): Promise<string[] | undefined> {
    return s.usuario.roles.includes('administrador') ? undefined : this.programas.programasDeCoordinador(s.usuario.id);
  }

  @Get()
  async listar(@Req() s: SolicitudAutenticada, @Query() filtros: FiltroConvocatoriasDto) {
    return { convocatorias: await this.convocatorias.listar(filtros, await this.alcance(s)) };
  }

  @Get(':id')
  async detalle(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { convocatoria: await this.convocatorias.buscar(id, await this.alcance(s)) };
  }

  @Post()
  async crear(@Req() s: SolicitudAutenticada, @Body() dto: ConvocatoriaDto) {
    return { convocatoria: await this.convocatorias.crear(actor(s), dto, await this.alcance(s)) };
  }

  @Put(':id')
  async editar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: ConvocatoriaDto) {
    return { convocatoria: await this.convocatorias.editar(actor(s), id, dto, await this.alcance(s)) };
  }

  @Post(':id/requisitos')
  async agregarRequisito(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: RequisitoDto) {
    return { convocatoria: await this.convocatorias.agregarRequisito(actor(s), id, dto, await this.alcance(s)) };
  }

  @Put(':id/requisitos/:requisitoId')
  async editarRequisito(
    @Req() s: SolicitudAutenticada,
    @Param('id') id: string,
    @Param('requisitoId') requisitoId: string,
    @Body() dto: RequisitoDto,
  ) {
    return { convocatoria: await this.convocatorias.editarRequisito(actor(s), id, requisitoId, dto, await this.alcance(s)) };
  }

  @Post(':id/requisitos/:requisitoId/quitar')
  @HttpCode(200)
  async quitarRequisito(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Param('requisitoId') requisitoId: string) {
    return { convocatoria: await this.convocatorias.quitarRequisito(actor(s), id, requisitoId, await this.alcance(s)) };
  }

  private async transicion(s: SolicitudAutenticada, id: string, t: Transicion, motivo?: string) {
    return { convocatoria: await this.convocatorias.cambiarEstado(actor(s), id, t, motivo, await this.alcance(s)) };
  }

  @Post(':id/programar')
  @HttpCode(200)
  programar(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return this.transicion(s, id, 'programar');
  }

  @Post(':id/iniciar')
  @HttpCode(200)
  iniciar(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return this.transicion(s, id, 'iniciar');
  }

  @Post(':id/cerrar')
  @HttpCode(200)
  cerrar(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return this.transicion(s, id, 'cerrar');
  }

  @Post(':id/suspender')
  @HttpCode(200)
  @RequiereRoles('administrador')
  suspender(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: MotivoObligatorioDto) {
    return this.transicion(s, id, 'suspender', dto.motivo);
  }

  @Post(':id/reanudar')
  @HttpCode(200)
  @RequiereRoles('administrador')
  reanudar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: MotivoDto) {
    return this.transicion(s, id, 'reanudar', dto.motivo);
  }

  @Post(':id/cancelar')
  @HttpCode(200)
  @RequiereRoles('administrador')
  cancelar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: MotivoObligatorioDto) {
    return this.transicion(s, id, 'cancelar', dto.motivo);
  }

  @Post(':id/duplicar')
  @RequiereRoles('administrador')
  async duplicar(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { convocatoria: await this.convocatorias.duplicar(actor(s), id) };
  }
}

/** Catálogo público (§5.4, D-025): sin sesión y con límite de solicitudes. */
@Controller('catalogo')
@UseGuards(ThrottlerGuard)
@Throttle({ default: { limit: 60, ttl: 60_000 } })
export class CatalogoController {
  constructor(private readonly catalogo: CatalogoService) {}

  @Get('convocatorias')
  async listar(@Query() filtros: FiltroCatalogoDto) {
    return { convocatorias: await this.catalogo.listar(filtros), facultades: await this.catalogo.facultades() };
  }

  @Get('convocatorias/:id')
  async detalle(@Param('id') id: string) {
    return { convocatoria: await this.catalogo.buscar(id) };
  }
}

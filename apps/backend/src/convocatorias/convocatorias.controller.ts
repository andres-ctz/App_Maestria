import { Body, Controller, Get, Header, HttpCode, Param, Patch, Post, Put, Query, Req, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { RequiereRoles, RolesGuard } from '../auth/roles.guard.js';
import { SesionGuard } from '../auth/sesion.guard.js';
import { FiltroEstadoDto, MotivoDto, MotivoObligatorioDto } from '../institucional/dto.js';
import { ProgramasService } from '../institucional/programas.service.js';
import type { Actor } from '../usuarios/usuarios.service.js';
import { descarga, LimpiarTemporales, MensajeTamano } from '../actividades/subida.js';
import type { ArchivoRecibido } from '../archivos/archivos.service.js';
import { CatalogoDocumentosService } from './catalogo-documentos.service.js';
import { CatalogoService } from './catalogo.service.js';
import { ConvocatoriasService, type Transicion } from './convocatorias.service.js';
import { ConvocatoriaDto, CrearDocumentoDto, EditarDocumentoDto, FiltroCatalogoDto, FiltroConvocatoriasDto, FiltroDocumentosDto, RequisitoDto, TipoDocumentoDto } from './dto.js';
import { DocumentosConvocatoriaService } from './documentos.service.js';
import { GuardiaSubidaDocumento } from './documentos.guardia.js';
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
    return this.tipos.listar(filtros);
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
    return this.convocatorias.listar(filtros, await this.alcance(s));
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
  constructor(
    private readonly catalogo: CatalogoService,
    private readonly documentos: CatalogoDocumentosService,
  ) {}

  @Get('convocatorias')
  async listar(@Query() filtros: FiltroCatalogoDto) {
    const convocatorias = await this.catalogo.listar(filtros);
    const documentos = await this.documentos.listarDeVarias(convocatorias.map((c) => c.id));
    return {
      convocatorias: convocatorias.map((c) => ({ ...c, documentos: documentos.get(c.id) ?? [] })),
      facultades: await this.catalogo.facultades(),
    };
  }

  @Get('convocatorias/:id')
  async detalle(@Param('id') id: string) {
    return { convocatoria: await this.catalogo.buscar(id) };
  }

  /** Documentos públicos de una convocatoria visible (D-314): sin sesión y sin auditoría. */
  @Get('convocatorias/:id/documentos')
  async documentosPublicos(@Param('id') id: string) {
    return { documentos: await this.documentos.listar(id) };
  }

  /** Solo versión vigente de un documento público y activo: nunca acepta un id de archivo. */
  @Get('convocatorias/:id/documentos/:docId/archivo')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cache-Control', 'no-store')
  async documentoPublico(@Param('id') id: string, @Param('docId') docId: string): Promise<StreamableFile> {
    return descarga(await this.documentos.archivo(id, docId));
  }
}

/**
 * Documentos de la convocatoria (§5.3, D-309…D-316): administrador y coordinador de sus programas (fuera de alcance, 404).
 * La guardia comprueba alcance y estado ANTES de que multer reciba el archivo.
 */
@Controller('convocatorias/:id/documentos')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador', 'coordinador')
export class DocumentosConvocatoriaController {
  constructor(
    private readonly documentos: DocumentosConvocatoriaService,
    private readonly programas: ProgramasService,
  ) {}

  private async alcance(s: SolicitudAutenticada): Promise<string[] | undefined> {
    return s.usuario.roles.includes('administrador') ? undefined : this.programas.programasDeCoordinador(s.usuario.id);
  }

  @Get()
  async listar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Query() f: FiltroDocumentosDto) {
    return { documentos: await this.documentos.listar(id, f.archivados ?? false, await this.alcance(s)) };
  }

  @Post()
  @UseGuards(GuardiaSubidaDocumento)
  @UseInterceptors(FileInterceptor('archivo'), MensajeTamano, LimpiarTemporales)
  async agregar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @UploadedFile() archivo: ArchivoRecibido | undefined, @Body() dto: CrearDocumentoDto) {
    return { documento: await this.documentos.agregar(actor(s), id, dto, archivo, await this.alcance(s)) };
  }

  @Patch(':docId')
  async editar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Param('docId') docId: string, @Body() dto: EditarDocumentoDto) {
    return { documento: await this.documentos.editar(actor(s), id, docId, dto, await this.alcance(s)) };
  }

  @Post(':docId/versiones')
  @UseGuards(GuardiaSubidaDocumento)
  @UseInterceptors(FileInterceptor('archivo'), MensajeTamano, LimpiarTemporales)
  async reemplazar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Param('docId') docId: string, @UploadedFile() archivo: ArchivoRecibido | undefined, @Body() dto: MotivoDto) {
    return { documento: await this.documentos.reemplazar(actor(s), id, docId, archivo, dto.motivo, await this.alcance(s)) };
  }

  @Post(':docId/archivar')
  @HttpCode(200)
  async archivar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Param('docId') docId: string, @Body() dto: MotivoObligatorioDto) {
    return { documento: await this.documentos.archivar(actor(s), id, docId, dto.motivo, await this.alcance(s)) };
  }

  @Post(':docId/restaurar')
  @HttpCode(200)
  async restaurar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Param('docId') docId: string) {
    return { documento: await this.documentos.restaurar(actor(s), id, docId, s.usuario.roles.includes('administrador'), await this.alcance(s)) };
  }

  @Get(':docId/versiones/:versionId/archivo')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cache-Control', 'private, no-store')
  async descargar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Param('docId') docId: string, @Param('versionId') versionId: string) {
    return descarga(await this.documentos.archivoDeVersion(s.usuario.id, id, docId, versionId, await this.alcance(s), s.ip));
  }
}

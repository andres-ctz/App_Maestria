import { Body, Controller, Get, Header, HttpCode, Param, Post, Put, Req, UploadedFile, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import type { ArchivoRecibido } from '../archivos/archivos.service.js';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { RequiereRoles, RolesGuard } from '../auth/roles.guard.js';
import { SesionGuard } from '../auth/sesion.guard.js';
import { actor, alcance } from '../cursos/cursos.controller.js';
import { ProgramasService } from '../institucional/programas.service.js';
import { ActividadesService } from './actividades.service.js';
import { CalificacionesService } from './calificaciones.service.js';
import { AdjuntoCambioDto, ActividadDto, AjusteDto, CalificarDto, EnviarIntentoDto, MAX_ARCHIVOS_INTENTO, MotivoDto, PenalizacionDto, SinEntregaDto } from './dto.js';
import { EntregasService } from './entregas.service.js';
import { GuardiaEnvioIntento, GuardiaSubidaAdjunto, GuardiaSubidaRetroalimentacion, LimpiarTemporales, MensajeTamano, descarga } from './subida.js';

const NOSNIFF = ['X-Content-Type-Options', 'nosniff'] as const;
const SIN_CACHE = ['Cache-Control', 'private, no-store'] as const;

/**
 * Actividades que gestiona el tutor (D-133). El alcance sale siempre de la sesión: ningún id del cuerpo o de la ruta da acceso por sí
 * solo y lo que la sesión no alcanza es un 404. Las escrituras con el curso Suspendido o Finalizado son 409 (D-140).
 */
@Controller('tutor')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('tutor')
export class TutorActividadesController {
  constructor(
    private readonly actividades: ActividadesService,
    private readonly entregas: EntregasService,
    private readonly calificaciones: CalificacionesService,
  ) {}

  @Get('actividades')
  indice(@Req() s: SolicitudAutenticada) {
    return this.actividades.indiceDeTutor(s.usuario.id);
  }

  @Get('asignaturas/:asignaturaId/actividades')
  deAsignatura(@Req() s: SolicitudAutenticada, @Param('asignaturaId') asignaturaId: string) {
    return this.actividades.deAsignaturaParaTutor(s.usuario.id, asignaturaId);
  }

  @Post('asignaturas/:asignaturaId/actividades')
  async crear(@Req() s: SolicitudAutenticada, @Param('asignaturaId') asignaturaId: string, @Body() dto: ActividadDto) {
    return { actividad: await this.actividades.crear(actor(s), asignaturaId, dto) };
  }

  @Get('actividades/:id')
  async detalle(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { actividad: await this.actividades.detalleParaTutor(s.usuario.id, id) };
  }

  @Put('actividades/:id')
  async editar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: ActividadDto) {
    return { actividad: await this.actividades.editar(actor(s), id, dto) };
  }

  @Post('actividades/:id/publicar')
  @HttpCode(200)
  async publicar(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { actividad: await this.actividades.publicar(actor(s), id) };
  }

  @Post('actividades/:id/retirar-publicacion')
  @HttpCode(200)
  async retirarPublicacion(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: MotivoDto) {
    return { actividad: await this.actividades.retirarPublicacion(actor(s), id, dto.motivo) };
  }

  @Post('actividades/:id/borrar')
  @HttpCode(200)
  borrar(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return this.actividades.borrar(actor(s), id);
  }

  @Post('actividades/:id/adjuntos')
  // La guardia va antes de multer; los límites de multer y el almacenamiento temporal salen de `opcionesMulter` (módulo).
  @UseGuards(GuardiaSubidaAdjunto)
  @UseInterceptors(FileInterceptor('archivo'), MensajeTamano, LimpiarTemporales)
  async agregarAdjunto(@Req() s: SolicitudAutenticada, @Param('id') id: string, @UploadedFile() archivo: ArchivoRecibido | undefined, @Body() dto: AdjuntoCambioDto) {
    return { actividad: await this.actividades.agregarAdjunto(actor(s), id, archivo, dto.motivo) };
  }

  @Post('actividades/:id/adjuntos/:archivoId/quitar')
  @HttpCode(200)
  async quitarAdjunto(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Param('archivoId') archivoId: string, @Body() dto: AdjuntoCambioDto) {
    return { actividad: await this.actividades.quitarAdjunto(actor(s), id, archivoId, dto.motivo) };
  }

  @Get('actividades/:id/adjuntos/:archivoId')
  @Header(...NOSNIFF)
  @Header(...SIN_CACHE)
  async descargarAdjunto(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Param('archivoId') archivoId: string) {
    return descarga(await this.actividades.adjuntoParaDescargar(s.usuario.id, id, archivoId, { tipo: 'tutor' }));
  }

  @Get('actividades/:id/entregas')
  resumenDeEntregas(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return this.entregas.resumenDeActividad(id, { tipo: 'tutor', usuarioId: s.usuario.id });
  }

  @Get('entregas/:entregaId')
  detalleDeEntrega(@Req() s: SolicitudAutenticada, @Param('entregaId') entregaId: string) {
    return this.entregas.detalleDeEntrega(entregaId, { tipo: 'tutor', usuarioId: s.usuario.id });
  }

  @Get('intentos/:intentoId/archivos/:archivoId')
  @Header(...NOSNIFF)
  @Header(...SIN_CACHE)
  async descargarArchivo(@Req() s: SolicitudAutenticada, @Param('intentoId') intentoId: string, @Param('archivoId') archivoId: string) {
    return descarga(await this.entregas.archivoDeIntento(s.usuario.id, intentoId, archivoId, { tipo: 'tutor' }));
  }

  // ------------------------------------------------------------------ calificación (fase B, D-160…D-167)

  /** «Entregas por revisar» (D-141): sin calificar o con un intento posterior al que cuenta. */
  @Get('entregas-por-revisar')
  porRevisar(@Req() s: SolicitudAutenticada) {
    return this.calificaciones.porRevisar(s.usuario.id);
  }

  @Put('entregas/:entregaId/calificacion')
  async calificar(@Req() s: SolicitudAutenticada, @Param('entregaId') entregaId: string, @Body() dto: CalificarDto) {
    return { calificacion: await this.calificaciones.calificar(actor(s), entregaId, dto) };
  }

  @Post('entregas/:entregaId/penalizacion')
  @HttpCode(200)
  async penalizar(@Req() s: SolicitudAutenticada, @Param('entregaId') entregaId: string, @Body() dto: PenalizacionDto) {
    return { calificacion: await this.calificaciones.penalizar(actor(s), entregaId, dto) };
  }

  @Post('entregas/:entregaId/ajustes/:matriculaId')
  @HttpCode(200)
  async ajustar(@Req() s: SolicitudAutenticada, @Param('entregaId') entregaId: string, @Param('matriculaId') matriculaId: string, @Body() dto: AjusteDto) {
    return { calificacion: await this.calificaciones.ajustar(actor(s), entregaId, matriculaId, dto) };
  }

  @Post('entregas/:entregaId/retroalimentacion/archivos')
  @UseGuards(GuardiaSubidaRetroalimentacion)
  @UseInterceptors(FileInterceptor('archivo'), MensajeTamano, LimpiarTemporales)
  async agregarArchivoRetroalimentacion(@Req() s: SolicitudAutenticada, @Param('entregaId') entregaId: string, @UploadedFile() archivo: ArchivoRecibido | undefined, @Body() dto: AdjuntoCambioDto) {
    return { calificacion: await this.calificaciones.agregarArchivo(actor(s), entregaId, archivo, dto.motivo) };
  }

  @Post('entregas/:entregaId/retroalimentacion/archivos/:archivoId/quitar')
  @HttpCode(200)
  async quitarArchivoRetroalimentacion(@Req() s: SolicitudAutenticada, @Param('entregaId') entregaId: string, @Param('archivoId') archivoId: string, @Body() dto: AdjuntoCambioDto) {
    return { calificacion: await this.calificaciones.quitarArchivo(actor(s), entregaId, archivoId, dto.motivo) };
  }

  @Get('calificaciones/:calificacionId/archivos/:archivoId')
  @Header(...NOSNIFF)
  @Header(...SIN_CACHE)
  async descargarRetroalimentacion(@Req() s: SolicitudAutenticada, @Param('calificacionId') calificacionId: string, @Param('archivoId') archivoId: string) {
    return descarga(await this.calificaciones.archivoParaDescargar(s.usuario.id, calificacionId, archivoId, { tipo: 'tutor' }));
  }

  @Post('actividades/:id/sin-entrega')
  @HttpCode(200)
  async sinEntrega(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: SinEntregaDto) {
    const resultado = await this.calificaciones.registrarSinEntrega(actor(s), id, dto);
    return { ...resultado, entregas: await this.entregas.resumenDeActividad(id, { tipo: 'tutor', usuarioId: s.usuario.id }) };
  }

  @Post('actividades/:id/publicar-calificaciones')
  @HttpCode(200)
  async publicarCalificaciones(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    await this.calificaciones.publicar(actor(s), id);
    return this.entregas.resumenDeActividad(id, { tipo: 'tutor', usuarioId: s.usuario.id });
  }
}

/** «Mi curso»: las actividades y entregas propias del estudiante. La persona y la matrícula salen de la sesión, nunca del cuerpo. */
@Controller('mi-curso/actividades')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('postulante')
export class MisActividadesController {
  constructor(
    private readonly actividades: ActividadesService,
    private readonly entregas: EntregasService,
    private readonly calificaciones: CalificacionesService,
  ) {}

  /** Archivo de la retroalimentación: solo con las calificaciones publicadas y si la calificación se le aplica (D-161, D-165). */
  @Get('calificaciones/:calificacionId/archivos/:archivoId')
  @Header(...NOSNIFF)
  @Header(...SIN_CACHE)
  async descargarRetroalimentacion(@Req() s: SolicitudAutenticada, @Param('calificacionId') calificacionId: string, @Param('archivoId') archivoId: string) {
    return descarga(await this.calificaciones.archivoParaDescargar(s.usuario.id, calificacionId, archivoId, { tipo: 'estudiante' }));
  }

  @Get()
  listar(@Req() s: SolicitudAutenticada) {
    return this.entregas.misActividades(s.usuario.id);
  }

  @Get(':id')
  async detalle(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { actividad: await this.entregas.detalleParaEstudiante(s.usuario.id, id) };
  }

  @Get(':id/adjuntos/:archivoId')
  @Header(...NOSNIFF)
  @Header(...SIN_CACHE)
  async descargarAdjunto(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Param('archivoId') archivoId: string) {
    return descarga(await this.actividades.adjuntoParaDescargar(s.usuario.id, id, archivoId, { tipo: 'estudiante' }));
  }

  /** D-150: un intento = una petición con todos sus archivos (`archivos`) y los campos `comentario` e `intentosVistos`. */
  @Post(':id/intentos')
  @UseGuards(GuardiaEnvioIntento)
  @UseInterceptors(FilesInterceptor('archivos', MAX_ARCHIVOS_INTENTO), MensajeTamano, LimpiarTemporales)
  enviar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @UploadedFiles() archivos: ArchivoRecibido[] | undefined, @Body() dto: EnviarIntentoDto) {
    // D-149: este instante (la petición ya está recibida entera) es el que cuenta para el plazo.
    const recibidoEn = new Date();
    return this.entregas.enviarIntento(actor(s), id, archivos ?? [], dto, recibidoEn);
  }

  @Get('intentos/:intentoId/archivos/:archivoId')
  @Header(...NOSNIFF)
  @Header(...SIN_CACHE)
  async descargarArchivo(@Req() s: SolicitudAutenticada, @Param('intentoId') intentoId: string, @Param('archivoId') archivoId: string) {
    return descarga(await this.entregas.archivoDeIntento(s.usuario.id, intentoId, archivoId, { tipo: 'estudiante' }));
  }
}

/**
 * Consulta de actividades y entregas: administrador (global) y coordinador (sus programas). Ningún verbo de escritura sobre las
 * actividades (D-133); lo único que escriben son los plazos (fase C), en `GestionPlazosController`.
 */
@Controller()
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador', 'coordinador')
export class GestionActividadesController {
  constructor(
    private readonly actividades: ActividadesService,
    private readonly entregas: EntregasService,
    private readonly programas: ProgramasService,
    private readonly calificaciones: CalificacionesService,
  ) {}

  @Get('calificaciones/:calificacionId/archivos/:archivoId')
  @Header(...NOSNIFF)
  @Header(...SIN_CACHE)
  async descargarRetroalimentacion(@Req() s: SolicitudAutenticada, @Param('calificacionId') calificacionId: string, @Param('archivoId') archivoId: string) {
    return descarga(await this.calificaciones.archivoParaDescargar(s.usuario.id, calificacionId, archivoId, { tipo: 'gestion', programas: await alcance(s, this.programas) }));
  }

  @Get('cursos/:cursoId/actividades')
  async deCurso(@Req() s: SolicitudAutenticada, @Param('cursoId') cursoId: string) {
    return this.actividades.deCursoParaGestion(cursoId, await alcance(s, this.programas));
  }

  @Get('actividades/:id')
  async detalle(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { actividad: await this.actividades.detalleParaGestion(id, await alcance(s, this.programas)) };
  }

  @Get('actividades/:id/entregas')
  async resumenDeEntregas(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return this.entregas.resumenDeActividad(id, { tipo: 'gestion', programas: await alcance(s, this.programas) });
  }

  @Get('entregas/:entregaId')
  async detalleDeEntrega(@Req() s: SolicitudAutenticada, @Param('entregaId') entregaId: string) {
    return this.entregas.detalleDeEntrega(entregaId, { tipo: 'gestion', programas: await alcance(s, this.programas) });
  }

  @Get('actividades/:id/adjuntos/:archivoId')
  @Header(...NOSNIFF)
  @Header(...SIN_CACHE)
  async descargarAdjunto(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Param('archivoId') archivoId: string) {
    return descarga(await this.actividades.adjuntoParaDescargar(s.usuario.id, id, archivoId, { tipo: 'gestion', programas: await alcance(s, this.programas) }));
  }

  @Get('intentos/:intentoId/archivos/:archivoId')
  @Header(...NOSNIFF)
  @Header(...SIN_CACHE)
  async descargarArchivo(@Req() s: SolicitudAutenticada, @Param('intentoId') intentoId: string, @Param('archivoId') archivoId: string) {
    return descarga(await this.entregas.archivoDeIntento(s.usuario.id, intentoId, archivoId, { tipo: 'gestion', programas: await alcance(s, this.programas) }));
  }
}

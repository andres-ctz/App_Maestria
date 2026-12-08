import { Body, Controller, Get, Header, HttpCode, Param, Post, Put, Query, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CalificacionesService as CalificacionesActividadesService } from '../actividades/calificaciones.service.js';
import { AdjuntoCambioDto } from '../actividades/dto.js';
import { LimpiarTemporales, MensajeTamano, descarga } from '../actividades/subida.js';
import type { ArchivoRecibido } from '../archivos/archivos.service.js';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { RequiereRoles, RolesGuard } from '../auth/roles.guard.js';
import { SesionGuard } from '../auth/sesion.guard.js';
import { actor, alcance } from '../cursos/cursos.controller.js';
import { ProgramasService } from '../institucional/programas.service.js';
import { BancoService } from './banco.service.js';
import { CalificacionesEvaluacionService } from './calificaciones.service.js';
import { CalificarEvaluacionDto, CopiarPreguntasDto, EvaluacionDto, InvalidarEvaluacionDto, MotivoDto, MotivoOpcionalDto, NoRendidaDto, PreguntaDto, PreguntasEvaluacionDto, PuntuacionDto, RespuestaDto, TemaDto } from './dto.js';
import { EstadisticasEvaluacionService } from './estadisticas.service.js';
import { EvaluacionesService } from './evaluaciones.service.js';
import { RendicionService } from './rendicion.service.js';
import { GuardiaSubidaRespuesta, GuardiaSubidaRetroalimentacionEvaluacion } from './subida.js';

const SIN_CACHE = ['Cache-Control', 'private, no-store'] as const;
const NOSNIFF = ['X-Content-Type-Options', 'nosniff'] as const;

/**
 * Banco y evaluaciones que gestiona el tutor (D-182). El alcance sale siempre de la sesión: ningún id del cuerpo o de la ruta da acceso
 * por sí solo y lo que la sesión no alcanza es un 404. Las escrituras con el curso Suspendido o Finalizado son 409 (D-184).
 */
@Controller('tutor')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('tutor')
export class TutorEvaluacionesController {
  constructor(
    private readonly banco: BancoService,
    private readonly evaluaciones: EvaluacionesService,
    private readonly calificaciones: CalificacionesEvaluacionService,
    private readonly calificacionesActividades: CalificacionesActividadesService,
    private readonly estadisticas: EstadisticasEvaluacionService,
  ) {}

  // ------------------------------------------------------------------ banco (D-185, D-186, D-187)

  @Get('asignaturas/:asignaturaId/temas')
  temas(@Req() s: SolicitudAutenticada, @Param('asignaturaId') asignaturaId: string) {
    return this.banco.temas(s.usuario.id, asignaturaId);
  }

  @Post('asignaturas/:asignaturaId/temas')
  async crearTema(@Req() s: SolicitudAutenticada, @Param('asignaturaId') asignaturaId: string, @Body() dto: TemaDto) {
    return { tema: await this.banco.crearTema(actor(s), asignaturaId, dto) };
  }

  @Put('temas/:id')
  async editarTema(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: TemaDto) {
    return { tema: await this.banco.editarTema(actor(s), id, dto) };
  }

  @Get('asignaturas/:asignaturaId/preguntas')
  @Header(...SIN_CACHE)
  banco_(@Req() s: SolicitudAutenticada, @Param('asignaturaId') asignaturaId: string, @Query('temaId') temaId?: string, @Query('archivadas') archivadas?: string) {
    return this.banco.deAsignatura(s.usuario.id, asignaturaId, { temaId: temaId || undefined, archivadas: archivadas === 'true' });
  }

  @Post('asignaturas/:asignaturaId/preguntas')
  async crearPregunta(@Req() s: SolicitudAutenticada, @Param('asignaturaId') asignaturaId: string, @Body() dto: PreguntaDto) {
    return { pregunta: await this.banco.crear(actor(s), asignaturaId, dto) };
  }

  @Post('asignaturas/:asignaturaId/preguntas/copiar')
  @HttpCode(200)
  copiar(@Req() s: SolicitudAutenticada, @Param('asignaturaId') asignaturaId: string, @Body() dto: CopiarPreguntasDto) {
    return this.banco.copiar(actor(s), asignaturaId, dto.preguntaIds);
  }

  @Get('preguntas/:id')
  @Header(...SIN_CACHE)
  async pregunta(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { pregunta: await this.banco.detalle(s.usuario.id, id) };
  }

  @Put('preguntas/:id')
  async editarPregunta(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: PreguntaDto) {
    return { pregunta: await this.banco.editar(actor(s), id, dto) };
  }

  @Post('preguntas/:id/archivar')
  @HttpCode(200)
  async archivar(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { pregunta: await this.banco.archivar(actor(s), id) };
  }

  // ------------------------------------------------------------------ evaluaciones

  @Get('evaluaciones')
  indice(@Req() s: SolicitudAutenticada) {
    return this.evaluaciones.indiceDeTutor(s.usuario.id);
  }

  @Get('asignaturas/:asignaturaId/evaluaciones')
  deAsignatura(@Req() s: SolicitudAutenticada, @Param('asignaturaId') asignaturaId: string) {
    return this.evaluaciones.deAsignaturaParaTutor(s.usuario.id, asignaturaId);
  }

  @Post('asignaturas/:asignaturaId/evaluaciones')
  async crear(@Req() s: SolicitudAutenticada, @Param('asignaturaId') asignaturaId: string, @Body() dto: EvaluacionDto) {
    return { evaluacion: await this.evaluaciones.crear(actor(s), asignaturaId, dto) };
  }

  @Get('evaluaciones/:id')
  @Header(...SIN_CACHE)
  async detalle(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { evaluacion: await this.evaluaciones.detalle({ tipo: 'tutor', usuarioId: s.usuario.id }, id) };
  }

  @Put('evaluaciones/:id')
  async editar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: EvaluacionDto) {
    return { evaluacion: await this.evaluaciones.editar(actor(s), id, dto) };
  }

  @Put('evaluaciones/:id/preguntas')
  async definirPreguntas(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: PreguntasEvaluacionDto) {
    return { evaluacion: await this.evaluaciones.definirPreguntas(actor(s), id, dto) };
  }

  @Post('evaluaciones/:id/preguntas/:preguntaEvaluacionId/actualizar-version')
  @HttpCode(200)
  async actualizarVersion(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Param('preguntaEvaluacionId') peId: string, @Body() dto: MotivoOpcionalDto) {
    return { evaluacion: await this.evaluaciones.actualizarVersion(actor(s), id, peId, dto.motivo) };
  }

  @Post('evaluaciones/:id/publicar')
  @HttpCode(200)
  async publicar(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { evaluacion: await this.evaluaciones.publicar(actor(s), id) };
  }

  @Post('evaluaciones/:id/retirar-publicacion')
  @HttpCode(200)
  async retirarPublicacion(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: MotivoDto) {
    return { evaluacion: await this.evaluaciones.retirarPublicacion(actor(s), id, dto.motivo) };
  }

  /** D-250: invalidar es irreversible; la evaluación queda de solo lectura. */
  @Post('evaluaciones/:id/invalidar')
  @HttpCode(200)
  async invalidar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: InvalidarEvaluacionDto) {
    return { evaluacion: await this.evaluaciones.invalidar(actor(s), id, dto.motivo) };
  }

  @Post('evaluaciones/:id/borrar')
  @HttpCode(200)
  borrar(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return this.evaluaciones.borrar(actor(s), id);
  }

  @Get('evaluaciones/:id/intentos')
  @Header(...SIN_CACHE)
  intentos(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return this.evaluaciones.intentos({ tipo: 'tutor', usuarioId: s.usuario.id }, id);
  }

  @Get('intentos-evaluacion/:intentoId')
  @Header(...SIN_CACHE)
  async intento(@Req() s: SolicitudAutenticada, @Param('intentoId') intentoId: string) {
    return { intento: await this.evaluaciones.detalleDeIntento({ tipo: 'tutor', usuarioId: s.usuario.id }, intentoId) };
  }

  /** §11.14: estadísticas de la evaluación (solo lectura, también con la evaluación abierta: provisionales, D-242). */
  @Get('evaluaciones/:id/estadisticas')
  @Header(...SIN_CACHE)
  estadisticasDe(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return this.estadisticas.deEvaluacion({ tipo: 'tutor', usuarioId: s.usuario.id }, id);
  }

  // ------------------------------------------------------------------ revisión y calificación (fase B)

  /** D-194, D-199: puntos manuales de una pregunta de un intento finalizado (revisión de una abierta o ajuste de una cerrada). */
  @Put('intentos-evaluacion/:intentoId/preguntas/:preguntaIntentoId/puntuacion')
  @Header(...SIN_CACHE)
  async puntuar(@Req() s: SolicitudAutenticada, @Param('intentoId') intentoId: string, @Param('preguntaIntentoId') preguntaIntentoId: string, @Body() dto: PuntuacionDto) {
    return { intento: await this.calificaciones.puntuar(actor(s), intentoId, preguntaIntentoId, dto) };
  }

  @Get('intentos-evaluacion/:intentoId/archivos/:archivoId')
  @Header(...NOSNIFF)
  @Header(...SIN_CACHE)
  async descargarAdjunto(@Req() s: SolicitudAutenticada, @Param('intentoId') intentoId: string, @Param('archivoId') archivoId: string) {
    return descarga(await this.calificaciones.adjuntoParaDescargar(s.usuario.id, intentoId, archivoId, { tipo: 'tutor' }));
  }

  @Get('evaluaciones/:id/calificaciones')
  @Header(...SIN_CACHE)
  deEvaluacion(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return this.calificaciones.deEvaluacion({ tipo: 'tutor', usuarioId: s.usuario.id }, id);
  }

  @Get('evaluaciones/:id/estudiantes/:matriculaId/calificacion')
  @Header(...SIN_CACHE)
  async calificacion(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Param('matriculaId') matriculaId: string) {
    return { calificacion: await this.calificaciones.detalleDeCalificacion({ tipo: 'tutor', usuarioId: s.usuario.id }, id, matriculaId) };
  }

  /** D-198, D-211: confirma el intento que cuenta de un estudiante y su retroalimentación general. */
  @Put('evaluaciones/:id/estudiantes/:matriculaId/calificacion')
  @Header(...SIN_CACHE)
  async calificar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Param('matriculaId') matriculaId: string, @Body() dto: CalificarEvaluacionDto) {
    return { calificacion: await this.calificaciones.calificar(actor(s), id, matriculaId, dto) };
  }

  /** D-216: «No rendida» tras el cierre, a un estudiante o a todos los que no rindieron. */
  @Post('evaluaciones/:id/no-rendida')
  @HttpCode(200)
  @Header(...SIN_CACHE)
  async noRendida(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: NoRendidaDto) {
    const resultado = await this.calificaciones.registrarNoRendida(actor(s), id, dto);
    return { ...resultado, calificaciones: await this.calificaciones.deEvaluacion({ tipo: 'tutor', usuarioId: s.usuario.id }, id) };
  }

  /** D-197, D-211, D-212: una vez, todas a la vez, sin retirar. */
  @Post('evaluaciones/:id/publicar-calificaciones')
  @HttpCode(200)
  @Header(...SIN_CACHE)
  async publicarCalificaciones(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    await this.calificaciones.publicar(actor(s), id);
    return this.calificaciones.deEvaluacion({ tipo: 'tutor', usuarioId: s.usuario.id }, id);
  }

  @Post('calificaciones-evaluacion/:calificacionId/retroalimentacion/archivos')
  @Header(...SIN_CACHE)
  @UseGuards(GuardiaSubidaRetroalimentacionEvaluacion)
  @UseInterceptors(FileInterceptor('archivo'), MensajeTamano, LimpiarTemporales)
  async agregarArchivoRetroalimentacion(@Req() s: SolicitudAutenticada, @Param('calificacionId') calificacionId: string, @UploadedFile() archivo: ArchivoRecibido | undefined, @Body() dto: AdjuntoCambioDto) {
    return { calificacion: await this.calificaciones.agregarArchivo(actor(s), calificacionId, archivo, dto.motivo) };
  }

  @Post('calificaciones-evaluacion/:calificacionId/retroalimentacion/archivos/:archivoId/quitar')
  @HttpCode(200)
  @Header(...SIN_CACHE)
  async quitarArchivoRetroalimentacion(@Req() s: SolicitudAutenticada, @Param('calificacionId') calificacionId: string, @Param('archivoId') archivoId: string, @Body() dto: AdjuntoCambioDto) {
    return { calificacion: await this.calificaciones.quitarArchivo(actor(s), calificacionId, archivoId, dto.motivo) };
  }

  @Get('calificaciones-evaluacion/:calificacionId/archivos/:archivoId')
  @Header(...NOSNIFF)
  @Header(...SIN_CACHE)
  async descargarRetroalimentacion(@Req() s: SolicitudAutenticada, @Param('calificacionId') calificacionId: string, @Param('archivoId') archivoId: string) {
    return descarga(await this.calificaciones.archivoDeRetroalimentacion(s.usuario.id, calificacionId, archivoId, { tipo: 'tutor' }));
  }

  /** D-216: bandeja «Por revisar» unificada: entregas de actividades y evaluaciones (D-220: reemplaza a `entregas-por-revisar`). */
  @Get('por-revisar')
  @Header(...SIN_CACHE)
  async porRevisar(@Req() s: SolicitudAutenticada) {
    const [entregas, evaluaciones] = await Promise.all([this.calificacionesActividades.porRevisar(s.usuario.id), this.calificaciones.porRevisar(s.usuario.id)]);
    return { entregas: entregas.entregas, evaluaciones };
  }
}

/**
 * «Mi curso»: las evaluaciones propias del estudiante. La persona y la matrícula salen de la sesión, nunca del cuerpo. D-192: el instante
 * que cuenta es el de recepción en el servidor, tomado aquí, antes de cualquier trabajo.
 */
@Controller('mi-curso/evaluaciones')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('postulante')
export class MisEvaluacionesController {
  constructor(
    private readonly rendicion: RendicionService,
    private readonly calificaciones: CalificacionesEvaluacionService,
  ) {}

  /** Archivo de la retroalimentación: solo con las calificaciones publicadas y si es del propio estudiante (D-213, D-215). */
  @Get('calificaciones/:calificacionId/archivos/:archivoId')
  @Header(...NOSNIFF)
  @Header(...SIN_CACHE)
  async descargarRetroalimentacion(@Req() s: SolicitudAutenticada, @Param('calificacionId') calificacionId: string, @Param('archivoId') archivoId: string) {
    return descarga(await this.calificaciones.archivoDeRetroalimentacion(s.usuario.id, calificacionId, archivoId, { tipo: 'estudiante' }));
  }

  /** D-218: durante el intento siempre; después, solo si la evaluación deja ver las respuestas. */
  @Get('intentos/:intentoId/archivos/:archivoId')
  @Header(...NOSNIFF)
  @Header(...SIN_CACHE)
  async descargarAdjunto(@Req() s: SolicitudAutenticada, @Param('intentoId') intentoId: string, @Param('archivoId') archivoId: string) {
    return descarga(await this.calificaciones.adjuntoParaDescargar(s.usuario.id, intentoId, archivoId, { tipo: 'estudiante' }));
  }

  /** D-200: un archivo por petición, a la respuesta de una pregunta abierta. El instante que cuenta es el de recepción completa. */
  @Post('intentos/:intentoId/respuestas/:preguntaIntentoId/archivos')
  @HttpCode(200)
  @Header(...SIN_CACHE)
  @UseGuards(GuardiaSubidaRespuesta)
  @UseInterceptors(FileInterceptor('archivo'), MensajeTamano, LimpiarTemporales)
  agregarAdjunto(@Req() s: SolicitudAutenticada, @Param('intentoId') intentoId: string, @Param('preguntaIntentoId') preguntaIntentoId: string, @UploadedFile() archivo: ArchivoRecibido | undefined) {
    const recibidoEn = new Date();
    return this.rendicion.agregarAdjunto(actor(s), intentoId, preguntaIntentoId, archivo, recibidoEn);
  }

  /** D-217: quitar un adjunto mientras el intento está en curso; queda marcado como retirado. */
  @Post('intentos/:intentoId/respuestas/:preguntaIntentoId/archivos/:archivoId/quitar')
  @HttpCode(200)
  @Header(...SIN_CACHE)
  quitarAdjunto(@Req() s: SolicitudAutenticada, @Param('intentoId') intentoId: string, @Param('preguntaIntentoId') preguntaIntentoId: string, @Param('archivoId') archivoId: string) {
    const recibidoEn = new Date();
    return this.rendicion.quitarAdjunto(actor(s), intentoId, preguntaIntentoId, archivoId, recibidoEn);
  }

  @Get()
  @Header(...SIN_CACHE)
  listar(@Req() s: SolicitudAutenticada) {
    return this.rendicion.mias(s.usuario.id);
  }

  @Get('intentos/:intentoId')
  @Header(...SIN_CACHE)
  intento(@Req() s: SolicitudAutenticada, @Param('intentoId') intentoId: string) {
    return this.rendicion.intento(s.usuario.id, intentoId);
  }

  @Put('intentos/:intentoId/respuestas/:preguntaIntentoId')
  @Header(...SIN_CACHE)
  responder(@Req() s: SolicitudAutenticada, @Param('intentoId') intentoId: string, @Param('preguntaIntentoId') preguntaIntentoId: string, @Body() dto: RespuestaDto) {
    const recibidoEn = new Date();
    return this.rendicion.responder(actor(s), intentoId, preguntaIntentoId, dto, recibidoEn);
  }

  @Post('intentos/:intentoId/avanzar')
  @HttpCode(200)
  @Header(...SIN_CACHE)
  avanzar(@Req() s: SolicitudAutenticada, @Param('intentoId') intentoId: string) {
    const recibidoEn = new Date();
    return this.rendicion.avanzar(actor(s), intentoId, recibidoEn);
  }

  @Post('intentos/:intentoId/enviar')
  @HttpCode(200)
  @Header(...SIN_CACHE)
  enviar(@Req() s: SolicitudAutenticada, @Param('intentoId') intentoId: string) {
    const recibidoEn = new Date();
    return this.rendicion.enviar(actor(s), intentoId, recibidoEn);
  }

  @Get(':id')
  @Header(...SIN_CACHE)
  async detalle(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { evaluacion: await this.rendicion.detalle(s.usuario.id, id) };
  }

  /** Inicia el intento o retoma el que está en curso. */
  @Post(':id/intentos')
  @HttpCode(200)
  @Header(...SIN_CACHE)
  iniciar(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    const recibidoEn = new Date();
    return this.rendicion.iniciar(actor(s), id, recibidoEn);
  }
}

/**
 * Consulta de evaluaciones e intentos: administrador (global) y coordinador (sus programas). Ningún verbo de escritura (D-182, D-204).
 */
@Controller()
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador', 'coordinador')
export class GestionEvaluacionesController {
  constructor(
    private readonly evaluaciones: EvaluacionesService,
    private readonly programas: ProgramasService,
    private readonly calificaciones: CalificacionesEvaluacionService,
    private readonly estadisticas: EstadisticasEvaluacionService,
  ) {}

  @Get('evaluaciones/:id/calificaciones')
  @Header(...SIN_CACHE)
  async deEvaluacion(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return this.calificaciones.deEvaluacion({ tipo: 'gestion', programas: await alcance(s, this.programas) }, id);
  }

  @Get('evaluaciones/:id/estudiantes/:matriculaId/calificacion')
  @Header(...SIN_CACHE)
  async calificacion(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Param('matriculaId') matriculaId: string) {
    return { calificacion: await this.calificaciones.detalleDeCalificacion({ tipo: 'gestion', programas: await alcance(s, this.programas) }, id, matriculaId) };
  }

  @Get('intentos-evaluacion/:intentoId/archivos/:archivoId')
  @Header(...NOSNIFF)
  @Header(...SIN_CACHE)
  async descargarAdjunto(@Req() s: SolicitudAutenticada, @Param('intentoId') intentoId: string, @Param('archivoId') archivoId: string) {
    return descarga(await this.calificaciones.adjuntoParaDescargar(s.usuario.id, intentoId, archivoId, { tipo: 'gestion', programas: await alcance(s, this.programas) }));
  }

  @Get('calificaciones-evaluacion/:calificacionId/archivos/:archivoId')
  @Header(...NOSNIFF)
  @Header(...SIN_CACHE)
  async descargarRetroalimentacion(@Req() s: SolicitudAutenticada, @Param('calificacionId') calificacionId: string, @Param('archivoId') archivoId: string) {
    return descarga(await this.calificaciones.archivoDeRetroalimentacion(s.usuario.id, calificacionId, archivoId, { tipo: 'gestion', programas: await alcance(s, this.programas) }));
  }

  @Get('cursos/:cursoId/evaluaciones')
  async deCurso(@Req() s: SolicitudAutenticada, @Param('cursoId') cursoId: string) {
    return this.evaluaciones.deCursoParaGestion(cursoId, await alcance(s, this.programas));
  }

  @Get('evaluaciones/:id')
  @Header(...SIN_CACHE)
  async detalle(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { evaluacion: await this.evaluaciones.detalle({ tipo: 'gestion', programas: await alcance(s, this.programas) }, id) };
  }

  @Get('evaluaciones/:id/intentos')
  @Header(...SIN_CACHE)
  async intentos(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return this.evaluaciones.intentos({ tipo: 'gestion', programas: await alcance(s, this.programas) }, id);
  }

  /** §11.14, D-204: administración y coordinador consultan las estadísticas; no hay verbos de escritura. */
  @Get('evaluaciones/:id/estadisticas')
  @Header(...SIN_CACHE)
  async estadisticasDe(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return this.estadisticas.deEvaluacion({ tipo: 'gestion', programas: await alcance(s, this.programas) }, id);
  }

  @Get('intentos-evaluacion/:intentoId')
  @Header(...SIN_CACHE)
  async intento(@Req() s: SolicitudAutenticada, @Param('intentoId') intentoId: string) {
    return { intento: await this.evaluaciones.detalleDeIntento({ tipo: 'gestion', programas: await alcance(s, this.programas) }, intentoId) };
  }
}

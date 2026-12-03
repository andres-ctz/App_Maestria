import { Body, Controller, Get, Header, HttpCode, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { RequiereRoles, RolesGuard } from '../auth/roles.guard.js';
import { SesionGuard } from '../auth/sesion.guard.js';
import { actor, alcance } from '../cursos/cursos.controller.js';
import { ProgramasService } from '../institucional/programas.service.js';
import { BancoService } from './banco.service.js';
import { CopiarPreguntasDto, EvaluacionDto, MotivoDto, MotivoOpcionalDto, PreguntaDto, PreguntasEvaluacionDto, RespuestaDto, TemaDto } from './dto.js';
import { EvaluacionesService } from './evaluaciones.service.js';
import { RendicionService } from './rendicion.service.js';

const SIN_CACHE = ['Cache-Control', 'private, no-store'] as const;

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
}

/**
 * «Mi curso»: las evaluaciones propias del estudiante. La persona y la matrícula salen de la sesión, nunca del cuerpo. D-192: el instante
 * que cuenta es el de recepción en el servidor, tomado aquí, antes de cualquier trabajo.
 */
@Controller('mi-curso/evaluaciones')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('postulante')
export class MisEvaluacionesController {
  constructor(private readonly rendicion: RendicionService) {}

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
  ) {}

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

  @Get('intentos-evaluacion/:intentoId')
  @Header(...SIN_CACHE)
  async intento(@Req() s: SolicitudAutenticada, @Param('intentoId') intentoId: string) {
    return { intento: await this.evaluaciones.detalleDeIntento({ tipo: 'gestion', programas: await alcance(s, this.programas) }, intentoId) };
  }
}

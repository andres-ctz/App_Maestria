import { Body, Controller, Get, HttpCode, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { RequiereRoles, RolesGuard } from '../auth/roles.guard.js';
import { SesionGuard } from '../auth/sesion.guard.js';
import { actor, alcance } from '../cursos/cursos.controller.js';
import { MotivoObligatorioDto } from '../institucional/dto.js';
import { ProgramasService } from '../institucional/programas.service.js';
import { AbrirInscripcionDto, AsignarIntegranteDto, CrearConjuntoDto, EditarConjuntoDto, EditarGrupoDto, GrupoDto, MoverIntegranteDto } from './dto.js';
import { GruposService } from './grupos.service.js';

/**
 * Grupos de estudiantes que gestiona el tutor (D-103). El alcance sale siempre de la sesión: ningún id del cuerpo o de la ruta
 * da acceso por sí solo, y lo que la sesión no alcanza es un 404. Las escrituras con el curso Suspendido o Finalizado son 409.
 */
@Controller('tutor')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('tutor')
export class TutorGruposController {
  constructor(private readonly grupos: GruposService) {}

  @Get('grupos')
  indice(@Req() s: SolicitudAutenticada) {
    return this.grupos.indiceDeTutor(s.usuario.id);
  }

  @Get('asignaturas/:asignaturaId/conjuntos-grupos')
  deAsignatura(@Req() s: SolicitudAutenticada, @Param('asignaturaId') asignaturaId: string) {
    return this.grupos.deAsignaturaParaTutor(s.usuario.id, asignaturaId);
  }

  @Post('asignaturas/:asignaturaId/conjuntos-grupos')
  crearConjunto(@Req() s: SolicitudAutenticada, @Param('asignaturaId') asignaturaId: string, @Body() dto: CrearConjuntoDto) {
    return this.grupos.crearConjunto(actor(s), asignaturaId, dto);
  }

  @Put('conjuntos-grupos/:id')
  async editarConjunto(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: EditarConjuntoDto) {
    return { conjunto: await this.grupos.editarConjunto(actor(s), id, dto) };
  }

  @Post('conjuntos-grupos/:id/abrir-inscripcion')
  @HttpCode(200)
  async abrirInscripcion(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: AbrirInscripcionDto) {
    return { conjunto: await this.grupos.abrirInscripcion(actor(s), id, dto) };
  }

  @Post('conjuntos-grupos/:id/cerrar-inscripcion')
  @HttpCode(200)
  async cerrarInscripcion(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { conjunto: await this.grupos.cerrarInscripcion(actor(s), id) };
  }

  @Post('conjuntos-grupos/:id/repartir')
  @HttpCode(200)
  repartir(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return this.grupos.repartirFaltantes(actor(s), id);
  }

  @Post('conjuntos-grupos/:id/grupos')
  async agregarGrupo(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: GrupoDto) {
    return { conjunto: await this.grupos.agregarGrupo(actor(s), id, dto) };
  }

  @Post('conjuntos-grupos/:id/archivar')
  @HttpCode(200)
  async archivarConjunto(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { conjunto: await this.grupos.archivarConjunto(actor(s), id) };
  }

  @Post('conjuntos-grupos/:id/restaurar')
  @HttpCode(200)
  async restaurarConjunto(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { conjunto: await this.grupos.restaurarConjunto(actor(s), id) };
  }

  @Post('conjuntos-grupos/:id/borrar')
  @HttpCode(200)
  borrarConjunto(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return this.grupos.borrarConjunto(actor(s), id);
  }

  @Put('grupos/:id')
  async editarGrupo(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: EditarGrupoDto) {
    return { conjunto: await this.grupos.editarGrupo(actor(s), id, dto) };
  }

  @Post('grupos/:id/borrar')
  @HttpCode(200)
  async borrarGrupo(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { conjunto: await this.grupos.borrarGrupo(actor(s), id) };
  }

  @Post('grupos/:id/archivar')
  @HttpCode(200)
  async archivarGrupo(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { conjunto: await this.grupos.archivarGrupo(actor(s), id) };
  }

  @Post('grupos/:id/restaurar')
  @HttpCode(200)
  async restaurarGrupo(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { conjunto: await this.grupos.restaurarGrupo(actor(s), id) };
  }

  @Post('grupos/:id/integrantes')
  async asignar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: AsignarIntegranteDto) {
    return { conjunto: await this.grupos.asignar(actor(s), id, dto) };
  }

  @Post('pertenencias-grupo/:id/mover')
  @HttpCode(200)
  async mover(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: MoverIntegranteDto) {
    return { conjunto: await this.grupos.mover(actor(s), id, dto) };
  }

  @Post('pertenencias-grupo/:id/quitar')
  @HttpCode(200)
  async quitar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: MotivoObligatorioDto) {
    return { conjunto: await this.grupos.quitar(actor(s), id, dto.motivo) };
  }
}

/** «Mi curso»: los grupos propios del estudiante (D-110). La persona y la matrícula salen de la sesión, nunca del cuerpo. */
@Controller('mi-curso/grupos')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('postulante')
export class MisGruposController {
  constructor(private readonly grupos: GruposService) {}

  @Get()
  listar(@Req() s: SolicitudAutenticada) {
    return this.grupos.misGrupos(s.usuario.id);
  }

  @Post(':grupoId/unirse')
  @HttpCode(200)
  unirse(@Req() s: SolicitudAutenticada, @Param('grupoId') grupoId: string) {
    return this.grupos.unirse(actor(s), grupoId);
  }
}

/** Consulta de los grupos de un curso: administrador (global) y coordinador (sus programas). Ningún verbo de escritura (D-103). */
@Controller('cursos')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador', 'coordinador')
export class CursoGruposController {
  constructor(
    private readonly grupos: GruposService,
    private readonly programas: ProgramasService,
  ) {}

  @Get(':id/grupos')
  async listar(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return this.grupos.deCurso(id, await alcance(s, this.programas));
  }
}

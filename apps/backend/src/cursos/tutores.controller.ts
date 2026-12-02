import { Body, Controller, Get, HttpCode, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { RequiereRoles, RolesGuard } from '../auth/roles.guard.js';
import { SesionGuard } from '../auth/sesion.guard.js';
import { MotivoObligatorioDto } from '../institucional/dto.js';
import { ProgramasService } from '../institucional/programas.service.js';
import { actor, alcance } from './cursos.controller.js';
import { AsignarTutorDto, ReasignarTutorDto } from './dto.js';
import { TutoresService } from './tutores.service.js';

/** Tutores de un curso: el administrador (global) y el coordinador (sus programas) consultan; solo el administrador asigna (D-084). */
@Controller('cursos')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador', 'coordinador')
export class CursoTutoresController {
  constructor(
    private readonly tutores: TutoresService,
    private readonly programas: ProgramasService,
  ) {}

  @Get(':id/tutores')
  async listar(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { tutores: await this.tutores.listarDeCurso(id, await alcance(s, this.programas)) };
  }

  @Post(':id/tutores')
  @RequiereRoles('administrador')
  async asignar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: AsignarTutorDto) {
    return this.tutores.asignar(actor(s), id, dto);
  }
}

/** Cambios de una asignación de tutor: solo el administrador (D-084). */
@Controller('asignaciones-tutor')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador')
export class AsignacionesTutorController {
  constructor(private readonly tutores: TutoresService) {}

  @Post(':id/suspender')
  @HttpCode(200)
  async suspender(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: MotivoObligatorioDto) {
    return { tutores: await this.tutores.cambiar(actor(s), id, 'suspender', dto.motivo) };
  }

  @Post(':id/reactivar')
  @HttpCode(200)
  async reactivar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: MotivoObligatorioDto) {
    return { tutores: await this.tutores.cambiar(actor(s), id, 'reactivar', dto.motivo) };
  }

  @Post(':id/finalizar')
  @HttpCode(200)
  async finalizar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: MotivoObligatorioDto) {
    return { tutores: await this.tutores.cambiar(actor(s), id, 'finalizar', dto.motivo) };
  }

  @Post(':id/reasignar')
  @HttpCode(200)
  async reasignar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: ReasignarTutorDto) {
    return this.tutores.reasignar(actor(s), id, dto);
  }
}

/** Cursos del tutor: el alcance sale siempre de la sesión, nunca de un parámetro. */
@Controller('tutor/cursos')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('tutor')
export class TutorCursosController {
  constructor(private readonly tutores: TutoresService) {}

  @Get()
  async listar(@Req() s: SolicitudAutenticada) {
    return { cursos: await this.tutores.misCursosTutor(s.usuario.id) };
  }

  @Get(':id')
  async detalle(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { curso: await this.tutores.cursoDeTutor(s.usuario.id, id) };
  }
}

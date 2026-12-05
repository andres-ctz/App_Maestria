import { Body, Controller, Get, HttpCode, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { RequiereRoles, RolesGuard } from '../auth/roles.guard.js';
import { SesionGuard } from '../auth/sesion.guard.js';
import { CierresCalificacionService } from './cierres.service.js';
import { ReabrirCierreDto } from './dto.js';
import type { Actor } from './plantillas.service.js';

function actor(s: SolicitudAutenticada): Actor {
  return { id: s.usuario.id, direccionIp: s.ip };
}

/** Cierre y reapertura de calificaciones: solo el administrador (§12.5). El coordinador no entra (P4). */
@Controller('admin')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador')
export class AdminCierresCalificacionController {
  constructor(private readonly cierres: CierresCalificacionService) {}

  @Post('asignaturas/:asignaturaId/cierres')
  async cerrar(@Req() s: SolicitudAutenticada, @Param('asignaturaId') asignaturaId: string) {
    return this.cierres.cerrar(actor(s), asignaturaId);
  }

  @Post('cursos/:cursoId/cierres')
  @HttpCode(200)
  async cerrarCurso(@Req() s: SolicitudAutenticada, @Param('cursoId') cursoId: string) {
    return this.cierres.cerrarCurso(actor(s), cursoId);
  }

  @Post('cierres/:id/reabrir')
  @HttpCode(200)
  async reabrir(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: ReabrirCierreDto) {
    return this.cierres.reabrir(actor(s), id, dto.motivo);
  }

  @Get('asignaturas/:asignaturaId/cierres')
  async historial(@Param('asignaturaId') asignaturaId: string) {
    return this.cierres.historial({ tipo: 'admin' }, asignaturaId);
  }
}

/** Historial de cierres de solo lectura para el tutor de la asignatura (§12.7). */
@Controller('tutor/asignaturas')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('tutor')
export class TutorCierresCalificacionController {
  constructor(private readonly cierres: CierresCalificacionService) {}

  @Get(':asignaturaId/cierres')
  async historial(@Req() s: SolicitudAutenticada, @Param('asignaturaId') asignaturaId: string) {
    return this.cierres.historial({ tipo: 'tutor', usuarioId: s.usuario.id }, asignaturaId);
  }
}

import { Body, Controller, Get, Header, HttpCode, Param, Post, Req, StreamableFile, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { RequiereRoles, RolesGuard } from '../auth/roles.guard.js';
import { SesionGuard } from '../auth/sesion.guard.js';
import { ExportacionThrottlerGuard } from '../reportes/reportes.controller.js';
import { CierresCalificacionService } from './cierres.service.js';
import { ReabrirCierreDto } from './dto.js';
import { MisCalificacionesService } from './mis-calificaciones.service.js';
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

  @Post('cierres/:id/publicar')
  @HttpCode(200)
  async publicar(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return this.cierres.publicar(actor(s), id);
  }

  @Post('cursos/:cursoId/publicaciones')
  @HttpCode(200)
  async publicarCurso(@Req() s: SolicitudAutenticada, @Param('cursoId') cursoId: string) {
    return this.cierres.publicarCurso(actor(s), cursoId);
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

/** «Mi curso»: el estudiante ve solo los cierres publicados y solo su propio resultado (§12.6, §12.7, §8.3). La matrícula sale de la sesión. */
@Controller('mi-curso/calificaciones')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('postulante')
export class MisCalificacionesController {
  constructor(private readonly mis: MisCalificacionesService) {}

  @Get()
  async listar(@Req() s: SolicitudAutenticada) {
    return this.mis.listar(s.usuario.id);
  }

  /** Reporte final en PDF (D-388, D-420): generado al momento, sin guardarse; la descarga del dueño no se audita (D-313). */
  @Get(':matriculaId/reporte-final')
  @Header('Cache-Control', 'no-store')
  // Por usuario de sesión y no por IP (varias personas pueden compartir una), como las exportaciones.
  @UseGuards(ExportacionThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async reporteFinal(@Req() s: SolicitudAutenticada, @Param('matriculaId') matriculaId: string) {
    const r = await this.mis.reporteFinal(s.usuario.id, matriculaId);
    return new StreamableFile(r.contenido, { type: 'application/pdf', length: r.contenido.length, disposition: `attachment; filename="${r.nombreArchivo}"` });
  }
}

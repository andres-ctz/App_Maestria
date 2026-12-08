import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { RequiereRoles, RolesGuard } from '../auth/roles.guard.js';
import { SesionGuard } from '../auth/sesion.guard.js';
import { alcance } from '../cursos/cursos.controller.js';
import { ProgramasService } from '../institucional/programas.service.js';
import type { Actor } from '../usuarios/usuarios.service.js';
import { AnularRegistroDto, CambiarEstadoCompromisoDto, CompromisoDto, FiltroSeguimientoGestionDto, FiltroSeguimientoTutorDto, RegistroSeguimientoDto } from './dto.js';
import { SeguimientoService } from './seguimiento.service.js';

function actor(s: SolicitudAutenticada): Actor {
  return { id: s.usuario.id, direccionIp: s.ip };
}

/** Seguimiento del tutor (§13.1): el alcance sale siempre de la sesión; fuera de él, 404. */
@Controller('tutor/seguimiento')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('tutor')
export class TutorSeguimientoController {
  constructor(private readonly seguimiento: SeguimientoService) {}

  @Get('estudiantes')
  listar(@Req() s: SolicitudAutenticada, @Query() filtros: FiltroSeguimientoTutorDto) {
    return this.seguimiento.listarTutor(s.usuario.id, filtros);
  }

  @Get('matriculas/:id')
  detalle(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return this.seguimiento.detalleTutor(s.usuario.id, id);
  }

  @Post('matriculas/:id/registros')
  crearRegistro(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: RegistroSeguimientoDto) {
    return this.seguimiento.crearRegistro(actor(s), id, dto);
  }

  @Post('matriculas/:id/compromisos')
  crearCompromiso(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: CompromisoDto) {
    return this.seguimiento.crearCompromiso(actor(s), id, dto);
  }

  @Post('compromisos/:id/estado')
  @HttpCode(200)
  cambiarEstado(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: CambiarEstadoCompromisoDto) {
    return this.seguimiento.cambiarEstadoCompromiso(actor(s), id, dto);
  }

  @Post('registros/:id/anular')
  @HttpCode(200)
  anular(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: AnularRegistroDto) {
    return this.seguimiento.anularRegistro(actor(s), id, dto);
  }
}

/** Seguimiento en gestión, solo lectura (D-278): el administrador ve todo; el coordinador, sus programas. */
@Controller('gestion/seguimiento')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador', 'coordinador')
export class GestionSeguimientoController {
  constructor(
    private readonly seguimiento: SeguimientoService,
    private readonly programas: ProgramasService,
  ) {}

  @Get('estudiantes')
  async listar(@Req() s: SolicitudAutenticada, @Query() filtros: FiltroSeguimientoGestionDto) {
    return this.seguimiento.listarGestion(filtros, await alcance(s, this.programas));
  }

  @Get('resumen')
  async resumen(@Req() s: SolicitudAutenticada) {
    return this.seguimiento.resumenGestion(await alcance(s, this.programas));
  }

  @Get('matriculas/:id')
  async detalle(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return this.seguimiento.detalleGestion(id, await alcance(s, this.programas));
  }
}

/** El estudiante ve su propio seguimiento (§2.3, D-283); la matrícula sale de la sesión. */
@Controller('mi-seguimiento')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('postulante')
export class MiSeguimientoController {
  constructor(private readonly seguimiento: SeguimientoService) {}

  @Get()
  listar(@Req() s: SolicitudAutenticada) {
    return this.seguimiento.miSeguimiento(s.usuario.id);
  }
}

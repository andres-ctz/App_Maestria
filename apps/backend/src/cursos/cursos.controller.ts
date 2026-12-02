import { Body, Controller, Get, HttpCode, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { RequiereRoles, RolesGuard } from '../auth/roles.guard.js';
import { SesionGuard } from '../auth/sesion.guard.js';
import { ProgramasService } from '../institucional/programas.service.js';
import type { Actor } from '../usuarios/usuarios.service.js';
import { AsignaturaDto, CursoDto, FiltroCursosDto, ModuloDto } from './dto.js';
import { CursosService } from './cursos.service.js';

export function actor(s: SolicitudAutenticada): Actor {
  return { id: s.usuario.id, direccionIp: s.ip };
}

/** Alcance: el administrador ve todo (`undefined`); el coordinador, solo sus programas. */
export async function alcance(s: SolicitudAutenticada, programas: ProgramasService): Promise<string[] | undefined> {
  return s.usuario.roles.includes('administrador') ? undefined : programas.programasDeCoordinador(s.usuario.id);
}

/** Cursos (§9.1) y creación de sus módulos y asignaturas. El administrador (global) y el coordinador (sus programas). */
@Controller('cursos')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador', 'coordinador')
export class CursosController {
  constructor(
    private readonly cursos: CursosService,
    private readonly programas: ProgramasService,
  ) {}

  @Get()
  async listar(@Req() s: SolicitudAutenticada, @Query() filtros: FiltroCursosDto) {
    return { cursos: await this.cursos.listar(filtros, await alcance(s, this.programas)) };
  }

  @Get(':id')
  async detalle(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { curso: await this.cursos.buscar(id, await alcance(s, this.programas)) };
  }

  @Put(':id')
  async editar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: CursoDto) {
    return { curso: await this.cursos.editarCurso(actor(s), id, dto, await alcance(s, this.programas)) };
  }

  @Post(':id/modulos')
  async crearModulo(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: ModuloDto) {
    return this.cursos.crearModulo(actor(s), id, dto, await alcance(s, this.programas));
  }

  @Post(':id/asignaturas')
  async crearAsignatura(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: AsignaturaDto) {
    return this.cursos.crearAsignatura(actor(s), id, dto, await alcance(s, this.programas));
  }
}

/** Módulos por id propio: el servicio resuelve curso → convocatoria → programa para el alcance. */
@Controller('modulos')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador', 'coordinador')
export class ModulosController {
  constructor(
    private readonly cursos: CursosService,
    private readonly programas: ProgramasService,
  ) {}

  @Put(':id')
  async editar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: ModuloDto) {
    return { curso: await this.cursos.editarModulo(actor(s), id, dto, await alcance(s, this.programas)) };
  }

  @Post(':id/quitar')
  @HttpCode(200)
  async quitar(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { curso: await this.cursos.quitarModulo(actor(s), id, await alcance(s, this.programas)) };
  }
}

@Controller('asignaturas')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador', 'coordinador')
export class AsignaturasController {
  constructor(
    private readonly cursos: CursosService,
    private readonly programas: ProgramasService,
  ) {}

  @Put(':id')
  async editar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: AsignaturaDto) {
    return { curso: await this.cursos.editarAsignatura(actor(s), id, dto, await alcance(s, this.programas)) };
  }

  @Post(':id/quitar')
  @HttpCode(200)
  async quitar(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { curso: await this.cursos.quitarAsignatura(actor(s), id, await alcance(s, this.programas)) };
  }
}

/** Cursos propios del estudiante con matrícula vigente (D-082): nunca los de otra persona. */
@Controller('mi-curso')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('postulante')
export class MiCursoController {
  constructor(private readonly cursos: CursosService) {}

  @Get()
  async listar(@Req() s: SolicitudAutenticada) {
    return { cursos: await this.cursos.misCursos(s.usuario.id) };
  }
}

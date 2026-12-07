import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, Req, StreamableFile, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { RequiereRoles, RolesGuard } from '../auth/roles.guard.js';
import { SesionGuard } from '../auth/sesion.guard.js';
import { MotivoObligatorioDto } from '../institucional/dto.js';
import { ProgramasService } from '../institucional/programas.service.js';
import type { Actor } from '../usuarios/usuarios.service.js';
import { FiltroCandidatasDto, FiltroMatriculasDto, RegistrarMatriculaDto } from './dto.js';
import { MatriculasService, type ComprobanteDescarga } from './matriculas.service.js';

function actor(s: SolicitudAutenticada): Actor {
  return { id: s.usuario.id, direccionIp: s.ip };
}

function descarga(a: ComprobanteDescarga): StreamableFile {
  return new StreamableFile(a.contenido, {
    type: a.tipoMime,
    length: a.tamano,
    disposition: `attachment; filename*=UTF-8''${encodeURIComponent(a.nombreOriginal)}`,
  });
}

/** Matrículas (§8): el administrador (global) y el coordinador (sus programas, D-067). */
@Controller('matriculas')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador', 'coordinador')
export class MatriculasController {
  constructor(
    private readonly matriculas: MatriculasService,
    private readonly programas: ProgramasService,
  ) {}

  private async alcance(s: SolicitudAutenticada): Promise<string[] | undefined> {
    return s.usuario.roles.includes('administrador') ? undefined : this.programas.programasDeCoordinador(s.usuario.id);
  }

  @Get('candidatas')
  async candidatas(@Req() s: SolicitudAutenticada, @Query() filtros: FiltroCandidatasDto) {
    return this.matriculas.candidatas(filtros.convocatoriaId, await this.alcance(s));
  }

  @Post()
  async registrar(@Req() s: SolicitudAutenticada, @Body() dto: RegistrarMatriculaDto) {
    return { matricula: await this.matriculas.registrar(actor(s), dto.postulacionId, await this.alcance(s)) };
  }

  @Get()
  async listar(@Req() s: SolicitudAutenticada, @Query() filtros: FiltroMatriculasDto) {
    return { matriculas: await this.matriculas.listar(filtros, await this.alcance(s)) };
  }

  @Get(':id')
  async ver(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { matricula: await this.matriculas.ver(id, await this.alcance(s)) };
  }

  @Post(':id/retirar')
  @HttpCode(200)
  async retirar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: MotivoObligatorioDto) {
    return { matricula: await this.matriculas.retirar(actor(s), id, dto.motivo, await this.alcance(s)) };
  }

  @Get(':id/comprobante')
  @Header('Cache-Control', 'no-store')
  async comprobante(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return descarga(await this.matriculas.comprobante(id, s.usuario.id, await this.alcance(s)));
  }
}

/** Matrículas propias del estudiante: lo ajeno es igual que lo inexistente. */
@Controller('mi-matricula')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('postulante')
export class MiMatriculaController {
  constructor(private readonly matriculas: MatriculasService) {}

  @Get()
  async listar(@Req() s: SolicitudAutenticada) {
    return { matriculas: await this.matriculas.misMatriculas(s.usuario.id) };
  }

  @Get(':id/comprobante')
  @Header('Cache-Control', 'no-store')
  async comprobante(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return descarga(await this.matriculas.miComprobante(s.usuario.id, id));
  }
}

/** Verificación pública del comprobante (D-066, D-074): sin sesión y con límite de solicitudes. */
@Controller('verificacion')
@UseGuards(ThrottlerGuard)
@Throttle({ default: { limit: 20, ttl: 60_000 } })
export class VerificacionController {
  constructor(private readonly matriculas: MatriculasService) {}

  @Get('matriculas/:codigo')
  verificar(@Param('codigo') codigo: string) {
    return this.matriculas.verificar(codigo);
  }
}

import { Controller, Get, Header, Injectable, NotFoundException, Param, Query, Req, StreamableFile, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { RequiereRoles, RolesGuard } from '../auth/roles.guard.js';
import { SesionGuard } from '../auth/sesion.guard.js';
import { alcance } from '../cursos/cursos.controller.js';
import { ProgramasService } from '../institucional/programas.service.js';
import { esTipoReporte, type TipoReporte } from './definiciones.js';
import { ExportarReporteDto, FiltroReporteDto } from './dto.js';
import { ReportesService, type ActorExportacion, type ArchivoReporte } from './reportes.service.js';
import type { Quien } from './tipos.js';

function tipoDe(valor: string): TipoReporte {
  if (!esTipoReporte(valor)) throw new NotFoundException({ error: 'no-encontrado', mensaje: 'El reporte no existe.' });
  return valor;
}

/** Exportar genera archivos y es costoso: 10 por minuto por usuario de sesión (D-352). */
@Injectable()
export class ExportacionThrottlerGuard extends ThrottlerGuard {
  // Las guardas de sesión ya corrieron: se limita por persona y no por IP (varias personas pueden compartir una).
  protected override getTracker(req: Record<string, unknown>): Promise<string> {
    const usuario = (req as Partial<SolicitudAutenticada>).usuario;
    return Promise.resolve(usuario ? `usuario:${usuario.id}` : String(req['ip'] ?? 'sin-ip'));
  }
}

const LIMITE_EXPORTACIONES = { default: { limit: 10, ttl: 60_000 } };

const actorDe = (s: SolicitudAutenticada): ActorExportacion => ({ id: s.usuario.id, nombres: s.usuario.nombres, apellidos: s.usuario.apellidos });

/** Archivo adjunto sin caché ni adivinación de tipo (D-350). */
function archivo(a: ArchivoReporte): StreamableFile {
  return new StreamableFile(a.contenido, {
    type: a.tipoMime,
    length: a.contenido.length,
    disposition: `attachment; filename="${a.nombre}"; filename*=UTF-8''${encodeURIComponent(a.nombre)}`,
  });
}

/** Reportes de gestión (§17.2): la administración ve todo; la coordinación, solo sus programas. */
@Controller('reportes')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador', 'coordinador')
export class ReportesController {
  constructor(
    private readonly reportes: ReportesService,
    private readonly programas: ProgramasService,
  ) {}

  private async quien(s: SolicitudAutenticada): Promise<Quien> {
    const programas = await alcance(s, this.programas);
    return programas === undefined ? { tipo: 'admin' } : { tipo: 'coordinador', programas };
  }

  @Get()
  async catalogo(@Req() s: SolicitudAutenticada) {
    return this.reportes.catalogo(await this.quien(s));
  }

  @Get(':tipo')
  async consultar(@Req() s: SolicitudAutenticada, @Param('tipo') tipo: string, @Query() filtros: FiltroReporteDto) {
    return this.reportes.consultar(tipoDe(tipo), filtros, await this.quien(s));
  }

  /** Exportación a XLSX o PDF con los mismos filtros y alcance que la consulta (D-345, D-348…D-353). */
  @Get(':tipo/exportar')
  @UseGuards(ExportacionThrottlerGuard)
  @Throttle(LIMITE_EXPORTACIONES)
  @Header('Cache-Control', 'no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async exportar(@Req() s: SolicitudAutenticada, @Param('tipo') tipo: string, @Query() { formato, ...filtros }: ExportarReporteDto) {
    return archivo(await this.reportes.exportar(tipoDe(tipo), filtros, formato, await this.quien(s), actorDe(s)));
  }
}

/** Reportes del tutor: solo sus cursos y asignaturas con asignación activa, sin comparaciones con otros (D-356). */
@Controller('tutor/reportes')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('tutor')
export class TutorReportesController {
  constructor(private readonly reportes: ReportesService) {}

  @Get()
  catalogo(@Req() s: SolicitudAutenticada) {
    return this.reportes.catalogo({ tipo: 'tutor', usuarioId: s.usuario.id });
  }

  @Get(':tipo')
  consultar(@Req() s: SolicitudAutenticada, @Param('tipo') tipo: string, @Query() filtros: FiltroReporteDto) {
    return this.reportes.consultar(tipoDe(tipo), filtros, { tipo: 'tutor', usuarioId: s.usuario.id });
  }

  @Get(':tipo/exportar')
  @UseGuards(ExportacionThrottlerGuard)
  @Throttle(LIMITE_EXPORTACIONES)
  @Header('Cache-Control', 'no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async exportar(@Req() s: SolicitudAutenticada, @Param('tipo') tipo: string, @Query() { formato, ...filtros }: ExportarReporteDto) {
    return archivo(await this.reportes.exportar(tipoDe(tipo), filtros, formato, { tipo: 'tutor', usuarioId: s.usuario.id }, actorDe(s)));
  }
}

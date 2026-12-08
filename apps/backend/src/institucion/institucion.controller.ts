import {
  Body,
  Controller,
  Delete,
  Get,
  Injectable,
  PayloadTooLargeException,
  Post,
  Put,
  Query,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { SkipThrottle, Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { catchError, throwError, type Observable } from 'rxjs';
import type { ArchivoRecibido } from '../archivos/archivos.service.js';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { RequiereRoles, RolesGuard } from '../auth/roles.guard.js';
import { SesionGuard } from '../auth/sesion.guard.js';
import { ActualizarColoresDto, ActualizarDatosDto, ConsultaLogotipoDto, VersionDto } from './dto.js';
import { InstitucionService } from './institucion.service.js';
import { LOGOTIPO_TAMANO_MAXIMO } from './logotipo.js';

const actor = (s: SolicitudAutenticada) => ({ id: s.usuario.id, direccionIp: s.ip });
const ESCRITURA = { default: { limit: 20, ttl: 60_000 } };

/** Traduce el rechazo de multer por tamaño al mensaje del logotipo (D-364). */
@Injectable()
export class MensajeTamanoLogotipo implements NestInterceptor {
  intercept(_ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      catchError((e: unknown) =>
        throwError(() => (e instanceof PayloadTooLargeException ? new PayloadTooLargeException({ error: 'archivo-grande', mensaje: 'El logotipo supera el tamaño máximo de 2 MB.' }) : e)),
      ),
    );
  }
}

/** Lectura pública (D-363, D-376): sin sesión y con límite de solicitudes por IP. */
@Controller('institucion')
@UseGuards(ThrottlerGuard)
@Throttle({ default: { limit: 120, ttl: 60_000 } })
export class InstitucionPublicaController {
  constructor(private readonly institucion: InstitucionService) {}

  @Get()
  ver() {
    return this.institucion.publica();
  }

  /** Para el aviso de §18 (D-374): cualquier persona con sesión. Va antes de `logotipo` solo por orden de lectura. */
  @Get('estado')
  @UseGuards(SesionGuard)
  estado() {
    return this.institucion.estado();
  }

  /** PNG derivado vigente; la `v` cambia con cada logotipo, así que cada URL es inmutable. Una `v` vieja es 404. */
  @Get('logotipo')
  @SkipThrottle()
  async logotipo(@Query() q: ConsultaLogotipoDto, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    const { contenido, tamano } = await this.institucion.abrirLogotipo(q.v);
    // Las cabeceras se fijan solo si hay logotipo: un 404 (versión vieja) no debe quedar en caché como inmutable.
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'public, max-age=31536000, immutable', 'Content-Disposition': 'inline; filename="logotipo.png"' });
    return new StreamableFile(contenido, { type: 'image/png', length: tamano });
  }
}

/** Administración (§3): solo el rol administrador. Toda escritura exige la versión leída (D-375). */
@Controller('administracion/institucion')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador')
export class InstitucionAdministracionController {
  constructor(private readonly institucion: InstitucionService) {}

  @Get()
  ver() {
    return this.institucion.administracion();
  }

  @Put('datos')
  @UseGuards(ThrottlerGuard)
  @Throttle(ESCRITURA)
  actualizarDatos(@Req() s: SolicitudAutenticada, @Body() dto: ActualizarDatosDto) {
    return this.institucion.actualizarDatos(actor(s), dto);
  }

  @Put('colores')
  @UseGuards(ThrottlerGuard)
  @Throttle(ESCRITURA)
  actualizarColores(@Req() s: SolicitudAutenticada, @Body() dto: ActualizarColoresDto) {
    return this.institucion.actualizarColores(actor(s), dto);
  }

  @Post('logotipo')
  @UseGuards(ThrottlerGuard)
  @Throttle(ESCRITURA)
  // MensajeTamanoLogotipo va primero: el rechazo de multer ocurre dentro de FileInterceptor y solo un interceptor exterior lo ve.
  @UseInterceptors(MensajeTamanoLogotipo, FileInterceptor('archivo', { limits: { fileSize: LOGOTIPO_TAMANO_MAXIMO, files: 1, fields: 2 } }))
  subirLogotipo(@Req() s: SolicitudAutenticada, @UploadedFile() archivo: ArchivoRecibido | undefined, @Body() dto: VersionDto) {
    return this.institucion.subirLogotipo(actor(s), dto.version, archivo);
  }

  @Delete('logotipo')
  @UseGuards(ThrottlerGuard)
  @Throttle(ESCRITURA)
  retirarLogotipo(@Req() s: SolicitudAutenticada, @Query() q: VersionDto) {
    return this.institucion.retirarLogotipo(actor(s), q.version);
  }
}

/** Lista de comprobación de §18 (D-373): informa, no bloquea (D-374). */
@Controller('administracion/configuracion-inicial')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador')
export class ConfiguracionInicialController {
  constructor(private readonly institucion: InstitucionService) {}

  @Get()
  ver() {
    return this.institucion.configuracionInicial();
  }
}

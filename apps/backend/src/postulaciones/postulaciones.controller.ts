import {
  Body,
  Controller,
  Get,
  HttpCode,
  Injectable,
  Param,
  PayloadTooLargeException,
  Post,
  Query,
  Req,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { catchError, throwError, type Observable } from 'rxjs';
import { FileInterceptor } from '@nestjs/platform-express';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsBoolean, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import type { Readable } from 'node:stream';
import type { ArchivoRecibido } from '../archivos/archivos.service.js';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { RequiereRoles, RolesGuard } from '../auth/roles.guard.js';
import { SesionGuard } from '../auth/sesion.guard.js';
import { EstadoPostulacion } from '../generated/prisma/enums.js';
import { MotivoObligatorioDto } from '../institucional/dto.js';
import { ProgramasService } from '../institucional/programas.service.js';
import type { Actor } from '../usuarios/usuarios.service.js';
import { PostulacionesService } from './postulaciones.service.js';

/**
 * Límite duro de multer (D-049). El servicio vuelve a comprobar el tamaño con la configuración y
 * devuelve un mensaje claro; este límite solo evita cargar en memoria archivos mucho mayores.
 */
const LIMITE_MULTER = (Number(process.env.ARCHIVO_TAMANO_MAXIMO_MB) || 20) * 1024 * 1024 + 1;
const subida = FileInterceptor('archivo', { limits: { fileSize: LIMITE_MULTER, files: 1, fields: 5 } });

/** Traduce el rechazo de multer por tamaño al mismo mensaje que da el servicio. */
@Injectable()
class MensajeTamano implements NestInterceptor {
  intercept(_ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      catchError((e: unknown) =>
        throwError(() =>
          e instanceof PayloadTooLargeException && typeof e.getResponse() === 'object' && !('mensaje' in (e.getResponse() as object))
            ? new PayloadTooLargeException({
                error: 'archivo-grande',
                mensaje: `El archivo supera el tamaño máximo de ${Math.floor(LIMITE_MULTER / 1024 / 1024)} MB.`,
              })
            : e,
        ),
      ),
    );
  }
}

function actor(s: SolicitudAutenticada): Actor {
  return { id: s.usuario.id, direccionIp: s.ip };
}

function descarga(a: { contenido: Readable; nombreOriginal: string; tipoMime: string; tamano: number }): StreamableFile {
  return new StreamableFile(a.contenido, {
    type: a.tipoMime,
    length: a.tamano,
    disposition: `attachment; filename*=UTF-8''${encodeURIComponent(a.nombreOriginal)}`,
  });
}

class CrearPostulacionDto {
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  convocatoriaId!: string;
}

class FiltroMisPostulacionesDto {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => value === 'true' || value === true)
  @IsBoolean()
  historicas?: boolean;
}

class FiltroPostulacionesDto {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  convocatoriaId?: string;

  @IsOptional()
  @IsIn(Object.values(EstadoPostulacion))
  estado?: EstadoPostulacion;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  busqueda?: string;
}

class RevisarDocumentoDto {
  @IsIn(['aprobado', 'rechazado'])
  resultado!: 'aprobado' | 'rechazado';

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  observacion?: string;
}

class SolicitarCorreccionDto {
  @IsString({ each: true })
  @ArrayMinSize(1, { message: 'Elige al menos un documento para corregir.' })
  @ArrayMaxSize(50)
  documentoIds!: string[];

  @IsString()
  @MinLength(3, { message: 'Escribe qué debe corregir.' })
  @MaxLength(1000)
  motivo!: string;
}

/** Postulaciones del propio postulante (§6.1, §6.4). */
@Controller('mis-postulaciones')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('postulante')
export class MisPostulacionesController {
  constructor(private readonly postulaciones: PostulacionesService) {}

  @Get()
  listar(@Req() s: SolicitudAutenticada, @Query() f: FiltroMisPostulacionesDto) {
    return this.postulaciones.misPostulaciones(s.usuario.id, f.historicas ?? false);
  }

  @Get(':id')
  async detalle(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { postulacion: await this.postulaciones.miPostulacion(s.usuario.id, id) };
  }

  @Post()
  async crear(@Req() s: SolicitudAutenticada, @Body() dto: CrearPostulacionDto) {
    return { postulacion: await this.postulaciones.crear(actor(s), dto.convocatoriaId) };
  }

  @Post(':id/documentos/:requisitoId/archivos')
  @UseInterceptors(MensajeTamano, subida)
  async subir(
    @Req() s: SolicitudAutenticada,
    @Param('id') id: string,
    @Param('requisitoId') requisitoId: string,
    @UploadedFile() archivo: ArchivoRecibido | undefined,
  ) {
    return { postulacion: await this.postulaciones.subirArchivo(actor(s), id, requisitoId, archivo) };
  }

  @Post(':id/archivos/:archivoId/quitar')
  @HttpCode(200)
  async quitar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Param('archivoId') archivoId: string) {
    return { postulacion: await this.postulaciones.quitarArchivo(actor(s), id, archivoId) };
  }

  @Post(':id/enviar')
  @HttpCode(200)
  async enviar(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { postulacion: await this.postulaciones.enviar(actor(s), id) };
  }

  @Post(':id/reenviar')
  @HttpCode(200)
  async reenviar(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { postulacion: await this.postulaciones.reenviarCorreccion(actor(s), id) };
  }

  @Post(':id/descartar')
  @HttpCode(200)
  async descartar(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    await this.postulaciones.descartar(actor(s), id);
    return { mensaje: 'Borrador descartado.' };
  }

  @Get(':id/archivos/:archivoId')
  async descargar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Param('archivoId') archivoId: string) {
    return descarga(await this.postulaciones.archivoParaDescargar(s.usuario.id, id, archivoId, { postulante: true }));
  }
}

/** Revisión de postulaciones (§6.5): el administrador (todas) y el coordinador (sus programas). */
@Controller('postulaciones')
@UseGuards(SesionGuard, RolesGuard)
@RequiereRoles('administrador', 'coordinador')
export class PostulacionesController {
  constructor(
    private readonly postulaciones: PostulacionesService,
    private readonly programas: ProgramasService,
  ) {}

  private async alcance(s: SolicitudAutenticada): Promise<string[] | undefined> {
    return s.usuario.roles.includes('administrador') ? undefined : this.programas.programasDeCoordinador(s.usuario.id);
  }

  @Get()
  async listar(@Req() s: SolicitudAutenticada, @Query() f: FiltroPostulacionesDto) {
    return this.postulaciones.listar(f, await this.alcance(s));
  }

  @Get(':id')
  async detalle(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { postulacion: await this.postulaciones.buscar(id, await this.alcance(s)) };
  }

  @Post(':id/documentos/:documentoId/revisar')
  @HttpCode(200)
  async revisar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Param('documentoId') documentoId: string, @Body() dto: RevisarDocumentoDto) {
    return {
      postulacion: await this.postulaciones.revisarDocumento(actor(s), id, documentoId, dto.resultado, dto.observacion, await this.alcance(s)),
    };
  }

  @Post(':id/solicitar-correccion')
  @HttpCode(200)
  async solicitarCorreccion(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: SolicitarCorreccionDto) {
    return { postulacion: await this.postulaciones.solicitarCorreccion(actor(s), id, dto.documentoIds, dto.motivo, await this.alcance(s)) };
  }

  @Post(':id/validar')
  @HttpCode(200)
  async validar(@Req() s: SolicitudAutenticada, @Param('id') id: string) {
    return { postulacion: await this.postulaciones.validar(actor(s), id, await this.alcance(s)) };
  }

  @Post(':id/no-admitir')
  @HttpCode(200)
  async noAdmitir(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Body() dto: MotivoObligatorioDto) {
    return { postulacion: await this.postulaciones.noAdmitir(actor(s), id, dto.motivo, await this.alcance(s)) };
  }

  @Get(':id/archivos/:archivoId')
  async descargar(@Req() s: SolicitudAutenticada, @Param('id') id: string, @Param('archivoId') archivoId: string) {
    const programas = await this.alcance(s);
    return descarga(await this.postulaciones.archivoParaDescargar(s.usuario.id, id, archivoId, { postulante: false, programas }));
  }
}

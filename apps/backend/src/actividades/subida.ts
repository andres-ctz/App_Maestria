import { mkdirSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import {
  Injectable,
  PayloadTooLargeException,
  StreamableFile,
  type CallHandler,
  type CanActivate,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { MulterOptions } from '@nestjs/platform-express/multer/interfaces/multer-options.interface.js';
import { catchError, finalize, throwError, type Observable } from 'rxjs';
import type { SolicitudAutenticada } from '../auth/auth.types.js';
import { MAX_ARCHIVOS_INTENTO } from './dto.js';
import { ActividadesService } from './actividades.service.js';
import { CalificacionesService } from './calificaciones.service.js';
import { EntregasService } from './entregas.service.js';

/**
 * Subidas de actividades y entregas (D-137, D-150).
 *
 * - Multer guarda en un directorio TEMPORAL del sistema (no en memoria): hasta 5 archivos de 20 MB no ocupan RAM durante la
 *   recepción. Los temporales se borran SIEMPRE al terminar la petición, también si falla (`LimpiarTemporales`); multer ya borra
 *   los suyos si él mismo rechaza la petición. `ArchivosService.preparar` lee el contenido de uno en uno.
 * - Antes de multer se comprueba quién puede subir (guardias de abajo): una petición que se va a rechazar no se recibe.
 * - El límite de tamaño sale de la configuración (`ARCHIVO_TAMANO_MAXIMO_MB`), no de `process.env` al importar el módulo.
 * - El límite del CUERPO TOTAL de la petición lo debe poner el proxy inverso (p. ej. `client_max_body_size` de nginx a unos
 *   5 × tamaño máximo + 1 MB): multer limita por archivo, no el flujo completo que llega antes de rechazar.
 * - D-149: el instante de recepción se toma en el controlador, cuando multer terminó de recibir.
 */
export function limiteDeArchivo(config: Pick<ConfigService, 'get'>): number {
  return (Number(config.get('ARCHIVO_TAMANO_MAXIMO_MB')) || 20) * 1024 * 1024 + 1;
}

export function opcionesMulter(config: Pick<ConfigService, 'get'>): MulterOptions {
  const destino = join(tmpdir(), 'app-maestria-subidas');
  mkdirSync(destino, { recursive: true, mode: 0o700 });
  return {
    // `dest` hace que multer guarde en disco (nombres aleatorios) en lugar de en memoria.
    dest: destino,
    limits: { fileSize: limiteDeArchivo(config), files: MAX_ARCHIVOS_INTENTO, fields: 4 },
  };
}

/** Borra los archivos temporales de la petición al terminar, con éxito o con error. */
@Injectable()
export class LimpiarTemporales implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = ctx.switchToHttp().getRequest<{ file?: { path?: string }; files?: { path?: string }[] | Record<string, { path?: string }[]> }>();
    return next.handle().pipe(
      finalize(() => {
        const todos = [req.file, ...(Array.isArray(req.files) ? req.files : req.files ? Object.values(req.files).flat() : [])];
        for (const f of todos) if (f?.path) void rm(f.path, { force: true }).catch(() => undefined);
      }),
    );
  }
}

/** Traduce el rechazo de multer por tamaño al mismo mensaje que da el servicio. */
@Injectable()
export class MensajeTamano implements NestInterceptor {
  constructor(private readonly config: ConfigService) {}

  intercept(_ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const megas = Math.floor(limiteDeArchivo(this.config) / 1024 / 1024);
    return next.handle().pipe(
      catchError((e: unknown) =>
        throwError(() =>
          e instanceof PayloadTooLargeException && typeof e.getResponse() === 'object' && !('mensaje' in (e.getResponse() as object))
            ? new PayloadTooLargeException({ error: 'archivo-grande', mensaje: `El archivo supera el tamaño máximo de ${megas} MB.` })
            : e,
        ),
      ),
    );
  }
}

/** Guardia ANTES de multer: matrícula vigente, actividad visible y abierta y estado del curso. Sin ella no se recibe el envío. */
@Injectable()
export class GuardiaEnvioIntento implements CanActivate {
  constructor(private readonly entregas: EntregasService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<SolicitudAutenticada>();
    await this.entregas.comprobarEnvioPrevio(req.usuario.id, String(req.params.id), new Date());
    return true;
  }
}

/** Guardia ANTES de multer: alcance del tutor y estado de gestión del curso. */
@Injectable()
export class GuardiaSubidaAdjunto implements CanActivate {
  constructor(private readonly actividades: ActividadesService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<SolicitudAutenticada>();
    await this.actividades.comprobarGestionPrevia(req.usuario.id, String(req.params.id));
    return true;
  }
}

/** Guardia ANTES de multer: alcance del tutor sobre la entrega y estado del curso que admite calificar (D-166). */
@Injectable()
export class GuardiaSubidaRetroalimentacion implements CanActivate {
  constructor(private readonly calificaciones: CalificacionesService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<SolicitudAutenticada>();
    await this.calificaciones.comprobarCalificacionPrevia(req.usuario.id, String(req.params.entregaId));
    return true;
  }
}

/** Descarga como adjunto: nunca se muestra en línea. */
export function descarga(a: { contenido: Readable; nombreOriginal: string; tipoMime: string; tamano: number }): StreamableFile {
  return new StreamableFile(a.contenido, {
    type: a.tipoMime,
    length: a.tamano,
    disposition: `attachment; filename*=UTF-8''${encodeURIComponent(a.nombreOriginal)}`,
  });
}

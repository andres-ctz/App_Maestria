import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { connect } from 'node:net';
import { dirname, isAbsolute, resolve } from 'node:path';
import type { Readable } from 'node:stream';
import { BadRequestException, Injectable, Logger, PayloadTooLargeException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { FORMATOS_POSTULACION, nombreSeguro, validarContenido, type Formato } from './validacion.js';

/** Archivo recibido por multer: en memoria (`buffer`) o en un archivo temporal (`path`, con `diskStorage`). */
export interface ArchivoRecibido {
  originalname: string;
  mimetype: string;
  size: number;
  buffer?: Buffer;
  path?: string;
}

/** Datos listos para crear la fila de `archivos` dentro de la transacción del módulo que lo usa. */
export interface ArchivoPreparado {
  claveAlmacenamiento: string;
  nombreOriginal: string;
  tamano: number;
  formato: string;
  tipoMime: string;
  checksum: string;
}

export type ResultadoAnalisis = { limpio: true } | { limpio: false; amenaza: string };

/**
 * Entidad central de archivos (§15, D-007). El contenido se guarda fuera de PostgreSQL, en una
 * carpeta local que más adelante puede cambiar por un servicio de objetos (§15.7). Nunca se
 * sobrescribe ni se elimina un archivo ya registrado (§15.5, §15.6).
 */
@Injectable()
export class ArchivosService {
  private readonly logger = new Logger(ArchivosService.name);
  private readonly raiz: string;
  readonly tamanoMaximo: number;
  private readonly clamav: { host: string; port: number };

  constructor(
    config: ConfigService,
    private readonly auditoria: AuditoriaService,
  ) {
    const dir = config.get<string>('ALMACENAMIENTO_DIR') ?? 'storage';
    this.raiz = isAbsolute(dir) ? dir : resolve(process.cwd(), dir);
    this.tamanoMaximo = Number(config.get('ARCHIVO_TAMANO_MAXIMO_MB') ?? 20) * 1024 * 1024;
    this.clamav = { host: config.get<string>('CLAMAV_HOST') ?? '127.0.0.1', port: Number(config.get('CLAMAV_PORT') ?? 3310) };
  }

  /**
   * Valida (formato, MIME, firma, tamaño y antivirus) y guarda el contenido. Devuelve los metadatos;
   * el llamador crea la fila en su transacción y, si esta falla, llama a `descartar`.
   */
  async preparar(
    archivo: ArchivoRecibido | undefined,
    usuarioId: string,
    direccionIp?: string | null,
    formatos: readonly Formato[] = FORMATOS_POSTULACION,
  ): Promise<ArchivoPreparado> {
    // Con almacenamiento en disco el contenido se lee aquí, de uno en uno, y no durante la recepción de la petición.
    const contenido = archivo ? (archivo.buffer ?? (archivo.path ? await readFile(archivo.path) : undefined)) : undefined;
    if (!archivo || !contenido?.length) throw new BadRequestException({ error: 'archivo-vacio', mensaje: 'Elige un archivo para subir.' });
    if (archivo.size > this.tamanoMaximo) {
      throw new PayloadTooLargeException({
        error: 'archivo-grande',
        mensaje: `El archivo supera el tamaño máximo de ${this.tamanoMaximo / 1024 / 1024} MB.`,
      });
    }
    // Multer entrega el nombre en latin1; se recupera el UTF-8 original (tildes y eñes).
    const nombre = nombreSeguro(Buffer.from(archivo.originalname, 'latin1').toString('utf8'));
    const validacion = validarContenido(nombre, archivo.mimetype, contenido, formatos);
    if (!validacion.ok) throw new BadRequestException({ error: validacion.error, mensaje: validacion.mensaje });

    const analisis = await this.analizar(contenido);
    if (!analisis.limpio) {
      await this.auditoria.registrar({
        actorId: usuarioId,
        accion: 'archivo.amenaza_detectada',
        recurso: 'archivo',
        valorNuevo: { nombre, tamano: archivo.size, amenaza: analisis.amenaza },
        direccionIp,
      });
      throw new BadRequestException({ error: 'archivo-malicioso', mensaje: 'El archivo no superó el análisis de seguridad y no se guardó.' });
    }

    const ahora = new Date();
    const clave = `${ahora.getUTCFullYear()}/${String(ahora.getUTCMonth() + 1).padStart(2, '0')}/${randomUUID()}`;
    const ruta = this.ruta(clave);
    await mkdir(dirname(ruta), { recursive: true });
    // flag 'wx': nunca sobrescribe un archivo existente.
    await writeFile(ruta, contenido, { flag: 'wx', mode: 0o640 });
    return {
      claveAlmacenamiento: clave,
      nombreOriginal: nombre,
      tamano: archivo.size,
      formato: validacion.formato,
      tipoMime: validacion.tipoMime,
      checksum: createHash('sha256').update(contenido).digest('hex'),
    };
  }

  /**
   * Guarda un archivo que genera el propio sistema (p. ej. el comprobante de matrícula en PDF): no
   * pasa por el antivirus porque no viene de fuera. Mismo contrato que `preparar`: el llamador crea la
   * fila en su transacción y, si esta falla, llama a `descartar`.
   */
  async guardarGenerado(contenido: Buffer, nombre: string, tipoMime: string): Promise<ArchivoPreparado> {
    const ahora = new Date();
    const clave = `${ahora.getUTCFullYear()}/${String(ahora.getUTCMonth() + 1).padStart(2, '0')}/${randomUUID()}`;
    const ruta = this.ruta(clave);
    await mkdir(dirname(ruta), { recursive: true });
    await writeFile(ruta, contenido, { flag: 'wx', mode: 0o640 });
    return {
      claveAlmacenamiento: clave,
      nombreOriginal: nombreSeguro(nombre),
      tamano: contenido.length,
      formato: nombre.split('.').pop()!.toLowerCase(),
      tipoMime,
      checksum: createHash('sha256').update(contenido).digest('hex'),
    };
  }

  /** Solo para deshacer un archivo recién preparado cuya fila no llegó a crearse. */
  async descartar(clave: string): Promise<void> {
    await rm(this.ruta(clave), { force: true }).catch((e: unknown) => this.logger.warn(`No se pudo descartar ${clave}: ${String(e)}`));
  }

  leer(clave: string): Readable {
    return createReadStream(this.ruta(clave));
  }

  private ruta(clave: string): string {
    const ruta = resolve(this.raiz, clave);
    if (!ruta.startsWith(this.raiz + '/')) throw new Error('Clave de almacenamiento no válida');
    return ruta;
  }

  /** Análisis con clamd por TCP (comando INSTREAM). Si no responde, la carga se rechaza (D-050). */
  analizar(contenido: Buffer): Promise<ResultadoAnalisis> {
    return new Promise((resolver, rechazar) => {
      const noDisponible = () =>
        new ServiceUnavailableException({
          error: 'analisis-no-disponible',
          mensaje: 'El análisis de seguridad de archivos no está disponible. Inténtalo más tarde.',
        });
      const socket = connect(this.clamav);
      let respuesta = '';
      socket.setTimeout(30_000, () => {
        socket.destroy();
        rechazar(noDisponible());
      });
      socket.on('error', (e) => {
        this.logger.error(`ClamAV no responde: ${e.message}`);
        rechazar(noDisponible());
      });
      socket.on('data', (d) => (respuesta += d.toString('utf8')));
      socket.on('end', () => {
        const texto = respuesta.replace(/\0/g, '').trim();
        if (/: OK$/.test(texto)) return resolver({ limpio: true });
        const amenaza = /: (.+) FOUND$/.exec(texto)?.[1];
        if (amenaza) return resolver({ limpio: false, amenaza });
        this.logger.error(`Respuesta inesperada de ClamAV: ${texto}`);
        rechazar(noDisponible());
      });
      socket.on('connect', () => {
        socket.write('zINSTREAM\0');
        const BLOQUE = 64 * 1024;
        for (let i = 0; i < contenido.length; i += BLOQUE) {
          const parte = contenido.subarray(i, i + BLOQUE);
          const largo = Buffer.alloc(4);
          largo.writeUInt32BE(parte.length);
          socket.write(largo);
          socket.write(parte);
        }
        socket.end(Buffer.alloc(4));
      });
    });
  }
}

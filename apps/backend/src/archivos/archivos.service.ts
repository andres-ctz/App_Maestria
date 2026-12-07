import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { connect } from 'node:net';
import type { Readable } from 'node:stream';
import { BadRequestException, Inject, Injectable, Logger, NotFoundException, PayloadTooLargeException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { ALMACENAMIENTO, crearAlmacenamiento, type Almacenamiento } from './almacenamiento.js';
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
 * sobrescribe ni se elimina un archivo ya registrado, salvo por la política de retención (§15.5, §15.6, D-404).
 */
@Injectable()
export class ArchivosService {
  private readonly logger = new Logger(ArchivosService.name);
  readonly tamanoMaximo: number;
  private readonly clamav: { host: string; port: number };

  constructor(
    config: ConfigService,
    private readonly auditoria: AuditoriaService,
    @Inject(ALMACENAMIENTO) private readonly almacenamiento: Almacenamiento = crearAlmacenamiento(config),
  ) {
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
    await this.almacenamiento.guardar(clave, contenido);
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
    await this.almacenamiento.guardar(clave, contenido);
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
    await this.almacenamiento.descartar(clave).catch((e: unknown) => this.logger.warn(`No se pudo descartar ${clave}: ${String(e)}`));
  }

  /** Borra el contenido de un archivo por la política de retención (D-404). La fila y su estado los cambia el módulo de retención. */
  async eliminarContenido(clave: string): Promise<void> {
    await this.almacenamiento.eliminar(clave);
  }

  /** Indica si el contenido sigue en el almacenamiento (los reintentos de retención). */
  existeContenido(clave: string): Promise<boolean> {
    return this.almacenamiento.existe(clave);
  }

  /**
   * Abre el contenido para descargarlo (§15.6). Un archivo en cuarentena o eliminado por retención no se sirve nunca (404). Si `auditar`,
   * registra `archivo.descargado` con el `contexto`. Los permisos los comprueba antes el módulo que llama.
   */
  async abrir(
    archivo: { id: string; claveAlmacenamiento: string; estado: string },
    opciones: { actorId: string; auditar: boolean; contexto: Record<string, string>; direccionIp?: string | null; programaId?: string | null },
  ): Promise<Readable> {
    if (archivo.estado === 'en_cuarentena' || archivo.estado === 'eliminado') throw new NotFoundException({ error: 'no-encontrado', mensaje: 'El archivo no existe.' });
    // Primero se comprueba que el contenido existe: sin él es un 404 y no se audita una descarga que no ocurre.
    if (!(await this.almacenamiento.existe(archivo.claveAlmacenamiento))) {
      throw new NotFoundException({ error: 'no-encontrado', mensaje: 'El archivo no existe.' });
    }
    const flujo = this.almacenamiento.leer(archivo.claveAlmacenamiento);
    if (opciones.auditar) {
      try {
        await this.auditoria.registrar({
          actorId: opciones.actorId,
          accion: 'archivo.descargado',
          recurso: 'archivo',
          recursoId: archivo.id,
          valorNuevo: opciones.contexto,
          direccionIp: opciones.direccionIp,
          programaId: opciones.programaId,
        });
      } catch (e) {
        flujo.destroy();
        throw e;
      }
    }
    return flujo;
  }

  /** Regla única de auditoría de descargas (D-313): se audita a quien no subió el archivo, salvo a la persona dueña del recurso. */
  static auditarDescarga(subidoPorId: string, actorId: string, esDueno: boolean): boolean {
    return !esDueno && subidoPorId !== actorId;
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

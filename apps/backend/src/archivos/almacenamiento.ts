import { createReadStream } from 'node:fs';
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { Readable } from 'node:stream';
import type { ConfigService } from '@nestjs/config';

/** Token de inyección de la capa de almacenamiento (§15.7). */
export const ALMACENAMIENTO = Symbol('ALMACENAMIENTO');

/** Tipos de almacenamiento admitidos. Hoy solo `local`; otro valor impide arrancar (despliegue pendiente). */
export const TIPOS_ALMACENAMIENTO = ['local'] as const;

/** Capa sustituible de almacenamiento (§15.7). Nunca sobrescribe; el contenido solo se borra por la política de retención (D-404). */
export interface Almacenamiento {
  /** Guarda el contenido en la clave; falla si ya existe. */
  guardar(clave: string, contenido: Buffer): Promise<void>;
  leer(clave: string): Readable;
  /** Indica si el contenido existe; una clave no válida cuenta como inexistente. */
  existe(clave: string): Promise<boolean>;
  /** Solo para deshacer un guardado cuya fila no llegó a crearse. */
  descartar(clave: string): Promise<void>;
  /** Borra el contenido por la política de retención (D-404). Idempotente: si ya no existe no falla. */
  eliminar(clave: string): Promise<void>;
}

/** Disco local: carpeta raíz, sin sobrescribir (flag 'wx') y con la ruta protegida contra salidas de la raíz. */
export class AlmacenamientoLocal implements Almacenamiento {
  constructor(private readonly raiz: string) {}

  async guardar(clave: string, contenido: Buffer): Promise<void> {
    const ruta = this.ruta(clave);
    await mkdir(dirname(ruta), { recursive: true });
    // flag 'wx': nunca sobrescribe un archivo existente.
    await writeFile(ruta, contenido, { flag: 'wx', mode: 0o640 });
  }

  leer(clave: string): Readable {
    return createReadStream(this.ruta(clave));
  }

  async existe(clave: string): Promise<boolean> {
    try {
      return (await stat(this.ruta(clave))).isFile();
    } catch {
      return false;
    }
  }

  async descartar(clave: string): Promise<void> {
    await rm(this.ruta(clave), { force: true });
  }

  async eliminar(clave: string): Promise<void> {
    await rm(this.ruta(clave), { force: true });
  }

  private ruta(clave: string): string {
    const ruta = resolve(this.raiz, clave);
    if (!ruta.startsWith(this.raiz + '/')) throw new Error('Clave de almacenamiento no válida');
    return ruta;
  }
}

/** Implementación en memoria, para pruebas. */
export class AlmacenamientoMemoria implements Almacenamiento {
  readonly contenidos = new Map<string, Buffer>();

  async guardar(clave: string, contenido: Buffer): Promise<void> {
    if (this.contenidos.has(clave)) throw new Error('La clave ya existe');
    this.contenidos.set(clave, contenido);
  }

  leer(clave: string): Readable {
    const c = this.contenidos.get(clave);
    if (!c) {
      return new Readable({
        read() {
          this.destroy(Object.assign(new Error('No existe'), { code: 'ENOENT' }));
        },
      });
    }
    return Readable.from([c]);
  }

  async existe(clave: string): Promise<boolean> {
    return this.contenidos.has(clave);
  }

  async descartar(clave: string): Promise<void> {
    this.contenidos.delete(clave);
  }

  async eliminar(clave: string): Promise<void> {
    this.contenidos.delete(clave);
  }
}

/** Elige el almacenamiento según `ALMACENAMIENTO_TIPO` (por defecto `local`). Un valor desconocido impide arrancar. */
export function crearAlmacenamiento(config: Pick<ConfigService, 'get'>): Almacenamiento {
  const tipo = config.get<string>('ALMACENAMIENTO_TIPO') ?? 'local';
  if (!(TIPOS_ALMACENAMIENTO as readonly string[]).includes(tipo)) {
    throw new Error(`ALMACENAMIENTO_TIPO «${tipo}» no es válido. Valores admitidos: ${TIPOS_ALMACENAMIENTO.join(', ')}.`);
  }
  const dir = config.get<string>('ALMACENAMIENTO_DIR') ?? 'storage';
  return new AlmacenamientoLocal(resolve(process.cwd(), dir));
}

import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AlmacenamientoLocal, AlmacenamientoMemoria, crearAlmacenamiento } from './almacenamiento.js';

async function texto(flujo: NodeJS.ReadableStream): Promise<string> {
  const partes: Buffer[] = [];
  for await (const p of flujo) partes.push(Buffer.from(p as Buffer));
  return Buffer.concat(partes).toString('utf8');
}

describe('AlmacenamientoLocal', () => {
  let raiz: string;
  beforeEach(async () => {
    raiz = await mkdtemp(join(tmpdir(), 'almacenamiento-'));
  });
  afterEach(() => rm(raiz, { recursive: true, force: true }));

  it('guarda, lee y descarta', async () => {
    const a = new AlmacenamientoLocal(raiz);
    await a.guardar('2026/12/uno', Buffer.from('hola'));
    expect(await readFile(join(raiz, '2026/12/uno'), 'utf8')).toBe('hola');
    expect(await texto(a.leer('2026/12/uno'))).toBe('hola');
    await a.descartar('2026/12/uno');
    await expect(readFile(join(raiz, '2026/12/uno'))).rejects.toThrow();
  });

  it('elimina el contenido por retención y es idempotente', async () => {
    const a = new AlmacenamientoLocal(raiz);
    await a.guardar('2026/12/uno', Buffer.from('hola'));
    await a.eliminar('2026/12/uno');
    expect(await a.existe('2026/12/uno')).toBe(false);
    await expect(a.eliminar('2026/12/uno')).resolves.toBeUndefined();
    await expect(a.eliminar('../fuera')).rejects.toThrow('Clave de almacenamiento no válida');
  });

  it('nunca sobrescribe un archivo existente', async () => {
    const a = new AlmacenamientoLocal(raiz);
    await a.guardar('2026/12/uno', Buffer.from('original'));
    await expect(a.guardar('2026/12/uno', Buffer.from('otro'))).rejects.toThrow();
    expect(await readFile(join(raiz, '2026/12/uno'), 'utf8')).toBe('original');
  });

  it('protege la ruta: una clave fuera de la raíz se rechaza', async () => {
    const a = new AlmacenamientoLocal(raiz);
    await expect(a.guardar('../fuera', Buffer.from('x'))).rejects.toThrow('Clave de almacenamiento no válida');
    expect(() => a.leer('../../etc/passwd')).toThrow('Clave de almacenamiento no válida');
    await expect(a.descartar('/etc/passwd')).rejects.toThrow('Clave de almacenamiento no válida');
  });
});

describe('AlmacenamientoMemoria', () => {
  it('guarda sin sobrescribir y sirve el contenido', async () => {
    const a = new AlmacenamientoMemoria();
    await a.guardar('k', Buffer.from('abc'));
    await expect(a.guardar('k', Buffer.from('x'))).rejects.toThrow();
    expect(await texto(a.leer('k'))).toBe('abc');
    await a.descartar('k');
    expect(a.contenidos.size).toBe(0);
    await a.guardar('k2', Buffer.from('x'));
    await a.eliminar('k2');
    expect(await a.existe('k2')).toBe(false);
  });
});

describe('crearAlmacenamiento (ALMACENAMIENTO_TIPO)', () => {
  const config = (v: Record<string, string>) => ({ get: (k: string) => v[k] }) as never;

  it('por defecto y con «local» crea el almacenamiento local', () => {
    expect(crearAlmacenamiento(config({}))).toBeInstanceOf(AlmacenamientoLocal);
    expect(crearAlmacenamiento(config({ ALMACENAMIENTO_TIPO: 'local' }))).toBeInstanceOf(AlmacenamientoLocal);
  });

  it('normaliza siempre la raíz, también si es absoluta y termina en «/»', async () => {
    const raiz = await mkdtemp(join(tmpdir(), 'almacenamiento-abs-'));
    try {
      const a = crearAlmacenamiento(config({ ALMACENAMIENTO_DIR: raiz + '/' }));
      await a.guardar('2026/12/x', Buffer.from('ok'));
      expect(await a.existe('2026/12/x')).toBe(true);
      expect(await readFile(join(raiz, '2026/12/x'), 'utf8')).toBe('ok');
    } finally {
      await rm(raiz, { recursive: true, force: true });
    }
  });

  it('un tipo desconocido impide arrancar, con un mensaje claro', () => {
    expect(() => crearAlmacenamiento(config({ ALMACENAMIENTO_TIPO: 's3' }))).toThrow(/ALMACENAMIENTO_TIPO «s3» no es válido. Valores admitidos: local/);
  });
});

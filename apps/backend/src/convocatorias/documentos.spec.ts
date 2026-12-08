import { ExecutionContext, ForbiddenException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { AlmacenamientoMemoria } from '../archivos/almacenamiento.js';
import { ArchivosService } from '../archivos/archivos.service.js';
import type { AuditoriaService } from '../auditoria/auditoria.service.js';
import { RolesGuard } from '../auth/roles.guard.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { CatalogoDocumentosService } from './catalogo-documentos.service.js';
import { CatalogoService } from './catalogo.service.js';
import { CatalogoController, DocumentosConvocatoriaController } from './convocatorias.controller.js';
import { GuardiaSubidaDocumento } from './documentos.guardia.js';
import { DocumentosConvocatoriaService } from './documentos.service.js';

const jest = import.meta.jest;
const actor = { id: 'u-coord', direccionIp: '::1' };
const zip = (...partes: string[]) => Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from(['[Content_Types].xml', ...partes].join('\0'), 'latin1')]);
const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

async function codigo(promesa: Promise<unknown>): Promise<string> {
  try {
    await promesa;
  } catch (e) {
    return (e as { getResponse: () => { error: string } }).getResponse().error;
  }
  throw new Error('Se esperaba un error');
}

const PERSONA = { id: 'u-coord', nombres: 'Ana', apellidos: 'Paz' };
const FILA = { id: 'd1', convocatoriaId: 'c1', titulo: 'Bases', descripcion: null, visibilidad: 'publico', estado: 'activo', orden: 1, creadoEn: new Date(), archivadoEn: null, motivoArchivo: null, creadoPor: PERSONA, archivadoPor: null, versiones: [] };

function escenario(estado = 'abierta', programaId = 'p1') {
  const tx = {
    $queryRaw: jest.fn(async () => [{ id: 'c1', cupos: 30 }]),
    convocatoria: { findUniqueOrThrow: jest.fn(async () => ({ estado })) },
    documentoConvocatoria: { aggregate: jest.fn(async () => ({ _count: 0, _max: { orden: null } })), create: jest.fn(async () => ({ id: 'd1' })) },
    archivo: { create: jest.fn(async () => ({ id: 'a1' })) },
  };
  const prisma = {
    convocatoria: { findUnique: jest.fn(async () => ({ id: 'c1', estado, programaId })) },
    documentoConvocatoria: { findFirst: jest.fn(async () => FILA), findMany: jest.fn(async () => []) },
    $transaction: jest.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  const auditoria = { registrar: jest.fn(async () => undefined) };
  const almacenamiento = new AlmacenamientoMemoria();
  const archivos = new ArchivosService({ get: () => undefined } as unknown as ConfigService, auditoria as unknown as AuditoriaService, almacenamiento);
  const s = new DocumentosConvocatoriaService(prisma as unknown as PrismaService, auditoria as unknown as AuditoriaService, archivos);
  return { s, prisma, tx, auditoria, archivos, almacenamiento };
}

const dto = { titulo: 'Bases', visibilidad: 'publico' as const };
const recibido = (nombre: string, mime: string, buffer: Buffer) => ({ originalname: nombre, mimetype: mime, size: buffer.length, buffer });

describe('DocumentosConvocatoriaService — formatos y fallos (D-309, §15)', () => {
  it('admite un ZIP y rechaza un PowerPoint (D-309)', async () => {
    const a = escenario();
    jest.spyOn(a.archivos, 'analizar').mockResolvedValue({ limpio: true });
    await a.s.agregar(actor, 'c1', dto, recibido('anexos.zip', 'application/zip', zip()));
    expect(a.tx.archivo.create).toHaveBeenCalledWith({ data: expect.objectContaining({ formato: 'zip' }), select: { id: true } });
    const b = escenario();
    jest.spyOn(b.archivos, 'analizar').mockResolvedValue({ limpio: true });
    await expect(codigo(b.s.agregar(actor, 'c1', dto, recibido('charla.pptx', PPTX, zip('ppt/slides/slide1.xml'))))).resolves.toBe('formato-no-permitido');
    expect(b.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('si ClamAV no responde no se guarda nada ni se crean filas', async () => {
    const a = escenario();
    jest.spyOn(a.archivos, 'analizar').mockRejectedValue(new ServiceUnavailableException({ error: 'analisis-no-disponible', mensaje: 'x' }));
    await expect(codigo(a.s.agregar(actor, 'c1', dto, recibido('bases.pdf', 'application/pdf', Buffer.from('%PDF-1.7\n..'))))).resolves.toBe('analisis-no-disponible');
    expect(a.prisma.$transaction).not.toHaveBeenCalled();
    expect(a.almacenamiento.contenidos.size).toBe(0);
  });

  it('si falla la transacción se descarta el archivo ya guardado', async () => {
    const a = escenario();
    jest.spyOn(a.archivos, 'analizar').mockResolvedValue({ limpio: true });
    a.tx.documentoConvocatoria.create.mockRejectedValue(new Error('falla'));
    await expect(a.s.agregar(actor, 'c1', dto, recibido('bases.pdf', 'application/pdf', Buffer.from('%PDF-1.7\n..')))).rejects.toThrow('falla');
    expect(a.almacenamiento.contenidos.size).toBe(0);
  });

  it('el tope de 20 documentos activos es un 409 y no deja archivos (D-316)', async () => {
    const a = escenario();
    jest.spyOn(a.archivos, 'analizar').mockResolvedValue({ limpio: true });
    a.tx.documentoConvocatoria.aggregate.mockResolvedValue({ _count: 20, _max: { orden: 20 } });
    await expect(codigo(a.s.agregar(actor, 'c1', dto, recibido('bases.pdf', 'application/pdf', Buffer.from('%PDF-1.7\n..'))))).resolves.toBe('limite-documentos');
    expect(a.almacenamiento.contenidos.size).toBe(0);
  });
});

describe('DocumentosConvocatoriaService — alcance y estado (D-311)', () => {
  it('una convocatoria de otro programa es un 404 para el coordinador', async () => {
    const a = escenario('abierta', 'p9');
    await expect(a.s.listar('c1', false, ['p1'])).rejects.toBeInstanceOf(NotFoundException);
    await expect(a.s.comprobarGestionPrevia('c1', ['p1'])).rejects.toBeInstanceOf(NotFoundException);
    await expect(a.s.archivoDeVersion('u', 'c1', 'd1', 'v1', ['p1'])).rejects.toBeInstanceOf(NotFoundException);
  });

  it.each(['cerrada', 'cancelada'])('en una convocatoria %s no se cambia nada, pero sí se consulta', async (estado) => {
    const a = escenario(estado);
    await expect(codigo(a.s.comprobarGestionPrevia('c1'))).resolves.toBe('convocatoria-solo-lectura');
    await expect(codigo(a.s.agregar(actor, 'c1', dto, undefined))).resolves.toBe('convocatoria-solo-lectura');
    await expect(codigo(a.s.editar(actor, 'c1', 'd1', { titulo: 'X' }))).resolves.toBe('convocatoria-solo-lectura');
    await expect(codigo(a.s.reemplazar(actor, 'c1', 'd1', undefined, undefined))).resolves.toBe('convocatoria-solo-lectura');
    await expect(codigo(a.s.archivar(actor, 'c1', 'd1', 'motivo'))).resolves.toBe('convocatoria-solo-lectura');
    await expect(codigo(a.s.restaurar(actor, 'c1', 'd1', true))).resolves.toBe('convocatoria-solo-lectura');
    await expect(a.s.listar('c1', true)).resolves.toEqual([]);
  });
});

describe('GuardiaSubidaDocumento (se ejecuta antes de multer)', () => {
  const contexto = (roles: string[], params: Record<string, string>) =>
    ({ switchToHttp: () => ({ getRequest: () => ({ usuario: { id: 'u-coord', roles }, params }) }) }) as unknown as ExecutionContext;
  const guardia = (a: ReturnType<typeof escenario>, programas: string[] = ['p1']) =>
    new GuardiaSubidaDocumento(a.s, { programasDeCoordinador: jest.fn(async () => programas) } as never);

  it('coordinador fuera de alcance: 404 sin recibir el cuerpo', async () => {
    const a = escenario('abierta', 'p9');
    await expect(guardia(a).canActivate(contexto(['coordinador'], { id: 'c1', docId: 'd1' }))).rejects.toBeInstanceOf(NotFoundException);
  });

  it('convocatoria cerrada: 409', async () => {
    const a = escenario('cerrada');
    await expect(codigo(guardia(a).canActivate(contexto(['coordinador'], { id: 'c1', docId: 'd1' })))).resolves.toBe('convocatoria-solo-lectura');
  });

  it('documento archivado: 409 documento-archivado; inexistente: 404; activo: pasa', async () => {
    const a = escenario();
    a.prisma.documentoConvocatoria.findFirst.mockResolvedValueOnce({ ...FILA, estado: 'archivado' });
    await expect(codigo(guardia(a).canActivate(contexto(['coordinador'], { id: 'c1', docId: 'd1' })))).resolves.toBe('documento-archivado');
    a.prisma.documentoConvocatoria.findFirst.mockResolvedValueOnce(null as never);
    await expect(guardia(a).canActivate(contexto(['coordinador'], { id: 'c1', docId: 'd9' }))).rejects.toBeInstanceOf(NotFoundException);
    await expect(guardia(a).canActivate(contexto(['administrador'], { id: 'c1', docId: 'd1' }))).resolves.toBe(true);
  });
});

describe('Roles de los controladores de documentos', () => {
  const guardia = new RolesGuard(new Reflector());
  const contexto = (clase: new (...a: never[]) => unknown, metodo: string, roles: string[]) =>
    ({
      getHandler: () => (clase.prototype as Record<string, () => void>)[metodo],
      getClass: () => clase,
      switchToHttp: () => ({ getRequest: () => ({ usuario: { roles } }) }),
    }) as unknown as ExecutionContext;

  it.each(['estudiante', 'postulante', 'tutor'])('un %s recibe 403 en la gestión', (rol) => {
    for (const metodo of ['listar', 'agregar', 'editar', 'reemplazar', 'archivar', 'restaurar', 'descargar']) {
      expect(() => guardia.canActivate(contexto(DocumentosConvocatoriaController, metodo, [rol]))).toThrow(ForbiddenException);
    }
  });

  it('administrador y coordinador pasan', () => {
    expect(guardia.canActivate(contexto(DocumentosConvocatoriaController, 'agregar', ['administrador']))).toBe(true);
    expect(guardia.canActivate(contexto(DocumentosConvocatoriaController, 'restaurar', ['coordinador']))).toBe(true);
  });

  it('el catálogo no pide roles y la descarga pública no recibe un id de archivo', () => {
    expect(guardia.canActivate(contexto(CatalogoController, 'documentosPublicos', []))).toBe(true);
    expect(CatalogoController.prototype.documentoPublico.length).toBe(2);
  });
});

describe('CatalogoDocumentosService (D-310, D-314)', () => {
  function publico(versiones: unknown[], visible = true) {
    const prisma = {
      convocatoria: { findFirst: jest.fn(async () => (visible ? { id: 'c1' } : null)) },
      documentoConvocatoria: {
        findMany: jest.fn(async () => [{ id: 'd1', convocatoriaId: 'c1', titulo: 'Bases', descripcion: null, versiones }]),
        findFirst: jest.fn(async () => ({ versiones })),
      },
    };
    const auditoria = { registrar: jest.fn(async () => undefined) };
    const almacenamiento = new AlmacenamientoMemoria();
    const archivos = new ArchivosService({ get: () => undefined } as unknown as ConfigService, auditoria as unknown as AuditoriaService, almacenamiento);
    const catalogo = new CatalogoService(prisma as unknown as PrismaService);
    return { s: new CatalogoDocumentosService(prisma as unknown as PrismaService, catalogo, archivos), prisma, auditoria, almacenamiento };
  }
  const version = (estado = 'activo') => ({
    numero: 2,
    creadoEn: new Date('2026-12-01T10:00:00Z'),
    archivo: { id: 'a1', claveAlmacenamiento: 'k', nombreOriginal: 'bases.pdf', tipoMime: 'application/pdf', tamano: 9, estado },
  });

  it('consulta solo públicos y activos de convocatorias visibles, con la versión vigente', async () => {
    const a = publico([version()]);
    await expect(a.s.listar('c1')).resolves.toEqual([
      { id: 'd1', titulo: 'Bases', descripcion: null, nombre: 'bases.pdf', tipoMime: 'application/pdf', tamano: 9, version: 2, fecha: '2026-12-01T10:00:00.000Z' },
    ]);
    expect(a.prisma.documentoConvocatoria.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { convocatoriaId: { in: ['c1'] }, visibilidad: 'publico', estado: 'activo' } }),
    );
    const donde = (a.prisma.convocatoria.findFirst.mock.calls[0] as unknown as [{ where: { AND: unknown[] } }])[0].where;
    expect(JSON.stringify(donde)).toContain('programada'); // reutiliza visibles() de D-025
    expect(JSON.stringify(donde)).toContain('cerradaEn');
    const versiones = (a.prisma.documentoConvocatoria.findMany.mock.calls[0] as unknown as [{ select: { versiones: { where: unknown } } }])[0].select.versiones;
    expect(versiones.where).toEqual({ vigente: true });
  });

  it('una convocatoria no publicada es un 404 en el listado y en la descarga', async () => {
    const a = publico([version()], false);
    await expect(a.s.listar('c1')).rejects.toBeInstanceOf(NotFoundException);
    await expect(a.s.archivo('c1', 'd1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('un documento sin versión vigente o en cuarentena no se ofrece ni se sirve', async () => {
    const a = publico([]);
    await expect(a.s.listar('c1')).resolves.toEqual([]);
    await expect(a.s.archivo('c1', 'd1')).rejects.toBeInstanceOf(NotFoundException);
    const b = publico([version('en_cuarentena')]);
    await expect(b.s.listar('c1')).resolves.toEqual([]);
    await expect(b.s.archivo('c1', 'd1')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('la descarga pública sirve el contenido y no se audita', async () => {
    const a = publico([version()]);
    await a.almacenamiento.guardar('k', Buffer.from('contenido'));
    (await a.s.archivo('c1', 'd1')).contenido.destroy();
    expect(a.auditoria.registrar).not.toHaveBeenCalled();
  });
});

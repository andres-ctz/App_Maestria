import { randomBytes } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import dotenv from 'dotenv';
import { ArchivosService } from '../archivos/archivos.service.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { MatriculasService } from '../matriculas/matriculas.service.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CatalogoDocumentosService } from './catalogo-documentos.service.js';
import { CatalogoService } from './catalogo.service.js';
import { ConvocatoriasService } from './convocatorias.service.js';
import { DocumentosConvocatoriaService, MAX_DOCUMENTOS_ACTIVOS } from './documentos.service.js';

const jest = import.meta.jest;

/**
 * Documentos de convocatoria contra la base de datos local. Solo se ejecuta con PRUEBAS_BD=true:
 *   PRUEBAS_BD=true pnpm test -- documentos.integracion
 * Crea sus propios datos ficticios y los borra al terminar (la auditoría es inalterable y permanece).
 */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

async function leer(flujo: AsyncIterable<Buffer | string>): Promise<string> {
  let texto = '';
  for await (const parte of flujo) texto += parte.toString();
  return texto;
}

describeBd('Documentos de convocatoria (PostgreSQL local)', () => {
  let prisma: PrismaService;
  let documentos: DocumentosConvocatoriaService;
  let publico: CatalogoDocumentosService;
  let convocatorias: ConvocatoriasService;
  let archivos: ArchivosService;
  let carpeta: string;
  let admin: { id: string; direccionIp: string };
  let otro: { id: string; direccionIp: string };
  const sufijo = randomBytes(4).toString('hex');
  const creadas: string[] = [];
  let base: { facultadId: string; programaId: string; periodoId: string };
  let contador = 0;

  const pdf = (texto: string) => {
    const buffer = Buffer.from(`%PDF-1.7\n${texto} ${sufijo} ${contador++}`);
    return { originalname: `${texto}.pdf`, mimetype: 'application/pdf', size: buffer.length, buffer };
  };
  const archivosEnDisco = async () => (await readdir(carpeta, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).length;

  async function convocatoria(estado: 'abierta' | 'borrador' = 'abierta'): Promise<string> {
    const c = await prisma.convocatoria.create({
      data: {
        nombre: `Documentos ${sufijo} ${creadas.length}`,
        programaId: base.programaId,
        periodoId: base.periodoId,
        cupos: 5,
        estado,
        aperturaPostulaciones: new Date('2026-11-01T00:00:00Z'),
        cierrePostulaciones: new Date('2026-11-20T00:00:00Z'),
        fechaInicio: new Date('2026-12-01T00:00:00Z'),
        fechaFin: new Date('2027-07-01T00:00:00Z'),
      },
      select: { id: true },
    });
    creadas.push(c.id);
    return c.id;
  }

  /** Personas que actúan: se usan usuarios de la siembra porque la auditoría inalterable impide borrar a quien actuó. */
  let personas: { id: string; direccionIp: string }[] = [];
  const usuario = async () => personas[++indicePersona]!;
  let indicePersona = 0;

  const nuevo = (convocatoriaId: string, titulo = 'Bases', visibilidad: 'publico' | 'privado' = 'publico') =>
    documentos.agregar(admin, convocatoriaId, { titulo, visibilidad }, pdf(titulo));

  async function error(promesa: Promise<unknown>): Promise<string> {
    try {
      await promesa;
    } catch (e) {
      return (e as { getResponse: () => { error: string } }).getResponse().error;
    }
    throw new Error('Se esperaba un error');
  }

  beforeAll(async () => {
    dotenv.config({ path: '../../.env' });
    dotenv.config({ path: '.env', override: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    carpeta = await mkdtemp(join(tmpdir(), 'documentos-'));
    const config = { get: (k: string) => (k === 'ALMACENAMIENTO_DIR' ? carpeta : k === 'TIME_ZONE' ? 'America/Guayaquil' : undefined) } as unknown as ConfigService;
    const auditoria = new AuditoriaService(prisma);
    archivos = new ArchivosService(config, auditoria);
    jest.spyOn(archivos, 'analizar').mockResolvedValue({ limpio: true });
    documentos = new DocumentosConvocatoriaService(prisma, auditoria, archivos);
    publico = new CatalogoDocumentosService(prisma, new CatalogoService(prisma), archivos);
    const matriculas = new MatriculasService(prisma, auditoria, archivos, new NotificacionesService(prisma), config);
    convocatorias = new ConvocatoriasService(prisma, auditoria, config, matriculas);

    const a = await prisma.usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } });
    admin = { id: a.id, direccionIp: '::1' };
    personas = (await prisma.usuario.findMany({ where: { id: { not: admin.id } }, select: { id: true }, orderBy: { id: 'asc' }, take: 4 })).map((u) => ({ id: u.id, direccionIp: '::1' }));
    otro = personas[0]!;
    const facultad = await prisma.facultad.create({ data: { codigo: `ZD${sufijo}`, nombre: 'Facultad de integración' }, select: { id: true } });
    const programa = await prisma.programa.create({
      data: { codigo: `ZD${sufijo}`, nombre: 'Programa de integración', facultadId: facultad.id, modalidad: 'virtual' },
      select: { id: true },
    });
    const periodo = await prisma.periodoAcademico.create({
      data: { codigo: `ZD${sufijo}`, nombre: 'Período de integración', fechaInicio: new Date('2026-09-01T00:00:00Z'), fechaFin: new Date('2027-08-01T00:00:00Z') },
      select: { id: true },
    });
    await prisma.programaPeriodo.create({ data: { programaId: programa.id, periodoId: periodo.id } });
    base = { facultadId: facultad.id, programaId: programa.id, periodoId: periodo.id };
  });

  afterAll(async () => {
    if (!prisma) return;
    const todas = (await prisma.convocatoria.findMany({ where: { programaId: base.programaId }, select: { id: true } })).map((c) => c.id);
    const versiones = await prisma.versionDocumentoConvocatoria.findMany({ where: { documento: { convocatoriaId: { in: todas } } }, select: { archivoId: true } });
    await prisma.versionDocumentoConvocatoria.deleteMany({ where: { documento: { convocatoriaId: { in: todas } } } });
    await prisma.documentoConvocatoria.deleteMany({ where: { convocatoriaId: { in: todas } } });
    await prisma.archivo.deleteMany({ where: { id: { in: versiones.map((v) => v.archivoId) } } });
    const cursos = (await prisma.curso.findMany({ where: { convocatoriaId: { in: todas } }, select: { id: true } })).map((c) => c.id);
    await prisma.asignatura.deleteMany({ where: { cursoId: { in: cursos } } });
    await prisma.moduloCurso.deleteMany({ where: { cursoId: { in: cursos } } });
    await prisma.curso.deleteMany({ where: { id: { in: cursos }, origenId: { not: null } } });
    await prisma.curso.deleteMany({ where: { id: { in: cursos } } });
    await prisma.convocatoria.updateMany({ where: { id: { in: todas } }, data: { origenId: null } });
    await prisma.convocatoria.deleteMany({ where: { id: { in: todas } } });
    await prisma.programaPeriodo.deleteMany({ where: { programaId: base.programaId } });
    await prisma.periodoAcademico.deleteMany({ where: { id: base.periodoId } });
    await prisma.programa.deleteMany({ where: { id: base.programaId } });
    await prisma.facultad.deleteMany({ where: { id: base.facultadId } });
    await prisma.$disconnect();
    await rm(carpeta, { recursive: true, force: true });
  });

  it('agregar crea la versión 1, guarda el archivo y audita', async () => {
    const c = await convocatoria();
    const d = await nuevo(c, 'Bases');
    expect(d).toMatchObject({ titulo: 'Bases', visibilidad: 'publico', estado: 'activo', orden: 1, versionVigente: { numero: 1, vigente: true, formato: 'pdf' } });
    const siguiente = await nuevo(c, 'Cronograma', 'privado');
    expect(siguiente.orden).toBe(2);
    const auditoria = await prisma.auditoria.findFirstOrThrow({ where: { accion: 'convocatoria.documento_agregado', recursoId: c }, orderBy: { creadoEn: 'asc' } });
    expect(auditoria.valorNuevo).toMatchObject({ documentoId: d.id, titulo: 'Bases', visibilidad: 'publico', version: 1 });
  });

  it('reemplazar conserva la anterior archivada, numera consecutivo y audita ambas versiones', async () => {
    const c = await convocatoria();
    const d = await nuevo(c);
    const v1 = d.versionVigente!;
    const r = await documentos.reemplazar(admin, c, d.id, pdf('Bases 2'), 'Corrección de fechas');
    expect(r.versiones.map((v) => [v.numero, v.vigente])).toEqual([[2, true], [1, false]]);
    expect(r.versionVigente).toMatchObject({ numero: 2, motivo: 'Corrección de fechas' });
    const anterior = await prisma.versionDocumentoConvocatoria.findUniqueOrThrow({ where: { id: v1.id }, select: { retiradoEn: true, archivo: { select: { estado: true } } } });
    expect(anterior.retiradoEn).not.toBeNull();
    expect(anterior.archivo.estado).toBe('archivado');
    const r3 = await documentos.reemplazar(admin, c, d.id, pdf('Bases 3'), undefined);
    expect(r3.versionVigente?.numero).toBe(3);
    const aud = await prisma.auditoria.findFirstOrThrow({ where: { accion: 'convocatoria.documento_reemplazado', recursoId: c }, orderBy: { creadoEn: 'asc' } });
    expect(aud.valorAnterior).toMatchObject({ documentoId: d.id, version: 1 });
    expect(aud.valorNuevo).toMatchObject({ documentoId: d.id, version: 2 });
  });

  it('reemplazar no saca de la cuarentena el archivo anterior: sigue en cuarentena y su descarga es un 404', async () => {
    const c = await convocatoria();
    const d = await nuevo(c);
    const v1 = d.versionVigente!;
    const fila = await prisma.versionDocumentoConvocatoria.findUniqueOrThrow({ where: { id: v1.id }, select: { archivoId: true } });
    await prisma.archivo.update({ where: { id: fila.archivoId }, data: { estado: 'en_cuarentena' } });
    await documentos.reemplazar(admin, c, d.id, pdf('Bases 2'), undefined);
    expect((await prisma.archivo.findUniqueOrThrow({ where: { id: fila.archivoId } })).estado).toBe('en_cuarentena');
    await expect(documentos.archivoDeVersion(admin.id, c, d.id, v1.id)).rejects.toMatchObject({ status: 404 });
  });

  it('dos reemplazos simultáneos dejan una sola versión vigente; el otro recibe 409 y su archivo se descarta (D-144)', async () => {
    const c = await convocatoria();
    const d = await nuevo(c);
    const antes = await archivosEnDisco();
    const resultados = await Promise.allSettled([
      documentos.reemplazar(admin, c, d.id, pdf('Carrera A'), undefined),
      documentos.reemplazar(admin, c, d.id, pdf('Carrera B'), undefined),
    ]);
    expect(resultados.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rechazo = resultados.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(rechazo.reason).toBeInstanceOf(ConflictException);
    expect(((rechazo.reason as ConflictException).getResponse() as { error: string }).error).toBe('version-cambiada');
    expect(await prisma.versionDocumentoConvocatoria.count({ where: { documentoId: d.id, vigente: true } })).toBe(1);
    expect(await prisma.versionDocumentoConvocatoria.count({ where: { documentoId: d.id } })).toBe(2);
    expect(await archivosEnDisco()).toBe(antes + 1);
  });

  it('la base de datos impide dos versiones vigentes y títulos demasiado largos', async () => {
    const c = await convocatoria();
    const d = await nuevo(c);
    const extra = await prisma.archivo.create({
      data: { claveAlmacenamiento: `prueba/${sufijo}/${contador++}`, nombreOriginal: 'x.pdf', tamano: 1, formato: 'pdf', tipoMime: 'application/pdf', checksum: 'a'.repeat(64), subidoPorId: admin.id },
      select: { id: true },
    });
    await expect(prisma.versionDocumentoConvocatoria.create({ data: { documentoId: d.id, archivoId: extra.id, numero: 2, subidoPorId: admin.id } })).rejects.toThrow();
    await expect(prisma.documentoConvocatoria.update({ where: { id: d.id }, data: { titulo: 'x'.repeat(201) } })).rejects.toThrow();
    await prisma.archivo.delete({ where: { id: extra.id } });
  });

  it('archivar exige motivo y conserva todo; restaurar solo quien archivó o la administración (D-311)', async () => {
    const c = await convocatoria();
    const d = await nuevo(c);
    await expect(error(documentos.archivar(otro, c, d.id, ' '))).resolves.toBe('motivo-obligatorio');
    const a = await documentos.archivar(otro, c, d.id, 'Documento obsoleto');
    expect(a).toMatchObject({ estado: 'archivado', motivoArchivo: 'Documento obsoleto', archivadoPor: { id: otro.id }, versionVigente: { numero: 1 } });
    await expect(error(documentos.archivar(otro, c, d.id, 'otra vez'))).resolves.toBe('documento-archivado');
    await expect(error(documentos.editar(otro, c, d.id, { titulo: 'Nuevo' }))).resolves.toBe('documento-archivado');
    await expect(error(documentos.reemplazar(otro, c, d.id, pdf('x'), undefined))).resolves.toBe('documento-archivado');
    expect((await documentos.listar(c, false)).map((x) => x.id)).not.toContain(d.id);
    expect((await documentos.listar(c, true)).map((x) => x.id)).toContain(d.id);

    const tercero = await usuario();
    await expect(documentos.restaurar(tercero, c, d.id, false)).rejects.toBeInstanceOf(ForbiddenException);
    const r = await documentos.restaurar(otro, c, d.id, false);
    expect(r).toMatchObject({ estado: 'activo', archivadoEn: null, archivadoPor: null, motivoArchivo: null });
    await documentos.archivar(otro, c, d.id, 'De nuevo');
    expect((await documentos.restaurar(admin, c, d.id, true)).estado).toBe('activo');
    const acciones = (await prisma.auditoria.findMany({ where: { recursoId: c, accion: { startsWith: 'convocatoria.documento_' } }, orderBy: { creadoEn: 'asc' } })).map((x) => x.accion);
    expect(acciones).toEqual(['convocatoria.documento_agregado', 'convocatoria.documento_archivado', 'convocatoria.documento_restaurado', 'convocatoria.documento_archivado', 'convocatoria.documento_restaurado']);
  });

  it('editar audita la visibilidad anterior y la nueva (D-315) y no audita si nada cambia', async () => {
    const c = await convocatoria();
    const d = await nuevo(c, 'Bases', 'privado');
    const e = await documentos.editar(admin, c, d.id, { titulo: 'Bases generales', descripcion: '  Texto  ', visibilidad: 'publico', orden: 5 });
    expect(e).toMatchObject({ titulo: 'Bases generales', descripcion: 'Texto', visibilidad: 'publico', orden: 5 });
    const aud = await prisma.auditoria.findFirstOrThrow({ where: { accion: 'convocatoria.documento_editado', recursoId: c } });
    expect(aud.valorAnterior).toMatchObject({ visibilidad: 'privado', titulo: 'Bases' });
    expect(aud.valorNuevo).toMatchObject({ visibilidad: 'publico', titulo: 'Bases generales' });
    await documentos.editar(admin, c, d.id, { titulo: 'Bases generales', visibilidad: 'publico' });
    expect(await prisma.auditoria.count({ where: { accion: 'convocatoria.documento_editado', recursoId: c } })).toBe(1);
  });

  it('el coordinador solo alcanza los documentos de sus programas (404 fuera de alcance)', async () => {
    const c = await convocatoria();
    const d = await nuevo(c);
    const ajeno = ['otro-programa'];
    await expect(documentos.listar(c, false, ajeno)).rejects.toBeInstanceOf(NotFoundException);
    await expect(documentos.agregar(admin, c, { titulo: 'X', visibilidad: 'publico' }, pdf('x'), ajeno)).rejects.toBeInstanceOf(NotFoundException);
    await expect(documentos.archivoDeVersion(otro.id, c, d.id, d.versionVigente!.id, ajeno)).rejects.toBeInstanceOf(NotFoundException);
    await expect(documentos.listar(c, false, [base.programaId])).resolves.toHaveLength(1);
  });

  it('una convocatoria cerrada o cancelada es de solo lectura (D-311)', async () => {
    const c = await convocatoria();
    const d = await nuevo(c);
    await prisma.convocatoria.update({ where: { id: c }, data: { estado: 'cerrada', cerradaEn: new Date() } });
    await expect(error(nuevo(c, 'Otro'))).resolves.toBe('convocatoria-solo-lectura');
    await expect(error(documentos.editar(admin, c, d.id, { titulo: 'Z' }))).resolves.toBe('convocatoria-solo-lectura');
    await expect(error(documentos.archivar(admin, c, d.id, 'motivo'))).resolves.toBe('convocatoria-solo-lectura');
    await expect(documentos.listar(c, true)).resolves.toHaveLength(1);
    (await documentos.archivoDeVersion(otro.id, c, d.id, d.versionVigente!.id)).contenido.destroy();
  });

  it('el tope es de 20 documentos activos, también con dos altas simultáneas (D-316)', async () => {
    const c = await convocatoria();
    for (let i = 0; i < MAX_DOCUMENTOS_ACTIVOS - 1; i++) await nuevo(c, `Doc ${i}`);
    const antes = await archivosEnDisco();
    const resultados = await Promise.allSettled([nuevo(c, 'Última A'), nuevo(c, 'Última B')]);
    expect(resultados.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(((resultados.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason as ConflictException).getResponse()).toMatchObject({ error: 'limite-documentos' });
    expect(await prisma.documentoConvocatoria.count({ where: { convocatoriaId: c, estado: 'activo' } })).toBe(MAX_DOCUMENTOS_ACTIVOS);
    expect(await archivosEnDisco()).toBe(antes + 1);
    // Archivar uno libera un lugar; restaurarlo con 20 activos no cabe.
    const lista = await documentos.listar(c, false);
    await documentos.archivar(admin, c, lista[0]!.id, 'Para dejar lugar');
    await nuevo(c, 'Reemplazo del archivado');
    await expect(error(documentos.restaurar(admin, c, lista[0]!.id, true))).resolves.toBe('limite-documentos');
  });

  it('gestión descarga cualquier versión; se audita a quien no la subió (D-313)', async () => {
    const c = await convocatoria();
    const d = await nuevo(c);
    const v1 = d.versionVigente!;
    const r = await documentos.reemplazar(admin, c, d.id, pdf('Nueva'), undefined);
    const antes = await prisma.auditoria.count({ where: { accion: 'archivo.descargado', actorId: otro.id } });
    const anterior = await documentos.archivoDeVersion(otro.id, c, d.id, v1.id);
    expect(await leer(anterior.contenido)).toContain('%PDF-1.7');
    const vigente = await documentos.archivoDeVersion(admin.id, c, d.id, r.versionVigente!.id);
    vigente.contenido.destroy();
    expect(await prisma.auditoria.count({ where: { accion: 'archivo.descargado', actorId: otro.id } })).toBe(antes + 1);
    expect(await prisma.auditoria.count({ where: { accion: 'archivo.descargado', actorId: admin.id, valorNuevo: { path: ['documentoId'], equals: d.id } } })).toBe(0);
    await expect(documentos.archivoDeVersion(otro.id, c, 'otro-documento', v1.id)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('el catálogo solo ofrece públicos, activos y la versión vigente, sin auditar la descarga (D-310, D-314)', async () => {
    const c = await convocatoria();
    const abierto = await nuevo(c, 'Bases');
    await nuevo(c, 'Interno', 'privado');
    const viejo = await nuevo(c, 'Anexo');
    await documentos.archivar(admin, c, viejo.id, 'Ya no aplica');
    const nuevoArchivo = await documentos.reemplazar(admin, c, abierto.id, pdf('Bases v2'), undefined);

    const lista = await publico.listar(c);
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({ id: abierto.id, titulo: 'Bases', version: 2, nombre: 'Bases v2.pdf', tipoMime: 'application/pdf' });
    expect(Object.keys(lista[0]!)).not.toContain('archivoId');

    // La lista del catálogo usa la misma selección, agrupada en una consulta.
    const otra = await convocatoria();
    const agrupado = await publico.listarDeVarias([c, otra]);
    expect(agrupado.get(c)).toEqual(lista);
    expect(agrupado.get(otra)).toEqual([]);

    const antes = await prisma.auditoria.count({ where: { accion: 'archivo.descargado' } });
    const servido = await publico.archivo(c, abierto.id);
    expect(servido.nombreOriginal).toBe('Bases v2.pdf');
    expect(await leer(servido.contenido)).toContain('Bases v2');
    expect(await prisma.auditoria.count({ where: { accion: 'archivo.descargado' } })).toBe(antes);
    expect(nuevoArchivo.versionVigente?.numero).toBe(2);

    const privado = (await documentos.listar(c, false)).find((x) => x.titulo === 'Interno')!;
    await expect(publico.archivo(c, privado.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(publico.archivo(c, viejo.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(publico.archivo(c, 'no-existe')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('el catálogo no muestra documentos de convocatorias que no son públicas (D-025)', async () => {
    const c = await convocatoria();
    const d = await nuevo(c);
    const visible = async () => (await publico.listar(c)).length;
    const oculta = async () => {
      await expect(publico.listar(c)).rejects.toBeInstanceOf(NotFoundException);
      await expect(publico.archivo(c, d.id)).rejects.toBeInstanceOf(NotFoundException);
    };
    expect(await visible()).toBe(1);
    await prisma.convocatoria.update({ where: { id: c }, data: { estado: 'suspendida', estadoAnterior: 'abierta', motivoEstado: 'Prueba' } });
    await oculta();
    await prisma.convocatoria.update({ where: { id: c }, data: { estado: 'borrador', estadoAnterior: null } });
    await oculta();
    await prisma.convocatoria.update({ where: { id: c }, data: { estado: 'cancelada' } });
    await oculta();
    await prisma.convocatoria.update({ where: { id: c }, data: { estado: 'cerrada', cerradaEn: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000) } });
    await oculta();
    await prisma.convocatoria.update({ where: { id: c }, data: { cerradaEn: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000) } });
    expect(await visible()).toBe(1);
    await prisma.convocatoria.update({ where: { id: c }, data: { estado: 'programada', cerradaEn: null } });
    expect(await visible()).toBe(1);
    await expect(publico.listar('no-existe')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('duplicar una convocatoria no copia sus documentos (D-312)', async () => {
    const c = await convocatoria();
    await nuevo(c);
    await nuevo(c, 'Privado', 'privado');
    const copia = await convocatorias.duplicar(admin, c);
    expect(copia.id).not.toBe(c);
    expect(await prisma.documentoConvocatoria.count({ where: { convocatoriaId: copia.id } })).toBe(0);
    expect(await prisma.documentoConvocatoria.count({ where: { convocatoriaId: c } })).toBe(2);
  });
});

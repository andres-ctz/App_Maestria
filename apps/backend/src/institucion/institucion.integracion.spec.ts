import { createHash } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import dotenv from 'dotenv';
import sharp from 'sharp';
import { ArchivosService } from '../archivos/archivos.service.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { plainToInstance } from 'class-transformer';
import { ActualizarDatosDto } from './dto.js';
import { InstitucionService } from './institucion.service.js';

const jest = import.meta.jest;

/**
 * Configuración institucional contra la base de datos local. Solo se ejecuta con PRUEBAS_BD=true:
 *   PRUEBAS_BD=true pnpm test -- institucion.integracion
 * La fila es única: se guarda tal como estaba y se restaura al terminar (la auditoría es inalterable y permanece).
 */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

const CAMPOS = ['version', 'nombre', 'unidad', 'correoContacto', 'telefonoContacto', 'direccion', 'sitioWeb', 'textoDocumentos', 'colorPrincipal', 'colorAcento', 'logotipoId', 'logotipoOriginalId', 'logotipoAncho', 'logotipoAlto', 'logotipoVersion', 'confirmadaEn', 'actualizadoPorId', 'actualizadoEn'] as const;

describeBd('Configuración institucional (PostgreSQL local)', () => {
  let prisma: PrismaService;
  let servicio: InstitucionService;
  let archivos: ArchivosService;
  let carpeta: string;
  let admin: { id: string; direccionIp: string };
  let original: Record<string, unknown>;
  let desde: Date;
  const archivosCreados: string[] = [];

  const png = (ancho: number, alto: number) => sharp({ create: { width: ancho, height: alto, channels: 4, background: { r: 10, g: 60, b: 100, alpha: 1 } } }).png().toBuffer();
  const subida = (nombre: string, mimetype: string, buffer: Buffer) => ({ originalname: nombre, mimetype, size: buffer.length, buffer });
  const version = async () => (await prisma.configuracionInstitucional.findUniqueOrThrow({ where: { id: 'institucion' } })).version;
  const datos = (cambio: Partial<ActualizarDatosDto> & { version: number }): ActualizarDatosDto => ({ nombre: 'Universidad de Prueba', unidad: 'Escuela de Posgrado', ...cambio }) as ActualizarDatosDto;
  const eventos = (accion: string) => prisma.auditoria.findMany({ where: { recurso: 'configuracion_institucional', accion, actorId: admin.id, creadoEn: { gte: desde } }, orderBy: { creadoEn: 'asc' } });
  const archivosEnDisco = async () => (await readdir(carpeta, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).length;
  const recordar = async () => {
    const f = await prisma.configuracionInstitucional.findUniqueOrThrow({ where: { id: 'institucion' } });
    for (const id of [f.logotipoId, f.logotipoOriginalId]) if (id) archivosCreados.push(id);
  };
  async function error(promesa: Promise<unknown>): Promise<{ estado: number; cuerpo: { error: string; mensaje?: string } }> {
    try {
      await promesa;
    } catch (e) {
      const x = e as { getStatus: () => number; getResponse: () => { error: string; mensaje?: string } };
      return { estado: x.getStatus(), cuerpo: x.getResponse() };
    }
    throw new Error('Se esperaba un error');
  }
  async function leer(flujo: AsyncIterable<Buffer | string>): Promise<Buffer> {
    const partes: Buffer[] = [];
    for await (const p of flujo) partes.push(Buffer.from(p));
    return Buffer.concat(partes);
  }

  beforeAll(async () => {
    dotenv.config({ path: '../../.env' });
    dotenv.config({ path: '.env', override: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    carpeta = await mkdtemp(join(tmpdir(), 'institucion-'));
    const config = { get: (k: string) => (k === 'ALMACENAMIENTO_DIR' ? carpeta : undefined) } as unknown as ConfigService;
    const auditoria = new AuditoriaService(prisma);
    archivos = new ArchivosService(config, auditoria);
    jest.spyOn(archivos, 'analizar').mockResolvedValue({ limpio: true });
    servicio = new InstitucionService(prisma, auditoria, archivos);
    const a = await prisma.usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } });
    admin = { id: a.id, direccionIp: '::1' };
    const f = await prisma.configuracionInstitucional.findUniqueOrThrow({ where: { id: 'institucion' } });
    original = Object.fromEntries(CAMPOS.map((c) => [c, f[c]]));
    desde = new Date();
  });

  afterAll(async () => {
    await prisma.configuracionInstitucional.update({ where: { id: 'institucion' }, data: original });
    if (archivosCreados.length) await prisma.archivo.deleteMany({ where: { id: { in: archivosCreados } } });
    await rm(carpeta, { recursive: true, force: true });
    await prisma.$disconnect();
  });

  it('la fila predeterminada existe con los valores del frontend y la vista pública no expone campos internos', async () => {
    const p = await servicio.publica();
    expect(Object.keys(p).sort()).toEqual(['colores', 'contacto', 'logotipo', 'nombre', 'unidad', 'version']);
    expect(Object.keys(p.contacto).sort()).toEqual(['correo', 'direccion', 'sitioWeb', 'telefono']);
    const a = await servicio.administracion();
    expect(Object.keys(a)).toEqual(expect.arrayContaining(['informacionConfirmada', 'confirmadaEn', 'actualizadoEn', 'actualizadoPor', 'textoDocumentos']));
  });

  it('la primera vez que se guardan los datos queda confirmada y el evento lo registra con solo lo cambiado; una versión obsoleta es 409', async () => {
    await prisma.configuracionInstitucional.update({ where: { id: 'institucion' }, data: { confirmadaEn: null, nombre: 'Precursus', unidad: 'Escuela de Posgrado', correoContacto: null, sitioWeb: null } });
    expect(await servicio.estado()).toEqual({ informacionConfirmada: false });
    expect((await servicio.configuracionInicial()).pasos[0]).toMatchObject({ clave: 'informacion', completo: false });
    const v = await version();
    const antes = (await eventos('institucion.datos_actualizados')).length;

    const e = await error(servicio.actualizarDatos(admin, datos({ version: v - 1, nombre: 'Otro' })));
    expect(e).toMatchObject({ estado: 409, cuerpo: { error: 'version-obsoleta' } });

    const r = await servicio.actualizarDatos(admin, datos({ version: v, nombre: 'Universidad de Prueba', correo: 'contacto@posgrado.example' }));
    expect(r).toMatchObject({ version: v + 1, nombre: 'Universidad de Prueba', informacionConfirmada: true, actualizadoPor: { nombre: expect.any(String) } });
    expect(r.contacto.correo).toBe('contacto@posgrado.example');
    expect(await servicio.estado()).toEqual({ informacionConfirmada: true });
    expect((await servicio.configuracionInicial()).pasos[0]).toMatchObject({ completo: true });

    const ev = await eventos('institucion.datos_actualizados');
    expect(ev).toHaveLength(antes + 1);
    expect(ev.at(-1)).toMatchObject({
      recurso: 'configuracion_institucional',
      recursoId: 'institucion',
      valorAnterior: { nombre: 'Precursus', correo: null, informacionConfirmada: false },
      valorNuevo: { nombre: 'Universidad de Prueba', correo: 'contacto@posgrado.example', informacionConfirmada: true },
    });
    // La unidad no cambió: no aparece.
    expect(ev.at(-1)!.valorNuevo).not.toHaveProperty('unidad');
    expect(ev.at(-1)!.programaId).toBeNull();
  });

  it('un guardado sin cambios no sube la versión ni genera evento, y los cambios posteriores solo guardan lo modificado', async () => {
    const v = await version();
    const antes = (await eventos('institucion.datos_actualizados')).length;
    const actual = await servicio.administracion();
    const igual = await servicio.actualizarDatos(admin, datos({ version: v, correo: 'contacto@posgrado.example' }));
    expect(igual.version).toBe(actual.version);
    expect(await eventos('institucion.datos_actualizados')).toHaveLength(antes);

    await servicio.actualizarDatos(admin, datos({ version: v, correo: 'contacto@posgrado.example', sitioWeb: 'https://posgrado.example', textoDocumentos: 'Pie de prueba' }));
    const ev = (await eventos('institucion.datos_actualizados')).at(-1)!;
    expect(ev.valorAnterior).toEqual({ sitioWeb: null, textoDocumentos: null });
    expect(ev.valorNuevo).toEqual({ sitioWeb: 'https://posgrado.example', textoDocumentos: 'Pie de prueba' });
  });

  it('dos guardados simultáneos con la misma versión: uno gana y el otro recibe 409', async () => {
    const v = await version();
    const resultados = await Promise.allSettled([
      servicio.actualizarDatos(admin, datos({ version: v, nombre: 'Primera Universidad' })),
      servicio.actualizarDatos(admin, datos({ version: v, nombre: 'Segunda Universidad' })),
    ]);
    expect(resultados.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    const rechazo = resultados.find((x) => x.status === 'rejected') as PromiseRejectedResult;
    expect((rechazo.reason as { getStatus: () => number }).getStatus()).toBe(409);
    expect(await version()).toBe(v + 1);
  });

  it('un PNG de 2000×500 se guarda como PNG de 512×128; el original se conserva y no se sirve; la URL lleva la versión', async () => {
    const v = await version();
    const enDisco = await archivosEnDisco();
    const r = await servicio.subirLogotipo(admin, v, subida('zz-logo.png', 'image/png', await png(2000, 500)));
    await recordar();
    expect(r.version).toBe(v + 1);
    expect(r.logotipo).toMatchObject({ ancho: 512, alto: 128, url: expect.stringMatching(/^\/institucion\/logotipo\?v=\d+$/) });
    expect((await servicio.publica()).logotipo).toEqual(r.logotipo);
    expect(await archivosEnDisco()).toBe(enDisco + 2);

    const { contenido, tamano } = await servicio.abrirLogotipo(r.logotipo!.version);
    const bytes = await leer(contenido);
    expect(bytes.length).toBe(tamano);
    expect(await sharp(bytes).metadata()).toMatchObject({ format: 'png', width: 512, height: 128 });
    expect((await error(servicio.abrirLogotipo(r.logotipo!.version - 1))).estado).toBe(404);
    expect((await error(servicio.abrirLogotipo(r.logotipo!.version + 1))).estado).toBe(404);

    const fila = await prisma.configuracionInstitucional.findUniqueOrThrow({ where: { id: 'institucion' }, include: { logotipo: true, logotipoOriginal: true } });
    expect(fila.logotipo).toMatchObject({ formato: 'png', tipoMime: 'image/png', checksum: createHash('sha256').update(bytes).digest('hex') });
    expect(fila.logotipoOriginal).toMatchObject({ formato: 'png', nombreOriginal: 'zz-logo.png', subidoPorId: admin.id });

    const ev = (await eventos('institucion.logotipo_actualizado')).at(-1)!;
    expect(ev.valorNuevo).toEqual({ archivoId: fila.logotipoId, originalId: fila.logotipoOriginalId, nombre: 'zz-logo.png', formato: 'png', ancho: 512, alto: 128, checksum: fila.logotipo!.checksum });
  });

  it('un JPG y un SVG válidos se convierten a PNG ≤ 512; el logotipo anterior queda en la auditoría y sus archivos se conservan', async () => {
    const previo = await prisma.configuracionInstitucional.findUniqueOrThrow({ where: { id: 'institucion' } });
    const jpg = await sharp({ create: { width: 800, height: 800, channels: 3, background: '#0a3d62' } }).jpeg().toBuffer();
    let r = await servicio.subirLogotipo(admin, previo.version, subida('zz-logo.jpg', 'image/jpeg', jpg));
    await recordar();
    expect(r.logotipo).toMatchObject({ ancho: 512, alto: 512 });
    const ev = (await eventos('institucion.logotipo_actualizado')).at(-1)!;
    expect(ev.valorAnterior).toMatchObject({ archivoId: previo.logotipoId, originalId: previo.logotipoOriginalId, ancho: 512, alto: 128 });
    expect(await prisma.archivo.count({ where: { id: { in: [previo.logotipoId!, previo.logotipoOriginalId!] } } })).toBe(2);

    const svg = Buffer.from('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" width="60" height="20"><rect width="60" height="20" fill="#0a3d62"/></svg>');
    r = await servicio.subirLogotipo(admin, r.version, subida('zz-logo.svg', 'image/svg+xml', svg));
    await recordar();
    expect(r.logotipo).toMatchObject({ ancho: 512, alto: 171 });
    const { contenido } = await servicio.abrirLogotipo(r.logotipo!.version);
    expect((await sharp(await leer(contenido)).metadata()).format).toBe('png');
    const fila = await prisma.configuracionInstitucional.findUniqueOrThrow({ where: { id: 'institucion' }, include: { logotipoOriginal: true } });
    expect(fila.logotipoOriginal).toMatchObject({ formato: 'svg', tipoMime: 'image/svg+xml' });
  });

  it('rechaza SVG con script, DOCTYPE/ENTITY, <image href=http>, foreignObject, on* y <text>: sin cambios, sin archivos y sin eventos', async () => {
    const svg = (interior: string) => `<svg xmlns="http://www.w3.org/2000/svg">${interior}</svg>`;
    const maliciosos = [
      svg('<script>alert(1)</script>'),
      '<!DOCTYPE svg [<!ENTITY x "y">]><svg xmlns="http://www.w3.org/2000/svg"/>', // la firma ya no lo reconoce como SVG
      svg('<!ENTITY x "y">'),
      svg('<image href="http://malo.example/a.png" width="5" height="5"/>'),
      svg('<foreignObject width="5" height="5"/>'),
      svg('<rect width="5" height="5" onload="alert(1)"/>'),
      svg('<text>Hola</text>'),
    ];
    const v = await version();
    const enDisco = await archivosEnDisco();
    const eventosAntes = (await eventos('institucion.logotipo_actualizado')).length;
    for (const m of maliciosos) {
      const e = await error(servicio.subirLogotipo(admin, v, subida('zz-malo.svg', 'image/svg+xml', Buffer.from(m))));
      expect(e.estado).toBe(400);
      expect(m.startsWith('<!DOCTYPE') ? ['firma-incoherente', 'svg-no-permitido'] : ['svg-no-permitido']).toContain(e.cuerpo.error);
    }
    expect(await version()).toBe(v);
    expect(await archivosEnDisco()).toBe(enDisco);
    expect(await eventos('institucion.logotipo_actualizado')).toHaveLength(eventosAntes);
  });

  it('rechaza TIFF y GIF (por extensión y también camuflados con extensión PNG), archivos dañados y la bomba de píxeles', async () => {
    const v = await version();
    const enDisco = await archivosEnDisco();
    const tiff = await sharp({ create: { width: 4, height: 4, channels: 3, background: '#f00' } }).tiff().toBuffer();
    const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
    expect((await error(servicio.subirLogotipo(admin, v, subida('zz.tiff', 'image/tiff', tiff)))).cuerpo.error).toBe('formato-no-permitido');
    expect((await error(servicio.subirLogotipo(admin, v, subida('zz.gif', 'image/gif', gif)))).cuerpo.error).toBe('formato-no-permitido');
    expect((await error(servicio.subirLogotipo(admin, v, subida('zz.png', 'image/png', tiff)))).cuerpo.error).toBe('firma-incoherente');
    expect((await error(servicio.subirLogotipo(admin, v, subida('zz.png', 'image/png', gif)))).cuerpo.error).toBe('firma-incoherente');
    const buena = await png(50, 50);
    expect((await error(servicio.subirLogotipo(admin, v, subida('zz.png', 'image/png', buena.subarray(0, 40))))).estado).toBe(400);
    expect((await error(servicio.subirLogotipo(admin, v, subida('zz.png', 'image/png', await png(5000, 5000))))).cuerpo.error).toBe('imagen-demasiado-grande');
    expect((await error(servicio.subirLogotipo(admin, v, undefined))).cuerpo.error).toBe('archivo-vacio');
    expect(await version()).toBe(v);
    expect(await archivosEnDisco()).toBe(enDisco);
  });

  it('más de 2 MB es 413 y no toca nada', async () => {
    const v = await version();
    const grande = Buffer.concat([await png(10, 10), Buffer.alloc(2 * 1024 * 1024)]);
    const e = await error(servicio.subirLogotipo(admin, v, subida('zz-grande.png', 'image/png', grande)));
    expect([e.estado, e.cuerpo.error]).toEqual([413, 'archivo-grande']);
    expect(await version()).toBe(v);
  });

  it('un archivo con amenaza se rechaza y audita archivo.amenaza_detectada; con ClamAV caído responde 503 sin cambios ni archivos', async () => {
    const v = await version();
    const enDisco = await archivosEnDisco();
    const analizar = jest.spyOn(archivos, 'analizar');
    analizar.mockResolvedValueOnce({ limpio: false, amenaza: 'Eicar-Test-Signature' });
    const amenazasAntes = await prisma.auditoria.count({ where: { accion: 'archivo.amenaza_detectada', actorId: admin.id, creadoEn: { gte: desde } } });
    const malo = await error(servicio.subirLogotipo(admin, v, subida('zz-eicar.png', 'image/png', await png(10, 10))));
    expect([malo.estado, malo.cuerpo.error]).toEqual([400, 'archivo-malicioso']);
    expect(await prisma.auditoria.count({ where: { accion: 'archivo.amenaza_detectada', actorId: admin.id, creadoEn: { gte: desde } } })).toBe(amenazasAntes + 1);

    analizar.mockRejectedValueOnce(new ServiceUnavailableException({ error: 'analisis-no-disponible', mensaje: 'no disponible' }));
    const caido = await error(servicio.subirLogotipo(admin, v, subida('zz-clamav.png', 'image/png', await png(10, 10))));
    expect([caido.estado, caido.cuerpo.error]).toEqual([503, 'analisis-no-disponible']);
    expect(await version()).toBe(v);
    expect(await archivosEnDisco()).toBe(enDisco);
    analizar.mockResolvedValue({ limpio: true });
  });

  it('subir con una versión obsoleta es 409 y no deja archivos escritos', async () => {
    const v = await version();
    const enDisco = await archivosEnDisco();
    const e = await error(servicio.subirLogotipo(admin, v - 1, subida('zz.png', 'image/png', await png(10, 10))));
    expect([e.estado, e.cuerpo.error]).toEqual([409, 'version-obsoleta']);
    expect(await archivosEnDisco()).toBe(enDisco);
  });

  it('la identidad para documentos trae el nombre, la unidad, el texto y el PNG vigentes', async () => {
    const f = await servicio.administracion();
    const identidad = (await servicio.identidadParaDocumentos())!;
    expect(identidad).toMatchObject({ nombre: f.nombre, unidad: f.unidad, textoDocumentos: f.textoDocumentos });
    expect(await sharp(identidad.logotipoPng!).metadata()).toMatchObject({ format: 'png' });
    await servicio.actualizarDatos(admin, datos({ version: f.version, nombre: 'Instituto Nuevo de Prueba', correo: 'contacto@posgrado.example', sitioWeb: 'https://posgrado.example', textoDocumentos: 'Pie de prueba' }));
    expect((await servicio.identidadParaDocumentos())?.nombre).toBe('Instituto Nuevo de Prueba');
  });

  it('si la lectura de la identidad falla, devuelve undefined y avisa (el documento sale sin identidad)', async () => {
    const aviso = jest.spyOn(servicio['logger'] as { warn: (m: string) => void }, 'warn').mockImplementation(() => undefined);
    const fila = jest.spyOn(prisma.configuracionInstitucional, 'findUniqueOrThrow').mockRejectedValueOnce(new Error('base caída'));
    expect(await servicio.identidadParaDocumentos()).toBeUndefined();
    expect(aviso).toHaveBeenCalledTimes(1);
    fila.mockRestore();
    aviso.mockRestore();
  });

  it('un sitio web con HTTPS en mayúsculas ya normalizado se guarda como https://', async () => {
    const f = await servicio.administracion();
    const dto = plainToInstance(ActualizarDatosDto, { version: f.version, nombre: 'Universidad de Prueba', sitioWeb: 'HTTPS://posgrado.example' });
    await servicio.actualizarDatos(admin, dto);
    expect((await servicio.administracion()).contacto.sitioWeb).toBe('https://posgrado.example');
  });

  it('un comprobante ya emitido conserva su checksum al cambiar el nombre y el logotipo (§3.1)', async () => {
    const m = await prisma.matricula.findFirst({ select: { comprobante: { select: { id: true, checksum: true, claveAlmacenamiento: true } } } });
    // Debe haber al menos una matrícula de demostración: si no, la prueba falla en vez de pasar sin comprobar nada.
    if (!m?.comprobante) throw new Error('No hay matrículas con comprobante en la base de datos de demostración.');
    const antes = { ...m.comprobante };
    const f = await servicio.administracion();
    await servicio.actualizarDatos(admin, datos({ version: f.version, nombre: 'Otro Nombre Más', correo: 'contacto@posgrado.example', sitioWeb: 'https://posgrado.example', textoDocumentos: 'Pie de prueba' }));
    const despues = await prisma.archivo.findUniqueOrThrow({ where: { id: antes.id }, select: { checksum: true, claveAlmacenamiento: true } });
    expect(despues).toEqual({ checksum: antes.checksum, claveAlmacenamiento: antes.claveAlmacenamiento });
  });

  it('retirar el logotipo vuelve a «sin logotipo», conserva los archivos, audita y deja el PNG como 404', async () => {
    let f = await prisma.configuracionInstitucional.findUniqueOrThrow({ where: { id: 'institucion' } });
    expect((await error(servicio.retirarLogotipo(admin, f.version - 1))).cuerpo.error).toBe('version-obsoleta');
    const vigente = f.logotipoVersion;
    const r = await servicio.retirarLogotipo(admin, f.version);
    expect(r.logotipo).toBeNull();
    expect((await servicio.publica()).logotipo).toBeNull();
    expect((await error(servicio.abrirLogotipo(vigente))).estado).toBe(404);
    expect((await servicio.identidadParaDocumentos())?.logotipoPng).toBeNull();
    expect(await prisma.archivo.count({ where: { id: { in: [f.logotipoId!, f.logotipoOriginalId!] } } })).toBe(2);
    const ev = (await eventos('institucion.logotipo_retirado')).at(-1)!;
    expect(ev.valorAnterior).toMatchObject({ archivoId: f.logotipoId, originalId: f.logotipoOriginalId });
    expect(ev.valorNuevo).toEqual({ logotipo: null });
    f = await prisma.configuracionInstitucional.findUniqueOrThrow({ where: { id: 'institucion' } });
    expect((await error(servicio.retirarLogotipo(admin, f.version))).cuerpo.error).toBe('sin-logotipo');
    // Re-subir da una versión de logotipo nueva (nunca se reutiliza una URL).
    const otra = await servicio.subirLogotipo(admin, f.version, subida('zz-otra.png', 'image/png', await png(64, 64)));
    await recordar();
    expect(otra.logotipo!.version).toBeGreaterThan(vigente);
  });

  it('colores (D-386): guardar, contraste insuficiente (400), versión obsoleta (409), sin cambios y restablecer, con auditoría', async () => {
    await prisma.configuracionInstitucional.update({ where: { id: 'institucion' }, data: { colorPrincipal: null, colorAcento: null } });
    let v = await version();
    const dto = (cambio: Record<string, unknown>) => ({ version: v, ...cambio }) as ActualizarColoresDto;
    const e400 = await error(servicio.actualizarColores(admin, dto({ colorPrincipal: '#ffff00' })));
    expect(e400.estado).toBe(400);
    expect(e400.cuerpo.error).toBe('contraste-insuficiente');
    expect((await error(servicio.actualizarColores(admin, { version: v - 1, colorPrincipal: '#0a3d62' } as ActualizarColoresDto))).cuerpo.error).toBe('version-obsoleta');
    expect(await version()).toBe(v);

    const r = await servicio.actualizarColores(admin, dto({ colorPrincipal: '#0a3d62', colorAcento: '#e0f2fe' }));
    expect(r.colores).toEqual({ principal: '#0a3d62', acento: '#e0f2fe' });
    expect((await servicio.publica()).colores).toEqual({ principal: '#0a3d62', acento: '#e0f2fe' });
    expect(r.version).toBe(v + 1);
    const ev = (await eventos('institucion.tema_actualizado')).at(-1)!;
    expect(ev.valorAnterior).toEqual({ colorPrincipal: null, colorAcento: null });
    expect(ev.valorNuevo).toEqual({ colorPrincipal: '#0a3d62', colorAcento: '#e0f2fe' });

    v = r.version;
    const igual = await servicio.actualizarColores(admin, dto({ colorPrincipal: '#0a3d62', colorAcento: '#e0f2fe' }));
    expect(igual.version).toBe(v);

    const res = await servicio.actualizarColores(admin, dto({}));
    expect(res.colores).toEqual({ principal: null, acento: null });
    const evr = (await eventos('institucion.tema_restaurado')).at(-1)!;
    expect(evr.valorAnterior).toEqual({ colorPrincipal: '#0a3d62', colorAcento: '#e0f2fe' });
    expect(evr.valorNuevo).toEqual({ colorPrincipal: null, colorAcento: null });
    await expect(prisma.configuracionInstitucional.update({ where: { id: 'institucion' }, data: { colorPrincipal: 'rojo' } })).rejects.toThrow();
  });

  it('la lista de comprobación de §18 refleja cada paso', async () => {
    const c = await servicio.configuracionInicial();
    expect(c.pasos.map((p) => p.clave)).toEqual(['informacion', 'facultades', 'programas', 'periodos', 'plantillas']);
    const cuentas = {
      facultades: await prisma.facultad.count({ where: { estado: 'activo' } }),
      programas: await prisma.programa.count({ where: { estado: 'activo' } }),
      periodos: await prisma.periodoAcademico.count(),
      plantillas: await prisma.plantillaCalificacion.count({ where: { estado: 'activa' } }),
    };
    for (const [clave, cantidad] of Object.entries(cuentas)) expect(c.pasos.find((p) => p.clave === clave)).toMatchObject({ cantidad, completo: cantidad > 0 });
    expect(c.completo).toBe(c.pasos.every((p) => p.completo));
    expect(c.pasos.find((p) => p.clave === 'informacion')!.ruta).toBe('/configuracion');
  });
});

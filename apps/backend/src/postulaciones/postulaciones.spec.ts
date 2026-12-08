import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { AlmacenamientoMemoria } from '../archivos/almacenamiento.js';
import { ArchivosService } from '../archivos/archivos.service.js';
import { nombreSeguro, validarContenido } from '../archivos/validacion.js';
import type { AuditoriaService } from '../auditoria/auditoria.service.js';
import type { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { MOTIVO_CIERRE, PostulacionesService } from './postulaciones.service.js';

const jest = import.meta.jest;
const postulante = { id: 'u-post', direccionIp: '::1' };
const coord = { id: 'u-coord', direccionIp: '::1' };

async function codigo(promesa: Promise<unknown>): Promise<string> {
  try {
    await promesa;
  } catch (e) {
    if (e instanceof BadRequestException || e instanceof ConflictException || e instanceof NotFoundException) {
      return (e.getResponse() as { error: string }).error;
    }
    throw e;
  }
  throw new Error('Se esperaba un error');
}

describe('validación de archivos (§15.3)', () => {
  const pdf = Buffer.from('%PDF-1.7\n...');
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);

  it('acepta formatos permitidos cuya firma coincide y guarda el MIME canónico', () => {
    expect(validarContenido('titulo.PDF', 'application/pdf', pdf)).toEqual({ ok: true, formato: 'pdf', tipoMime: 'application/pdf' });
    expect(validarContenido('foto.png', 'application/octet-stream', png)).toMatchObject({ ok: true, tipoMime: 'image/png' });
  });

  it('rechaza extensiones no permitidas, MIME incoherente y contenido disfrazado', () => {
    expect(validarContenido('script.exe', 'application/octet-stream', pdf)).toMatchObject({ error: 'formato-no-permitido' });
    expect(validarContenido('titulo.pdf', 'image/png', pdf)).toMatchObject({ error: 'tipo-incoherente' });
    expect(validarContenido('titulo.pdf', 'application/pdf', png)).toMatchObject({ error: 'firma-incoherente' });
    // Un ZIP cualquiera no pasa por un .docx.
    expect(validarContenido('cv.docx', '', Buffer.from('PK\u0003\u0004contenido'))).toMatchObject({ error: 'firma-incoherente' });
  });

  it('limpia el nombre: sin rutas ni caracteres de control', () => {
    expect(nombreSeguro('../../etc/passwd')).toBe('passwd');
    expect(nombreSeguro('C:\\Users\\a\\Título "final".pdf')).toBe('Título final.pdf');
  });
});

function vista(extra: Record<string, unknown> = {}) {
  return {
    id: 'p1',
    estado: 'borrador',
    creadoEn: new Date(),
    enviadaEn: null,
    motivoCorreccion: null,
    datosEnviados: null,
    convocatoria: {
      id: 'c1',
      nombre: 'Curso',
      estado: 'abierta',
      aperturaPostulaciones: new Date('2026-11-16T00:00:00Z'),
      cierrePostulaciones: new Date('2026-12-18T00:00:00Z'),
      diasRevision: 7,
      programa: { id: 'prog1', codigo: 'MGP', nombre: 'Gestión Pública' },
      requisitos: [
        { id: 'r1', obligatorio: true, variosArchivos: false, indicaciones: null, tipoDocumento: { nombre: 'Cédula', descripcion: null } },
        { id: 'r2', obligatorio: false, variosArchivos: true, indicaciones: null, tipoDocumento: { nombre: 'Carta', descripcion: null } },
      ],
    },
    postulante: { id: 'u-post', nombres: 'Ana', apellidos: 'Paz', correo: 'a@correo.example', telefono: '+593990000000', tipoIdentificacion: 'cedula', numeroIdentificacion: '9911111111' },
    documentos: [] as unknown[],
    historial: [],
    ...extra,
  };
}

const documento = (extra: Record<string, unknown> = {}) => ({
  id: 'd1',
  requisitoId: 'r1',
  estado: 'pendiente',
  enCorreccion: false,
  archivos: [{ archivo: { id: 'a1', nombreOriginal: 'cedula.pdf', tamano: 10, formato: 'pdf', subidoEn: new Date() } }],
  revisiones: [],
  ...extra,
});

function servicio() {
  const tx = {
    postulacion: { create: jest.fn(async () => ({ id: 'p1' })), updateMany: jest.fn(async () => ({ count: 1 })), delete: jest.fn() },
    historialPostulacion: { create: jest.fn(async () => ({ id: 'h1' })) },
    documentoPostulacion: { upsert: jest.fn(async () => ({ id: 'd1' })), update: jest.fn(), updateMany: jest.fn() },
    archivo: { create: jest.fn(async () => ({ id: 'a2' })), updateMany: jest.fn() },
    archivoDocumento: { create: jest.fn(), updateMany: jest.fn() },
    revisionDocumento: { create: jest.fn() },
    $queryRaw: jest.fn(async () => [{ id: 'c1', cupos: 5 }]),
    ofertaVacante: { count: jest.fn(async () => 0) },
  };
  const prisma = {
    postulacion: { findUnique: jest.fn(), findMany: jest.fn(async () => [] as unknown[]), findUniqueOrThrow: jest.fn() },
    convocatoria: { findUnique: jest.fn(), findMany: jest.fn(async () => [] as unknown[]) },
    usuario: { findUniqueOrThrow: jest.fn(async () => ({ nombres: 'Ana', fechaNacimiento: null })) },
    archivoDocumento: { findFirst: jest.fn() },
    $transaction: jest.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  const auditoria = { registrar: jest.fn(), resolverPrograma: jest.fn(async () => 'pg1') };
  const archivos = {
    preparar: jest.fn(async () => ({ claveAlmacenamiento: '2026/11/x', nombreOriginal: 'nuevo.pdf', tamano: 5, formato: 'pdf', tipoMime: 'application/pdf', checksum: 'a'.repeat(64) })),
    descartar: jest.fn(),
    abrir: jest.fn(),
  };
  const notificaciones = { emitir: jest.fn(async () => undefined) };
  const config = { get: () => 'America/Guayaquil' } as unknown as ConfigService;
  const s = new PostulacionesService(
    prisma as unknown as PrismaService,
    auditoria as unknown as AuditoriaService,
    archivos as unknown as ArchivosService,
    notificaciones as unknown as NotificacionesService,
    config,
  );
  return { s, prisma, tx, auditoria, archivos };
}

describe('PostulacionesService — postulante', () => {
  it('una sola postulación por convocatoria: si existe, devuelve la misma (§6.1)', async () => {
    const { s, prisma, tx } = servicio();
    prisma.postulacion.findUnique.mockResolvedValueOnce({ id: 'p1' }).mockResolvedValueOnce(vista());
    await expect(s.crear(postulante, 'c1')).resolves.toMatchObject({ id: 'p1' });
    expect(tx.postulacion.create).not.toHaveBeenCalled();
  });

  it('solo se postula a convocatorias abiertas', async () => {
    const { s, prisma } = servicio();
    prisma.postulacion.findUnique.mockResolvedValueOnce(null);
    prisma.convocatoria.findUnique.mockResolvedValueOnce({ estado: 'programada', nombre: 'X' });
    await expect(codigo(s.crear(postulante, 'c1'))).resolves.toBe('convocatoria-no-abierta');
  });

  it('una cuenta inactiva o anonimizada no crea postulaciones (D-405, D-411)', async () => {
    for (const fila of [{ estado: 'inactivo', anonimizado_en: null }, { estado: 'activo', anonimizado_en: new Date() }, undefined]) {
      const { s, prisma, tx } = servicio();
      prisma.postulacion.findUnique.mockResolvedValueOnce(null);
      prisma.convocatoria.findUnique.mockResolvedValueOnce({ estado: 'abierta', nombre: 'X' });
      tx.$queryRaw.mockResolvedValueOnce(fila ? [fila] : []);
      await expect(codigo(s.crear(postulante, 'c1'))).resolves.toBe('cuenta-no-disponible');
      expect(tx.postulacion.create).not.toHaveBeenCalled();
    }
  });

  it('una cuenta activa y sin anonimizar crea la postulación', async () => {
    const { s, prisma, tx } = servicio();
    prisma.postulacion.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(vista());
    prisma.convocatoria.findUnique.mockResolvedValueOnce({ estado: 'abierta', nombre: 'X' });
    tx.$queryRaw.mockResolvedValueOnce([{ estado: 'activo', anonimizado_en: null }]);
    await expect(s.crear(postulante, 'c1')).resolves.toMatchObject({ id: 'p1' });
    expect(tx.postulacion.create).toHaveBeenCalled();
  });

  it('una postulación ajena es «no encontrada»', async () => {
    const { s, prisma } = servicio();
    prisma.postulacion.findUnique.mockResolvedValue(vista());
    await expect(codigo(s.miPostulacion('otra-persona', 'p1'))).resolves.toBe('no-encontrado');
  });

  it('no se envía sin los documentos obligatorios; al enviar guarda los datos y la fecha', async () => {
    const { s, prisma, tx } = servicio();
    prisma.postulacion.findUnique.mockResolvedValue(vista());
    await expect(codigo(s.enviar(postulante, 'p1'))).resolves.toBe('faltan-documentos');

    prisma.postulacion.findUnique.mockResolvedValue(vista({ documentos: [documento()] }));
    await s.enviar(postulante, 'p1');
    expect(tx.postulacion.updateMany).toHaveBeenCalledWith({
      where: { id: 'p1', estado: 'borrador' },
      data: expect.objectContaining({ estado: 'recibida', enviadaEn: expect.any(Date), datosEnviados: expect.objectContaining({ nombres: 'Ana' }) }),
    });
    expect(tx.historialPostulacion.create).toHaveBeenCalledWith({ data: expect.objectContaining({ estadoAnterior: 'borrador', estadoNuevo: 'recibida' }) });
  });

  it('un requisito de un solo archivo reemplaza al anterior y lo conserva como versión (§15.5)', async () => {
    const { s, prisma, tx } = servicio();
    prisma.postulacion.findUnique.mockResolvedValue(vista({ documentos: [documento()] }));
    await s.subirArchivo(postulante, 'p1', 'r1', undefined);
    expect(tx.archivoDocumento.updateMany).toHaveBeenCalledWith({
      where: { documentoId: 'd1', archivoId: { in: ['a1'] }, vigente: true },
      data: { vigente: false, retiradoEn: expect.any(Date) },
    });
    expect(tx.archivo.updateMany).toHaveBeenCalledWith({ where: { id: { in: ['a1'] }, estado: 'activo' }, data: { estado: 'archivado' } });
    expect(tx.archivoDocumento.create).toHaveBeenCalledWith({ data: { documentoId: 'd1', archivoId: 'a2' } });
  });

  it('si falla la transacción, descarta el contenido recién guardado', async () => {
    const { s, prisma, tx, archivos } = servicio();
    prisma.postulacion.findUnique.mockResolvedValue(vista());
    tx.archivo.create.mockRejectedValueOnce(new Error('falla'));
    await expect(s.subirArchivo(postulante, 'p1', 'r1', undefined)).rejects.toThrow('falla');
    expect(archivos.descartar).toHaveBeenCalledWith('2026/11/x');
  });

  it('enviada, solo cambia los documentos habilitados para corrección (§6.4)', async () => {
    const { s, prisma } = servicio();
    prisma.postulacion.findUnique.mockResolvedValue(vista({ estado: 'recibida', documentos: [documento()] }));
    await expect(codigo(s.subirArchivo(postulante, 'p1', 'r1', undefined))).resolves.toBe('no-editable');
    prisma.postulacion.findUnique.mockResolvedValue(vista({ estado: 'pendiente_correccion', documentos: [documento()] }));
    await expect(codigo(s.subirArchivo(postulante, 'p1', 'r1', undefined))).resolves.toBe('no-editable');
    prisma.postulacion.findUnique.mockResolvedValue(vista({ estado: 'pendiente_correccion', documentos: [documento({ enCorreccion: true })] }));
    await expect(s.subirArchivo(postulante, 'p1', 'r1', undefined)).resolves.toBeDefined();
  });

  it('una enviada no se descarta (D-030)', async () => {
    const { s, prisma } = servicio();
    prisma.postulacion.findUnique.mockResolvedValue(vista({ estado: 'recibida' }));
    await expect(codigo(s.descartar(postulante, 'p1'))).resolves.toBe('ya-enviada');
  });
});

describe('PostulacionesService — revisión', () => {
  it('el coordinador no ve postulaciones de otros programas, ni nadie ve borradores', async () => {
    const { s, prisma } = servicio();
    prisma.postulacion.findUnique.mockResolvedValue(vista({ estado: 'recibida' }));
    await expect(codigo(s.buscar('p1', ['otro']))).resolves.toBe('no-encontrado');
    prisma.postulacion.findUnique.mockResolvedValue(vista());
    await expect(codigo(s.buscar('p1'))).resolves.toBe('no-encontrado');
  });

  it('rechazar exige observación; la primera revisión pasa a En revisión', async () => {
    const { s, prisma, tx } = servicio();
    prisma.postulacion.findUnique.mockResolvedValue(vista({ estado: 'recibida', documentos: [documento()] }));
    await expect(codigo(s.revisarDocumento(coord, 'p1', 'd1', 'rechazado', ' '))).resolves.toBe('observacion-obligatoria');
    await s.revisarDocumento(coord, 'p1', 'd1', 'aprobado', undefined);
    expect(tx.revisionDocumento.create).toHaveBeenCalledWith({ data: { documentoId: 'd1', resultado: 'aprobado', observacion: null, revisorId: 'u-coord' } });
    expect(tx.postulacion.updateMany).toHaveBeenCalledWith({ where: { id: 'p1', estado: 'recibida' }, data: { estado: 'en_revision', actualizadoEn: expect.any(Date) } });
  });

  it('validar exige todos los obligatorios aprobados (D-051)', async () => {
    const { s, prisma, tx } = servicio();
    prisma.postulacion.findUnique.mockResolvedValue(vista({ estado: 'en_revision', documentos: [documento()] }));
    await expect(codigo(s.validar(coord, 'p1'))).resolves.toBe('documentos-sin-aprobar');
    prisma.postulacion.findUnique.mockResolvedValue(vista({ estado: 'en_revision', documentos: [documento({ estado: 'aprobado' })] }));
    await s.validar(coord, 'p1');
    expect(tx.postulacion.updateMany).toHaveBeenCalledWith({ where: { id: 'p1', estado: 'en_revision' }, data: { estado: 'validada', actualizadoEn: expect.any(Date), validadaEn: expect.any(Date) } });
  });

  it('solicitar corrección habilita solo los documentos indicados', async () => {
    const { s, prisma, tx } = servicio();
    prisma.postulacion.findUnique.mockResolvedValue(vista({ estado: 'en_revision', documentos: [documento()] }));
    await expect(codigo(s.solicitarCorreccion(coord, 'p1', ['ajeno'], 'Documento ilegible'))).resolves.toBe('documentos-invalidos');
    await s.solicitarCorreccion(coord, 'p1', ['d1'], 'Documento ilegible');
    expect(tx.documentoPostulacion.updateMany).toHaveBeenCalledWith({ where: { id: { in: ['d1'] } }, data: { enCorreccion: true } });
    expect(tx.postulacion.updateMany).toHaveBeenCalledWith({
      where: { id: 'p1', estado: 'en_revision' },
      data: { estado: 'pendiente_correccion', actualizadoEn: expect.any(Date), motivoCorreccion: 'Documento ilegible' },
    });
  });

  it('no admitir solo vale para pendientes de revisión: una validada se decide en admisiones', async () => {
    const { s, prisma, tx } = servicio();
    for (const estado of ['validada', 'lista_espera', 'admitida', 'no_admitida']) {
      prisma.postulacion.findUnique.mockResolvedValue(vista({ estado }));
      await expect(codigo(s.noAdmitir(coord, 'p1', 'Sin motivo válido'))).resolves.toBe(estado === 'validada' ? 'usar-admisiones' : 'cambio-no-permitido');
    }
    expect(tx.postulacion.updateMany).not.toHaveBeenCalled();
    for (const estado of ['recibida', 'en_revision', 'pendiente_correccion']) {
      prisma.postulacion.findUnique.mockResolvedValue(vista({ estado }));
      await s.noAdmitir(coord, 'p1', 'No cumple el perfil');
      expect(tx.postulacion.updateMany).toHaveBeenLastCalledWith({ where: { id: 'p1', estado }, data: expect.objectContaining({ estado: 'no_admitida' }) });
    }
  });

  it('D-058: al vencer la revisión, la lista de espera con una oferta pendiente se salta', async () => {
    const { s, prisma, tx } = servicio();
    prisma.convocatoria.findMany.mockResolvedValue([{ id: 'c1', cierrePostulaciones: new Date('2026-12-18T00:00:00Z'), diasRevision: 7 }]);
    prisma.postulacion.findMany.mockResolvedValue([{ id: 'p1', estado: 'lista_espera' }]);
    tx.ofertaVacante.count.mockResolvedValue(1);
    await expect(s.cerrarRevisionesVencidas(new Date('2026-12-26T12:00:00Z'))).resolves.toBe(0);
    expect(tx.$queryRaw).toHaveBeenCalled();
    expect(tx.postulacion.updateMany).not.toHaveBeenCalled();
    tx.ofertaVacante.count.mockResolvedValue(0);
    await expect(s.cerrarRevisionesVencidas(new Date('2026-12-26T12:00:00Z'))).resolves.toBe(1);
  });

  it('D-034: al vencer la revisión adicional, las pendientes pasan a No admitida sin actor', async () => {
    const { s, prisma, tx, auditoria } = servicio();
    // Cierre 18/12 + 7 días: el 26/12 ya venció; el 25/12 todavía no.
    prisma.convocatoria.findMany.mockResolvedValue([{ id: 'c1', cierrePostulaciones: new Date('2026-12-18T00:00:00Z'), diasRevision: 7 }]);
    prisma.postulacion.findMany.mockResolvedValue([{ id: 'p1', estado: 'en_revision' }]);
    await expect(s.cerrarRevisionesVencidas(new Date('2026-12-25T20:00:00Z'))).resolves.toBe(0);
    await expect(s.cerrarRevisionesVencidas(new Date('2026-12-26T12:00:00Z'))).resolves.toBe(1);
    expect(tx.historialPostulacion.create).toHaveBeenCalledWith({
      data: { postulacionId: 'p1', estadoAnterior: 'en_revision', estadoNuevo: 'no_admitida', motivo: MOTIVO_CIERRE },
    });
    expect(auditoria.registrar).toHaveBeenCalledWith(expect.objectContaining({ actorId: null, accion: 'postulacion.no_admitida_automatica' }), tx);
  });
});

describe('PostulacionesService — descarga de documentos (D-313)', () => {
  function conAlmacenamiento(estado: string) {
    const almacenamiento = new AlmacenamientoMemoria();
    void almacenamiento.guardar('k', Buffer.from('x'));
    const auditoria = { registrar: jest.fn(async () => undefined) };
    const archivosReal = new ArchivosService({ get: () => undefined } as unknown as ConfigService, auditoria as unknown as AuditoriaService, almacenamiento);
    const prisma = { archivoDocumento: { findFirst: jest.fn(async () => ({ archivo: { id: 'a1', claveAlmacenamiento: 'k', nombreOriginal: 'd.pdf', tipoMime: 'application/pdf', tamano: 1, estado, subidoPorId: 'u-post' } })) } };
    const s = new PostulacionesService(prisma as unknown as PrismaService, auditoria as unknown as AuditoriaService, archivosReal, { emitir: jest.fn() } as unknown as NotificacionesService, { get: () => 'America/Guayaquil' } as unknown as ConfigService);
    jest.spyOn(s as never, 'miPostulacion').mockResolvedValue({ id: 'p1', convocatoria: { programa: { id: 'pg1' } } } as never);
    jest.spyOn(s as never, 'buscar').mockResolvedValue({ id: 'p1', convocatoria: { programa: { id: 'pg1' } } } as never);
    return { s, auditoria };
  }

  it('el postulante con sus documentos no se audita; la gestión sí', async () => {
    const { s, auditoria } = conAlmacenamiento('activo');
    (await s.archivoParaDescargar('u-post', 'p1', 'a1', { postulante: true })).contenido.destroy();
    expect(auditoria.registrar).not.toHaveBeenCalled();
    (await s.archivoParaDescargar('u-coord', 'p1', 'a1', { postulante: false })).contenido.destroy();
    expect(auditoria.registrar).toHaveBeenCalledWith(expect.objectContaining({ actorId: 'u-coord', accion: 'archivo.descargado', recursoId: 'a1', valorNuevo: { postulacionId: 'p1' } }));
  });

  it('un archivo en cuarentena es un 404 para el postulante y para la gestión', async () => {
    const { s, auditoria } = conAlmacenamiento('en_cuarentena');
    await expect(codigo(s.archivoParaDescargar('u-post', 'p1', 'a1', { postulante: true }))).resolves.toBe('no-encontrado');
    await expect(codigo(s.archivoParaDescargar('u-coord', 'p1', 'a1', { postulante: false }))).resolves.toBe('no-encontrado');
    expect(auditoria.registrar).not.toHaveBeenCalled();
  });
});

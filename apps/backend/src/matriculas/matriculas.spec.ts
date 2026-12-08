import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { Readable } from 'node:stream';
import type { ArchivosService } from '../archivos/archivos.service.js';
import type { AuditoriaService } from '../auditoria/auditoria.service.js';
import { Prisma } from '../generated/prisma/client.js';
import type { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { nuevoCodigo } from './comprobante.js';
import { MatriculasService } from './matriculas.service.js';

const jest = import.meta.jest;
const admin = { id: 'u-admin', direccionIp: '::1' };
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

const postulacion = (extra: Record<string, unknown> = {}) => ({
  id: 'p1',
  estado: 'admitida',
  convocatoriaId: 'c1',
  postulanteId: 'u-est',
  postulante: { nombres: 'Valeria', apellidos: 'Gutiérrez Ramos', numeroIdentificacion: '9900000009' },
  convocatoria: { nombre: 'Curso 2026-II', programaId: 'prog1', programa: { nombre: 'Maestría en Gestión Pública' } },
  ...extra,
});

const fila = (extra: Record<string, unknown> = {}) => ({
  id: 'm1',
  codigo: 'ABCDEFGHJKMNPQRS',
  estado: 'vigente',
  postulacionId: 'p1',
  matriculadaEn: new Date('2026-12-02T03:30:00Z'),
  retiradaEn: null,
  motivoRetiro: null,
  finalizadaEn: null,
  convocatoria: { id: 'c1', nombre: 'Curso 2026-II', estado: 'en_curso', programa: { id: 'prog1', codigo: 'MGP', nombre: 'Maestría en Gestión Pública' } },
  estudiante: { nombres: 'Valeria', apellidos: 'Gutiérrez Ramos', correo: 'valeria@correo.example', numeroIdentificacion: '9900000009' },
  responsable: { nombres: 'Ricardo', apellidos: 'Salazar' },
  retiradaPor: null,
  ...extra,
});

function servicio() {
  const llamadas: string[] = [];
  const tx = {
    $queryRaw: jest.fn(async (...a: unknown[]) => {
      llamadas.push(`raw:${(a[0] as string[]).join('?')}`);
      return [{ id: 'c1', cupos: 5 }];
    }),
    postulacion: {
      findUnique: jest.fn(async () => {
        llamadas.push('postulacion.findUnique');
        return { estado: 'admitida' } as { estado: string } | null;
      }),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    asignacionCupo: {
      findFirst: jest.fn(async () => ({ id: 'a1' }) as { id: string } | null),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    convocatoria: { findUnique: jest.fn(async () => ({ estado: 'en_curso' }) as { estado: string } | null) },
    matricula: {
      findUnique: jest.fn(async () => null as { id: string } | null),
      create: jest.fn(async () => ({ id: 'm1' })),
      updateMany: jest.fn(async () => ({ count: 1 })),
      findMany: jest.fn(async () => [] as { id: string }[]),
    },
    archivo: { create: jest.fn(async () => ({ id: 'ar1' })) },
    historialMatricula: { create: jest.fn() },
    pertenenciaGrupo: { findMany: jest.fn(async () => [] as unknown[]), updateMany: jest.fn(async () => ({ count: 1 })) },
  };
  const cierres: string[] = [];
  const prisma = {
    postulacion: { findUnique: jest.fn(async () => postulacion() as Record<string, unknown> | null) },
    convocatoria: { findUnique: jest.fn(async () => ({ id: 'c1', nombre: 'Curso 2026-II', estado: 'en_curso', programa: { id: 'prog1', codigo: 'MGP', nombre: 'MGP' } }) as Record<string, unknown> | null) },
    matricula: {
      findUnique: jest.fn(async () => fila() as Record<string, unknown> | null),
      findMany: jest.fn(async () => [] as unknown[]),
      findFirst: jest.fn(async () => null as Record<string, unknown> | null),
    },
    asignacionCupo: { findMany: jest.fn(async () => [] as unknown[]) },
    historialMatricula: { findMany: jest.fn(async () => [] as unknown[]) },
    $transaction: jest.fn(async (fn: (t: typeof tx) => Promise<unknown>) => {
      try {
        const r = await fn(tx);
        cierres.push('commit');
        return r;
      } catch (e) {
        cierres.push('rollback');
        throw e;
      }
    }),
  };
  const auditoria = { registrar: jest.fn(async (..._a: unknown[]) => undefined) };
  const archivos = {
    guardarGenerado: jest.fn(async () => ({
      claveAlmacenamiento: '2026/12/clave',
      nombreOriginal: 'comprobante.pdf',
      tamano: 100,
      formato: 'pdf',
      tipoMime: 'application/pdf',
      checksum: 'abc',
    })),
    descartar: jest.fn(async () => undefined),
    abrir: jest.fn(async () => Readable.from(['x'])),
  };
  const notificaciones = { emitir: jest.fn(async () => undefined) };
  const config = { get: (k: string) => (k === 'URL_FRONTEND' ? 'http://localhost:3000' : 'America/Guayaquil') } as unknown as ConfigService;
  const s = new MatriculasService(prisma as unknown as PrismaService, auditoria as unknown as AuditoriaService, archivos as unknown as ArchivosService, notificaciones as unknown as NotificacionesService, config);
  return { s, prisma, tx, auditoria, archivos, llamadas, cierres };
}

describe('MatriculasService — registro (D-067, D-071, D-072)', () => {
  // Cada registro genera el comprobante PDF real (pdfkit); con las suites en paralelo
  // puede pasar de los 5 s por defecto y fallar de forma intermitente.
  jest.setTimeout(30_000);

  it('bloquea la convocatoria (FOR UPDATE) antes de volver a leer la postulación', async () => {
    const { s, llamadas } = servicio();
    await s.registrar(admin, 'p1');
    expect(llamadas[0]).toMatch(/^raw:.*FOR UPDATE/);
    expect(llamadas.indexOf('postulacion.findUnique')).toBeGreaterThan(0);
  });

  it('el administrador registra: responsable = actor, con historial y auditoría en la misma transacción', async () => {
    const { s, tx, auditoria, archivos, cierres } = servicio();
    const vista = await s.registrar(admin, 'p1');
    expect(tx.matricula.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        postulacionId: 'p1',
        convocatoriaId: 'c1',
        estudianteId: 'u-est',
        asignacionCupoId: 'a1',
        responsableId: 'u-admin',
        comprobanteId: 'ar1',
        codigo: expect.stringMatching(/^[0-9A-HJKMNP-TV-Z]{16}$/),
      }),
      select: { id: true },
    });
    expect(tx.archivo.create).toHaveBeenCalledWith({ data: expect.objectContaining({ subidoPorId: 'u-admin', formato: 'pdf' }), select: { id: true } });
    expect(tx.historialMatricula.create).toHaveBeenCalledWith({ data: { matriculaId: 'm1', estadoAnterior: null, estadoNuevo: 'vigente', actorId: 'u-admin' } });
    expect(auditoria.registrar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'matricula.registrada', recursoId: 'm1', actorId: 'u-admin' }), tx);
    expect(archivos.descartar).not.toHaveBeenCalled();
    expect(cierres).toEqual(['commit']);
    expect(vista.codigo).toBe('ABCD-EFGH-JKMN-PQRS');
  });

  it('el comprobante se guarda antes de la transacción', async () => {
    const { s, archivos, prisma } = servicio();
    await s.registrar(admin, 'p1');
    expect(archivos.guardarGenerado.mock.invocationCallOrder[0]).toBeLessThan(prisma.$transaction.mock.invocationCallOrder[0]!);
    const [pdf, nombre, tipo] = archivos.guardarGenerado.mock.calls[0] as unknown as [Buffer, string, string];
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(nombre).toMatch(/\.pdf$/);
    expect(tipo).toBe('application/pdf');
  });

  it('el coordinador registra en su programa y recibe «no encontrada» en otro', async () => {
    const { s, archivos } = servicio();
    await expect(codigo(s.registrar(coord, 'p1', ['otro']))).resolves.toBe('no-encontrado');
    expect(archivos.guardarGenerado).not.toHaveBeenCalled();
    await expect(s.registrar(coord, 'p1', ['prog1'])).resolves.toBeDefined();
  });

  it('una postulación que no está admitida da 409 y no genera archivo', async () => {
    const { s, prisma, archivos } = servicio();
    prisma.postulacion.findUnique.mockResolvedValue(postulacion({ estado: 'lista_espera' }));
    await expect(codigo(s.registrar(admin, 'p1'))).resolves.toBe('no-admitida');
    expect(archivos.guardarGenerado).not.toHaveBeenCalled();
  });

  it('si dejó de estar admitida mientras esperaba el bloqueo, 409 y se descarta el archivo', async () => {
    const { s, tx, archivos, cierres } = servicio();
    tx.postulacion.findUnique.mockResolvedValue({ estado: 'no_admitida' });
    await expect(codigo(s.registrar(admin, 'p1'))).resolves.toBe('no-admitida');
    expect(archivos.descartar).toHaveBeenCalledWith('2026/12/clave');
    expect(cierres).toEqual(['rollback']);
    expect(tx.matricula.create).not.toHaveBeenCalled();
  });

  it('con la asignación de cupo liberada, 409', async () => {
    const { s, tx, archivos } = servicio();
    tx.asignacionCupo.findFirst.mockResolvedValue(null);
    await expect(codigo(s.registrar(admin, 'p1'))).resolves.toBe('sin-cupo-vigente');
    expect(tx.asignacionCupo.findFirst).toHaveBeenCalledWith({ where: { postulacionId: 'p1', liberadaEn: null }, select: { id: true } });
    expect(archivos.descartar).toHaveBeenCalled();
  });

  it('D-072: solo con la convocatoria en Preparación o En curso', async () => {
    for (const estado of ['abierta', 'cerrada', 'suspendida', 'cancelada', 'programada', 'borrador']) {
      const { s, tx } = servicio();
      tx.convocatoria.findUnique.mockResolvedValue({ estado });
      await expect(codigo(s.registrar(admin, 'p1'))).resolves.toBe('convocatoria-no-admite');
      expect(tx.matricula.create).not.toHaveBeenCalled();
    }
    for (const estado of ['preparacion', 'en_curso']) {
      const { s, tx } = servicio();
      tx.convocatoria.findUnique.mockResolvedValue({ estado });
      await expect(s.registrar(admin, 'p1')).resolves.toBeDefined();
    }
  });

  it('D-071: si ya hay matrícula, 409', async () => {
    const { s, tx } = servicio();
    tx.matricula.findUnique.mockResolvedValue({ id: 'm0' });
    await expect(codigo(s.registrar(admin, 'p1'))).resolves.toBe('ya-matriculada');
  });

  it('un choque con el índice único (P2002) se traduce a 409 y se descarta el archivo', async () => {
    const { s, tx, archivos } = servicio();
    tx.matricula.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('Unique', { code: 'P2002', clientVersion: 'x' }));
    await expect(codigo(s.registrar(admin, 'p1'))).resolves.toBe('ya-matriculada');
    expect(archivos.descartar).toHaveBeenCalledWith('2026/12/clave');
  });

  it('un error inesperado también descarta el archivo y se propaga', async () => {
    const { s, tx, archivos } = servicio();
    tx.historialMatricula.create.mockRejectedValue(new Error('caída'));
    await expect(s.registrar(admin, 'p1')).rejects.toThrow('caída');
    expect(archivos.descartar).toHaveBeenCalledWith('2026/12/clave');
  });

  it('si la relectura falla tras confirmar la transacción, no se descarta el comprobante', async () => {
    const { s, prisma, archivos, cierres } = servicio();
    prisma.matricula.findUnique.mockRejectedValue(new Error('lectura caída'));
    await expect(s.registrar(admin, 'p1')).rejects.toThrow('lectura caída');
    expect(cierres).toEqual(['commit']);
    expect(archivos.descartar).not.toHaveBeenCalled();
  });
});

describe('MatriculasService — retiro (D-065, D-073)', () => {
  it('el motivo es obligatorio', async () => {
    const { s, tx } = servicio();
    await expect(codigo(s.retirar(admin, 'm1', '  '))).resolves.toBe('motivo-obligatorio');
    expect(tx.matricula.updateMany).not.toHaveBeenCalled();
  });

  it('retira solo si sigue vigente, con fecha, motivo, historial y auditoría', async () => {
    const { s, tx, auditoria } = servicio();
    await s.retirar(admin, 'm1', ' Razones personales ');
    expect(tx.matricula.updateMany).toHaveBeenCalledWith({
      where: { id: 'm1', estado: 'vigente' },
      data: { estado: 'retirada', retiradaEn: expect.any(Date), motivoRetiro: 'Razones personales', retiradaPorId: 'u-admin' },
    });
    expect(tx.historialMatricula.create).toHaveBeenCalledWith({
      data: { matriculaId: 'm1', estadoAnterior: 'vigente', estadoNuevo: 'retirada', actorId: 'u-admin', motivo: 'Razones personales' },
    });
    expect(auditoria.registrar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'matricula.retirada', motivo: 'Razones personales' }), tx);
  });

  it('una matrícula retirada o finalizada (count ≠ 1) da 409 y no escribe historial', async () => {
    const { s, tx, auditoria } = servicio();
    tx.matricula.updateMany.mockResolvedValue({ count: 0 });
    await expect(codigo(s.retirar(admin, 'm1', 'Motivo'))).resolves.toBe('matricula-no-vigente');
    expect(tx.historialMatricula.create).not.toHaveBeenCalled();
    expect(auditoria.registrar).not.toHaveBeenCalled();
  });

  it('D-071: el retiro no toca cupos ni postulaciones', async () => {
    const { s, tx } = servicio();
    expect(Object.keys(tx)).not.toContain('ofertaVacante');
    await s.retirar(admin, 'm1', 'Motivo');
    expect(tx.asignacionCupo.findFirst).not.toHaveBeenCalled();
    expect(tx.asignacionCupo.update).not.toHaveBeenCalled();
    expect(tx.asignacionCupo.updateMany).not.toHaveBeenCalled();
    expect(tx.postulacion.update).not.toHaveBeenCalled();
    expect(tx.postulacion.updateMany).not.toHaveBeenCalled();
  });

  it('el coordinador retira en su programa; en otro, «no encontrada»', async () => {
    const { s } = servicio();
    await expect(codigo(s.retirar(coord, 'm1', 'Motivo', ['otro']))).resolves.toBe('no-encontrado');
    await expect(s.retirar(coord, 'm1', 'Motivo', ['prog1'])).resolves.toBeDefined();
  });
});

describe('MatriculasService — cancelación de convocatoria (D-075)', () => {
  it('retira las vigentes con motivo, historial y auditoría, sin tocar cupos ni postulaciones', async () => {
    const { s, tx, auditoria } = servicio();
    tx.matricula.findMany.mockResolvedValue([{ id: 'm1', convocatoria: { programaId: 'prog1' } }, { id: 'm2', convocatoria: { programaId: 'prog1' } }]);
    tx.matricula.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    expect(await s.retirarVigentesPorCancelacion(tx as never, 'c1', 'u-admin', '::1')).toBe(1);
    expect(tx.matricula.updateMany).toHaveBeenCalledWith({
      where: { id: 'm1', estado: 'vigente' },
      data: { estado: 'retirada', retiradaEn: expect.any(Date), motivoRetiro: 'Convocatoria cancelada', retiradaPorId: 'u-admin' },
    });
    expect(tx.historialMatricula.create).toHaveBeenCalledTimes(1);
    expect(tx.historialMatricula.create).toHaveBeenCalledWith({
      data: { matriculaId: 'm1', estadoAnterior: 'vigente', estadoNuevo: 'retirada', actorId: 'u-admin', motivo: 'Convocatoria cancelada' },
    });
    expect(auditoria.registrar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'matricula.retirada', recursoId: 'm1', programaId: 'prog1', motivo: 'Convocatoria cancelada' }), tx);
    expect(tx.asignacionCupo.updateMany).not.toHaveBeenCalled();
    expect(tx.postulacion.updateMany).not.toHaveBeenCalled();
  });
});

describe('MatriculasService — cierre de convocatoria (D-069)', () => {
  it('finaliza las vigentes con historial y auditoría, sin actor de sesión ajeno', async () => {
    const { s, tx, auditoria } = servicio();
    tx.matricula.findMany.mockResolvedValue([{ id: 'm1', convocatoria: { programaId: 'prog1' } }, { id: 'm2', convocatoria: { programaId: 'prog1' } }]);
    const n = await s.finalizarVigentes(tx as never, 'c1', 'u-admin', '::1');
    expect(n).toBe(2);
    expect(tx.matricula.updateMany).toHaveBeenCalledWith({ where: { id: 'm1', estado: 'vigente' }, data: { estado: 'finalizada', finalizadaEn: expect.any(Date) } });
    expect(tx.historialMatricula.create).toHaveBeenCalledTimes(2);
    expect(auditoria.registrar).toHaveBeenCalledTimes(2);
    expect(auditoria.registrar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'matricula.finalizada', recursoId: 'm2', programaId: 'prog1' }), tx);
  });

  it('si una cambió entretanto (count 0) no se cuenta ni se audita', async () => {
    const { s, tx, auditoria } = servicio();
    tx.matricula.findMany.mockResolvedValue([{ id: 'm1', convocatoria: { programaId: 'prog1' } }]);
    tx.matricula.updateMany.mockResolvedValue({ count: 0 });
    expect(await s.finalizarVigentes(tx as never, 'c1', 'u-admin')).toBe(0);
    expect(auditoria.registrar).not.toHaveBeenCalled();
  });
});

describe('MatriculasService — verificación pública (D-066, D-074)', () => {
  it('devuelve exactamente valido, estado, programa, convocatoria y fechaMatricula (DD/MM/AAAA)', async () => {
    const { s, prisma } = servicio();
    prisma.matricula.findUnique.mockResolvedValue({
      estado: 'vigente',
      matriculadaEn: new Date('2026-12-02T03:30:00Z'),
      convocatoria: { nombre: 'Curso 2026-II', programa: { nombre: 'Maestría en Gestión Pública' } },
      // Si la consulta trajera datos personales, no deben salir.
      estudiante: { nombres: 'Valeria', numeroIdentificacion: '9900000009' },
    });
    const r = await s.verificar('abcd-efgh-jkmn-pqrs');
    expect(Object.keys(r).sort()).toEqual(['convocatoria', 'estado', 'fechaMatricula', 'programa', 'valido']);
    expect(r).toEqual({ valido: true, estado: 'vigente', programa: 'Maestría en Gestión Pública', convocatoria: 'Curso 2026-II', fechaMatricula: '01/12/2026' });
    expect(prisma.matricula.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { codigo: 'ABCDEFGHJKMNPQRS' } }));
    const { select } = prisma.matricula.findUnique.mock.calls[0]![0] as unknown as { select: Record<string, unknown> };
    expect(Object.keys(select)).not.toContain('estudiante');
  });

  it('un código inexistente o mal formado da el mismo 404 y el mal formado ni consulta', async () => {
    const { s, prisma } = servicio();
    prisma.matricula.findUnique.mockResolvedValue(null);
    await expect(codigo(s.verificar(nuevoCodigo()))).resolves.toBe('no-encontrado');
    prisma.matricula.findUnique.mockClear();
    for (const malo of ['', 'corto', "'; DROP TABLE matriculas;--", 'U'.repeat(16), 'A'.repeat(200)]) {
      await expect(codigo(s.verificar(malo))).resolves.toBe('no-encontrado');
    }
    expect(prisma.matricula.findUnique).not.toHaveBeenCalled();
  });
});

describe('MatriculasService — estudiante', () => {
  it('el comprobante de una matrícula ajena es «no encontrada»', async () => {
    const { s, prisma } = servicio();
    await expect(codigo(s.miComprobante('u-otro', 'm1'))).resolves.toBe('no-encontrado');
    expect(prisma.matricula.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'm1', estudianteId: 'u-otro' } }));
  });

  it('el comprobante propio se entrega', async () => {
    const { s, prisma, archivos } = servicio();
    prisma.matricula.findFirst.mockResolvedValue({ id: 'm1', convocatoria: { programaId: 'pg1' }, comprobante: { id: 'a1', claveAlmacenamiento: 'k', nombreOriginal: 'c.pdf', tipoMime: 'application/pdf', tamano: 10, estado: 'activo', subidoPorId: 'u-admin' } });
    const d = await s.miComprobante('u-est', 'm1');
    expect(archivos.abrir).toHaveBeenCalledWith(expect.objectContaining({ claveAlmacenamiento: 'k' }), expect.objectContaining({ actorId: 'u-est', auditar: false }));
    expect(d).toMatchObject({ nombreOriginal: 'c.pdf', tipoMime: 'application/pdf', tamano: 10 });
    expect(d).not.toHaveProperty('claveAlmacenamiento');
  });

  it('solo lista las matrículas propias', async () => {
    const { s, prisma } = servicio();
    await s.misMatriculas('u-est');
    expect(prisma.matricula.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { estudianteId: 'u-est' } }));
  });
});

describe('MatriculasService — consultas con alcance', () => {
  it('candidatas: una convocatoria de otro programa es «no encontrada»; indica si admite registro', async () => {
    const { s } = servicio();
    await expect(codigo(s.candidatas('c1', ['otro']))).resolves.toBe('no-encontrado');
    expect((await s.candidatas('c1', ['prog1'])).admiteRegistro).toBe(true);
  });

  it('el coordinador solo lista matrículas de sus programas; ver ajena es «no encontrada»', async () => {
    const { s, prisma } = servicio();
    await s.listar({ estado: 'vigente' }, ['prog1']);
    expect(prisma.matricula.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { estado: 'vigente', convocatoria: { programaId: { in: ['prog1'] } } } }));
    await expect(codigo(s.ver('m1', ['otro']))).resolves.toBe('no-encontrado');
    expect((await s.ver('m1', ['prog1'])).historial).toEqual([]);
  });
});

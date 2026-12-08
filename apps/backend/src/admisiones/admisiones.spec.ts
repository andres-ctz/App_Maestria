import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { AuditoriaService } from '../auditoria/auditoria.service.js';
import type { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { MOTIVO_SIN_DECISION, PostulacionesService } from '../postulaciones/postulaciones.service.js';
import type { ArchivosService } from '../archivos/archivos.service.js';
import { AdmisionesService } from './admisiones.service.js';
import { diaDelLimite, finDelDiaEnZona } from './fechas.js';

const jest = import.meta.jest;
const admin = { id: 'u-admin', direccionIp: '::1' };
const coord = { id: 'u-coord', direccionIp: '::1' };
const postulante = { id: 'u-post', direccionIp: '::1' };

async function codigo(promesa: Promise<unknown>): Promise<string> {
  try {
    await promesa;
  } catch (e) {
    if (e instanceof BadRequestException || e instanceof ConflictException || e instanceof NotFoundException || e instanceof ForbiddenException) {
      return (e.getResponse() as { error: string }).error;
    }
    throw e;
  }
  throw new Error('Se esperaba un error');
}

const postulacion = (extra: Record<string, unknown> = {}) => ({
  id: 'p1',
  estado: 'validada',
  convocatoriaId: 'c1',
  validadaEn: new Date('2026-12-01T15:00:00Z'),
  postulante: { nombres: 'Ana', apellidos: 'Paz', correo: 'ana@correo.example' },
  convocatoria: { nombre: 'Curso', programaId: 'prog1', fechaInicio: new Date('2099-01-15T00:00:00Z') },
  ...extra,
});

const convocatoria = (extra: Record<string, unknown> = {}) => ({
  estado: 'abierta',
  cierrePostulaciones: new Date('2026-12-18T00:00:00Z'),
  diasRevision: 7,
  ...extra,
});

function servicio(cupos = 2) {
  const llamadas: string[] = [];
  const marca = <T>(nombre: string, valor: T) =>
    jest.fn(async (..._a: unknown[]) => {
      llamadas.push(nombre);
      return valor;
    });
  const tx = {
    $queryRaw: jest.fn(async (...a: unknown[]) => {
      llamadas.push(`raw:${(a[0] as string[]).join('?')}`);
      return [{ id: 'c1', cupos }];
    }),
    convocatoria: { findUnique: jest.fn(async () => convocatoria() as Record<string, unknown> | null) },
    postulacion: {
      updateMany: marca('postulacion.updateMany', { count: 1 }),
      findUnique: jest.fn(async () => ({ estado: 'lista_espera' }) as { estado: string } | null),
      findFirst: jest.fn(async () => ({ id: 'p1' }) as { id: string } | null) },
    historialPostulacion: { create: jest.fn(async () => ({ id: 'h1' })) },
    matricula: { findUnique: jest.fn(async () => null as { id: string; estado: string } | null) },
    decisionAdmision: { create: jest.fn(async () => ({ id: 'd1' })) },
    asignacionCupo: { count: marca('asignacion.count', 0), create: jest.fn(async () => ({ id: 'cupo1' })), updateMany: jest.fn(async () => ({ count: 1 })) },
    ofertaVacante: {
      count: marca('oferta.count', 0),
      findMany: jest.fn(async () => [] as unknown[]),
      findUnique: jest.fn(async () => ({ estado: 'pendiente' }) as { estado: string } | null),
      updateMany: jest.fn(async () => ({ count: 1 })),
      create: jest.fn(async () => ({ id: 'o1' })),
    },
  };
  const cierres: string[] = [];
  const prisma = {
    postulacion: { findUnique: jest.fn(async () => postulacion() as Record<string, unknown> | null), findMany: jest.fn(async () => [] as unknown[]) },
    convocatoria: { findUnique: jest.fn(), findMany: jest.fn(async () => [] as unknown[]) },
    ofertaVacante: {
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      findMany: jest.fn(async () => [] as unknown[]),
    },
    asignacionCupo: { findMany: jest.fn(async () => [] as unknown[]) },
    decisionAdmision: { findMany: jest.fn(async () => [] as unknown[]) },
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
  const auditoria = { registrar: jest.fn() };
  const notificaciones = { emitir: jest.fn(async () => undefined) };
  const config = { get: () => 'America/Guayaquil' } as unknown as ConfigService;
  const s = new AdmisionesService(
    prisma as unknown as PrismaService,
    auditoria as unknown as AuditoriaService,
    notificaciones as unknown as NotificacionesService,
    config,
  );
  return { s, prisma, tx, auditoria, notificaciones, llamadas, cierres };
}

const manana = () => new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);

describe('fechas de oferta (D-059)', () => {
  it('la oferta vence al terminar el día elegido, hora de Ecuador', () => {
    // El 15/12 termina a las 00:00 del 16/12 en Guayaquil = 05:00 UTC.
    expect(finDelDiaEnZona('2026-12-15', 'America/Guayaquil').toISOString()).toBe('2026-12-16T05:00:00.000Z');
    expect(diaDelLimite(finDelDiaEnZona('2026-12-15', 'America/Guayaquil'), 'America/Guayaquil')).toBe('2026-12-15');
  });
});

describe('AdmisionesService — decisiones', () => {
  it('sin cupos disponibles no se admite (409) y no se escribe nada', async () => {
    const { s, tx } = servicio(1);
    tx.asignacionCupo.count.mockResolvedValue(1);
    await expect(codigo(s.decidir(coord, 'p1', { resultado: 'admitida' }))).resolves.toBe('sin-cupos');
    expect(tx.asignacionCupo.create).not.toHaveBeenCalled();
    expect(tx.decisionAdmision.create).not.toHaveBeenCalled();
  });

  it('las ofertas pendientes descuentan cupos (D-032)', async () => {
    const { s, tx, auditoria } = servicio(2);
    tx.asignacionCupo.count.mockResolvedValue(1);
    tx.ofertaVacante.count.mockResolvedValue(1);
    await expect(codigo(s.decidir(coord, 'p1', { resultado: 'admitida' }))).resolves.toBe('sin-cupos');
    tx.ofertaVacante.count.mockResolvedValue(0);
    await expect(s.decidir(coord, 'p1', { resultado: 'admitida' })).resolves.toMatchObject({ estado: 'admitida' });
    expect(tx.asignacionCupo.create).toHaveBeenCalledWith({ data: { convocatoriaId: 'c1', postulacionId: 'p1', asignadoPorId: 'u-coord' }, select: { id: true } });
    // D-333: la asignación de cupo se audita aparte, con el id de la asignación y su origen.
    expect(auditoria.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ actorId: 'u-coord', accion: 'admision.cupo_asignado', recurso: 'postulacion', recursoId: 'p1', valorNuevo: { asignacionCupoId: 'cupo1', origen: 'decision' } }),
      tx,
    );
    expect(tx.decisionAdmision.create).toHaveBeenCalledWith({ data: { postulacionId: 'p1', resultado: 'admitida', responsableId: 'u-coord', observaciones: null }, select: { id: true } });
  });

  it('bloquea la convocatoria con FOR UPDATE antes de contar los cupos', async () => {
    const { s, llamadas, tx } = servicio(5);
    await s.decidir(coord, 'p1', { resultado: 'admitida' });
    const bloqueo = llamadas.findIndex((l) => l.startsWith('raw:') && l.includes('FOR UPDATE'));
    const conteo = llamadas.indexOf('asignacion.count');
    expect(bloqueo).toBe(0);
    expect(conteo).toBeGreaterThan(bloqueo);
    // Después del conteo, escribe: la transición de la postulación va tras el bloqueo y el conteo.
    expect(llamadas.indexOf('postulacion.updateMany')).toBeGreaterThan(conteo);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('no admitir exige motivo; la lista de espera y admitir no', async () => {
    const { s } = servicio();
    await expect(codigo(s.decidir(coord, 'p1', { resultado: 'no_admitida' }))).resolves.toBe('motivo-obligatorio');
    await expect(s.decidir(coord, 'p1', { resultado: 'lista_espera' })).resolves.toMatchObject({ estado: 'lista_espera' });
  });

  it('no se pasa de la lista de espera a Admitida sin oferta (D-055), tampoco el administrador', async () => {
    const { s, prisma } = servicio();
    prisma.postulacion.findUnique.mockResolvedValue(postulacion({ estado: 'lista_espera' }));
    await expect(codigo(s.decidir(admin, 'p1', { resultado: 'admitida', observaciones: 'Cambio' }))).resolves.toBe('requiere-oferta');
  });

  it('solo el administrador cambia una decisión ya tomada, con motivo, y libera el cupo (D-056)', async () => {
    const { s, prisma, tx } = servicio();
    prisma.postulacion.findUnique.mockResolvedValue(postulacion({ estado: 'admitida' }));
    await expect(codigo(s.decidir(coord, 'p1', { resultado: 'no_admitida', observaciones: 'Error de captura' }, ['prog1']))).resolves.toBe('solo-administrador');
    await expect(codigo(s.decidir(admin, 'p1', { resultado: 'no_admitida' }))).resolves.toBe('motivo-obligatorio');
    await s.decidir(admin, 'p1', { resultado: 'no_admitida', observaciones: 'Error de captura' });
    expect(tx.asignacionCupo.updateMany).toHaveBeenCalledWith({
      where: { postulacionId: 'p1', liberadaEn: null },
      data: { liberadaEn: expect.any(Date), motivoLiberacion: 'Error de captura' },
    });
  });

  it('la decisión emite el aviso al postulante en la misma transacción (D-293) sin motivo ni observaciones (D-297)', async () => {
    const { s, prisma, notificaciones, tx, cierres } = servicio();
    prisma.postulacion.findUnique.mockResolvedValue(postulacion({ estado: 'admitida' }));
    notificaciones.emitir.mockImplementation(async () => {
      expect(cierres).toEqual([]); // aún dentro de la transacción
    });
    await s.decidir(admin, 'p1', { resultado: 'no_admitida', observaciones: 'Error interno de captura' });
    expect(notificaciones.emitir).toHaveBeenCalledTimes(1);
    const [evento, cliente] = notificaciones.emitir.mock.calls[0] as unknown as [{ tipo: string; claveEvento: string; datos: unknown }, unknown];
    expect(cliente).toBe(tx);
    expect(evento).toMatchObject({ tipo: 'admision_resuelta', claveEvento: 'admision.decision:d1', datos: { postulacionId: 'p1' } });
    expect(JSON.stringify(evento)).not.toContain('Error interno de captura');
  });

  it('si la decisión se rechaza, no se emite ningún aviso', async () => {
    const { s, notificaciones } = servicio();
    await expect(codigo(s.decidir(coord, 'p1', { resultado: 'no_admitida' }))).resolves.toBe('motivo-obligatorio');
    expect(notificaciones.emitir).not.toHaveBeenCalled();
  });

  it('el coordinador sí pasa de la lista de espera a No admitida (D-057) y su oferta pendiente se anula', async () => {
    const { s, prisma, tx } = servicio();
    prisma.postulacion.findUnique.mockResolvedValue(postulacion({ estado: 'lista_espera' }));
    tx.ofertaVacante.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 'o9' }]);
    await s.decidir(coord, 'p1', { resultado: 'no_admitida', observaciones: 'Ya no continúa' }, ['prog1']);
    expect(tx.ofertaVacante.updateMany).toHaveBeenCalledWith({
      where: { id: 'o9', estado: 'pendiente' },
      data: { estado: 'anulada', motivoAnulacion: expect.stringContaining('Ya no continúa'), anuladaPorId: 'u-coord' },
    });
  });

  it.each(['vigente', 'finalizada'])('D-070: con la matrícula %s la decisión no se cambia y no se escribe nada', async (estado) => {
    const { s, tx } = servicio();
    tx.matricula.findUnique.mockResolvedValue({ id: 'm1', estado });
    await expect(codigo(s.decidir(admin, 'p1', { resultado: 'no_admitida', observaciones: 'Cambio de criterio' }))).resolves.toBe('tiene-matricula');
    expect(tx.matricula.findUnique).toHaveBeenCalledWith({ where: { postulacionId: 'p1' }, select: { id: true, estado: true } });
    expect(tx.postulacion.updateMany).not.toHaveBeenCalled();
    expect(tx.asignacionCupo.updateMany).not.toHaveBeenCalled();
    expect(tx.decisionAdmision.create).not.toHaveBeenCalled();
  });

  it('D-070: con la matrícula retirada la decisión sí se puede cambiar', async () => {
    const { s, tx } = servicio();
    tx.matricula.findUnique.mockResolvedValue({ id: 'm1', estado: 'retirada' });
    await expect(s.decidir(admin, 'p1', { resultado: 'no_admitida', observaciones: 'Cambio de criterio' })).resolves.toBeDefined();
    expect(tx.decisionAdmision.create).toHaveBeenCalled();
  });

  it('la fecha de validación nunca se toca al decidir (D-053)', async () => {
    const { s, tx } = servicio();
    await s.decidir(coord, 'p1', { resultado: 'lista_espera' });
    const [{ data }] = tx.postulacion.updateMany.mock.calls[0] as unknown as [{ data: Record<string, unknown> }];
    expect(data).not.toHaveProperty('validadaEn');
  });

  it('un coordinador de otro programa recibe «no encontrada»; el administrador sí accede', async () => {
    const { s } = servicio();
    await expect(codigo(s.decidir(coord, 'p1', { resultado: 'lista_espera' }, ['otro']))).resolves.toBe('no-encontrado');
    await expect(s.decidir(admin, 'p1', { resultado: 'lista_espera' })).resolves.toBeDefined();
    await expect(s.decidir(coord, 'p1', { resultado: 'lista_espera' }, ['prog1'])).resolves.toBeDefined();
  });

  it('D-052: con la convocatoria en curso o cerrada tras la revisión no se decide', async () => {
    const { s, tx } = servicio();
    tx.convocatoria.findUnique.mockResolvedValue(convocatoria({ estado: 'en_curso' }));
    await expect(codigo(s.decidir(coord, 'p1', { resultado: 'lista_espera' }))).resolves.toBe('convocatoria-no-admite');
    // Cerrada: dentro de la revisión adicional (cierre hace 2 días, 7 de revisión) sí; terminada (hace 30 días) no.
    const hace = (dias: number) => new Date(`${new Date(Date.now() - dias * 86_400_000).toISOString().slice(0, 10)}T00:00:00Z`);
    tx.convocatoria.findUnique.mockResolvedValue(convocatoria({ estado: 'cerrada', cierrePostulaciones: hace(2) }));
    await expect(s.decidir(coord, 'p1', { resultado: 'lista_espera' })).resolves.toBeDefined();
    tx.convocatoria.findUnique.mockResolvedValue(convocatoria({ estado: 'cerrada', cierrePostulaciones: hace(30) }));
    await expect(codigo(s.decidir(coord, 'p1', { resultado: 'lista_espera' }))).resolves.toBe('convocatoria-no-admite');
  });
});

describe('AdmisionesService — ofertas', () => {
  const enLista = () => postulacion({ estado: 'lista_espera' });

  it('solo se ofrece a quien está en la lista de espera', async () => {
    const { s } = servicio();
    await expect(codigo(s.ofrecer(coord, 'p1', { fechaLimite: manana() }))).resolves.toBe('no-en-lista');
  });

  it('ofrecer reserva un cupo: sin cupos libres es 409', async () => {
    const { s, prisma, tx } = servicio(1);
    prisma.postulacion.findUnique.mockResolvedValue(enLista());
    tx.ofertaVacante.count.mockResolvedValue(1);
    await expect(codigo(s.ofrecer(coord, 'p1', { fechaLimite: manana() }))).resolves.toBe('sin-cupos');
  });

  it('si la postulación cambió de estado entre la lectura y el bloqueo, no se ofrece (409) y no se escribe nada', async () => {
    const { s, prisma, tx, cierres } = servicio();
    prisma.postulacion.findUnique.mockResolvedValue(enLista());
    tx.postulacion.findUnique.mockResolvedValue({ estado: 'no_admitida' });
    await expect(codigo(s.ofrecer(coord, 'p1', { fechaLimite: manana() }))).resolves.toBe('no-en-lista');
    expect(tx.ofertaVacante.create).not.toHaveBeenCalled();
    expect(cierres).toEqual(['rollback']);
  });

  it('saltarse a alguien exige motivo (D-053) y queda registrado', async () => {
    const { s, prisma, tx, auditoria } = servicio();
    prisma.postulacion.findUnique.mockResolvedValue(enLista());
    tx.postulacion.findFirst.mockResolvedValue({ id: 'otra' });
    await expect(codigo(s.ofrecer(coord, 'p1', { fechaLimite: manana() }))).resolves.toBe('motivo-salto-obligatorio');
    prisma.ofertaVacante.findUniqueOrThrow.mockResolvedValue({
      id: 'o1', postulacionId: 'p1', estado: 'pendiente', enviadaEn: new Date(), fechaLimite: new Date(Date.now() + 86_400_000), respondidaEn: null,
      motivoAnulacion: null, motivoSalto: 'Está por vencer su beca', creadaPor: { nombres: 'C', apellidos: 'D' },
      postulacion: { postulante: { nombres: 'Ana', apellidos: 'Paz', correo: 'a@correo.example', numeroIdentificacion: '9911111111' } },
    });
    await s.ofrecer(coord, 'p1', { fechaLimite: manana(), motivoSalto: 'Está por vencer su beca' });
    expect(tx.ofertaVacante.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ motivoSalto: 'Está por vencer su beca' }) }));
    expect(auditoria.registrar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'oferta.enviada', motivo: 'Está por vencer su beca' }), tx);
  });

  it('el primero de la lista no necesita motivo, y el aviso de la oferta se emite dentro de la transacción (D-293)', async () => {
    const { s, prisma, notificaciones, tx } = servicio();
    prisma.postulacion.findUnique.mockResolvedValue(enLista());
    prisma.ofertaVacante.findUniqueOrThrow.mockResolvedValue({
      id: 'o1', postulacionId: 'p1', estado: 'pendiente', enviadaEn: new Date(), fechaLimite: new Date(Date.now() + 86_400_000), respondidaEn: null,
      motivoAnulacion: null, motivoSalto: null, creadaPor: { nombres: 'C', apellidos: 'D' },
      postulacion: { postulante: { nombres: 'Ana', apellidos: 'Paz', correo: 'a@correo.example', numeroIdentificacion: '9911111111' } },
    });
    await expect(s.ofrecer(coord, 'p1', { fechaLimite: manana() })).resolves.toMatchObject({ id: 'o1' });
    expect(notificaciones.emitir).toHaveBeenCalledWith(expect.objectContaining({ tipo: 'oferta_vacante_enviada', claveEvento: 'oferta.enviada:o1', datos: { postulacionId: 'p1' } }), tx);
  });

  it('la fecha límite no puede estar en el pasado', async () => {
    const { s, prisma } = servicio();
    prisma.postulacion.findUnique.mockResolvedValue(enLista());
    await expect(codigo(s.ofrecer(coord, 'p1', { fechaLimite: '2020-01-01' }))).resolves.toBe('fecha-pasada');
  });

  it('la fecha límite no puede ser hoy', async () => {
    const { s, prisma } = servicio();
    prisma.postulacion.findUnique.mockResolvedValue(enLista());
    const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil' }).format(new Date());
    await expect(codigo(s.ofrecer(coord, 'p1', { fechaLimite: hoy }))).resolves.toBe('fecha-pasada');
  });

  it('D-063: la fecha límite no puede ser posterior al día anterior al inicio del curso (409)', async () => {
    const { s, prisma, tx } = servicio();
    prisma.postulacion.findUnique.mockResolvedValue(enLista());
    // El curso empieza el 15/01/2099: el último día válido es el 14/01/2099.
    await expect(codigo(s.ofrecer(coord, 'p1', { fechaLimite: '2099-01-15' }))).resolves.toBe('fecha-limite-fuera-de-plazo');
    await expect(codigo(s.ofrecer(coord, 'p1', { fechaLimite: '2099-02-01' }))).resolves.toBe('fecha-limite-fuera-de-plazo');
    expect(tx.ofertaVacante.create).not.toHaveBeenCalled();
    prisma.ofertaVacante.findUniqueOrThrow.mockResolvedValue({
      id: 'o1', postulacionId: 'p1', estado: 'pendiente', enviadaEn: new Date(), fechaLimite: new Date(), respondidaEn: null,
      motivoAnulacion: null, motivoSalto: null, creadaPor: { nombres: 'C', apellidos: 'D' },
      postulacion: { postulante: { nombres: 'Ana', apellidos: 'Paz', correo: 'a@correo.example', numeroIdentificacion: '9911111111' } },
    });
    await expect(s.ofrecer(coord, 'p1', { fechaLimite: '2099-01-14' })).resolves.toBeDefined();
  });

  it('anular exige motivo (400) y respeta el alcance del coordinador (404)', async () => {
    const { s, prisma } = servicio();
    prisma.ofertaVacante.findUnique.mockResolvedValue({ id: 'o1', convocatoriaId: 'c1', postulacion: { convocatoria: { programaId: 'prog1' } } });
    await expect(codigo(s.anular(coord, 'o1', ' ', ['prog1']))).resolves.toBe('motivo-obligatorio');
    await expect(codigo(s.anular(coord, 'o1', 'Error al ofrecer', ['otro']))).resolves.toBe('no-encontrado');
  });

  it('anular deja a la persona en la lista (no toca la postulación, D-054)', async () => {
    const { s, prisma, tx } = servicio();
    prisma.ofertaVacante.findUnique.mockResolvedValue({ id: 'o1', convocatoriaId: 'c1', postulacion: { convocatoria: { programaId: 'prog1' } } });
    prisma.ofertaVacante.findUniqueOrThrow.mockResolvedValue({
      id: 'o1', postulacionId: 'p1', estado: 'anulada', enviadaEn: new Date(), fechaLimite: new Date(), respondidaEn: null,
      motivoAnulacion: 'Error', motivoSalto: null, creadaPor: { nombres: 'C', apellidos: 'D' },
      postulacion: { postulante: { nombres: 'Ana', apellidos: 'Paz', correo: 'a@correo.example', numeroIdentificacion: '9911111111' } },
    });
    await s.anular(admin, 'o1', 'Error al ofrecer');
    expect(tx.ofertaVacante.updateMany).toHaveBeenCalledWith({
      where: { id: 'o1', estado: 'pendiente' },
      data: { estado: 'anulada', motivoAnulacion: 'Error al ofrecer', anuladaPorId: 'u-admin' },
    });
    expect(tx.postulacion.updateMany).not.toHaveBeenCalled();
  });

  it('una oferta vencida no cambia a la postulación: sigue en la lista con su posición (D-054)', async () => {
    const { s, tx, auditoria } = servicio();
    tx.ofertaVacante.findMany.mockResolvedValue([{ id: 'o1', postulacion: { convocatoria: { programaId: 'prog1' } } }]);
    await expect(s.vencerCaducadas()).resolves.toBe(1);
    expect(tx.ofertaVacante.updateMany).toHaveBeenCalledWith({ where: { id: 'o1', estado: 'pendiente' }, data: { estado: 'vencida' } });
    expect(tx.postulacion.updateMany).not.toHaveBeenCalled();
    expect(auditoria.registrar).toHaveBeenCalledWith(expect.objectContaining({ actorId: null, accion: 'oferta.vencida', programaId: 'prog1' }), tx);
  });
});

describe('AdmisionesService — vencimiento', () => {
  it('vence en orden fijo y bloquea antes cada convocatoria afectada (evita interbloqueos)', async () => {
    const { s, tx, llamadas } = servicio();
    tx.ofertaVacante.findMany.mockResolvedValue([
      { id: 'o1', convocatoriaId: 'c1', postulacion: { convocatoria: { programaId: 'prog1' } } },
      { id: 'o2', convocatoriaId: 'c1', postulacion: { convocatoria: { programaId: 'prog1' } } },
    ]);
    await expect(s.vencerCaducadas()).resolves.toBe(2);
    expect(tx.ofertaVacante.findMany).toHaveBeenCalledWith(expect.objectContaining({ orderBy: [{ convocatoriaId: 'asc' }, { id: 'asc' }] }));
    const bloqueos = llamadas.filter((l) => l.startsWith('raw:'));
    expect(bloqueos).toHaveLength(1);
    expect(tx.ofertaVacante.updateMany).toHaveBeenCalledTimes(2);
  });
});

describe('AdmisionesService — postulante', () => {
  const oferta = { id: 'o1', convocatoriaId: 'c1', postulacionId: 'p1', postulacion: { postulanteId: 'u-post' } };

  function conOferta() {
    const h = servicio();
    h.prisma.ofertaVacante.findUnique.mockResolvedValue(oferta);
    h.prisma.ofertaVacante.findMany.mockResolvedValue([
      {
        id: 'o1', estado: 'aceptada', enviadaEn: new Date(), fechaLimite: new Date(Date.now() + 86_400_000), respondidaEn: new Date(),
        postulacion: { convocatoria: { id: 'c1', nombre: 'Curso', programa: { codigo: 'MGP', nombre: 'Gestión' } } },
      },
    ]);
    return h;
  }

  it('una oferta ajena es «no encontrada»', async () => {
    const { s, prisma } = conOferta();
    prisma.ofertaVacante.findUnique.mockResolvedValue({ ...oferta, postulacion: { postulanteId: 'otra-persona' } });
    await expect(codigo(s.aceptar(postulante, 'o1'))).resolves.toBe('no-encontrado');
    await expect(codigo(s.rechazar(postulante, 'o1'))).resolves.toBe('no-encontrado');
  });

  it('aceptar: la postulación pasa a Admitida y la asignación queda ligada a la oferta', async () => {
    const { s, tx, auditoria } = conOferta();
    await s.aceptar(postulante, 'o1');
    expect(tx.ofertaVacante.updateMany).toHaveBeenCalledWith({
      where: { id: 'o1', estado: 'pendiente', fechaLimite: { gt: expect.any(Date) } },
      data: { estado: 'aceptada', respondidaEn: expect.any(Date) },
    });
    expect(tx.postulacion.updateMany).toHaveBeenCalledWith({
      where: { id: 'p1', estado: 'lista_espera' },
      data: expect.objectContaining({ estado: 'admitida' }),
    });
    expect(tx.asignacionCupo.create).toHaveBeenCalledWith({ data: { convocatoriaId: 'c1', postulacionId: 'p1', ofertaId: 'o1' }, select: { id: true } });
    expect(auditoria.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ accion: 'admision.cupo_asignado', recurso: 'postulacion', recursoId: 'p1', valorNuevo: { asignacionCupoId: 'cupo1', origen: 'oferta', ofertaId: 'o1' } }),
      tx,
    );
  });

  it('D-064: solo se acepta con la convocatoria Abierta o en Preparación; rechazar sigue permitido', async () => {
    const { s, tx } = conOferta();
    for (const estado of ['en_curso', 'cerrada', 'cancelada', 'suspendida']) {
      tx.convocatoria.findUnique.mockResolvedValue(convocatoria({ estado }));
      await expect(codigo(s.aceptar(postulante, 'o1'))).resolves.toBe('convocatoria-no-admite');
    }
    expect(tx.asignacionCupo.create).not.toHaveBeenCalled();
    for (const estado of ['abierta', 'preparacion']) {
      tx.convocatoria.findUnique.mockResolvedValue(convocatoria({ estado }));
      await expect(s.aceptar(postulante, 'o1')).resolves.toBeDefined();
    }
  });

  it('aceptar una oferta vencida es 409, pero el vencimiento se guarda (se confirma la transacción)', async () => {
    const { s, tx, cierres } = conOferta();
    // El primer updateMany es el vencimiento (encuentra la oferta caducada); el de la respuesta ya no la encuentra.
    tx.ofertaVacante.findMany.mockResolvedValueOnce([{ id: 'o1', postulacion: { convocatoria: { programaId: 'prog1' } } }]);
    tx.ofertaVacante.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    tx.ofertaVacante.findUnique.mockResolvedValue({ estado: 'vencida' });
    await expect(codigo(s.aceptar(postulante, 'o1'))).resolves.toBe('oferta-vencida');
    expect(tx.ofertaVacante.updateMany).toHaveBeenNthCalledWith(1, { where: { id: 'o1', estado: 'pendiente' }, data: { estado: 'vencida' } });
    expect(cierres).toEqual(['commit']);
    expect(tx.asignacionCupo.create).not.toHaveBeenCalled();
  });

  it('rechazar: la postulación pasa a No admitida y el cupo se libera al dejar de estar pendiente (D-054)', async () => {
    const { s, tx } = conOferta();
    await s.rechazar(postulante, 'o1');
    expect(tx.ofertaVacante.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { estado: 'rechazada', respondidaEn: expect.any(Date) } }));
    expect(tx.postulacion.updateMany).toHaveBeenCalledWith({
      where: { id: 'p1', estado: 'lista_espera' },
      data: expect.objectContaining({ estado: 'no_admitida' }),
    });
    expect(tx.asignacionCupo.create).not.toHaveBeenCalled();
  });
});

describe('AdmisionesService — lista de espera', () => {
  it('se ordena por fecha de validación y, si empatan, por id; las posiciones empiezan en 1', async () => {
    const { s, prisma } = servicio();
    prisma.convocatoria.findUnique.mockResolvedValue({
      id: 'c1', nombre: 'Curso', estado: 'abierta', cupos: 3, cierrePostulaciones: null, diasRevision: 7, programa: { id: 'prog1', codigo: 'MGP', nombre: 'Gestión' },
    });
    const u = { nombres: 'A', apellidos: 'B', correo: 'a@correo.example', numeroIdentificacion: '9911111111' };
    prisma.postulacion.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { id: 'a', validadaEn: new Date('2026-12-01T10:00:00Z'), postulante: u, ofertas: [] },
        { id: 'b', validadaEn: new Date('2026-12-01T10:00:00Z'), postulante: u, ofertas: [{ id: 'o1' }] },
      ]);
    const r = await s.resumen('c1');
    expect(prisma.postulacion.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ orderBy: [{ validadaEn: 'asc' }, { id: 'asc' }] }));
    expect(r.listaEspera.map((x) => [x.posicion, x.postulacionId, x.ofertaPendienteId])).toEqual([[1, 'a', null], [2, 'b', 'o1']]);
    expect(r.cupos).toEqual({ total: 3, asignados: 0, reservadosPorOfertas: 0, disponibles: 3 });
  });

  it('el coordinador no ve el resumen de convocatorias de otros programas', async () => {
    const { s, prisma } = servicio();
    prisma.convocatoria.findUnique.mockResolvedValue({ id: 'c1', programa: { id: 'prog1' } });
    await expect(codigo(s.resumen('c1', ['otro']))).resolves.toBe('no-encontrado');
  });
});

describe('D-058 — fin del período adicional de revisión', () => {
  it('las validadas sin decisión y las de lista de espera sin oferta pendiente pasan a No admitida', async () => {
    const { prisma, tx, auditoria } = servicio();
    const p = new PostulacionesService(
      prisma as unknown as PrismaService,
      auditoria as unknown as AuditoriaService,
      {} as unknown as ArchivosService,
      { emitir: jest.fn() } as unknown as NotificacionesService,
      { get: () => 'America/Guayaquil' } as unknown as ConfigService,
    );
    prisma.convocatoria.findMany.mockResolvedValue([{ id: 'c1', cierrePostulaciones: new Date('2026-12-18T00:00:00Z'), diasRevision: 7 }]);
    prisma.postulacion.findMany.mockResolvedValue([{ id: 'p1', estado: 'validada' }, { id: 'p2', estado: 'lista_espera' }]);
    await expect(p.cerrarRevisionesVencidas(new Date('2026-12-26T12:00:00Z'))).resolves.toBe(2);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
    expect(tx.historialPostulacion.create).toHaveBeenCalledWith({
      data: { postulacionId: 'p2', estadoAnterior: 'lista_espera', estadoNuevo: 'no_admitida', motivo: MOTIVO_SIN_DECISION },
    });
    expect(auditoria.registrar).toHaveBeenCalledWith(expect.objectContaining({ actorId: null, motivo: MOTIVO_SIN_DECISION }), tx);
  });
});

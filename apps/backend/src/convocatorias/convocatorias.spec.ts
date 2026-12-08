import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { AuditoriaService } from '../auditoria/auditoria.service.js';
import type { MatriculasService } from '../matriculas/matriculas.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { CatalogoService } from './catalogo.service.js';
import { ConvocatoriasService, hoyEnZona, validarFechas } from './convocatorias.service.js';
import type { NotificacionesService } from '../notificaciones/notificaciones.service.js';

/** Los avisos se prueban en las suites de integración: aquí la emisión no hace nada. */
const SIN_AVISOS = { emitir: async () => undefined } as unknown as NotificacionesService;

const jest = import.meta.jest;
const admin = { id: 'u-admin', direccionIp: '::1' };
const f = (iso: string) => new Date(`${iso}T00:00:00Z`);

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

function fila(extra: Record<string, unknown> = {}) {
  return {
    id: 'c1',
    nombre: 'Curso preparatorio',
    descripcion: null,
    informacionPublica: null,
    aperturaPostulaciones: f('2026-12-01'),
    cierrePostulaciones: f('2026-12-20'),
    fechaInicio: f('2027-01-04'),
    fechaFin: f('2027-02-26'),
    diasRevision: 7,
    cupos: 30,
    estado: 'borrador',
    estadoAnterior: null,
    motivoEstado: null,
    cerradaEn: null,
    programa: { id: 'p1', codigo: 'MGP', nombre: 'Gestión Pública', modalidad: 'hibrida', estado: 'activo', facultad: { id: 'f1', nombre: 'Sociales' } },
    periodo: { id: 'pe1', codigo: '2026-II', nombre: 'P', estado: 'activo', fechaInicio: f('2026-09-07'), fechaFin: f('2027-02-26') },
    origen: null,
    requisitos: [] as unknown[],
    ...extra,
  };
}

function servicio(ahora = '2026-11-30') {
  const tx = {
    convocatoria: { create: jest.fn(async () => ({ id: 'c2' })), update: jest.fn(), updateMany: jest.fn(async () => ({ count: 1 })) },
    requisitoConvocatoria: { create: jest.fn(async () => ({ id: 'r1' })), update: jest.fn(), delete: jest.fn() },
    curso: { create: jest.fn(async () => ({ id: 'k2' })), findUnique: jest.fn(async () => null as { id: string } | null) },
    moduloCurso: { findMany: jest.fn(async () => [] as unknown[]), create: jest.fn(async () => ({ id: 'mn1' })) },
    asignatura: { findMany: jest.fn(async () => [] as unknown[]), createMany: jest.fn() },
    $queryRaw: jest.fn(async () => [{ id: 'c1', cupos: 30 }]),
    asignacionCupo: { count: jest.fn(async () => 0) },
    ofertaVacante: { count: jest.fn(async () => 0) },
    asignacionTutor: { findMany: jest.fn(async () => [] as unknown[]), updateMany: jest.fn(async () => ({ count: 1 })) },
    intentoEvaluacion: { findMany: jest.fn(async () => [] as unknown[]) },
    solicitudPlazo: { findMany: jest.fn(async () => [] as unknown[]), updateMany: jest.fn(async () => ({ count: 1 })) },
    postulacion: { findMany: jest.fn(async () => [] as { id: string; estado: string }[]) },
  };
  const prisma = {
    convocatoria: { findUnique: jest.fn(), findMany: jest.fn(async () => [] as { id: string }[]) },
    programa: { findUnique: jest.fn(async () => ({ estado: 'activo' })) },
    periodoAcademico: { findUnique: jest.fn(async () => ({ estado: 'activo' })) },
    programaPeriodo: { findUnique: jest.fn(async () => ({ periodo: { fechaInicio: f('2026-09-07'), fechaFin: f('2027-02-26') } })) },
    tipoDocumento: { findUnique: jest.fn() },
    $transaction: jest.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  const auditoria = { registrar: jest.fn() };
  const config = { get: () => 'America/Guayaquil' } as unknown as ConfigService;
  const matriculas = { finalizarVigentes: jest.fn(async () => 0), retirarVigentesPorCancelacion: jest.fn(async () => 0) };
  const emitir = jest.fn(async () => undefined);
  const s = new ConvocatoriasService(prisma as unknown as PrismaService, auditoria as unknown as AuditoriaService, config, matriculas as unknown as MatriculasService, { emitir } as unknown as NotificacionesService);
  s.hoy = () => f(ahora);
  return { s, prisma, tx, auditoria, matriculas, emitir };
}

const dto = (extra: Record<string, unknown> = {}) => ({
  nombre: 'Curso preparatorio',
  programaId: 'p1',
  periodoId: 'pe1',
  aperturaPostulaciones: '2026-12-01',
  cierrePostulaciones: '2026-12-20',
  fechaInicio: '2027-01-04',
  fechaFin: '2027-02-26',
  cupos: 30,
  ...extra,
});

describe('fechas', () => {
  const periodo = { fechaInicio: f('2026-09-07'), fechaFin: f('2027-02-26') };
  const fechas = { aperturaPostulaciones: f('2026-12-01'), cierrePostulaciones: f('2026-12-20'), fechaInicio: f('2027-01-04'), fechaFin: f('2027-02-26') };

  it('hoy se calcula en la zona horaria institucional', () => {
    // 03:00 UTC del 1 de diciembre son las 22:00 del 30 de noviembre en Guayaquil.
    expect(hoyEnZona('America/Guayaquil', new Date('2026-12-01T03:00:00Z')).toISOString()).toBe('2026-11-30T00:00:00.000Z');
  });

  it('exige apertura ≤ cierre ≤ inicio ≤ fin y el curso dentro del período', () => {
    expect(() => validarFechas(fechas, periodo, true)).not.toThrow();
    expect(() => validarFechas({ ...fechas, cierrePostulaciones: f('2026-11-01') }, periodo, true)).toThrow(BadRequestException);
    expect(() => validarFechas({ ...fechas, cierrePostulaciones: f('2027-01-10') }, periodo, true)).toThrow(BadRequestException);
    expect(() => validarFechas({ ...fechas, fechaFin: f('2027-03-15') }, periodo, true)).toThrow(BadRequestException);
    expect(() => validarFechas({ ...fechas, fechaInicio: null }, periodo, true)).toThrow(BadRequestException);
    expect(() => validarFechas({ ...fechas, fechaInicio: null }, periodo, false)).not.toThrow();
  });
});

describe('ConvocatoriasService', () => {
  it('el coordinador no crea convocatorias de programas ajenos, y el período debe estar asociado', async () => {
    const { s, prisma } = servicio();
    await expect(codigo(s.crear(admin, dto(), ['p9']))).resolves.toBe('programa-ajeno');
    prisma.programaPeriodo.findUnique.mockResolvedValueOnce(null as never);
    await expect(codigo(s.crear(admin, dto()))).resolves.toBe('periodo-no-asociado');
  });

  it('para el coordinador, una convocatoria de otro programa es «no encontrada»', async () => {
    const { s, prisma } = servicio();
    prisma.convocatoria.findUnique.mockResolvedValue(fila());
    await expect(codigo(s.buscar('c1', ['p9']))).resolves.toBe('no-encontrado');
  });

  it('programar exige fechas completas, programa activo (D-029) y un cierre futuro', async () => {
    const { s, prisma, tx, auditoria } = servicio();
    prisma.convocatoria.findUnique.mockResolvedValue(fila({ fechaInicio: null }));
    await expect(codigo(s.cambiarEstado(admin, 'c1', 'programar'))).resolves.toBe('fechas-incompletas');

    prisma.convocatoria.findUnique.mockResolvedValue(fila());
    prisma.programa.findUnique.mockResolvedValueOnce({ estado: 'inactivo' });
    await expect(codigo(s.cambiarEstado(admin, 'c1', 'programar'))).resolves.toBe('programa-inactivo');

    const vencida = servicio('2026-12-21');
    vencida.prisma.convocatoria.findUnique.mockResolvedValue(fila());
    await expect(codigo(vencida.s.cambiarEstado(admin, 'c1', 'programar'))).resolves.toBe('cierre-vencido');

    await s.cambiarEstado(admin, 'c1', 'programar');
    expect(tx.convocatoria.updateMany).toHaveBeenCalledWith({ where: { id: 'c1', estado: 'borrador' }, data: { estado: 'programada' } });
    expect(auditoria.registrar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'convocatoria.programar' }), tx);
  });

  it('suspender exige motivo y guarda el estado anterior; reanudar vuelve a él', async () => {
    const { s, prisma, tx } = servicio();
    prisma.convocatoria.findUnique.mockResolvedValue(fila({ estado: 'abierta' }));
    await expect(codigo(s.cambiarEstado(admin, 'c1', 'suspender', ' '))).resolves.toBe('motivo-obligatorio');
    await s.cambiarEstado(admin, 'c1', 'suspender', 'Revisión del programa');
    expect(tx.convocatoria.updateMany).toHaveBeenLastCalledWith({
      where: { id: 'c1', estado: 'abierta' },
      data: { estado: 'suspendida', estadoAnterior: 'abierta', motivoEstado: 'Revisión del programa' },
    });

    prisma.convocatoria.findUnique.mockResolvedValue(fila({ estado: 'suspendida', estadoAnterior: 'abierta' }));
    await s.cambiarEstado(admin, 'c1', 'reanudar');
    expect(tx.convocatoria.updateMany).toHaveBeenLastCalledWith({
      where: { id: 'c1', estado: 'suspendida' },
      data: { estado: 'abierta', estadoAnterior: null, motivoEstado: null },
    });
  });

  it('no se cancela una cerrada, ni se cierra lo que no está en curso', async () => {
    const { s, prisma } = servicio();
    prisma.convocatoria.findUnique.mockResolvedValue(fila({ estado: 'cerrada', cerradaEn: new Date() }));
    await expect(codigo(s.cambiarEstado(admin, 'c1', 'cancelar', 'Error'))).resolves.toBe('cambio-no-permitido');
    prisma.convocatoria.findUnique.mockResolvedValue(fila({ estado: 'preparacion' }));
    await expect(codigo(s.cambiarEstado(admin, 'c1', 'cerrar'))).resolves.toBe('cambio-no-permitido');
  });

  it('D-069: al cerrar, las matrículas vigentes se finalizan en la misma transacción', async () => {
    const { s, prisma, tx, matriculas } = servicio();
    prisma.convocatoria.findUnique.mockResolvedValue(fila({ estado: 'en_curso' }));
    await s.cambiarEstado(admin, 'c1', 'cerrar');
    expect(matriculas.finalizarVigentes).toHaveBeenCalledWith(tx, 'c1', 'u-admin', '::1');
    // D-179: en la misma transacción se buscan las solicitudes de plazo pendientes del curso para cancelarlas.
    expect(tx.intentoEvaluacion.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ estado: 'en_curso' }) })); // D-207
    const delCurso = { asignatura: { curso: { convocatoriaId: 'c1' } } };
    expect(tx.solicitudPlazo.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { AND: [{ OR: [{ actividad: delCurso }, { evaluacion: delCurso }] }, { estado: 'pendiente' }] } })); // incluye las de evaluaciones (D-245)
    // Otras transiciones no tocan matrículas.
    matriculas.finalizarVigentes.mockClear();
    prisma.convocatoria.findUnique.mockResolvedValue(fila({ estado: 'preparacion' }));
    await s.cambiarEstado(admin, 'c1', 'iniciar');
    expect(matriculas.finalizarVigentes).not.toHaveBeenCalled();
  });

  it('D-075: al cancelar se retiran las matrículas vigentes en la misma transacción; suspender no las toca', async () => {
    const { s, prisma, tx, matriculas } = servicio();
    prisma.convocatoria.findUnique.mockResolvedValue(fila({ estado: 'en_curso' }));
    await s.cambiarEstado(admin, 'c1', 'suspender', 'Falta de presupuesto');
    expect(matriculas.retirarVigentesPorCancelacion).not.toHaveBeenCalled();
    expect(matriculas.finalizarVigentes).not.toHaveBeenCalled();
    await s.cambiarEstado(admin, 'c1', 'cancelar', 'Error de captura');
    expect(matriculas.retirarVigentesPorCancelacion).toHaveBeenCalledWith(tx, 'c1', 'u-admin', '::1');
    expect(matriculas.finalizarVigentes).not.toHaveBeenCalled();
  });

  it('D-090: al cancelar se finalizan las asignaciones de tutor vigentes en la misma transacción, con motivo y auditoría; suspender no las toca', async () => {
    const { s, prisma, tx, auditoria } = servicio();
    prisma.convocatoria.findUnique.mockResolvedValue(fila({ estado: 'en_curso' }));
    await s.cambiarEstado(admin, 'c1', 'suspender', 'Falta de presupuesto');
    expect(tx.asignacionTutor.findMany).not.toHaveBeenCalled();
    tx.asignacionTutor.findMany.mockResolvedValue([{ id: 'at1', estado: 'activa', tutorId: 't1', cursoId: 'k1', asignaturaId: null }]);
    await s.cambiarEstado(admin, 'c1', 'cancelar', 'Error de captura');
    expect(tx.asignacionTutor.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { AND: [{ curso: { convocatoriaId: 'c1' } }, { estado: { in: ['activa', 'suspendida'] } }] } }));
    expect(tx.asignacionTutor.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'at1', estado: { in: ['activa', 'suspendida'] } }, data: expect.objectContaining({ estado: 'finalizada', motivo: 'Convocatoria cancelada' }) }),
    );
    expect(auditoria.registrar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'asignacion_tutor.finalizada', recursoId: 'at1', motivo: 'Convocatoria cancelada' }), tx);
  });

  it('si otra persona cambió el estado entretanto, responde con conflicto', async () => {
    const { s, prisma, tx } = servicio();
    prisma.convocatoria.findUnique.mockResolvedValue(fila({ estado: 'preparacion' }));
    tx.convocatoria.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(codigo(s.cambiarEstado(admin, 'c1', 'iniciar'))).resolves.toBe('estado-cambiado');
  });

  it('abierta: no cambia la apertura ni los requisitos; cerrada no se edita', async () => {
    const { s, prisma } = servicio();
    prisma.convocatoria.findUnique.mockResolvedValue(fila({ estado: 'abierta' }));
    await expect(codigo(s.editar(admin, 'c1', dto({ aperturaPostulaciones: '2026-12-02' })))).resolves.toBe('campo-bloqueado');
    await expect(codigo(s.agregarRequisito(admin, 'c1', { tipoDocumentoId: 't1' }))).resolves.toBe('campo-bloqueado');
    const tarde = servicio('2026-12-05');
    tarde.prisma.convocatoria.findUnique.mockResolvedValue(fila({ estado: 'abierta' }));
    await expect(codigo(tarde.s.editar(admin, 'c1', dto({ cierrePostulaciones: '2026-12-03' })))).resolves.toBe('cierre-vencido');
    await expect(s.editar(admin, 'c1', dto({ cupos: 40, cierrePostulaciones: '2026-12-22' }))).resolves.toBeDefined();

    prisma.convocatoria.findUnique.mockResolvedValue(fila({ estado: 'cerrada', cerradaEn: new Date() }));
    await expect(codigo(s.editar(admin, 'c1', dto()))).resolves.toBe('convocatoria-historica');
  });

  it('D-060: no se bajan los cupos por debajo de los ocupados (asignados más ofertas pendientes)', async () => {
    const { s, prisma, tx } = servicio();
    prisma.convocatoria.findUnique.mockResolvedValue(fila({ estado: 'abierta' }));
    tx.asignacionCupo.count.mockResolvedValue(8);
    tx.ofertaVacante.count.mockResolvedValue(3);
    await expect(codigo(s.editar(admin, 'c1', dto({ cupos: 10 })))).resolves.toBe('cupos-ocupados');
    expect(tx.convocatoria.update).not.toHaveBeenCalled();
    await expect(s.editar(admin, 'c1', dto({ cupos: 11 }))).resolves.toBeDefined();
    expect(tx.convocatoria.update).toHaveBeenCalledTimes(1);
  });

  it('D-060: con cupos en el DTO siempre bloquea la convocatoria y vuelve a contar, aunque no bajen', async () => {
    const { s, prisma, tx } = servicio();
    prisma.convocatoria.findUnique.mockResolvedValue(fila({ estado: 'abierta' }));
    // Otra transacción reservó cupos tras la lectura: los 30 cupos actuales ya están ocupados.
    tx.asignacionCupo.count.mockResolvedValue(30);
    tx.ofertaVacante.count.mockResolvedValue(0);
    await s.editar(admin, 'c1', dto({ cupos: 30 }));
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    tx.asignacionCupo.count.mockResolvedValue(35);
    await expect(codigo(s.editar(admin, 'c1', dto({ cupos: 30 })))).resolves.toBe('cupos-ocupados');
    expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
  });

  it('solo pide tipos de documento activos', async () => {
    const { s, prisma } = servicio();
    prisma.convocatoria.findUnique.mockResolvedValue(fila());
    prisma.tipoDocumento.findUnique.mockResolvedValue({ estado: 'inactivo', nombre: 'Hoja de vida' });
    await expect(codigo(s.agregarRequisito(admin, 'c1', { tipoDocumentoId: 't1' }))).resolves.toBe('tipo-inactivo');
  });

  it('duplicar copia la configuración y los requisitos, sin fechas (D-027)', async () => {
    const { s, prisma, tx } = servicio();
    prisma.convocatoria.findUnique.mockResolvedValue(
      fila({
        estado: 'cerrada',
        requisitos: [{ id: 'r1', obligatorio: true, variosArchivos: false, indicaciones: null, orden: 1, tipoDocumento: { id: 't1', codigo: 'CEDULA', nombre: 'Cédula', estado: 'activo' } }],
      }),
    );
    await s.duplicar(admin, 'c1');
    const data = (tx.convocatoria.create.mock.calls[0] as unknown as [{ data: Record<string, unknown> }])[0].data;
    expect(data).toMatchObject({ nombre: 'Curso preparatorio (copia)', origenId: 'c1', cupos: 30 });
    expect(data).not.toHaveProperty('aperturaPostulaciones');
    expect(data).not.toHaveProperty('estado');
    expect(data.requisitos).toEqual({ create: [{ tipoDocumentoId: 't1', obligatorio: true, variosArchivos: false, indicaciones: null, orden: 1 }] });
  });

  it('duplicar crea el curso de la copia con origenId y copia módulos y asignaturas con ids nuevos (D-079)', async () => {
    const { s, prisma, tx, auditoria } = servicio();
    prisma.convocatoria.findUnique.mockResolvedValue(fila({ estado: 'cerrada', descripcion: 'Descripción' }));
    tx.curso.findUnique.mockResolvedValue({ id: 'k1' });
    tx.moduloCurso.findMany.mockResolvedValue([{ id: 'm1', nombre: 'Fundamentos', descripcion: null, orden: 1 }]);
    tx.asignatura.findMany.mockResolvedValue([
      { moduloId: 'm1', nombre: 'Redacción', descripcion: null, orden: 1 },
      { moduloId: null, nombre: 'Estadística', descripcion: null, orden: 1 },
    ]);
    await s.duplicar(admin, 'c1');
    expect(tx.curso.create).toHaveBeenCalledWith({
      data: { convocatoriaId: 'c2', nombre: 'Curso preparatorio (copia)', descripcion: 'Descripción', origenId: 'k1' },
      select: { id: true },
    });
    expect(tx.moduloCurso.create).toHaveBeenCalledWith({ data: { cursoId: 'k2', nombre: 'Fundamentos', descripcion: null, orden: 1 }, select: { id: true } });
    expect(tx.asignatura.createMany).toHaveBeenCalledWith({
      data: [
        { cursoId: 'k2', moduloId: 'mn1', nombre: 'Redacción', descripcion: null, orden: 1 },
        { cursoId: 'k2', moduloId: null, nombre: 'Estadística', descripcion: null, orden: 1 },
      ],
    });
    expect(auditoria.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ accion: 'curso.creado', valorNuevo: expect.objectContaining({ origenId: 'k1', modulos: 1, asignaturas: 2 }) }),
      tx,
    );
  });

  it('duplicar bloquea la convocatoria de origen (FOR SHARE) antes de leer su estructura', async () => {
    const { s, prisma, tx } = servicio();
    prisma.convocatoria.findUnique.mockResolvedValue(fila({ estado: 'cerrada' }));
    await s.duplicar(admin, 'c1');
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.curso.findUnique.mock.invocationCallOrder[0]!);
  });

  it('duplicar una convocatoria sin curso de origen crea igualmente el curso de la copia', async () => {
    const { s, prisma, tx } = servicio();
    prisma.convocatoria.findUnique.mockResolvedValue(fila({ estado: 'cerrada' }));
    await s.duplicar(admin, 'c1');
    expect(tx.curso.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ origenId: null }) }));
    expect(tx.moduloCurso.findMany).not.toHaveBeenCalled();
  });

  it('crear una convocatoria crea su curso en la misma transacción con su nombre y descripción (D-076, D-078)', async () => {
    const { s, prisma, tx, auditoria } = servicio();
    prisma.convocatoria.findUnique.mockResolvedValue(fila());
    await s.crear(admin, dto({ descripcion: 'Texto' }));
    expect(tx.curso.create).toHaveBeenCalledWith({
      data: { convocatoriaId: 'c2', nombre: 'Curso preparatorio', descripcion: 'Texto', origenId: null },
      select: { id: true },
    });
    expect(auditoria.registrar).toHaveBeenCalledWith(expect.objectContaining({ accion: 'curso.creado', recurso: 'curso' }), tx);
  });

  it('el cambio automático abre el día de apertura y pasa a Preparación al día siguiente del cierre', async () => {
    const { s, prisma, tx, auditoria } = servicio('2026-12-21');
    prisma.convocatoria.findMany.mockResolvedValueOnce([{ id: 'c1' }]).mockResolvedValueOnce([{ id: 'c2' }]);
    await expect(s.sincronizar()).resolves.toBe(2);
    const where = (prisma.convocatoria.findMany.mock.calls as unknown as [{ where: Record<string, unknown> }][]).map((c) => c[0].where);
    expect(where[0]).toEqual({ estado: 'programada', aperturaPostulaciones: { lte: f('2026-12-21') } });
    expect(where[1]).toEqual({ estado: 'abierta', cierrePostulaciones: { lt: f('2026-12-21') } });
    expect(tx.convocatoria.updateMany).toHaveBeenCalledWith({ where: { id: 'c2', estado: 'abierta' }, data: { estado: 'preparacion' } });
    expect(auditoria.registrar).toHaveBeenCalledWith(expect.objectContaining({ actorId: null, accion: 'convocatoria.preparacion_automatica' }), tx);
  });

  it('al pasar a Preparación avisa una vez a cada postulación recibida, en revisión, por corregir o borrador (D-426)', async () => {
    const { s, prisma, tx, emitir } = servicio('2026-12-21');
    prisma.convocatoria.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 'c2' }]);
    tx.postulacion.findMany.mockResolvedValue([
      { id: 'p1', estado: 'recibida' },
      { id: 'p2', estado: 'borrador' },
    ]);
    await s.sincronizar();
    expect(tx.postulacion.findMany).toHaveBeenCalledWith({
      where: { convocatoriaId: 'c2', estado: { in: ['borrador', 'recibida', 'en_revision', 'pendiente_correccion'] } },
      select: { id: true, estado: true },
    });
    expect(emitir).toHaveBeenCalledTimes(2);
    expect(emitir).toHaveBeenCalledWith(expect.objectContaining({ tipo: 'convocatoria_cerrada', claveEvento: 'convocatoria.cerrada:p1', datos: { postulacionId: 'p1', borrador: false } }), tx);
    expect(emitir).toHaveBeenCalledWith(expect.objectContaining({ claveEvento: 'convocatoria.cerrada:p2', datos: { postulacionId: 'p2', borrador: true } }), tx);
  });

  it('abrir una convocatoria no emite avisos de cierre', async () => {
    const { s, prisma, tx, emitir } = servicio('2026-12-21');
    prisma.convocatoria.findMany.mockResolvedValueOnce([{ id: 'c1' }]).mockResolvedValueOnce([]);
    await s.sincronizar();
    expect(tx.postulacion.findMany).not.toHaveBeenCalled();
    expect(emitir).not.toHaveBeenCalled();
  });
});

describe('CatalogoService', () => {
  it('solo muestra estados públicos y las cerradas de los últimos 30 días (D-025)', async () => {
    const prisma = { convocatoria: { findMany: jest.fn(async () => []) } };
    const c = new CatalogoService(prisma as unknown as PrismaService);
    await c.listar({ estado: 'proximamente' }, new Date('2026-12-31T00:00:00Z'));
    const where = (prisma.convocatoria.findMany.mock.calls[0] as unknown as [{ where: { AND: unknown[] } }])[0].where;
    expect(where.AND[0]).toEqual({
      OR: [{ estado: { in: ['programada', 'abierta', 'preparacion', 'en_curso'] } }, { estado: 'cerrada', cerradaEn: { gte: new Date('2026-12-01T00:00:00Z') } }],
    });
    expect(where.AND[1]).toEqual({ estado: 'programada' });
  });
});

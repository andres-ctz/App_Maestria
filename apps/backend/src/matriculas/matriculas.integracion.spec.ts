import { randomBytes, randomInt } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConflictException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import dotenv from 'dotenv';
import { ArchivosService } from '../archivos/archivos.service.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { MatriculasService } from './matriculas.service.js';

/**
 * Matrículas contra la base de datos local. Solo se ejecuta con PRUEBAS_BD=true:
 *   PRUEBAS_BD=true pnpm test -- matriculas.integracion
 * Crea sus propios datos ficticios y los borra al terminar (la auditoría es inalterable y permanece).
 */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

describeBd('Matrículas — concurrencia y restricciones (PostgreSQL local)', () => {
  let prisma: PrismaService;
  let matriculas: MatriculasService;
  let archivos: ArchivosService;
  let carpeta: string;
  let actor: { id: string; direccionIp: string };
  const sufijo = randomBytes(4).toString('hex');
  const creados = { convocatorias: [] as string[], usuarios: [] as string[], postulaciones: [] as string[], matriculas: [] as string[] };
  let base: { facultadId: string; programaId: string; periodoId: string };

  async function escenario(estadoConvocatoria: 'en_curso' | 'abierta' = 'en_curso') {
    const c = await prisma.convocatoria.create({
      data: {
        nombre: `Matrícula ${sufijo} ${creados.convocatorias.length}`,
        programaId: base.programaId,
        periodoId: base.periodoId,
        cupos: 5,
        estado: estadoConvocatoria,
        aperturaPostulaciones: new Date('2026-11-01T00:00:00Z'),
        cierrePostulaciones: new Date('2026-11-20T00:00:00Z'),
        fechaInicio: new Date('2026-12-01T00:00:00Z'),
        fechaFin: new Date('2027-07-01T00:00:00Z'),
      },
      select: { id: true },
    });
    creados.convocatorias.push(c.id);
    const n = creados.usuarios.length;
    const u = await prisma.usuario.create({
      data: {
        tipoIdentificacion: 'cedula',
        numeroIdentificacion: `99${String(randomInt(0, 100_000_000)).padStart(8, '0')}`,
        nombres: 'Prueba',
        apellidos: `Matrícula ${n}`,
        correo: `mat-${sufijo}-${n}@correo.example`,
        telefono: '+593990000098',
      },
      select: { id: true },
    });
    creados.usuarios.push(u.id);
    const p = await prisma.postulacion.create({
      data: { convocatoriaId: c.id, postulanteId: u.id, estado: 'admitida', datosEnviados: {}, enviadaEn: new Date(), validadaEn: new Date() },
      select: { id: true },
    });
    creados.postulaciones.push(p.id);
    await prisma.asignacionCupo.create({ data: { convocatoriaId: c.id, postulacionId: p.id, asignadoPorId: actor.id } });
    return { convocatoriaId: c.id, postulacionId: p.id };
  }

  beforeAll(async () => {
    dotenv.config({ path: '../../.env' });
    dotenv.config({ path: '.env', override: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    carpeta = await mkdtemp(join(tmpdir(), 'matriculas-'));
    const config = { get: (k: string) => (k === 'ALMACENAMIENTO_DIR' ? carpeta : k === 'TIME_ZONE' ? 'America/Guayaquil' : undefined) } as unknown as ConfigService;
    const auditoria = new AuditoriaService(prisma);
    archivos = new ArchivosService(config, auditoria);
    matriculas = new MatriculasService(prisma, auditoria, archivos, config);

    const admin = await prisma.usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } });
    actor = { id: admin.id, direccionIp: '::1' };
    const facultad = await prisma.facultad.create({ data: { codigo: `ZM${sufijo}`, nombre: 'Facultad de integración' }, select: { id: true } });
    const programa = await prisma.programa.create({
      data: { codigo: `ZM${sufijo}`, nombre: 'Programa de integración', facultadId: facultad.id, modalidad: 'virtual' },
      select: { id: true },
    });
    const periodo = await prisma.periodoAcademico.create({
      data: { codigo: `ZM${sufijo}`, nombre: 'Período de integración', fechaInicio: new Date('2026-09-01T00:00:00Z'), fechaFin: new Date('2027-08-01T00:00:00Z') },
      select: { id: true },
    });
    await prisma.programaPeriodo.create({ data: { programaId: programa.id, periodoId: periodo.id } });
    base = { facultadId: facultad.id, programaId: programa.id, periodoId: periodo.id };
  });

  afterAll(async () => {
    if (!prisma) return;
    const porMatricula = await prisma.matricula.findMany({ where: { convocatoriaId: { in: creados.convocatorias } }, select: { id: true, comprobanteId: true } });
    await prisma.historialMatricula.deleteMany({ where: { matriculaId: { in: porMatricula.map((m) => m.id) } } });
    await prisma.matricula.deleteMany({ where: { id: { in: porMatricula.map((m) => m.id) } } });
    await prisma.archivo.deleteMany({ where: { id: { in: porMatricula.map((m) => m.comprobanteId) } } });
    await prisma.asignacionCupo.deleteMany({ where: { convocatoriaId: { in: creados.convocatorias } } });
    // Solo se elimina una postulación en Borrador (D-030): se devuelve a Borrador antes de borrarla.
    await prisma.postulacion.updateMany({ where: { id: { in: creados.postulaciones } }, data: { estado: 'borrador' } });
    await prisma.postulacion.deleteMany({ where: { id: { in: creados.postulaciones } } });
    await prisma.convocatoria.deleteMany({ where: { id: { in: creados.convocatorias } } });
    await prisma.usuario.deleteMany({ where: { id: { in: creados.usuarios } } });
    await prisma.programaPeriodo.deleteMany({ where: { programaId: base.programaId } });
    await prisma.periodoAcademico.deleteMany({ where: { id: base.periodoId } });
    await prisma.programa.deleteMany({ where: { id: base.programaId } });
    await prisma.facultad.deleteMany({ where: { id: base.facultadId } });
    await prisma.$disconnect();
    await rm(carpeta, { recursive: true, force: true });
  });

  it('dos registros simultáneos de la misma postulación dejan una sola matrícula (el otro recibe 409)', async () => {
    const { postulacionId } = await escenario();
    const resultados = await Promise.allSettled([matriculas.registrar(actor, postulacionId), matriculas.registrar(actor, postulacionId)]);
    expect(resultados.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rechazo = resultados.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(rechazo.reason).toBeInstanceOf(ConflictException);
    expect(((rechazo.reason as ConflictException).getResponse() as { error: string }).error).toBe('ya-matriculada');
    expect(await prisma.matricula.count({ where: { postulacionId } })).toBe(1);
    expect(await prisma.historialMatricula.count({ where: { matricula: { postulacionId } } })).toBe(1);
    const m = await prisma.matricula.findUniqueOrThrow({ where: { postulacionId }, select: { codigo: true, comprobante: { select: { tamano: true } } } });
    expect(m.codigo).toMatch(/^[0-9A-HJKMNP-TV-Z]{16}$/);
    expect(m.comprobante.tamano).toBeGreaterThan(500);
    // La verificación pública devuelve solo lo permitido.
    expect(Object.keys(await matriculas.verificar(m.codigo)).sort()).toEqual(['convocatoria', 'estado', 'fechaMatricula', 'programa', 'valido']);
  });

  it('con la convocatoria abierta no se registra (D-072)', async () => {
    const { postulacionId } = await escenario('abierta');
    await expect(matriculas.registrar(actor, postulacionId)).rejects.toBeInstanceOf(ConflictException);
    expect(await prisma.matricula.count({ where: { postulacionId } })).toBe(0);
  });

  it('PostgreSQL rechaza retirada → vigente, finalizada, cambiar el código y un retiro sin motivo', async () => {
    const { postulacionId } = await escenario();
    const vista = await matriculas.registrar(actor, postulacionId);
    creados.matriculas.push(vista.id);
    await expect(prisma.matricula.update({ where: { id: vista.id }, data: { estado: 'retirada' } })).rejects.toThrow();
    await expect(prisma.matricula.update({ where: { id: vista.id }, data: { codigo: 'ZZZZZZZZZZZZZZZZ' } })).rejects.toThrow(/no se modifican/);
    await matriculas.retirar(actor, vista.id, 'Prueba de integración');
    await expect(prisma.matricula.update({ where: { id: vista.id }, data: { estado: 'vigente' } })).rejects.toThrow(/no cambia de estado/);
    await expect(prisma.matricula.update({ where: { id: vista.id }, data: { estado: 'finalizada', finalizadaEn: new Date() } })).rejects.toThrow(/no cambia de estado/);
    await expect(matriculas.retirar(actor, vista.id, 'Otra vez')).rejects.toBeInstanceOf(ConflictException);
    const historial = await prisma.historialMatricula.findMany({ where: { matriculaId: vista.id } });
    await expect(prisma.historialMatricula.update({ where: { id: historial[0]!.id }, data: { motivo: 'x' } })).rejects.toThrow(/no se modifica/);
    // D-071: el retiro no libera el cupo ni cambia la postulación.
    expect(await prisma.asignacionCupo.count({ where: { postulacionId, liberadaEn: null } })).toBe(1);
    expect((await prisma.postulacion.findUniqueOrThrow({ where: { id: postulacionId } })).estado).toBe('admitida');
  });

  it('al cerrar la convocatoria, las matrículas vigentes pasan a finalizada (D-069)', async () => {
    const { convocatoriaId, postulacionId } = await escenario();
    const vista = await matriculas.registrar(actor, postulacionId);
    await prisma.$transaction(async (tx) => {
      await tx.convocatoria.update({ where: { id: convocatoriaId }, data: { estado: 'cerrada', cerradaEn: new Date() } });
      expect(await matriculas.finalizarVigentes(tx, convocatoriaId, actor.id, '::1')).toBe(1);
    });
    const m = await prisma.matricula.findUniqueOrThrow({ where: { id: vista.id } });
    expect(m.estado).toBe('finalizada');
    expect(m.finalizadaEn).not.toBeNull();
    await expect(matriculas.retirar(actor, vista.id, 'Tarde')).rejects.toBeInstanceOf(ConflictException);
  });
});

import { randomBytes, randomInt } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConflictException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import dotenv from 'dotenv';
import { ArchivosService } from '../archivos/archivos.service.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { AdmisionesService } from '../admisiones/admisiones.service.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { ConvocatoriasService } from '../convocatorias/convocatorias.service.js';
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
  let convocatorias: ConvocatoriasService;
  let admisiones: AdmisionesService;
  let carpeta: string;
  let actor: { id: string; direccionIp: string };
  const sufijo = randomBytes(4).toString('hex');
  const creados = { convocatorias: [] as string[], usuarios: [] as string[], postulaciones: [] as string[], matriculas: [] as string[] };
  let base: { facultadId: string; programaId: string; periodoId: string };

  async function escenario(estadoConvocatoria: 'en_curso' | 'abierta' | 'preparacion' = 'en_curso') {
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
    matriculas = new MatriculasService(prisma, auditoria, archivos, new NotificacionesService(prisma), config);
    convocatorias = new ConvocatoriasService(prisma, auditoria, config, matriculas);
    admisiones = new AdmisionesService(prisma, auditoria, new NotificacionesService(prisma), config);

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
    // Avisos de matrícula registrada (módulo 14, E1): se limpian con sus envíos y notificaciones.
    const idsMatricula = porMatricula.map((m) => m.id);
    await prisma.$executeRaw`DELETE FROM envios_notificacion WHERE notificacion_id IN (SELECT id FROM notificaciones WHERE evento_id IN (SELECT id FROM eventos_notificacion WHERE datos->>'matriculaId' = ANY(${idsMatricula}::text[])))`;
    await prisma.$executeRaw`DELETE FROM notificaciones WHERE evento_id IN (SELECT id FROM eventos_notificacion WHERE datos->>'matriculaId' = ANY(${idsMatricula}::text[]))`;
    await prisma.$executeRaw`DELETE FROM eventos_notificacion WHERE datos->>'matriculaId' = ANY(${idsMatricula}::text[])`;
    await prisma.historialMatricula.deleteMany({ where: { matriculaId: { in: porMatricula.map((m) => m.id) } } });
    await prisma.matricula.deleteMany({ where: { id: { in: porMatricula.map((m) => m.id) } } });
    await prisma.archivo.deleteMany({ where: { id: { in: porMatricula.map((m) => m.comprobanteId) } } });
    await prisma.asignacionCupo.deleteMany({ where: { convocatoriaId: { in: creados.convocatorias } } });
    // Avisos de decisiones y ofertas (D-293): se limpian con sus envíos y notificaciones.
    await prisma.$executeRaw`DELETE FROM envios_notificacion WHERE notificacion_id IN (SELECT id FROM notificaciones WHERE evento_id IN (SELECT id FROM eventos_notificacion WHERE datos->>'postulacionId' = ANY(${creados.postulaciones}::text[])))`;
    await prisma.$executeRaw`DELETE FROM notificaciones WHERE evento_id IN (SELECT id FROM eventos_notificacion WHERE datos->>'postulacionId' = ANY(${creados.postulaciones}::text[]))`;
    await prisma.$executeRaw`DELETE FROM eventos_notificacion WHERE datos->>'postulacionId' = ANY(${creados.postulaciones}::text[])`;
    await prisma.decisionAdmision.deleteMany({ where: { postulacionId: { in: creados.postulaciones } } });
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
    const pdfsAntes = (await readdir(carpeta, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).length;
    const resultados = await Promise.allSettled([matriculas.registrar(actor, postulacionId), matriculas.registrar(actor, postulacionId)]);
    expect(resultados.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rechazo = resultados.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(rechazo.reason).toBeInstanceOf(ConflictException);
    expect(((rechazo.reason as ConflictException).getResponse() as { error: string }).error).toBe('ya-matriculada');
    expect(await prisma.matricula.count({ where: { postulacionId } })).toBe(1);
    // El PDF del perdedor se descarta: solo queda uno nuevo.
    const pdfsDespues = (await readdir(carpeta, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).length;
    expect(pdfsDespues - pdfsAntes).toBe(1);
    expect(await prisma.historialMatricula.count({ where: { matricula: { postulacionId } } })).toBe(1);
    const m = await prisma.matricula.findUniqueOrThrow({ where: { postulacionId }, select: { codigo: true, comprobante: { select: { tamano: true } } } });
    expect(m.codigo).toMatch(/^[0-9A-HJKMNP-TV-Z]{16}$/);
    expect(m.comprobante.tamano).toBeGreaterThan(500);
    // La verificación pública devuelve solo lo permitido.
    expect(Object.keys(await matriculas.verificar(m.codigo)).sort()).toEqual(['convocatoria', 'estado', 'fechaMatricula', 'programa', 'valido']);
  });

  it('D-313: el comprobante lo audita la gestión que no lo subió, no la persona dueña; en cuarentena es un 404', async () => {
    const { postulacionId } = await escenario();
    const vista = await matriculas.registrar(actor, postulacionId);
    creados.matriculas.push(vista.id);
    const m = await prisma.matricula.findUniqueOrThrow({ where: { id: vista.id }, select: { comprobanteId: true, estudianteId: true } });
    const otraGestion = await prisma.usuario.findFirstOrThrow({ where: { id: { not: actor.id } }, select: { id: true } });
    const auditadas = (actorId: string) => prisma.auditoria.count({ where: { accion: 'archivo.descargado', recursoId: m.comprobanteId, actorId } });
    (await matriculas.miComprobante(m.estudianteId, vista.id)).contenido.destroy();
    expect(await auditadas(m.estudianteId)).toBe(0);
    (await matriculas.comprobante(vista.id, otraGestion.id)).contenido.destroy();
    expect(await auditadas(otraGestion.id)).toBe(1);
    // D-313 ampliada: también se audita a quien registró la matrícula.
    (await matriculas.comprobante(vista.id, actor.id)).contenido.destroy();
    expect(await auditadas(actor.id)).toBe(1);
    await prisma.archivo.update({ where: { id: m.comprobanteId }, data: { estado: 'en_cuarentena' } });
    await expect(matriculas.miComprobante(m.estudianteId, vista.id)).rejects.toMatchObject({ status: 404 });
    await expect(matriculas.comprobante(vista.id, otraGestion.id)).rejects.toMatchObject({ status: 404 });
    expect(await auditadas(otraGestion.id)).toBe(1);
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
    await expect(prisma.matricula.update({ where: { id: vista.id }, data: { estado: 'retirada' } })).rejects.toThrow(/matriculas_retiro/);
    await expect(prisma.matricula.update({ where: { id: vista.id }, data: { codigo: 'ZZZZZZZZZZZZZZZZ' } })).rejects.toThrow(/no se modifican/);
    await matriculas.retirar(actor, vista.id, 'Prueba de integración');
    await expect(prisma.matricula.update({ where: { id: vista.id }, data: { estado: 'vigente' } })).rejects.toThrow(/no cambia de estado/);
    await expect(prisma.matricula.update({ where: { id: vista.id }, data: { estado: 'finalizada', finalizadaEn: new Date() } })).rejects.toThrow(/no cambia de estado/);
    await expect(matriculas.retirar(actor, vista.id, 'Otra vez')).rejects.toBeInstanceOf(ConflictException);
    // Una retirada no cambia ninguna columna (salvo actualizado_en).
    await expect(prisma.matricula.update({ where: { id: vista.id }, data: { motivoRetiro: 'Otro motivo' } })).rejects.toThrow(/no se modifica/);
    const historial = await prisma.historialMatricula.findMany({ where: { matriculaId: vista.id } });
    await expect(prisma.historialMatricula.update({ where: { id: historial[0]!.id }, data: { motivo: 'x' } })).rejects.toThrow(/no se modifica/);
    // D-071: el retiro no libera el cupo ni cambia la postulación.
    expect(await prisma.asignacionCupo.count({ where: { postulacionId, liberadaEn: null } })).toBe(1);
    expect((await prisma.postulacion.findUniqueOrThrow({ where: { id: postulacionId } })).estado).toBe('admitida');
  });

  it('PostgreSQL protege el comprobante, el cupo y el responsable, y los datos de cierre de una vigente', async () => {
    const { postulacionId } = await escenario();
    const otra = await escenario();
    const vista = await matriculas.registrar(actor, postulacionId);
    const otraVista = await matriculas.registrar(actor, otra.postulacionId);
    const otraFila = await prisma.matricula.findUniqueOrThrow({ where: { id: otraVista.id } });
    const proteccion = /no se modifican/;
    await expect(prisma.matricula.update({ where: { id: vista.id }, data: { comprobanteId: otraFila.comprobanteId } })).rejects.toThrow(proteccion);
    await expect(prisma.matricula.update({ where: { id: vista.id }, data: { asignacionCupoId: otraFila.asignacionCupoId } })).rejects.toThrow(proteccion);
    const otroUsuario = await prisma.usuario.findFirstOrThrow({ where: { id: { not: actor.id } }, select: { id: true } });
    await expect(prisma.matricula.update({ where: { id: vista.id }, data: { responsableId: otroUsuario.id } })).rejects.toThrow(proteccion);
    await expect(prisma.matricula.update({ where: { id: vista.id }, data: { retiradaEn: new Date() } })).rejects.toThrow(/matriculas_vigente_sin_cierre/);
    await expect(prisma.matricula.update({ where: { id: vista.id }, data: { estado: 'retirada', retiradaEn: new Date(), motivoRetiro: 'Sin responsable' } })).rejects.toThrow(/matriculas_retiro/);
    expect((await prisma.matricula.findUniqueOrThrow({ where: { id: vista.id } })).estado).toBe('vigente');
  });

  it('al cerrar la convocatoria con el servicio real, las matrículas vigentes pasan a finalizada (D-069)', async () => {
    const { convocatoriaId, postulacionId } = await escenario();
    const vista = await matriculas.registrar(actor, postulacionId);
    await convocatorias.cambiarEstado(actor, convocatoriaId, 'cerrar');
    expect((await prisma.convocatoria.findUniqueOrThrow({ where: { id: convocatoriaId } })).estado).toBe('cerrada');
    const m = await prisma.matricula.findUniqueOrThrow({ where: { id: vista.id } });
    expect(m.estado).toBe('finalizada');
    expect(m.finalizadaEn).not.toBeNull();
    await expect(matriculas.retirar(actor, vista.id, 'Tarde')).rejects.toBeInstanceOf(ConflictException);
  });

  it('D-070: con la matrícula retirada se cambia la decisión, se libera el cupo y la matrícula queda intacta', async () => {
    const { postulacionId } = await escenario('preparacion');
    const vista = await matriculas.registrar(actor, postulacionId);
    await expect(admisiones.decidir(actor, postulacionId, { resultado: 'no_admitida', observaciones: 'Cambio de criterio' })).rejects.toBeInstanceOf(ConflictException);
    await matriculas.retirar(actor, vista.id, 'Razones personales');
    const antes = await prisma.matricula.findUniqueOrThrow({ where: { id: vista.id } });
    await admisiones.decidir(actor, postulacionId, { resultado: 'no_admitida', observaciones: 'Cambio de criterio' });
    expect((await prisma.postulacion.findUniqueOrThrow({ where: { id: postulacionId } })).estado).toBe('no_admitida');
    expect(await prisma.asignacionCupo.count({ where: { postulacionId, liberadaEn: null } })).toBe(0);
    expect(await prisma.matricula.findUniqueOrThrow({ where: { id: vista.id } })).toEqual(antes);
  });

  it('D-075: cancelar retira las vigentes con motivo y deja intactas las finalizadas y retiradas; suspender no cambia nada', async () => {
    const { convocatoriaId, postulacionId } = await escenario();
    const vigente = await matriculas.registrar(actor, postulacionId);
    await convocatorias.cambiarEstado(actor, convocatoriaId, 'suspender', 'Pausa de prueba');
    expect((await prisma.matricula.findUniqueOrThrow({ where: { id: vigente.id } })).estado).toBe('vigente');
    await convocatorias.cambiarEstado(actor, convocatoriaId, 'reanudar');

    // Otra matrícula, ya retirada antes de la cancelación.
    const extra = await prisma.usuario.create({
      data: {
        tipoIdentificacion: 'cedula',
        numeroIdentificacion: `99${String(randomInt(0, 100_000_000)).padStart(8, '0')}`,
        nombres: 'Prueba',
        apellidos: 'Cancelación',
        correo: `can-${sufijo}@correo.example`,
        telefono: '+593990000097',
      },
      select: { id: true },
    });
    creados.usuarios.push(extra.id);
    const p2 = await prisma.postulacion.create({
      data: { convocatoriaId, postulanteId: extra.id, estado: 'admitida', datosEnviados: {}, enviadaEn: new Date(), validadaEn: new Date() },
      select: { id: true },
    });
    creados.postulaciones.push(p2.id);
    await prisma.asignacionCupo.create({ data: { convocatoriaId, postulacionId: p2.id, asignadoPorId: actor.id } });
    const previa = await matriculas.registrar(actor, p2.id);
    await matriculas.retirar(actor, previa.id, 'Retiro previo');
    const retiradaAntes = await prisma.matricula.findUniqueOrThrow({ where: { id: previa.id } });

    await convocatorias.cambiarEstado(actor, convocatoriaId, 'cancelar', 'Cancelación de prueba');
    const m = await prisma.matricula.findUniqueOrThrow({ where: { id: vigente.id } });
    expect(m.estado).toBe('retirada');
    expect(m.motivoRetiro).toBe('Convocatoria cancelada');
    expect(m.retiradaPorId).toBe(actor.id);
    expect(m.retiradaEn).not.toBeNull();
    const historial = await prisma.historialMatricula.findMany({ where: { matriculaId: vigente.id }, orderBy: { creadoEn: 'asc' } });
    expect(historial.at(-1)).toMatchObject({ estadoAnterior: 'vigente', estadoNuevo: 'retirada', motivo: 'Convocatoria cancelada' });
    expect(await prisma.matricula.findUniqueOrThrow({ where: { id: previa.id } })).toEqual(retiradaAntes);
  });
});

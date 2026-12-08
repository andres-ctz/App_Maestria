import { randomBytes, randomInt } from 'node:crypto';
import { ConflictException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import dotenv from 'dotenv';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AdmisionesService } from './admisiones.service.js';

/**
 * Concurrencia de cupos contra la base de datos local (D-062). Solo se ejecuta con PRUEBAS_BD=true:
 *   PRUEBAS_BD=true pnpm test -- admisiones.integracion
 * Crea sus propios datos ficticios y los borra al terminar. La auditoría es inalterable (§16), así
 * que sus filas permanecen; por eso el actor es el administrador del seed y no un usuario temporal.
 */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

describeBd('Admisiones — concurrencia de cupos (PostgreSQL local)', () => {
  let prisma: PrismaService;
  let admisiones: AdmisionesService;
  let actor: { id: string; direccionIp: string };
  const sufijo = randomBytes(4).toString('hex');
  const creados = { convocatorias: [] as string[], usuarios: [] as string[], postulaciones: [] as string[] };
  let base: { facultadId: string; programaId: string; periodoId: string };

  const codigoDe = async (p: Promise<unknown>): Promise<string> => {
    try {
      await p;
    } catch (e) {
      if (e instanceof ConflictException) return (e.getResponse() as { error: string }).error;
      throw e;
    }
    return 'ok';
  };

  /** Una convocatoria abierta con `cupos` y una postulación por cada estado indicado (validadas el 1 de diciembre, en orden). */
  async function escenario(cupos: number, estados: ('validada' | 'lista_espera')[]) {
    const c = await prisma.convocatoria.create({
      data: {
        nombre: `Integración ${sufijo} ${creados.convocatorias.length}`,
        programaId: base.programaId,
        periodoId: base.periodoId,
        cupos,
        estado: 'abierta',
        aperturaPostulaciones: new Date('2026-11-01T00:00:00Z'),
        cierrePostulaciones: new Date('2027-06-01T00:00:00Z'),
        fechaInicio: new Date('2027-06-10T00:00:00Z'),
        fechaFin: new Date('2027-07-01T00:00:00Z'),
      },
      select: { id: true },
    });
    creados.convocatorias.push(c.id);
    const ids: string[] = [];
    for (const [i, estado] of estados.entries()) {
      const n = creados.usuarios.length;
      const u = await prisma.usuario.create({
        data: {
          tipoIdentificacion: 'cedula',
          numeroIdentificacion: `99${String(randomInt(0, 100_000_000)).padStart(8, '0')}`,
          nombres: 'Prueba',
          apellidos: `Integración ${n}`,
          correo: `int-${sufijo}-${n}@correo.example`,
          telefono: '+593990000099',
        },
        select: { id: true },
      });
      creados.usuarios.push(u.id);
      const p = await prisma.postulacion.create({
        data: {
          convocatoriaId: c.id,
          postulanteId: u.id,
          estado,
          datosEnviados: {},
          enviadaEn: new Date(),
          validadaEn: new Date(`2026-12-01T10:0${i}:00Z`),
        },
        select: { id: true },
      });
      creados.postulaciones.push(p.id);
      ids.push(p.id);
    }
    return { convocatoriaId: c.id, ids };
  }

  const cuposVigentes = async (convocatoriaId: string) => {
    const asignados = await prisma.asignacionCupo.count({ where: { convocatoriaId, liberadaEn: null } });
    const reservados = await prisma.ofertaVacante.count({ where: { convocatoriaId, estado: 'pendiente' } });
    return { asignados, reservados };
  };

  beforeAll(async () => {
    dotenv.config({ path: '../../.env' });
    dotenv.config({ path: '.env', override: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    admisiones = new AdmisionesService(prisma, new AuditoriaService(prisma), new NotificacionesService(prisma), { get: () => 'America/Guayaquil' } as unknown as ConfigService);

    const admin = await prisma.usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } });
    actor = { id: admin.id, direccionIp: '::1' };
    const facultad = await prisma.facultad.create({ data: { codigo: `ZZ${sufijo}`, nombre: 'Facultad de integración' }, select: { id: true } });
    const programa = await prisma.programa.create({
      data: { codigo: `ZZ${sufijo}`, nombre: 'Programa de integración', facultadId: facultad.id, modalidad: 'virtual' },
      select: { id: true },
    });
    const periodo = await prisma.periodoAcademico.create({
      data: { codigo: `ZZ${sufijo}`, nombre: 'Período de integración', fechaInicio: new Date('2026-09-01T00:00:00Z'), fechaFin: new Date('2027-08-01T00:00:00Z') },
      select: { id: true },
    });
    await prisma.programaPeriodo.create({ data: { programaId: programa.id, periodoId: periodo.id } });
    base = { facultadId: facultad.id, programaId: programa.id, periodoId: periodo.id };
  });

  afterAll(async () => {
    if (!prisma) return;
    const porConvocatoria = { convocatoriaId: { in: creados.convocatorias } };
    await prisma.asignacionCupo.deleteMany({ where: porConvocatoria });
    await prisma.ofertaVacante.deleteMany({ where: porConvocatoria });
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
  });

  it('con un solo cupo, dos admisiones simultáneas: una tiene éxito y la otra recibe 409 sin-cupos', async () => {
    const { convocatoriaId, ids } = await escenario(1, ['validada', 'validada']);
    const resultados = await Promise.allSettled(ids.map((id) => admisiones.decidir(actor, id, { resultado: 'admitida' })));
    const codigos = await Promise.all(resultados.map((r) => (r.status === 'fulfilled' ? 'ok' : codigoDe(Promise.reject(r.reason)))));
    expect(codigos.filter((c) => c === 'ok')).toHaveLength(1);
    expect(codigos.filter((c) => c === 'sin-cupos')).toHaveLength(1);
    expect(await cuposVigentes(convocatoriaId)).toEqual({ asignados: 1, reservados: 0 });
  });

  it('con un solo cupo, dos ofertas simultáneas: una reserva el cupo y la otra recibe 409 sin-cupos', async () => {
    const { convocatoriaId, ids } = await escenario(1, ['lista_espera', 'lista_espera']);
    const limite = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    const resultados = await Promise.allSettled([
      admisiones.ofrecer(actor, ids[0]!, { fechaLimite: limite }),
      admisiones.ofrecer(actor, ids[1]!, { fechaLimite: limite, motivoSalto: 'Prueba de concurrencia' }),
    ]);
    const codigos = await Promise.all(resultados.map((r) => (r.status === 'fulfilled' ? 'ok' : codigoDe(Promise.reject(r.reason)))));
    expect(codigos.sort()).toEqual(['ok', 'sin-cupos']);
    expect(await cuposVigentes(convocatoriaId)).toEqual({ asignados: 0, reservados: 1 });
  });

  it('una admisión y una oferta simultáneas por el último cupo: solo una lo obtiene', async () => {
    const { convocatoriaId, ids } = await escenario(1, ['validada', 'lista_espera']);
    const limite = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    const resultados = await Promise.allSettled([
      admisiones.decidir(actor, ids[0]!, { resultado: 'admitida' }),
      admisiones.ofrecer(actor, ids[1]!, { fechaLimite: limite }),
    ]);
    expect(resultados.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const { asignados, reservados } = await cuposVigentes(convocatoriaId);
    expect(asignados + reservados).toBe(1);
  });

  it('la asignación de cupo se audita aparte (D-333), en la decisión directa, con el programa', async () => {
    const directa = await escenario(2, ['validada']);
    await admisiones.decidir(actor, directa.ids[0]!, { resultado: 'admitida' });
    const cupoDirecto = await prisma.asignacionCupo.findFirstOrThrow({ where: { postulacionId: directa.ids[0]! }, select: { id: true } });
    const evDirecto = await prisma.auditoria.findFirstOrThrow({ where: { accion: 'admision.cupo_asignado', recursoId: directa.ids[0]! } });
    expect(evDirecto.valorNuevo).toEqual({ asignacionCupoId: cupoDirecto.id, origen: 'decision' });
    expect(evDirecto.programaId).toBe(base.programaId);
    expect(evDirecto.actorId).toBe(actor.id);

    // La aceptación de una oferta la hace la persona postulante: su evento se prueba en admisiones.spec.ts (con un actor
    // temporal no se podría borrar el usuario, porque la auditoría es inalterable y lo referencia).
  });

  it('PostgreSQL impide cambiar la fecha de validación y repetir una oferta pendiente', async () => {
    const { convocatoriaId, ids } = await escenario(3, ['lista_espera']);
    await expect(prisma.postulacion.update({ where: { id: ids[0]! }, data: { validadaEn: new Date() } })).rejects.toThrow(/fecha de validación/);
    const datos = { postulacionId: ids[0]!, convocatoriaId, creadaPorId: actor.id, fechaLimite: new Date(Date.now() + 86_400_000) };
    await prisma.ofertaVacante.create({ data: datos });
    await expect(prisma.ofertaVacante.create({ data: datos })).rejects.toThrow();
    expect(await cuposVigentes(convocatoriaId)).toEqual({ asignados: 0, reservados: 1 });
  });
});

import { randomBytes } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import dotenv from 'dotenv';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { ConvocatoriasService } from '../convocatorias/convocatorias.service.js';
import type { MatriculasService } from '../matriculas/matriculas.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificacionesService } from './notificaciones.service.js';
import { procesarHasta } from './prueba-utiles.js';

/**
 * Aviso al cerrar la convocatoria (D-426): contra la base local, solo con PRUEBAS_BD=true.
 *   PRUEBAS_BD=true pnpm test -- eventos-convocatoria-cerrada.integracion
 * `sincronizar` mueve a Preparación toda convocatoria abierta con el cierre vencido que haya en la base de pruebas.
 * Crea sus datos ficticios y los borra; los usuarios son fijos (upsert por correo) y quedan inactivos. La auditoría es inalterable y se conserva.
 */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

describeBd('Notificaciones: convocatoria cerrada (base local)', () => {
  let prisma: PrismaService;
  let notificaciones: NotificacionesService;
  let convocatorias: ConvocatoriasService;
  const sufijo = randomBytes(4).toString('hex');
  const ids = { facultad: '', periodo: '', programa: '', convocatoria: '', usuarios: [] as string[], postulaciones: {} as Record<string, string> };

  const postulante = async (n: number) =>
    (
      await prisma.usuario.upsert({
        where: { correo: `postulante${n}.convocatoria-cerrada@correo.example` },
        create: {
          tipoIdentificacion: 'cedula',
          numeroIdentificacion: `99000301${String(n).padStart(2, '0')}`,
          nombres: `Postulante ${n}`,
          apellidos: 'Pruebas de convocatoria cerrada',
          correo: `postulante${n}.convocatoria-cerrada@correo.example`,
          telefono: '+593990000104',
          roles: { create: [{ rol: 'postulante' }] },
        },
        update: { estado: 'activo' },
        select: { id: true },
      })
    ).id;

  beforeAll(async () => {
    dotenv.config({ path: '../../.env', quiet: true });
    dotenv.config({ path: '.env', override: true, quiet: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    const config = { get: (k: string) => (k === 'TIME_ZONE' ? 'America/Guayaquil' : undefined) } as unknown as ConfigService;
    notificaciones = new NotificacionesService(prisma);
    convocatorias = new ConvocatoriasService(prisma, new AuditoriaService(prisma), config, {} as MatriculasService, notificaciones);

    ids.facultad = (await prisma.facultad.create({ data: { codigo: `ZC${sufijo}`, nombre: 'Facultad de integración (convocatoria cerrada)' }, select: { id: true } })).id;
    ids.periodo = (
      await prisma.periodoAcademico.create({
        data: { codigo: `ZC${sufijo}`, nombre: 'Período de integración (convocatoria cerrada)', fechaInicio: new Date('2026-06-01T00:00:00Z'), fechaFin: new Date('2027-08-01T00:00:00Z') },
        select: { id: true },
      })
    ).id;
    ids.programa = (await prisma.programa.create({ data: { codigo: `ZC${sufijo}`, nombre: 'Programa (convocatoria cerrada)', facultadId: ids.facultad, modalidad: 'virtual' }, select: { id: true } })).id;
    await prisma.programaPeriodo.create({ data: { programaId: ids.programa, periodoId: ids.periodo } });
    ids.convocatoria = (
      await prisma.convocatoria.create({
        data: {
          nombre: `Convocatoria cerrada ${sufijo}`,
          programaId: ids.programa,
          periodoId: ids.periodo,
          cupos: 10,
          estado: 'abierta',
          aperturaPostulaciones: new Date('2026-07-01T00:00:00Z'),
          cierrePostulaciones: new Date('2026-08-01T00:00:00Z'),
          fechaInicio: new Date('2027-06-10T00:00:00Z'),
          fechaFin: new Date('2027-07-01T00:00:00Z'),
        },
        select: { id: true },
      })
    ).id;
    const estados = ['borrador', 'recibida', 'en_revision', 'pendiente_correccion', 'validada'] as const;
    for (const [i, estado] of estados.entries()) {
      const postulanteId = await postulante(i + 1);
      ids.usuarios.push(postulanteId);
      const p = await prisma.postulacion.create({
        data: { convocatoriaId: ids.convocatoria, postulanteId, estado, ...(estado === 'borrador' ? {} : { datosEnviados: {}, enviadaEn: new Date() }), ...(estado === 'validada' ? { validadaEn: new Date() } : {}) },
        select: { id: true },
      });
      ids.postulaciones[estado] = p.id;
    }
  });

  afterAll(async () => {
    if (!prisma) return;
    const postulaciones = Object.values(ids.postulaciones);
    const limpiar = async (accion: () => Promise<unknown>) => {
      try {
        await accion();
      } catch (error) {
        console.warn('Limpieza de eventos-convocatoria-cerrada.integracion:', error instanceof Error ? error.message : error);
      }
    };
    await limpiar(() => prisma.$executeRaw`DELETE FROM envios_notificacion WHERE notificacion_id IN (SELECT id FROM notificaciones WHERE evento_id IN (SELECT id FROM eventos_notificacion WHERE datos->>'postulacionId' = ANY(${postulaciones}::text[])))`);
    await limpiar(() => prisma.$executeRaw`DELETE FROM notificaciones WHERE evento_id IN (SELECT id FROM eventos_notificacion WHERE datos->>'postulacionId' = ANY(${postulaciones}::text[]))`);
    await limpiar(() => prisma.$executeRaw`DELETE FROM eventos_notificacion WHERE datos->>'postulacionId' = ANY(${postulaciones}::text[])`);
    await limpiar(() => prisma.historialPostulacion.deleteMany({ where: { postulacionId: { in: postulaciones } } }));
    // Solo se elimina una postulación en Borrador (D-030): se devuelve a Borrador antes de borrarla.
    await limpiar(() => prisma.postulacion.updateMany({ where: { id: { in: postulaciones } }, data: { estado: 'borrador' } }));
    await limpiar(() => prisma.postulacion.deleteMany({ where: { id: { in: postulaciones } } }));
    await limpiar(() => prisma.convocatoria.deleteMany({ where: { id: ids.convocatoria } }));
    await limpiar(() => prisma.usuario.updateMany({ where: { id: { in: ids.usuarios } }, data: { estado: 'inactivo' } }));
    await limpiar(() => prisma.programaPeriodo.deleteMany({ where: { programaId: ids.programa } }));
    await limpiar(() => prisma.programa.deleteMany({ where: { id: ids.programa } }));
    await limpiar(() => prisma.periodoAcademico.deleteMany({ where: { id: ids.periodo } }));
    await limpiar(() => prisma.facultad.deleteMany({ where: { id: ids.facultad } }));
    await prisma.$disconnect();
  });

  it('al pasar a Preparación avisa una vez a cada postulación vigente y a cada borrador, con el texto que corresponde, y no repite', async () => {
    await convocatorias.sincronizar();
    expect((await prisma.convocatoria.findUniqueOrThrow({ where: { id: ids.convocatoria } })).estado).toBe('preparacion');

    const eventos = await prisma.eventoNotificacion.findMany({ where: { claveEvento: { startsWith: 'convocatoria.cerrada:' }, recursoId: { in: Object.values(ids.postulaciones) } } });
    expect(eventos.map((e) => e.recursoId).sort()).toEqual([ids.postulaciones.borrador, ids.postulaciones.recibida, ids.postulaciones.en_revision, ids.postulaciones.pendiente_correccion].sort());
    expect(eventos.every((e) => e.tipo === 'convocatoria_cerrada')).toBe(true);
    await procesarHasta(notificaciones, prisma, ...eventos.map((e) => e.id));

    const de = async (estado: keyof typeof ids.postulaciones) => {
      const evento = eventos.find((e) => e.recursoId === ids.postulaciones[estado])!;
      return prisma.notificacion.findMany({ where: { eventoId: evento.id } });
    };
    const [borrador] = await de('borrador');
    expect(borrador).toMatchObject({ tipo: 'convocatoria_cerrada', titulo: 'Cerró la convocatoria', cuerpo: 'La convocatoria cerró y ya no se puede enviar tu postulación.', enlace: '/postulante/postulaciones' });
    for (const estado of ['recibida', 'en_revision', 'pendiente_correccion'] as const) {
      const filas = await de(estado);
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({ cuerpo: 'La convocatoria cerró; tu postulación sigue en revisión.' });
    }
    // La postulación ya validada no recibe aviso.
    expect(await prisma.eventoNotificacion.count({ where: { claveEvento: `convocatoria.cerrada:${ids.postulaciones.validada}` } })).toBe(0);

    // Una nueva pasada no repite avisos (la convocatoria ya no está Abierta).
    await convocatorias.sincronizar();
    expect(await prisma.eventoNotificacion.count({ where: { claveEvento: { startsWith: 'convocatoria.cerrada:' }, recursoId: { in: Object.values(ids.postulaciones) } } })).toBe(4);
  });
});

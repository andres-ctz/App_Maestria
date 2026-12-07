import { randomBytes, randomInt } from 'node:crypto';
import { BadRequestException, ExecutionContext, ForbiddenException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { jest } from '@jest/globals';
import dotenv from 'dotenv';
import { AdmisionesService } from '../admisiones/admisiones.service.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { CorreoService } from '../correo/correo.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificacionesController } from './notificaciones.controller.js';
import { EnviosCorreoService, LOTE_ENVIOS } from './envios.service.js';
import { NotificacionesService } from './notificaciones.service.js';
import { procesarTodo } from './prueba-utiles.js';

/**
 * Notificaciones, fase C (correo e historial; D-293, D-297, D-298), contra la base local. Solo con PRUEBAS_BD=true:
 *   PRUEBAS_BD=true pnpm test -- correo.integracion
 * El transporte de correo es falso: no hay SMTP real. Crea sus datos ficticios y los borra al terminar.
 */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

describeBd('Notificaciones, fase C: correo e historial (base local)', () => {
  let prisma: PrismaService;
  let notificaciones: NotificacionesService;
  let envios: EnviosCorreoService;
  let admisiones: AdmisionesService;
  let actor: { id: string; direccionIp: string };
  let base: { facultadId: string; programaId: string; periodoId: string };
  const sendMail = jest.fn(async (_mensaje: { to: string; subject: string; text: string; html: string }) => ({}));
  const sufijo = randomBytes(4).toString('hex');
  const creados = { convocatorias: [] as string[], usuarios: [] as string[], postulaciones: [] as string[] };

  async function escenario(estados: ('validada' | 'lista_espera')[], prefijo = 'correo') {
    const c = await prisma.convocatoria.create({
      data: {
        nombre: `Correo ${sufijo} ${creados.convocatorias.length}`,
        programaId: base.programaId,
        periodoId: base.periodoId,
        cupos: 20,
        estado: 'abierta',
        aperturaPostulaciones: new Date('2026-11-01T00:00:00Z'),
        cierrePostulaciones: new Date('2027-06-01T00:00:00Z'),
        fechaInicio: new Date('2027-06-10T00:00:00Z'),
        fechaFin: new Date('2027-07-01T00:00:00Z'),
      },
      select: { id: true },
    });
    creados.convocatorias.push(c.id);
    const personas: { postulacionId: string; usuarioId: string; correo: string }[] = [];
    for (const [i, estado] of estados.entries()) {
      const n = creados.usuarios.length;
      const correo = `${prefijo}-${sufijo}-${n}@correo.example`;
      const u = await prisma.usuario.create({
        data: { tipoIdentificacion: 'cedula', numeroIdentificacion: `99${String(randomInt(0, 100_000_000)).padStart(8, '0')}`, nombres: 'Prueba', apellidos: `Correo ${n}`, correo, telefono: '+593990000099' },
        select: { id: true },
      });
      creados.usuarios.push(u.id);
      const p = await prisma.postulacion.create({
        data: { convocatoriaId: c.id, postulanteId: u.id, estado, datosEnviados: {}, enviadaEn: new Date(), validadaEn: new Date(`2026-12-01T10:0${i}:00Z`) },
        select: { id: true },
      });
      creados.postulaciones.push(p.id);
      personas.push({ postulacionId: p.id, usuarioId: u.id, correo });
    }
    return personas;
  }

  const enviosDe = (usuarioId: string) => prisma.envioNotificacion.findMany({ where: { notificacion: { usuarioId } } });
  /**
   * Procesa los envíos vencidos hasta vaciarlos: cada pasada toma como mucho `LOTE_ENVIOS`, por id, y otras suites o el escenario de demostración
   * pueden dejar envíos pendientes que ocupen el lote antes que los de esta prueba. Los fallidos quedan reprogramados después de `ahora`, así que termina.
   */
  const enviarPendientes = async (ahora: Date = new Date()) => {
    for (let i = 0; i < 100; i += 1) {
      const r = await envios.procesarEnvios(ahora);
      if (r.enviados + r.reintentos + r.fallidos + r.omitidos < LOTE_ENVIOS) return;
    }
    throw new Error('Los envíos pendientes no se vaciaron tras 100 pasadas.');
  };
  const mensajesPara = (correo: string) => sendMail.mock.calls.map((c) => c[0]).filter((m) => m.to === correo);

  beforeAll(async () => {
    dotenv.config({ path: '../../.env' });
    dotenv.config({ path: '.env', override: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    const config = { get: (k: string, defecto?: unknown) => (k === 'TIME_ZONE' ? 'America/Guayaquil' : k === 'URL_FRONTEND' ? 'http://localhost:3000' : defecto) } as unknown as ConfigService;
    notificaciones = new NotificacionesService(prisma);
    envios = new EnviosCorreoService(prisma, new CorreoService(config, { sendMail }), config);
    admisiones = new AdmisionesService(prisma, new AuditoriaService(prisma), notificaciones, config);
    const admin = await prisma.usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } });
    actor = { id: admin.id, direccionIp: '::1' };
    const facultad = await prisma.facultad.create({ data: { codigo: `ZC${sufijo}`, nombre: 'Facultad de integración (correo)' }, select: { id: true } });
    const programa = await prisma.programa.create({ data: { codigo: `ZC${sufijo}`, nombre: 'Programa de integración (correo)', facultadId: facultad.id, modalidad: 'virtual' }, select: { id: true } });
    const periodo = await prisma.periodoAcademico.create({
      data: { codigo: `ZC${sufijo}`, nombre: 'Período de integración (correo)', fechaInicio: new Date('2026-09-01T00:00:00Z'), fechaFin: new Date('2027-08-01T00:00:00Z') },
      select: { id: true },
    });
    await prisma.programaPeriodo.create({ data: { programaId: programa.id, periodoId: periodo.id } });
    base = { facultadId: facultad.id, programaId: programa.id, periodoId: periodo.id };
  });

  beforeEach(() => sendMail.mockClear());

  afterAll(async () => {
    if (!prisma) return;
    try {
      await prisma.configuracionTipoNotificacion.deleteMany({ where: { categoria: 'admisiones' } });
      await prisma.preferenciaNotificacion.deleteMany({ where: { usuarioId: { in: creados.usuarios } } });
      const ids = creados.postulaciones;
      await prisma.$executeRaw`DELETE FROM envios_notificacion WHERE notificacion_id IN (SELECT id FROM notificaciones WHERE evento_id IN (SELECT id FROM eventos_notificacion WHERE datos->>'postulacionId' = ANY(${ids}::text[])))`;
      await prisma.$executeRaw`DELETE FROM notificaciones WHERE evento_id IN (SELECT id FROM eventos_notificacion WHERE datos->>'postulacionId' = ANY(${ids}::text[]))`;
      await prisma.$executeRaw`DELETE FROM eventos_notificacion WHERE datos->>'postulacionId' = ANY(${ids}::text[])`;
      const porConvocatoria = { convocatoriaId: { in: creados.convocatorias } };
      await prisma.asignacionCupo.deleteMany({ where: porConvocatoria });
      await prisma.ofertaVacante.deleteMany({ where: porConvocatoria });
      await prisma.decisionAdmision.deleteMany({ where: { postulacionId: { in: ids } } });
      await prisma.postulacion.updateMany({ where: { id: { in: ids } }, data: { estado: 'borrador' } });
      await prisma.postulacion.deleteMany({ where: { id: { in: ids } } });
      await prisma.convocatoria.deleteMany({ where: { id: { in: creados.convocatorias } } });
      await prisma.usuario.deleteMany({ where: { id: { in: creados.usuarios } } });
      await prisma.programaPeriodo.deleteMany({ where: { programaId: base.programaId } });
      await prisma.periodoAcademico.deleteMany({ where: { id: base.periodoId } });
      await prisma.programa.deleteMany({ where: { id: base.programaId } });
      await prisma.facultad.deleteMany({ where: { id: base.facultadId } });
    } finally {
      await prisma.$disconnect();
    }
  });

  it('D-293: la decisión genera notificación y envío; el correo es genérico, sale al procesar y no se duplica', async () => {
    const [a] = await escenario(['validada']);
    await admisiones.decidir(actor, a!.postulacionId, { resultado: 'no_admitida', observaciones: `Motivo reservado ${sufijo}` });
    const evento = await prisma.eventoNotificacion.findFirstOrThrow({ where: { datos: { path: ['postulacionId'], equals: a!.postulacionId } } });
    expect(evento).toMatchObject({ tipo: 'admision_resuelta', procesadoEn: null });
    expect(evento.claveEvento).toMatch(/^admision\.decision:/);
    expect(JSON.stringify(evento.datos)).not.toContain('Motivo reservado');
    expect(sendMail).not.toHaveBeenCalled(); // nada sale antes de procesar

    await procesarTodo(notificaciones);
    const [n] = await prisma.notificacion.findMany({ where: { usuarioId: a!.usuarioId } });
    expect(n).toMatchObject({ tipo: 'admision_resuelta', enlace: '/postulante/postulaciones' });
    expect(await enviosDe(a!.usuarioId)).toMatchObject([{ canal: 'correo', estado: 'pendiente', intentos: 0 }]);

    await enviarPendientes();
    const mensajes = mensajesPara(a!.correo);
    expect(mensajes).toHaveLength(1);
    expect(mensajes[0]!.subject).toBe('Resultado de admisión');
    for (const cuerpo of [mensajes[0]!.text, mensajes[0]!.html]) {
      expect(cuerpo).toContain('Tienes una novedad en App Maestría');
      expect(cuerpo).toContain('http://localhost:3000/postulante/postulaciones');
      expect(cuerpo).not.toContain('Motivo reservado');
    }
    expect(await enviosDe(a!.usuarioId)).toMatchObject([{ estado: 'enviado', intentos: 1, siguienteIntentoEn: null, error: null }]);

    // Procesar otra vez, o reprocesar el evento, no duplica notificación, envío ni correo.
    await prisma.eventoNotificacion.update({ where: { id: evento.id }, data: { procesadoEn: null } });
    await procesarTodo(notificaciones);
    await enviarPendientes();
    expect(await prisma.notificacion.count({ where: { usuarioId: a!.usuarioId } })).toBe(1);
    expect(await enviosDe(a!.usuarioId)).toHaveLength(1);
    expect(mensajesPara(a!.correo)).toHaveLength(1);
  });

  it('D-293: la oferta de vacante genera notificación y envío al postulante', async () => {
    const [a] = await escenario(['lista_espera']);
    const limite = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    await admisiones.ofrecer(actor, a!.postulacionId, { fechaLimite: limite });
    await procesarTodo(notificaciones);
    await enviarPendientes();
    const [n] = await prisma.notificacion.findMany({ where: { usuarioId: a!.usuarioId } });
    expect(n).toMatchObject({ tipo: 'oferta_vacante_enviada', titulo: 'Oferta de vacante' });
    expect(mensajesPara(a!.correo)).toHaveLength(1);
    expect(mensajesPara(a!.correo)[0]!.text).not.toContain(limite);
    expect(await enviosDe(a!.usuarioId)).toMatchObject([{ estado: 'enviado' }]);
  });

  it('un fallo reintenta con 1, 5, 15 y 60 minutos y termina «fallido» al 5.º intento con el error guardado sin destinatario', async () => {
    const [a] = await escenario(['validada']);
    await admisiones.decidir(actor, a!.postulacionId, { resultado: 'lista_espera' });
    await procesarTodo(notificaciones);
    sendMail.mockImplementation(async (m) => {
      if (m.to === a!.correo) throw new Error(`Conexión rechazada al enviar a ${m.to}`);
      return {};
    });
    try {
      const t0 = new Date();
      const esperas = [1, 5, 15, 60];
      let ahora = t0;
      for (let intento = 1; intento <= 4; intento += 1) {
        await enviarPendientes(ahora);
        const [e] = await enviosDe(a!.usuarioId);
        expect(e).toMatchObject({ estado: 'pendiente', intentos: intento });
        expect(e!.siguienteIntentoEn!.getTime()).toBe(ahora.getTime() + esperas[intento - 1]! * 60_000);
        expect(e!.error).toContain('Conexión rechazada');
        expect(e!.error).not.toContain(a!.correo);
        await enviarPendientes(ahora); // aún no toca: no se reintenta
        expect((await enviosDe(a!.usuarioId))[0]!.intentos).toBe(intento);
        ahora = e!.siguienteIntentoEn!;
      }
      await enviarPendientes(ahora);
      const [ultimo] = await enviosDe(a!.usuarioId);
      expect(ultimo).toMatchObject({ estado: 'fallido', intentos: 5, siguienteIntentoEn: null });
      expect(ultimo!.error).toContain('Conexión rechazada');
      await enviarPendientes(new Date(ahora.getTime() + 86_400_000));
      expect((await enviosDe(a!.usuarioId))[0]!.intentos).toBe(5); // fallido no se reintenta
    } finally {
      sendMail.mockImplementation(async () => ({}));
    }
  });

  it('usuario desactivado o sin correo: el envío queda omitido y no sale correo', async () => {
    const [a] = await escenario(['validada']);
    await admisiones.decidir(actor, a!.postulacionId, { resultado: 'lista_espera' });
    await procesarTodo(notificaciones);
    await prisma.usuario.update({ where: { id: a!.usuarioId }, data: { estado: 'inactivo' } });
    await enviarPendientes();
    expect(await enviosDe(a!.usuarioId)).toMatchObject([{ estado: 'omitido', intentos: 0 }]);
    expect(mensajesPara(a!.correo)).toHaveLength(0);
  });

  it('preferencia de correo desactivada: queda la notificación interna y no se crea envío; institución desactivada: nada', async () => {
    const [a, b] = await escenario(['validada', 'validada']);
    await prisma.preferenciaNotificacion.create({ data: { usuarioId: a!.usuarioId, categoria: 'admisiones', canal: 'correo', activo: false } });
    await admisiones.decidir(actor, a!.postulacionId, { resultado: 'lista_espera' });
    await admisiones.decidir(actor, b!.postulacionId, { resultado: 'lista_espera' });
    await procesarTodo(notificaciones);
    expect(await prisma.notificacion.count({ where: { usuarioId: a!.usuarioId } })).toBe(1);
    expect(await enviosDe(a!.usuarioId)).toHaveLength(0);
    expect(await enviosDe(b!.usuarioId)).toHaveLength(1);

    const [c] = await escenario(['validada']);
    await prisma.configuracionTipoNotificacion.upsert({ where: { categoria: 'admisiones' }, create: { categoria: 'admisiones', activo: false }, update: { activo: false } });
    try {
      await admisiones.decidir(actor, c!.postulacionId, { resultado: 'lista_espera' });
      await procesarTodo(notificaciones);
      expect(await prisma.notificacion.count({ where: { usuarioId: c!.usuarioId } })).toBe(0);
      expect(await enviosDe(c!.usuarioId)).toHaveLength(0);
    } finally {
      await prisma.configuracionTipoNotificacion.deleteMany({ where: { categoria: 'admisiones' } });
    }
  });

  it('historial: filtros por usuario, categoría, tipo, canal, estado y fechas; paginación; error truncado; sin duplicados', async () => {
    const [a, b] = await escenario(['validada', 'lista_espera'], 'historial');
    await admisiones.decidir(actor, a!.postulacionId, { resultado: 'lista_espera' });
    await admisiones.ofrecer(actor, b!.postulacionId, { fechaLimite: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10), motivoSalto: 'Prueba de historial' });
    await procesarTodo(notificaciones);
    await prisma.envioNotificacion.updateMany({ where: { notificacion: { usuarioId: b!.usuarioId } }, data: { estado: 'fallido', intentos: 5, error: 'x'.repeat(300) } });
    await enviarPendientes(); // envía el de A

    const todo = await notificaciones.historial({ usuario: a!.correo });
    expect(todo.total).toBe(1);
    expect(todo.historial[0]).toMatchObject({
      destinatario: { correo: a!.correo },
      tipo: 'admision_resuelta',
      categoria: 'admisiones',
      evento: { claveEvento: expect.stringMatching(/^admision\.decision:/), recurso: 'postulacion', recursoId: a!.postulacionId },
      creadaEn: { texto: expect.stringMatching(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/) },
      canales: [
        { canal: 'interna', estado: 'enviado' },
        { canal: 'correo', estado: 'enviado', intentos: 1, error: null },
      ],
    });

    const hist = (f: Parameters<NotificacionesService['historial']>[0]) => notificaciones.historial({ usuario: `historial-${sufijo}`, ...f });
    expect((await hist({})).total).toBe(2);
    expect((await hist({ tipo: 'oferta_vacante_enviada' })).historial.map((h) => h.destinatario.correo)).toEqual([b!.correo]);
    expect((await hist({ categoria: 'admisiones' })).total).toBe(2);
    expect((await hist({ categoria: 'matriculas' })).total).toBe(0);
    expect((await hist({ canal: 'correo', estado: 'fallido' })).historial.map((h) => h.destinatario.correo)).toEqual([b!.correo]);
    expect((await hist({ canal: 'correo', estado: 'enviado' })).historial.map((h) => h.destinatario.correo)).toEqual([a!.correo]);
    expect((await hist({ canal: 'interna', estado: 'fallido' })).total).toBe(0);
    expect((await hist({ canal: 'interna' })).total).toBe(2);
    const fallida = (await hist({ estado: 'fallido' })).historial[0]!.canales.find((c) => c.canal === 'correo')!;
    expect(fallida.error!.length).toBeLessThanOrEqual(300);

    const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil' }).format(new Date());
    expect((await hist({ desde: hoy, hasta: hoy })).total).toBe(2);
    expect((await hist({ hasta: '2026-01-01' })).total).toBe(0);
    expect((await hist({ desde: '2099-01-01' })).total).toBe(0);
    const pagina = await hist({ pagina: 2, tamano: 1 });
    expect(pagina).toMatchObject({ total: 2, pagina: 2, tamano: 1 });
    expect(pagina.historial).toHaveLength(1);
    await expect(hist({ tipo: 'no_existe' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('el historial es solo del administrador: el coordinador recibe 403', () => {
    const guardia = new RolesGuard(new Reflector());
    const contexto = (roles: string[]) =>
      ({
        getHandler: () => NotificacionesController.prototype.historial,
        getClass: () => NotificacionesController,
        switchToHttp: () => ({ getRequest: () => ({ usuario: { roles } }) }),
      }) as unknown as ExecutionContext;
    expect(guardia.canActivate(contexto(['administrador']))).toBe(true);
    for (const rol of ['coordinador', 'tutor', 'postulante']) expect(() => guardia.canActivate(contexto([rol]))).toThrow(ForbiddenException);
  });
});

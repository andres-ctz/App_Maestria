import { randomBytes, randomInt } from 'node:crypto';
import { BadRequestException, ConflictException, ExecutionContext, ForbiddenException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import dotenv from 'dotenv';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificacionesController } from './notificaciones.controller.js';
import { NotificacionesService } from './notificaciones.service.js';
import { procesarTodo } from './prueba-utiles.js';
import { PreferenciasNotificacionService } from './preferencias.service.js';

/**
 * Notificaciones, fase D (preferencias y configuración; §14.3, §14.4, D-290, D-291, D-302), contra la base local. Solo con PRUEBAS_BD=true:
 *   PRUEBAS_BD=true pnpm test -- preferencias.integracion
 * La configuración institucional es global: se guarda tal como estaba y se restaura al terminar. La auditoría es inalterable y se conserva.
 */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

describeBd('Notificaciones, fase D: preferencias y configuración (base local)', () => {
  let prisma: PrismaService;
  let notificaciones: NotificacionesService;
  let servicio: PreferenciasNotificacionService;
  let admin: { id: string; direccionIp: string };
  let base: { facultadId: string; programaId: string; periodoId: string };
  let configuracionOriginal: { categoria: string; activo: boolean; actualizadoPorId: string | null; actualizadoEn: Date }[] = [];
  const sufijo = randomBytes(4).toString('hex');
  const creados = { convocatorias: [] as string[], usuarios: [] as string[], postulaciones: [] as string[] };

  /** Una persona con una postulación: el evento de admisión le avisa a ella. */
  async function persona() {
    if (!creados.convocatorias.length) {
      const c = await prisma.convocatoria.create({
        data: {
          nombre: `Preferencias ${sufijo}`,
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
    }
    const n = creados.usuarios.length;
    const u = await prisma.usuario.create({
      data: { tipoIdentificacion: 'cedula', numeroIdentificacion: `99${String(randomInt(0, 100_000_000)).padStart(8, '0')}`, nombres: 'Prueba', apellidos: `Preferencias ${n}`, correo: `preferencias-${sufijo}-${n}@correo.example`, telefono: '+593990000098', roles: { create: [{ rol: 'postulante' }] } },
      select: { id: true },
    });
    creados.usuarios.push(u.id);
    const p = await prisma.postulacion.create({ data: { convocatoriaId: creados.convocatorias[0]!, postulanteId: u.id, estado: 'validada', datosEnviados: {}, enviadaEn: new Date(), validadaEn: new Date() }, select: { id: true } });
    creados.postulaciones.push(p.id);
    return { usuarioId: u.id, postulacionId: p.id };
  }

  /** Emite el evento de admisión de varias personas y lo procesa. */
  async function avisar(...personas: { postulacionId: string }[]) {
    const ids: string[] = [];
    for (const p of personas) {
      const clave = `admision.decision:preferencias-${sufijo}-${randomBytes(4).toString('hex')}`;
      await notificaciones.emitir({ tipo: 'admision_resuelta', claveEvento: clave, recurso: 'postulacion', recursoId: p.postulacionId, datos: { postulacionId: p.postulacionId } });
      ids.push(clave);
    }
    await procesarTodo(notificaciones);
    return ids;
  }

  const notificacionesDe = (usuarioId: string) => prisma.notificacion.findMany({ where: { usuarioId }, include: { envios: true } });
  const fila = (v: Awaited<ReturnType<PreferenciasNotificacionService['preferencias']>>, categoria: string, canal: string) => v.preferencias.find((f) => f.categoria === categoria && f.canal === canal);
  const fijarInstitucion = (activo: boolean) => servicio.actualizarConfiguracion(admin, { categorias: [{ categoria: 'admisiones', activo }] });

  beforeAll(async () => {
    dotenv.config({ path: '../../.env' });
    dotenv.config({ path: '.env', override: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    notificaciones = new NotificacionesService(prisma);
    servicio = new PreferenciasNotificacionService(prisma, new AuditoriaService(prisma));
    const raiz = await prisma.usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } });
    admin = { id: raiz.id, direccionIp: '::1' };
    configuracionOriginal = await prisma.configuracionTipoNotificacion.findMany();
    const facultad = await prisma.facultad.create({ data: { codigo: `ZP${sufijo}`, nombre: 'Facultad de integración (preferencias)' }, select: { id: true } });
    const programa = await prisma.programa.create({ data: { codigo: `ZP${sufijo}`, nombre: 'Programa de integración (preferencias)', facultadId: facultad.id, modalidad: 'virtual' }, select: { id: true } });
    const periodo = await prisma.periodoAcademico.create({
      data: { codigo: `ZP${sufijo}`, nombre: 'Período de integración (preferencias)', fechaInicio: new Date('2026-09-01T00:00:00Z'), fechaFin: new Date('2027-08-01T00:00:00Z') },
      select: { id: true },
    });
    await prisma.programaPeriodo.create({ data: { programaId: programa.id, periodoId: periodo.id } });
    base = { facultadId: facultad.id, programaId: programa.id, periodoId: periodo.id };
  });

  afterAll(async () => {
    if (!prisma) return;
    try {
      // Restaura la configuración global tal como estaba.
      await prisma.configuracionTipoNotificacion.deleteMany();
      if (configuracionOriginal.length) await prisma.configuracionTipoNotificacion.createMany({ data: configuracionOriginal.map((c) => ({ ...c, categoria: c.categoria as 'admisiones' })) });
      await prisma.preferenciaNotificacion.deleteMany({ where: { usuarioId: { in: creados.usuarios } } });
      const ids = creados.postulaciones;
      await prisma.$executeRaw`DELETE FROM envios_notificacion WHERE notificacion_id IN (SELECT id FROM notificaciones WHERE evento_id IN (SELECT id FROM eventos_notificacion WHERE datos->>'postulacionId' = ANY(${ids}::text[])))`;
      await prisma.$executeRaw`DELETE FROM notificaciones WHERE evento_id IN (SELECT id FROM eventos_notificacion WHERE datos->>'postulacionId' = ANY(${ids}::text[]))`;
      await prisma.$executeRaw`DELETE FROM eventos_notificacion WHERE datos->>'postulacionId' = ANY(${ids}::text[])`;
      await prisma.postulacion.updateMany({ where: { id: { in: ids } }, data: { estado: 'borrador' } });
      await prisma.postulacion.deleteMany({ where: { id: { in: ids } } });
      await prisma.convocatoria.deleteMany({ where: { id: { in: creados.convocatorias } } });
      await prisma.usuarioRol.deleteMany({ where: { usuarioId: { in: creados.usuarios } } });
      await prisma.usuario.deleteMany({ where: { id: { in: creados.usuarios } } });
      await prisma.programaPeriodo.deleteMany({ where: { programaId: base.programaId } });
      await prisma.periodoAcademico.deleteMany({ where: { id: base.periodoId } });
      await prisma.programa.deleteMany({ where: { id: base.programaId } });
      await prisma.facultad.deleteMany({ where: { id: base.facultadId } });
    } finally {
      await prisma.$disconnect();
    }
  });

  it('por defecto todo está activo y es editable; los recordatorios figuran como pendientes de definición y no editables', async () => {
    const a = await persona();
    const v = await servicio.preferencias(a.usuarioId);
    const reales = v.preferencias.filter((f) => !f.pendienteDefinicion);
    expect(new Set(reales.map((f) => f.categoria)).size).toBe(14);
    expect(reales.every((f) => f.activo && f.activoInstitucion && f.editable)).toBe(true);
    expect(fila(v, 'admisiones', 'interna')).toMatchObject({ etiqueta: 'Admisiones', activo: true });
    expect(fila(v, 'admisiones', 'correo')).toBeDefined();
    expect(fila(v, 'recordatorios', 'correo')).toMatchObject({ pendienteDefinicion: true, editable: false, activo: false });
    await expect(servicio.actualizarPreferencias(a.usuarioId, { preferencias: [{ categoria: 'recordatorios', canal: 'correo', activo: true }] })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('categoría o canal inexistentes: 400', async () => {
    const a = await persona();
    for (const p of [{ categoria: 'nada', canal: 'interna' }, { categoria: 'admisiones', canal: 'sms' }]) {
      await expect(servicio.actualizarPreferencias(a.usuarioId, { preferencias: [{ ...p, activo: false }] })).rejects.toBeInstanceOf(BadRequestException);
    }
  });

  it('desactivar el correo: se crea la interna y no el envío de correo; desactivar la interna con el correo activo: solo se crea el envío de correo, sin aviso visible (D-317)', async () => {
    const a = await persona();
    const b = await persona();
    const v = await servicio.actualizarPreferencias(a.usuarioId, { preferencias: [{ categoria: 'admisiones', canal: 'correo', activo: false }] });
    expect(fila(v, 'admisiones', 'correo')).toMatchObject({ activo: false, activoInstitucion: true, editable: true });
    expect(fila(v, 'admisiones', 'interna')).toMatchObject({ activo: true });
    await servicio.actualizarPreferencias(b.usuarioId, { preferencias: [{ categoria: 'admisiones', canal: 'interna', activo: false }] });
    await avisar(a, b);
    const deA = await notificacionesDe(a.usuarioId);
    expect(deA).toHaveLength(1);
    expect(deA[0]!.envios).toHaveLength(0);
    const deB = await notificacionesDe(b.usuarioId);
    expect(deB).toHaveLength(1);
    expect(deB[0]!.soloCorreo).toBe(true);
    expect(deB[0]!.envios).toHaveLength(1);
    expect((await notificaciones.listar(b.usuarioId, {})).total).toBe(0);
    expect(await notificaciones.contador(b.usuarioId)).toEqual({ sinLeer: 0 });
    // Reactivar sigue siendo posible mientras la institución no la haya desactivado.
    const de = await servicio.actualizarPreferencias(a.usuarioId, { preferencias: [{ categoria: 'admisiones', canal: 'correo', activo: true }] });
    expect(fila(de, 'admisiones', 'correo')?.activo).toBe(true);
  });

  it('si la institución desactiva la categoría: el usuario no puede activarla (409), no se crea nada y se conserva lo existente; desactivar sí se permite', async () => {
    const a = await persona();
    const antes = await avisar(a);
    expect(antes).toHaveLength(1);
    expect(await notificacionesDe(a.usuarioId)).toHaveLength(1);
    try {
      await fijarInstitucion(false);
      const v = await servicio.preferencias(a.usuarioId);
      expect(fila(v, 'admisiones', 'interna')).toMatchObject({ activo: false, activoInstitucion: false, editable: false });
      await expect(servicio.actualizarPreferencias(a.usuarioId, { preferencias: [{ categoria: 'admisiones', canal: 'interna', activo: true }] })).rejects.toMatchObject({
        constructor: ConflictException,
        response: { error: 'desactivada-por-la-institucion' },
      });
      await servicio.actualizarPreferencias(a.usuarioId, { preferencias: [{ categoria: 'admisiones', canal: 'interna', activo: false }] });
      await avisar(a);
      expect(await notificacionesDe(a.usuarioId)).toHaveLength(1); // la nueva no se creó; la existente se conserva
    } finally {
      await fijarInstitucion(true);
    }
  });

  it('la configuración la cambia el administrador y queda auditada con valor anterior y nuevo; sin cambios no se audita', async () => {
    const antes = await prisma.auditoria.count({ where: { accion: 'notificacion.configuracion_actualizada' } });
    await fijarInstitucion(true);
    await fijarInstitucion(false);
    const vista = await servicio.configuracion();
    expect(vista.categorias).toHaveLength(14);
    expect(vista.categorias.find((c) => c.categoria === 'admisiones')).toMatchObject({ activo: false, actualizadoPor: { id: admin.id }, actualizadoEn: { texto: expect.stringMatching(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/) } });
    await fijarInstitucion(true);
    const registros = await prisma.auditoria.findMany({ where: { accion: 'notificacion.configuracion_actualizada' }, orderBy: { creadoEn: 'desc' }, take: 2 });
    expect(await prisma.auditoria.count({ where: { accion: 'notificacion.configuracion_actualizada' } })).toBe(antes + 2);
    expect(registros[0]).toMatchObject({ actorId: admin.id, valorAnterior: { admisiones: false }, valorNuevo: { admisiones: true } });
    expect(registros[1]).toMatchObject({ valorAnterior: { admisiones: true }, valorNuevo: { admisiones: false } });
    await expect(servicio.actualizarConfiguracion(admin, { categorias: [{ categoria: 'inventada', activo: false }] })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('configuración solo del administrador: coordinador, tutor y postulante reciben 403; las preferencias son de cualquier rol', () => {
    const guardia = new RolesGuard(new Reflector());
    const contexto = (roles: string[], handler: unknown) =>
      ({ getHandler: () => handler, getClass: () => NotificacionesController, switchToHttp: () => ({ getRequest: () => ({ usuario: { roles } }) }) }) as unknown as ExecutionContext;
    for (const handler of [NotificacionesController.prototype.verConfiguracion, NotificacionesController.prototype.guardarConfiguracion]) {
      expect(guardia.canActivate(contexto(['administrador'], handler))).toBe(true);
      for (const rol of ['coordinador', 'tutor', 'postulante']) expect(() => guardia.canActivate(contexto([rol], handler))).toThrow(ForbiddenException);
    }
  });

  it('la limpieza deja la configuración global como estaba', async () => {
    await fijarInstitucion(true);
    const desactivadas = await prisma.configuracionTipoNotificacion.findMany({ where: { activo: false } });
    expect(desactivadas.map((d) => d.categoria).sort()).toEqual(configuracionOriginal.filter((c) => !c.activo).map((c) => c.categoria).sort());
  });
});

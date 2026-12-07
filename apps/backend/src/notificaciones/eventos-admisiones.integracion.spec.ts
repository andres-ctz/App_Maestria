import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigService } from '@nestjs/config';
import { jest } from '@jest/globals';
import dotenv from 'dotenv';
import { AdmisionesService } from '../admisiones/admisiones.service.js';
import { ArchivosService } from '../archivos/archivos.service.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { MatriculasService } from '../matriculas/matriculas.service.js';
import { PostulacionesService } from '../postulaciones/postulaciones.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificacionesService } from './notificaciones.service.js';
import { procesarHasta } from './prueba-utiles.js';

/**
 * Notificaciones, fase E1 (módulo 14; D-290…D-305): postulaciones, admisiones y matrículas, contra la base local.
 * Solo con PRUEBAS_BD=true:
 *   PRUEBAS_BD=true pnpm test -- eventos-admisiones.integracion
 * Crea sus datos ficticios y los borra al terminar. Los usuarios que actúan son fijos (upsert por correo) y se dejan inactivos;
 * la auditoría es inalterable y se conserva.
 */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

describeBd('Notificaciones, fase E1: postulaciones, admisiones y matrículas (base local)', () => {
  let prisma: PrismaService;
  let auditoria: AuditoriaService;
  let notificaciones: NotificacionesService;
  let postulaciones: PostulacionesService;
  let admisiones: AdmisionesService;
  let matriculas: MatriculasService;
  let carpeta: string;
  let admin: { id: string; direccionIp: string };
  const base: { facultadId?: string; periodoId?: string; programaA?: string; programaB?: string; tipoDocumentoId?: string } = {};
  const sufijo = randomBytes(4).toString('hex');
  const fijos: string[] = [];
  const creados = { convocatorias: [] as string[], postulaciones: [] as string[], matriculas: [] as string[] };
  let contador = 0;

  const usuarios = {} as Record<'coordA' | 'coordA2' | 'coordB' | 'coordFin' | 'coordTarde', string>;

  async function paso(accion: () => Promise<unknown>): Promise<void> {
    try {
      await accion();
    } catch (error) {
      console.warn('Limpieza de eventos-admisiones.integracion:', error instanceof Error ? error.message : error);
    }
  }

  const usuarioFijo = async (rol: 'coordinador' | 'postulante', clave: string, numero: number) => {
    const correo = `${clave}.pruebas-e1@correo.example`;
    const u = await prisma.usuario.upsert({
      where: { correo },
      create: {
        tipoIdentificacion: 'cedula',
        numeroIdentificacion: `99000085${String(numero).padStart(2, '0')}`,
        nombres: clave,
        apellidos: 'Pruebas de notificaciones E1',
        correo,
        telefono: '+593990000096',
        roles: { create: [{ rol }] },
      },
      update: { estado: 'activo' },
      select: { id: true },
    });
    fijos.push(u.id);
    return u.id;
  };

  const postulanteFijo = (n: number) => usuarioFijo('postulante', `postulante${n}`, 40 + n);

  /** Convocatoria en el programa indicado. `abierta` recibe postulaciones; `vencida` ya terminó su revisión adicional (D-034). */
  const convocatoria = async (programaId: string, tipo: 'abierta' | 'vencida' | 'en_curso') => {
    contador += 1;
    const fechas =
      tipo === 'abierta'
        ? { aperturaPostulaciones: new Date('2026-11-01T00:00:00Z'), cierrePostulaciones: new Date('2027-06-01T00:00:00Z'), fechaInicio: new Date('2027-06-10T00:00:00Z'), fechaFin: new Date('2027-07-01T00:00:00Z') }
        : { aperturaPostulaciones: new Date('2026-07-01T00:00:00Z'), cierrePostulaciones: new Date('2026-08-01T00:00:00Z'), fechaInicio: new Date('2026-10-01T00:00:00Z'), fechaFin: new Date('2027-07-01T00:00:00Z') };
    const c = await prisma.convocatoria.create({
      data: { nombre: `Notificaciones E1 ${sufijo} ${contador}`, programaId, periodoId: base.periodoId!, cupos: 10, estado: tipo === 'abierta' ? 'abierta' : 'en_curso', ...fechas },
      select: { id: true },
    });
    creados.convocatorias.push(c.id);
    return c.id;
  };

  const postulacionEn = async (convocatoriaId: string, postulanteId: string, estado: 'borrador' | 'recibida' | 'validada' | 'lista_espera' | 'admitida') => {
    const p = await prisma.postulacion.create({
      data: { convocatoriaId, postulanteId, estado, ...(estado === 'borrador' ? {} : { datosEnviados: {}, enviadaEn: new Date() }), ...(['validada', 'lista_espera', 'admitida'].includes(estado) ? { validadaEn: new Date() } : {}) },
      select: { id: true },
    });
    creados.postulaciones.push(p.id);
    return p.id;
  };

  const eventoDe = (claveParcial: string) => prisma.eventoNotificacion.findMany({ where: { claveEvento: { startsWith: claveParcial } } });
  const deUsuario = (usuarioId: string, eventoId: string) => prisma.notificacion.findMany({ where: { usuarioId, eventoId } });

  /** Hace que la siguiente emisión escriba el evento y luego falle: la transacción debe deshacerlo. */
  const fallarTrasEmitir = () => {
    const original = notificaciones.emitir.bind(notificaciones);
    return jest.spyOn(notificaciones, 'emitir').mockImplementationOnce(async (evento, cliente) => {
      await original(evento, cliente);
      throw new Error('falla a propósito');
    });
  };

  beforeAll(async () => {
    dotenv.config({ path: '../../.env' });
    dotenv.config({ path: '.env', override: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    carpeta = await mkdtemp(join(tmpdir(), 'eventos-e1-'));
    const config = { get: (k: string) => (k === 'TIME_ZONE' ? 'America/Guayaquil' : k === 'ALMACENAMIENTO_DIR' ? carpeta : k === 'URL_FRONTEND' ? 'http://localhost:3000' : undefined) } as unknown as ConfigService;
    const raiz = await prisma.usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } });
    admin = { id: raiz.id, direccionIp: '::1' };
    auditoria = new AuditoriaService(prisma);
    const archivos = new ArchivosService(config, auditoria);
    notificaciones = new NotificacionesService(prisma);
    postulaciones = new PostulacionesService(prisma, auditoria, archivos, notificaciones, config);
    admisiones = new AdmisionesService(prisma, auditoria, notificaciones, config);
    matriculas = new MatriculasService(prisma, auditoria, archivos, notificaciones, config);

    const facultad = await prisma.facultad.create({ data: { codigo: `ZE${sufijo}`, nombre: 'Facultad de integración (notificaciones E1)' }, select: { id: true } });
    base.facultadId = facultad.id;
    const periodo = await prisma.periodoAcademico.create({
      data: { codigo: `ZE${sufijo}`, nombre: 'Período de integración (notificaciones E1)', fechaInicio: new Date('2026-06-01T00:00:00Z'), fechaFin: new Date('2027-08-01T00:00:00Z') },
      select: { id: true },
    });
    base.periodoId = periodo.id;
    for (const letra of ['A', 'B'] as const) {
      const programa = await prisma.programa.create({ data: { codigo: `ZE${letra}${sufijo}`, nombre: `Programa ${letra} (notificaciones E1)`, facultadId: facultad.id, modalidad: 'virtual' }, select: { id: true } });
      await prisma.programaPeriodo.create({ data: { programaId: programa.id, periodoId: periodo.id } });
      if (letra === 'A') base.programaA = programa.id;
      else base.programaB = programa.id;
    }
    const tipo = await prisma.tipoDocumento.create({ data: { codigo: `ZE${sufijo}`, nombre: 'Documento de prueba E1' }, select: { id: true } });
    base.tipoDocumentoId = tipo.id;

    usuarios.coordA = await usuarioFijo('coordinador', 'coordinadora-a', 1);
    usuarios.coordA2 = await usuarioFijo('coordinador', 'coordinadora-a2', 2);
    usuarios.coordB = await usuarioFijo('coordinador', 'coordinador-b', 3);
    usuarios.coordFin = await usuarioFijo('coordinador', 'coordinador-finalizado', 4);
    usuarios.coordTarde = await usuarioFijo('coordinador', 'coordinador-tarde', 5);
    const asignar = (coordinadorId: string, programaId: string, estado: 'activa' | 'finalizada' = 'activa') =>
      prisma.asignacionCoordinador.create({ data: { coordinadorId, programaId, estado, asignadoPorId: admin.id, ...(estado === 'finalizada' ? { fechaFin: new Date() } : {}) } });
    await asignar(usuarios.coordA, base.programaA!);
    await asignar(usuarios.coordA2, base.programaA!);
    await asignar(usuarios.coordB, base.programaB!);
    await asignar(usuarios.coordFin, base.programaA!, 'finalizada');
  });

  afterAll(async () => {
    if (!prisma) return;
    try {
      const matriculasFilas = await prisma.matricula.findMany({ where: { convocatoriaId: { in: creados.convocatorias } }, select: { id: true, comprobanteId: true } });
      const matriculasIds = matriculasFilas.map((m) => m.id);
      await paso(() => prisma.$executeRaw`DELETE FROM envios_notificacion WHERE notificacion_id IN (SELECT id FROM notificaciones WHERE evento_id IN (SELECT id FROM eventos_notificacion WHERE datos->>'postulacionId' = ANY(${creados.postulaciones}::text[]) OR datos->>'matriculaId' = ANY(${matriculasIds}::text[])))`);
      await paso(() => prisma.$executeRaw`DELETE FROM notificaciones WHERE evento_id IN (SELECT id FROM eventos_notificacion WHERE datos->>'postulacionId' = ANY(${creados.postulaciones}::text[]) OR datos->>'matriculaId' = ANY(${matriculasIds}::text[]))`);
      await paso(() => prisma.$executeRaw`DELETE FROM eventos_notificacion WHERE datos->>'postulacionId' = ANY(${creados.postulaciones}::text[]) OR datos->>'matriculaId' = ANY(${matriculasIds}::text[])`);
      await paso(() => prisma.historialMatricula.deleteMany({ where: { matriculaId: { in: matriculasIds } } }));
      await paso(() => prisma.matricula.deleteMany({ where: { id: { in: matriculasIds } } }));
      await paso(() => prisma.archivo.deleteMany({ where: { id: { in: matriculasFilas.map((m) => m.comprobanteId) } } }));
      await paso(() => prisma.asignacionCupo.deleteMany({ where: { convocatoriaId: { in: creados.convocatorias } } }));
      await paso(() => prisma.ofertaVacante.deleteMany({ where: { convocatoriaId: { in: creados.convocatorias } } }));
      await paso(() => prisma.decisionAdmision.deleteMany({ where: { postulacionId: { in: creados.postulaciones } } }));
      await paso(() => prisma.historialPostulacion.deleteMany({ where: { postulacionId: { in: creados.postulaciones } } }));
      // Solo se elimina una postulación en Borrador (D-030): se devuelve a Borrador antes de borrarla.
      await paso(() => prisma.postulacion.updateMany({ where: { id: { in: creados.postulaciones } }, data: { estado: 'borrador' } }));
      await paso(() => prisma.postulacion.deleteMany({ where: { id: { in: creados.postulaciones } } }));
      await paso(() => prisma.requisitoConvocatoria.deleteMany({ where: { convocatoriaId: { in: creados.convocatorias } } }));
      await paso(() => prisma.convocatoria.deleteMany({ where: { id: { in: creados.convocatorias } } }));
      await paso(() => prisma.asignacionCoordinador.deleteMany({ where: { coordinadorId: { in: Object.values(usuarios) } } }));
      await paso(() => prisma.usuario.updateMany({ where: { id: { in: fijos } }, data: { estado: 'inactivo' } }));
      if (base.tipoDocumentoId) await paso(() => prisma.tipoDocumento.deleteMany({ where: { id: base.tipoDocumentoId } }));
      for (const programaId of [base.programaA, base.programaB]) {
        if (programaId) {
          await paso(() => prisma.programaPeriodo.deleteMany({ where: { programaId } }));
          await paso(() => prisma.programa.deleteMany({ where: { id: programaId } }));
        }
      }
      if (base.periodoId) await paso(() => prisma.periodoAcademico.deleteMany({ where: { id: base.periodoId } }));
      if (base.facultadId) await paso(() => prisma.facultad.deleteMany({ where: { id: base.facultadId } }));
    } finally {
      if (carpeta) await rm(carpeta, { recursive: true, force: true });
      await prisma.$disconnect();
    }
  });

  afterEach(() => jest.restoreAllMocks());

  it('nueva postulación: si la transacción falla no hay evento; al enviar avisa a los coordinadores del programa con asignación vigente y a nadie más', async () => {
    const convocatoriaId = await convocatoria(base.programaA!, 'abierta');
    const postulante = { id: await postulanteFijo(1), direccionIp: '::1' };
    const vista = await postulaciones.crear(postulante, convocatoriaId);
    creados.postulaciones.push(vista.id);

    fallarTrasEmitir();
    await expect(postulaciones.enviar(postulante, vista.id)).rejects.toThrow('falla a propósito');
    expect(await eventoDe(`postulacion.enviada:${vista.id}`)).toHaveLength(0);
    expect((await prisma.postulacion.findUniqueOrThrow({ where: { id: vista.id } })).estado).toBe('borrador');

    await postulaciones.enviar(postulante, vista.id);
    const [evento] = await eventoDe(`postulacion.enviada:${vista.id}`);
    expect(evento).toMatchObject({ tipo: 'postulacion_recibida', recurso: 'postulacion', recursoId: vista.id, procesadoEn: null, datos: { postulacionId: vista.id } });

    // D-305: el destinatario se resuelve al procesar; una asignación posterior al envío cuenta, una anterior finalizada no.
    await prisma.asignacionCoordinador.create({ data: { coordinadorId: usuarios.coordTarde, programaId: base.programaA!, asignadoPorId: admin.id } });
    await procesarHasta(notificaciones, prisma, evento!.id);
    expect(await deUsuario(usuarios.coordA, evento!.id)).toHaveLength(1);
    expect((await deUsuario(usuarios.coordA, evento!.id))[0]).toMatchObject({ tipo: 'postulacion_recibida', enlace: '/postulaciones', leidaEn: null });
    expect(await deUsuario(usuarios.coordA2, evento!.id)).toHaveLength(1);
    expect(await deUsuario(usuarios.coordTarde, evento!.id)).toHaveLength(1);
    expect(await deUsuario(usuarios.coordB, evento!.id)).toHaveLength(0); // otro programa
    expect(await deUsuario(usuarios.coordFin, evento!.id)).toHaveLength(0); // asignación finalizada
    expect(await deUsuario(admin.id, evento!.id)).toHaveLength(0); // D-294: no el administrador
    expect(await deUsuario(postulante.id, evento!.id)).toHaveLength(0);
    expect(await prisma.notificacion.count({ where: { eventoId: evento!.id } })).toBe(3);

    // Repetir la operación (ya enviada) no emite otro evento; reprocesar no duplica.
    await expect(postulaciones.enviar(postulante, vista.id)).rejects.toThrow();
    expect(await eventoDe(`postulacion.enviada:${vista.id}`)).toHaveLength(1);
    await prisma.eventoNotificacion.update({ where: { id: evento!.id }, data: { procesadoEn: null } });
    await procesarHasta(notificaciones, prisma, evento!.id);
    expect(await prisma.notificacion.count({ where: { eventoId: evento!.id } })).toBe(3);
    await prisma.asignacionCoordinador.deleteMany({ where: { coordinadorId: usuarios.coordTarde } });
  });

  it('solicitud de corrección: avisa solo al postulante, sin el motivo; una transacción fallida no deja evento', async () => {
    const convocatoriaId = await convocatoria(base.programaA!, 'abierta');
    const requisito = await prisma.requisitoConvocatoria.create({ data: { convocatoriaId, tipoDocumentoId: base.tipoDocumentoId!, obligatorio: false }, select: { id: true } });
    const postulanteId = await postulanteFijo(2);
    const otroId = await postulanteFijo(3);
    const postulacionId = await postulacionEn(convocatoriaId, postulanteId, 'recibida');
    const documento = await prisma.documentoPostulacion.create({ data: { postulacionId, requisitoId: requisito.id }, select: { id: true } });
    const motivo = `Falta firma ${sufijo}`;

    fallarTrasEmitir();
    await expect(postulaciones.solicitarCorreccion(admin, postulacionId, [documento.id], motivo)).rejects.toThrow('falla a propósito');
    expect(await eventoDe(`postulacion.correccion:${postulacionId}:`)).toHaveLength(0);
    expect((await prisma.postulacion.findUniqueOrThrow({ where: { id: postulacionId } })).estado).toBe('recibida');

    await postulaciones.solicitarCorreccion(admin, postulacionId, [documento.id], motivo);
    const eventos = await eventoDe(`postulacion.correccion:${postulacionId}:`);
    expect(eventos).toHaveLength(1);
    expect(eventos[0]).toMatchObject({ tipo: 'correccion_solicitada', datos: { postulacionId } });
    expect(JSON.stringify(eventos[0]!.datos)).not.toContain(motivo); // D-297
    // La corrección no genera además un «cambio de estado»: un solo aviso por hecho.
    expect(await eventoDe(`postulacion.estado:${postulacionId}:`)).toHaveLength(0);

    await procesarHasta(notificaciones, prisma, eventos[0]!.id);
    const recibida = await deUsuario(postulanteId, eventos[0]!.id);
    expect(recibida).toHaveLength(1);
    expect(recibida[0]).toMatchObject({ tipo: 'correccion_solicitada', enlace: '/postulante/postulaciones' });
    expect(JSON.stringify(recibida[0])).not.toContain(motivo);
    expect(await deUsuario(otroId, eventos[0]!.id)).toHaveLength(0);
    expect(await deUsuario(usuarios.coordA, eventos[0]!.id)).toHaveLength(0);
    expect(await prisma.notificacion.count({ where: { eventoId: eventos[0]!.id } })).toBe(1);

    // Repetir la solicitud (ya no está en un estado revisable) no emite otro evento.
    await expect(postulaciones.solicitarCorreccion(admin, postulacionId, [documento.id], motivo)).rejects.toThrow();
    expect(await eventoDe(`postulacion.correccion:${postulacionId}:`)).toHaveLength(1);
  });

  it('cambio de estado (validada, no admitida): avisa solo al postulante, sin motivos; una transacción fallida no deja evento', async () => {
    const convocatoriaId = await convocatoria(base.programaA!, 'abierta');
    const ana = await postulanteFijo(4);
    const luis = await postulanteFijo(5);
    const validar = await postulacionEn(convocatoriaId, ana, 'recibida');
    const descartar = await postulacionEn(convocatoriaId, luis, 'recibida');
    const motivo = `Motivo reservado ${sufijo}`;

    fallarTrasEmitir();
    await expect(postulaciones.validar(admin, validar)).rejects.toThrow('falla a propósito');
    expect(await eventoDe(`postulacion.estado:${validar}:`)).toHaveLength(0);

    await postulaciones.validar(admin, validar);
    await postulaciones.noAdmitir(admin, descartar, motivo);
    const [eAna] = await eventoDe(`postulacion.estado:${validar}:validada:`);
    const [eLuis] = await eventoDe(`postulacion.estado:${descartar}:no_admitida:`);
    expect(eAna).toMatchObject({ tipo: 'estado_postulacion_cambiado', datos: { postulacionId: validar } });
    expect(JSON.stringify(eLuis!.datos)).not.toContain(motivo);

    await procesarHasta(notificaciones, prisma, eAna!.id, eLuis!.id);
    expect(await deUsuario(ana, eAna!.id)).toHaveLength(1);
    expect((await deUsuario(ana, eAna!.id))[0]).toMatchObject({ enlace: '/postulante/postulaciones' });
    expect(await deUsuario(luis, eAna!.id)).toHaveLength(0);
    expect(await deUsuario(luis, eLuis!.id)).toHaveLength(1);
    expect(JSON.stringify(await deUsuario(luis, eLuis!.id))).not.toContain(motivo);
    expect(await deUsuario(usuarios.coordA, eAna!.id)).toHaveLength(0);
    expect(await deUsuario(admin.id, eAna!.id)).toHaveLength(0);
    expect(await prisma.notificacion.count({ where: { eventoId: { in: [eAna!.id, eLuis!.id] } } })).toBe(2);

    // Repetir la operación (ya no es revisable) no emite otro evento.
    await expect(postulaciones.validar(admin, validar)).rejects.toThrow();
    expect(await eventoDe(`postulacion.estado:${validar}:`)).toHaveLength(1);
    await prisma.eventoNotificacion.update({ where: { id: eAna!.id }, data: { procesadoEn: null } });
    await procesarHasta(notificaciones, prisma, eAna!.id);
    expect(await prisma.notificacion.count({ where: { eventoId: eAna!.id } })).toBe(1);
  });

  it('cierre y rechazo automático por vencimiento (§6.6, D-034): avisa a cada postulante afectado, sin el motivo; repetir el proceso no duplica', async () => {
    const convocatoriaId = await convocatoria(base.programaA!, 'vencida');
    const ana = await postulanteFijo(6);
    const luis = await postulanteFijo(7);
    const pendiente = await postulacionEn(convocatoriaId, ana, 'recibida');
    const validada = await postulacionEn(convocatoriaId, luis, 'validada');

    await postulaciones.cerrarRevisionesVencidas();
    await postulaciones.cerrarRevisionesVencidas(); // segunda pasada: ya no hay pendientes
    expect((await prisma.postulacion.findUniqueOrThrow({ where: { id: pendiente } })).estado).toBe('no_admitida');
    const [eAna] = await eventoDe(`postulacion.estado:${pendiente}:no_admitida:`);
    const [eLuis] = await eventoDe(`postulacion.estado:${validada}:no_admitida:`);
    expect(await eventoDe(`postulacion.estado:${pendiente}:`)).toHaveLength(1);
    expect(JSON.stringify([eAna!.datos, eLuis!.datos])).not.toMatch(/Revisión no completada|Sin decisión/);

    await procesarHasta(notificaciones, prisma, eAna!.id, eLuis!.id);
    expect(await deUsuario(ana, eAna!.id)).toHaveLength(1);
    expect(await deUsuario(luis, eLuis!.id)).toHaveLength(1);
    expect(await deUsuario(ana, eLuis!.id)).toHaveLength(0);
    expect(await deUsuario(usuarios.coordA, eAna!.id)).toHaveLength(0);
    expect(await prisma.notificacion.count({ where: { eventoId: { in: [eAna!.id, eLuis!.id] } } })).toBe(2);
  });

  it('matrícula registrada: si la transacción falla no hay evento; avisa solo a la persona matriculada; no duplica', async () => {
    const convocatoriaId = await convocatoria(base.programaA!, 'en_curso');
    const estudiante = await postulanteFijo(8);
    const otro = await postulanteFijo(9);
    const postulacionId = await postulacionEn(convocatoriaId, estudiante, 'admitida');
    await prisma.asignacionCupo.create({ data: { convocatoriaId, postulacionId, asignadoPorId: admin.id } });

    const antes = await prisma.eventoNotificacion.count({ where: { tipo: 'matricula_registrada' } });
    fallarTrasEmitir();
    await expect(matriculas.registrar(admin, postulacionId)).rejects.toThrow('falla a propósito');
    expect(await prisma.matricula.count({ where: { postulacionId } })).toBe(0);
    expect(await prisma.eventoNotificacion.count({ where: { tipo: 'matricula_registrada' } })).toBe(antes);

    const vista = await matriculas.registrar(admin, postulacionId);
    creados.matriculas.push(vista.id);
    const eventos = await eventoDe(`matricula.registrada:${vista.id}`);
    expect(eventos).toHaveLength(1);
    expect(eventos[0]).toMatchObject({ tipo: 'matricula_registrada', recurso: 'matricula', recursoId: vista.id, datos: { matriculaId: vista.id } });
    expect(JSON.stringify(eventos[0]!.datos)).not.toContain((await prisma.matricula.findUniqueOrThrow({ where: { id: vista.id } })).codigo); // D-297: sin código del comprobante

    await procesarHasta(notificaciones, prisma, eventos[0]!.id);
    const recibida = await deUsuario(estudiante, eventos[0]!.id);
    expect(recibida).toHaveLength(1);
    expect(recibida[0]).toMatchObject({ tipo: 'matricula_registrada', enlace: '/estudiante' });
    expect(await deUsuario(otro, eventos[0]!.id)).toHaveLength(0);
    expect(await deUsuario(usuarios.coordA, eventos[0]!.id)).toHaveLength(0);
    expect(await prisma.notificacion.count({ where: { eventoId: eventos[0]!.id } })).toBe(1);

    // Repetir el registro (ya matriculada) no emite otro evento; reprocesar no duplica.
    await expect(matriculas.registrar(admin, postulacionId)).rejects.toThrow();
    expect(await eventoDe(`matricula.registrada:${vista.id}`)).toHaveLength(1);
    await prisma.eventoNotificacion.update({ where: { id: eventos[0]!.id }, data: { procesadoEn: null } });
    await procesarHasta(notificaciones, prisma, eventos[0]!.id);
    expect(await prisma.notificacion.count({ where: { eventoId: eventos[0]!.id } })).toBe(1);
  });

  it('una matrícula retirada antes de procesar el aviso ya no lo recibe (D-305)', async () => {
    const convocatoriaId = await convocatoria(base.programaA!, 'en_curso');
    const estudiante = await postulanteFijo(10);
    const postulacionId = await postulacionEn(convocatoriaId, estudiante, 'admitida');
    await prisma.asignacionCupo.create({ data: { convocatoriaId, postulacionId, asignadoPorId: admin.id } });
    const vista = await matriculas.registrar(admin, postulacionId);
    const [evento] = await eventoDe(`matricula.registrada:${vista.id}`);
    await matriculas.retirar(admin, vista.id, 'Retiro de prueba');
    await procesarHasta(notificaciones, prisma, evento!.id);
    expect((await prisma.eventoNotificacion.findUniqueOrThrow({ where: { id: evento!.id } })).procesadoEn).not.toBeNull();
    expect(await deUsuario(estudiante, evento!.id)).toHaveLength(0);
  });

  it('oferta de vacante vencida (D-296): avisa al postulante al vencer, sin antelación; repetir el proceso no duplica; una transacción fallida no deja evento', async () => {
    const convocatoriaId = await convocatoria(base.programaA!, 'abierta');
    const ana = await postulanteFijo(11);
    const luis = await postulanteFijo(12);
    const postulacionId = await postulacionEn(convocatoriaId, ana, 'lista_espera');
    await postulacionEn(convocatoriaId, luis, 'lista_espera');
    const oferta = await prisma.ofertaVacante.create({
      data: { postulacionId, convocatoriaId, creadaPorId: admin.id, enviadaEn: new Date(Date.now() - 2 * 86_400_000), fechaLimite: new Date(Date.now() - 3_600_000) },
      select: { id: true },
    });
    const vigente = await prisma.ofertaVacante.create({
      data: { postulacionId: (await prisma.postulacion.findFirstOrThrow({ where: { convocatoriaId, postulanteId: luis }, select: { id: true } })).id, convocatoriaId, creadaPorId: admin.id, fechaLimite: new Date(Date.now() + 86_400_000) },
      select: { id: true },
    });

    fallarTrasEmitir();
    await expect(admisiones.vencerCaducadas({ convocatoriaId })).rejects.toThrow('falla a propósito');
    expect(await eventoDe(`oferta.vencida:${oferta.id}`)).toHaveLength(0);
    expect((await prisma.ofertaVacante.findUniqueOrThrow({ where: { id: oferta.id } })).estado).toBe('pendiente');

    expect(await admisiones.vencerCaducadas({ convocatoriaId })).toBe(1);
    expect(await admisiones.vencerCaducadas({ convocatoriaId })).toBe(0);
    const eventos = await eventoDe(`oferta.vencida:${oferta.id}`);
    expect(eventos).toHaveLength(1);
    expect(eventos[0]).toMatchObject({ tipo: 'oferta_vacante_vencida', recurso: 'oferta_vacante', recursoId: oferta.id, datos: { postulacionId } });
    expect(await eventoDe(`oferta.vencida:${vigente.id}`)).toHaveLength(0); // la que aún no vence no avisa

    await procesarHasta(notificaciones, prisma, eventos[0]!.id);
    const recibida = await deUsuario(ana, eventos[0]!.id);
    expect(recibida).toHaveLength(1);
    expect(recibida[0]).toMatchObject({ tipo: 'oferta_vacante_vencida', enlace: '/postulante/postulaciones' });
    expect(await deUsuario(luis, eventos[0]!.id)).toHaveLength(0);
    expect(await deUsuario(usuarios.coordA, eventos[0]!.id)).toHaveLength(0);
    await prisma.eventoNotificacion.update({ where: { id: eventos[0]!.id }, data: { procesadoEn: null } });
    await procesarHasta(notificaciones, prisma, eventos[0]!.id);
    expect(await prisma.notificacion.count({ where: { eventoId: eventos[0]!.id } })).toBe(1);
  });
});

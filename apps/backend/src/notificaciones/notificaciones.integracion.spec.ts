import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import dotenv from 'dotenv';
import { ArchivosService } from '../archivos/archivos.service.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { ConvocatoriasService } from '../convocatorias/convocatorias.service.js';
import { TutoresService } from '../cursos/tutores.service.js';
import { EvaluacionesService } from '../evaluaciones/evaluaciones.service.js';
import { MatriculasService } from '../matriculas/matriculas.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificacionesService } from './notificaciones.service.js';

/**
 * Notificaciones, fase A (módulo 14; D-290…D-305), contra la base local. Solo con PRUEBAS_BD=true:
 *   PRUEBAS_BD=true pnpm test -- notificaciones.integracion
 * Crea sus datos ficticios y los borra al terminar. Los usuarios que actúan son fijos (upsert por correo) y se dejan inactivos.
 * La auditoría es inalterable y se conserva.
 */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

describeBd('Notificaciones, fase A (base local)', () => {
  let prisma: PrismaService;
  let convocatorias: ConvocatoriasService;
  let tutores: TutoresService;
  let evaluaciones: EvaluacionesService;
  let servicio: NotificacionesService;
  let carpeta: string;
  let admin: { id: string; direccionIp: string };
  const base: { facultadId?: string; programaId?: string; periodoId?: string } = {};
  const sufijo = randomBytes(4).toString('hex');
  const fijos: string[] = [];
  const postulacionesCreadas: string[] = [];
  const clavesEmitidas: string[] = [];
  let contador = 0;

  const FECHAS = {
    aperturaPostulaciones: new Date('2026-09-14T00:00:00Z'),
    cierrePostulaciones: new Date('2026-10-16T00:00:00Z'),
    fechaInicio: new Date('2026-11-02T00:00:00Z'),
    fechaFin: new Date('2027-01-29T00:00:00Z'),
  };
  const HORA = 3_600_000;

  async function paso(accion: () => Promise<unknown>): Promise<void> {
    try {
      await accion();
    } catch (error) {
      console.warn('Limpieza de notificaciones.integracion:', error instanceof Error ? error.message : error);
    }
  }

  const usuarioFijo = async (rol: 'tutor' | 'postulante', correo: string, nombres: string, numero: number) => {
    const u = await prisma.usuario.upsert({
      where: { correo },
      create: {
        tipoIdentificacion: 'cedula',
        numeroIdentificacion: `99000094${String(numero).padStart(2, '0')}`,
        nombres,
        apellidos: 'Pruebas de notificaciones',
        correo,
        telefono: '+593990000097',
        roles: { create: [{ rol }] },
      },
      update: { estado: 'activo' },
      select: { id: true },
    });
    fijos.push(u.id);
    return u.id;
  };

  const nuevoEstudiante = async (convocatoriaId: string, indice: number) => {
    const estudianteId = await usuarioFijo('postulante', `estudiante.pruebas-notificaciones.${indice + 1}@correo.example`, `Estudiante${indice + 1}`, indice + 1);
    const p = await prisma.postulacion.create({ data: { convocatoriaId, postulanteId: estudianteId, estado: 'admitida', datosEnviados: {}, enviadaEn: new Date(), validadaEn: new Date() }, select: { id: true } });
    postulacionesCreadas.push(p.id);
    const cupo = await prisma.asignacionCupo.create({ data: { convocatoriaId, postulacionId: p.id, asignadoPorId: admin.id }, select: { id: true } });
    const archivo = await prisma.archivo.create({
      data: { claveAlmacenamiento: `notif-${sufijo}-${randomBytes(6).toString('hex')}`, nombreOriginal: 'c.pdf', tamano: 1, formato: 'pdf', tipoMime: 'application/pdf', checksum: 'a'.repeat(64), subidoPorId: admin.id },
      select: { id: true },
    });
    const m = await prisma.matricula.create({
      data: { codigo: randomBytes(8).toString('hex').toUpperCase(), postulacionId: p.id, convocatoriaId, estudianteId, asignacionCupoId: cupo.id, responsableId: admin.id, comprobanteId: archivo.id },
      select: { id: true },
    });
    await prisma.historialMatricula.create({ data: { matriculaId: m.id, estadoAnterior: null, estadoNuevo: 'vigente', actorId: admin.id } });
    return { estudianteId, matriculaId: m.id };
  };

  /** Curso En curso con un tutor y `n` estudiantes con matrícula Vigente; `desde` desplaza los índices de los estudiantes (usuarios fijos). */
  const escenario = async (n: number, desde = 0) => {
    contador += 1;
    const vista = await convocatorias.crear(admin, { nombre: `Notificaciones ${sufijo} ${contador}`, descripcion: 'Descripción de integración', programaId: base.programaId!, periodoId: base.periodoId!, cupos: 50 });
    await prisma.convocatoria.update({ where: { id: vista.id }, data: { estado: 'en_curso', ...FECHAS } });
    const curso = await prisma.curso.findUniqueOrThrow({ where: { convocatoriaId: vista.id } });
    const asignatura = await prisma.asignatura.create({ data: { cursoId: curso.id, nombre: 'Redacción' }, select: { id: true } });
    const tutorId = await usuarioFijo('tutor', 'tutor.pruebas-notificaciones@posgrado.example', 'Tutor', 50);
    await tutores.asignar(admin, curso.id, { tutorId });
    const estudiantes: Awaited<ReturnType<typeof nuevoEstudiante>>[] = [];
    for (let i = 0; i < n; i += 1) estudiantes.push(await nuevoEstudiante(vista.id, desde + i));
    return { convocatoriaId: vista.id, asignaturaId: asignatura.id, tutor: { id: tutorId, direccionIp: '::1' }, estudiantes };
  };
  type Escenario = Awaited<ReturnType<typeof escenario>>;

  /** Evaluación ya visible (publicada hace una hora), sin preguntas: basta para invalidarla. */
  const evaluacionVisible = async (e: Escenario) => {
    contador += 1;
    const ahora = Date.now();
    const ev = await prisma.evaluacion.create({
      data: {
        asignaturaId: e.asignaturaId,
        titulo: `Examen ${contador}`,
        estado: 'publicada',
        fechaPublicacion: new Date(ahora - 3 * HORA),
        fechaApertura: new Date(ahora - 2 * HORA),
        fechaCierre: new Date(ahora + 24 * HORA),
        cierreVigente: new Date(ahora + 24 * HORA),
        duracionMinutos: 30,
        intentosMaximos: 1,
        creadoPorId: e.tutor.id,
      },
      select: { id: true },
    });
    return ev.id;
  };

  const deUsuario = (usuarioId: string, eventoId?: string) => prisma.notificacion.findMany({ where: { usuarioId, ...(eventoId ? { eventoId } : {}) } });
  const eventoDe = (evaluacionId: string) => prisma.eventoNotificacion.findUnique({ where: { claveEvento: `evaluacion.invalidada:${evaluacionId}` } });

  beforeAll(async () => {
    dotenv.config({ path: '../../.env' });
    dotenv.config({ path: '.env', override: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    carpeta = await mkdtemp(join(tmpdir(), 'notificaciones-'));
    const config = { get: (k: string) => (k === 'TIME_ZONE' ? 'America/Guayaquil' : k === 'ALMACENAMIENTO_DIR' ? carpeta : undefined) } as unknown as ConfigService;
    const raiz = await prisma.usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } });
    admin = { id: raiz.id, direccionIp: '::1' };
    const auditoria = new AuditoriaService(prisma);
    tutores = new TutoresService(prisma, auditoria);
    const archivos = new ArchivosService(config, auditoria);
    const matriculas = new MatriculasService(prisma, auditoria, archivos, new NotificacionesService(prisma), config);
    convocatorias = new ConvocatoriasService(prisma, auditoria, config, matriculas);
    servicio = new NotificacionesService(prisma);
    evaluaciones = new EvaluacionesService(prisma, auditoria, servicio);

    const facultad = await prisma.facultad.create({ data: { codigo: `ZN${sufijo}`, nombre: 'Facultad de integración (notificaciones)' }, select: { id: true } });
    base.facultadId = facultad.id;
    const programa = await prisma.programa.create({ data: { codigo: `ZN${sufijo}`, nombre: 'Programa de integración (notificaciones)', facultadId: facultad.id, modalidad: 'virtual' }, select: { id: true } });
    base.programaId = programa.id;
    const periodo = await prisma.periodoAcademico.create({
      data: { codigo: `ZN${sufijo}`, nombre: 'Período de integración (notificaciones)', fechaInicio: new Date('2026-09-01T00:00:00Z'), fechaFin: new Date('2027-08-01T00:00:00Z') },
      select: { id: true },
    });
    base.periodoId = periodo.id;
    await prisma.programaPeriodo.create({ data: { programaId: programa.id, periodoId: periodo.id } });
  });

  afterAll(async () => {
    if (!prisma) return;
    try {
      await paso(() => prisma.configuracionTipoNotificacion.deleteMany({ where: { categoria: 'eventos_relevantes_curso' } }));
      const convocatoriasIds = base.programaId ? (await prisma.convocatoria.findMany({ where: { programaId: base.programaId }, select: { id: true } })).map((c) => c.id) : [];
      const cursosIds = (await prisma.curso.findMany({ where: { convocatoriaId: { in: convocatoriasIds } }, select: { id: true } })).map((c) => c.id);
      const asignaturasIds = (await prisma.asignatura.findMany({ where: { cursoId: { in: cursosIds } }, select: { id: true } })).map((a) => a.id);
      const evaluacionesIds = (await prisma.evaluacion.findMany({ where: { asignaturaId: { in: asignaturasIds } }, select: { id: true } })).map((a) => a.id);
      const mats = await prisma.matricula.findMany({ where: { convocatoriaId: { in: convocatoriasIds } }, select: { id: true, comprobanteId: true } });
      const claves = [...evaluacionesIds.map((id) => `evaluacion.invalidada:${id}`), ...clavesEmitidas];
      const eventosIds = (await prisma.eventoNotificacion.findMany({ where: { claveEvento: { in: claves } }, select: { id: true } })).map((x) => x.id);
      await paso(() => prisma.envioNotificacion.deleteMany({ where: { notificacion: { eventoId: { in: eventosIds } } } }));
      await paso(() => prisma.notificacion.deleteMany({ where: { eventoId: { in: eventosIds } } }));
      await paso(() => prisma.eventoNotificacion.deleteMany({ where: { id: { in: eventosIds } } }));
      await paso(() =>
        prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT set_config('app.limpieza_pruebas', 'si', true)`;
          await tx.versionEvaluacion.deleteMany({ where: { evaluacionId: { in: evaluacionesIds } } });
          await tx.cambioDisponibilidadEvaluacion.deleteMany({ where: { evaluacionId: { in: evaluacionesIds } } });
          await tx.evaluacion.deleteMany({ where: { id: { in: evaluacionesIds } } });
        }),
      );
      await paso(() => prisma.asignacionTutor.deleteMany({ where: { cursoId: { in: cursosIds } } }));
      await paso(() => prisma.historialMatricula.deleteMany({ where: { matriculaId: { in: mats.map((m) => m.id) } } }));
      await paso(() => prisma.matricula.deleteMany({ where: { id: { in: mats.map((m) => m.id) } } }));
      await paso(() => prisma.archivo.deleteMany({ where: { id: { in: mats.map((m) => m.comprobanteId) } } }));
      await paso(() => prisma.asignacionCupo.deleteMany({ where: { convocatoriaId: { in: convocatoriasIds } } }));
      await paso(() => prisma.decisionAdmision.deleteMany({ where: { postulacionId: { in: postulacionesCreadas } } }));
      await paso(() => prisma.postulacion.updateMany({ where: { id: { in: postulacionesCreadas } }, data: { estado: 'borrador' } }));
      await paso(() => prisma.postulacion.deleteMany({ where: { id: { in: postulacionesCreadas } } }));
      await paso(() => prisma.asignatura.deleteMany({ where: { id: { in: asignaturasIds } } }));
      await paso(() => prisma.curso.deleteMany({ where: { id: { in: cursosIds } } }));
      await paso(() => prisma.convocatoria.deleteMany({ where: { id: { in: convocatoriasIds } } }));
      await paso(() => prisma.usuario.updateMany({ where: { id: { in: fijos } }, data: { estado: 'inactivo' } }));
      if (base.programaId) await paso(() => prisma.programaPeriodo.deleteMany({ where: { programaId: base.programaId } }));
      if (base.periodoId) await paso(() => prisma.periodoAcademico.deleteMany({ where: { id: base.periodoId } }));
      if (base.programaId) await paso(() => prisma.programa.deleteMany({ where: { id: base.programaId } }));
      if (base.facultadId) await paso(() => prisma.facultad.deleteMany({ where: { id: base.facultadId } }));
    } finally {
      if (carpeta) await rm(carpeta, { recursive: true, force: true });
      await prisma.$disconnect();
    }
  });

  it('un evento emitido en una transacción que falla no deja rastro; en una que se confirma, sí, y repetir la clave no lo duplica', async () => {
    const clave = `prueba.fallida:${sufijo}`;
    const ok = `prueba.ok:${sufijo}`;
    clavesEmitidas.push(clave, ok);
    await expect(
      prisma.$transaction(async (tx) => {
        await servicio.emitir({ tipo: 'curso_suspendido', claveEvento: clave, recurso: 'curso', recursoId: 'x', datos: {} }, tx);
        throw new Error('falla a propósito');
      }),
    ).rejects.toThrow('falla a propósito');
    expect(await prisma.eventoNotificacion.count({ where: { claveEvento: clave } })).toBe(0);

    const evento = { tipo: 'curso_suspendido' as const, claveEvento: ok, recurso: 'curso', recursoId: 'x', datos: {} };
    await prisma.$transaction((tx) => servicio.emitir(evento, tx));
    await prisma.$transaction((tx) => servicio.emitir(evento, tx));
    expect(await prisma.eventoNotificacion.count({ where: { claveEvento: ok } })).toBe(1);
    await servicio.procesarPendientes(); // sin destinatarios (tipo declarado, no enganchado): queda procesado y vacío
    expect((await prisma.eventoNotificacion.findUniqueOrThrow({ where: { claveEvento: ok } })).procesadoEn).not.toBeNull();
  });

  it('invalidar una evaluación avisa a cada estudiante con matrícula visible y a nadie más; procesar dos veces no duplica', async () => {
    const e = await escenario(3);
    const otro = await escenario(1, 10); // otro curso: no recibe nada
    const [a, b, retirado] = e.estudiantes;
    await prisma.matricula.update({ where: { id: retirado!.matriculaId }, data: { estado: 'retirada', retiradaEn: new Date(), motivoRetiro: 'Retiro de prueba', retiradaPorId: admin.id } });
    const ev = await evaluacionVisible(e);

    await evaluaciones.invalidar(e.tutor, ev, `Pregunta mal formulada ${sufijo}`);
    const evento = (await eventoDe(ev))!;
    expect(evento).toMatchObject({ tipo: 'evaluacion_invalidada', recurso: 'evaluacion', recursoId: ev, procesadoEn: null, datos: { evaluacionId: ev } });
    expect(JSON.stringify(evento.datos)).not.toContain('Pregunta mal formulada'); // D-297: sin motivo

    // En pruebas se vacía la bandeja (otras suites dejan eventos propios): se cuenta lo de este evento, no el total procesado.
    const primera = await servicio.procesarPendientes();
    expect(primera.eventos).toBeGreaterThanOrEqual(1);
    const segunda = await servicio.procesarPendientes();
    expect(segunda).toEqual({ eventos: 0, notificaciones: 0, diferidos: 0, fallidos: 0 });
    expect(await prisma.notificacion.count({ where: { eventoId: evento.id } })).toBe(2);

    const deA = await deUsuario(a!.estudianteId, evento.id);
    expect(deA).toHaveLength(1);
    expect(deA[0]).toMatchObject({ tipo: 'evaluacion_invalidada', enlace: `/estudiante/evaluaciones/${ev}`, leidaEn: null });
    expect(await deUsuario(b!.estudianteId, evento.id)).toHaveLength(1);
    expect(await deUsuario(retirado!.estudianteId, evento.id)).toHaveLength(0);
    expect(await deUsuario(otro.estudiantes[0]!.estudianteId, evento.id)).toHaveLength(0);
    expect(await deUsuario(e.tutor.id, evento.id)).toHaveLength(0); // solo estudiantes

    // Reprocesar a mano el mismo evento no duplica (único evento + destinatario + tipo).
    await prisma.eventoNotificacion.update({ where: { id: evento.id }, data: { procesadoEn: null } });
    await servicio.procesarPendientes();
    expect(await prisma.notificacion.count({ where: { eventoId: evento.id } })).toBe(2);
  });

  it('un usuario desactivado no recibe el aviso', async () => {
    const e = await escenario(2, 20);
    const [a, b] = e.estudiantes;
    await prisma.usuario.update({ where: { id: b!.estudianteId }, data: { estado: 'inactivo' } });
    const ev = await evaluacionVisible(e);
    await evaluaciones.invalidar(e.tutor, ev, `Motivo ${sufijo}`);
    await servicio.procesarPendientes();
    const evento = (await eventoDe(ev))!;
    expect(await deUsuario(a!.estudianteId, evento.id)).toHaveLength(1);
    expect(await deUsuario(b!.estudianteId, evento.id)).toHaveLength(0);
  });

  it('B no ve ni abre las notificaciones de A (404); contador, listado, abrir una vez y paginación', async () => {
    const e = await escenario(2, 30);
    const [a, b] = e.estudiantes;
    const ev1 = await evaluacionVisible(e);
    const ev2 = await evaluacionVisible(e);
    await evaluaciones.invalidar(e.tutor, ev1, `Motivo ${sufijo}`);
    await evaluaciones.invalidar(e.tutor, ev2, `Motivo ${sufijo}`);
    await servicio.procesarPendientes();

    expect(await servicio.contador(a!.estudianteId)).toEqual({ sinLeer: 2 });
    const lista = await servicio.listar(a!.estudianteId, {});
    expect(lista).toMatchObject({ total: 2, pagina: 1, tamano: 20 });
    expect(lista.notificaciones[0]).toMatchObject({ tipo: 'evaluacion_invalidada', categoria: 'eventos_relevantes_curso', leida: false, creadaEn: { texto: expect.stringMatching(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/) } });
    const pagina = await servicio.listar(a!.estudianteId, { pagina: 2, tamano: 1 });
    expect(pagina.notificaciones).toHaveLength(1);
    expect(pagina.total).toBe(2);

    const idDeA = lista.notificaciones[0]!.id;
    // B (otra persona) y un id inexistente: 404, y la notificación de A sigue sin leer.
    await expect(servicio.abrir(b!.estudianteId, idDeA)).rejects.toBeInstanceOf(NotFoundException);
    await expect(servicio.abrir(a!.estudianteId, 'no-existe')).rejects.toBeInstanceOf(NotFoundException);
    expect((await prisma.notificacion.findUniqueOrThrow({ where: { id: idDeA } })).leidaEn).toBeNull();
    expect((await servicio.listar(b!.estudianteId, {})).notificaciones.map((n) => n.id)).not.toContain(idDeA);

    expect(await servicio.abrir(a!.estudianteId, idDeA)).toEqual({ enlace: lista.notificaciones[0]!.enlace });
    const leidaEn = (await prisma.notificacion.findUniqueOrThrow({ where: { id: idDeA } })).leidaEn;
    expect(leidaEn).not.toBeNull();
    await servicio.abrir(a!.estudianteId, idDeA);
    expect((await prisma.notificacion.findUniqueOrThrow({ where: { id: idDeA } })).leidaEn).toEqual(leidaEn); // se marca una sola vez
    expect(await servicio.contador(a!.estudianteId)).toEqual({ sinLeer: 1 });
    expect((await servicio.listar(a!.estudianteId, { soloNoLeidas: true })).total).toBe(1);
  });

  it('una categoría desactivada por la institución no crea nada y no borra lo existente; una preferencia personal solo desactiva', async () => {
    const e = await escenario(2, 40);
    const [a, b] = e.estudiantes;
    const ev1 = await evaluacionVisible(e);
    await evaluaciones.invalidar(e.tutor, ev1, `Motivo ${sufijo}`);
    await servicio.procesarPendientes();
    const e1 = (await eventoDe(ev1))!;
    expect(await prisma.notificacion.count({ where: { eventoId: e1.id } })).toBe(2);

    // Preferencia de B: desactiva la categoría para su canal interno; A sigue recibiendo.
    await prisma.preferenciaNotificacion.deleteMany({ where: { usuarioId: b!.estudianteId } }); // restos de una ejecución anterior interrumpida
    await prisma.preferenciaNotificacion.create({ data: { usuarioId: b!.estudianteId, categoria: 'eventos_relevantes_curso', canal: 'interna', activo: false } });
    const ev2 = await evaluacionVisible(e);
    await evaluaciones.invalidar(e.tutor, ev2, `Motivo ${sufijo}`);
    await servicio.procesarPendientes();
    const e2 = (await eventoDe(ev2))!;
    expect(await deUsuario(a!.estudianteId, e2.id)).toHaveLength(1);
    // D-317: con la interna apagada y el correo activo se crea una fila soloCorreo (solo para enviar el correo).
    const deB = await deUsuario(b!.estudianteId, e2.id);
    expect(deB).toHaveLength(1);
    expect(deB[0]!.soloCorreo).toBe(true);
    expect((await servicio.listar(b!.estudianteId, {})).total).toBe(await prisma.notificacion.count({ where: { usuarioId: b!.estudianteId, soloCorreo: false } })); // la soloCorreo no aparece en la bandeja

    // La institución desactiva la categoría: aunque la preferencia de A sea «activa», no se crea nada; lo ya creado se conserva.
    await prisma.preferenciaNotificacion.upsert({
      where: { usuarioId_categoria_canal: { usuarioId: a!.estudianteId, categoria: 'eventos_relevantes_curso', canal: 'interna' } },
      create: { usuarioId: a!.estudianteId, categoria: 'eventos_relevantes_curso', canal: 'interna', activo: true },
      update: { activo: true },
    });
    await prisma.configuracionTipoNotificacion.upsert({ where: { categoria: 'eventos_relevantes_curso' }, create: { categoria: 'eventos_relevantes_curso', activo: false }, update: { activo: false } });
    try {
      const ev3 = await evaluacionVisible(e);
      await evaluaciones.invalidar(e.tutor, ev3, `Motivo ${sufijo}`);
      await servicio.procesarPendientes();
      const e3 = (await eventoDe(ev3))!;
      expect(e3.procesadoEn).not.toBeNull();
      expect(await prisma.notificacion.count({ where: { eventoId: e3.id } })).toBe(0);
      expect(await prisma.notificacion.count({ where: { eventoId: e1.id } })).toBe(2);
      expect(await prisma.notificacion.count({ where: { eventoId: e2.id } })).toBe(2);
    } finally {
      await prisma.configuracionTipoNotificacion.deleteMany({ where: { categoria: 'eventos_relevantes_curso' } });
      await prisma.preferenciaNotificacion.deleteMany({ where: { usuarioId: { in: [a!.estudianteId, b!.estudianteId] } } });
    }
  });
});

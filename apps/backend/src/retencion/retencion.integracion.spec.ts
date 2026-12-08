import { randomBytes, randomInt } from 'node:crypto';
import type { ConfigService } from '@nestjs/config';
import dotenv from 'dotenv';
import { AlmacenamientoMemoria } from '../archivos/almacenamiento.js';
import { ArchivosService } from '../archivos/archivos.service.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { PostulacionesService } from '../postulaciones/postulaciones.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AnonimizacionService } from './anonimizacion.service.js';
import { CandidatosRetencion, type Alcance } from './candidatos.service.js';
import { RetencionService } from './retencion.service.js';
import { RetencionTareaService } from './retencion-tarea.service.js';
import { restarAnios, restarDias, type Plazos } from './reglas.js';
import { Prisma, type EstadoPostulacion } from '../generated/prisma/client.js';

const jest = import.meta.jest;

/**
 * Retención de datos contra la base local (D-394, D-400…D-414). Solo con PRUEBAS_BD=true:
 *   PRUEBAS_BD=true pnpm test -- retencion.integracion
 * Cada prueba crea sus propios datos (usuarios, convocatorias, archivos…) y acota la tarea a ellos con `alcance`: la base local
 * tiene datos de demostración y del seed que la tarea no puede tocar. La fila de configuración es única: se guarda y se restaura.
 * La auditoría es inalterable (§16): sus filas permanecen.
 */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

const NINGUNO: Plazos = { documentosAnios: null, anonimizacionAnios: null, auditoriaAnios: null, sesionesDias: null, notificacionesMeses: null };
const CAMPOS = ['version', 'aplicar', 'documentosAnios', 'anonimizacionAnios', 'auditoriaAnios', 'sesionesDias', 'notificacionesMeses', 'ultimoDiaEjecutado', 'ultimaEjecucion', 'actualizadoPorId', 'actualizadoEn'] as const;

describeBd('Retención de datos (PostgreSQL local)', () => {
  let prisma: PrismaService;
  let almacenamiento: AlmacenamientoMemoria;
  let archivos: ArchivosService;
  let candidatos: CandidatosRetencion;
  let anonimizacion: AnonimizacionService;
  let configuracion: RetencionService;
  let tarea: RetencionTareaService;
  let postulaciones: PostulacionesService;
  let admin: { id: string; direccionIp: string };
  let original: Record<string, unknown>;
  let base: { facultadId: string; programaId: string; periodoId: string; tipoDocumentoId: string };
  const sufijo = randomBytes(4).toString('hex');
  const AHORA = new Date();
  const hace = (anios: number, dias = 0) => new Date(restarAnios(AHORA, anios).getTime() - dias * 86_400_000);
  const haceDias = (dias: number) => restarDias(AHORA, dias);
  const creados = {
    usuarios: [] as string[],
    convocatorias: [] as string[],
    postulaciones: [] as string[],
    matriculas: [] as string[],
    cupos: [] as string[],
    archivos: [] as string[],
    eventos: [] as string[],
  };
  let contador = 0;

  const alcanceDe = (...usuarioIds: string[]): Alcance => ({ usuarioIds, prefijoEventos: `ret-${sufijo}-` });
  const configurar = (cambio: Partial<Plazos> & { aplicar?: boolean }) =>
    prisma.configuracionRetencion.update({ where: { id: 'retencion' }, data: { ...NINGUNO, aplicar: false, ultimoDiaEjecutado: null, ultimaEjecucion: Prisma.DbNull, ...cambio } });
  async function error(promesa: Promise<unknown>): Promise<{ estado: number; cuerpo: { error: string; mensaje?: string } }> {
    try {
      await promesa;
    } catch (e) {
      const x = e as { getStatus: () => number; getResponse: () => { error: string; mensaje?: string } };
      return { estado: x.getStatus(), cuerpo: x.getResponse() };
    }
    throw new Error('Se esperaba un error');
  }

  async function usuario(opciones: { roles?: ('postulante' | 'tutor' | 'administrador')[]; protegida?: boolean; estado?: 'activo' | 'inactivo' } = {}) {
    contador += 1;
    const u = await prisma.usuario.create({
      data: {
        tipoIdentificacion: 'cedula',
        numeroIdentificacion: `99${String(randomInt(0, 100_000_000)).padStart(8, '0')}`,
        nombres: 'Prueba',
        apellidos: `Retención ${contador}`,
        correo: `ret-${sufijo}-${contador}@correo.example`,
        telefono: '+593990000088',
        direccion: 'Calle Falsa 123',
        fechaNacimiento: new Date('1990-05-05T00:00:00Z'),
        protegida: opciones.protegida ?? false,
        estado: opciones.estado ?? 'activo',
        contrasenaHash: 'hash-de-prueba',
        correoVerificadoEn: new Date(),
        roles: { create: (opciones.roles ?? ['postulante']).map((rol) => ({ rol })) },
      },
    });
    creados.usuarios.push(u.id);
    return u;
  }

  async function convocatoria(estado: 'cerrada' | 'cancelada' | 'abierta', fecha: Date) {
    const c = await prisma.convocatoria.create({
      data: {
        nombre: `Retención ${sufijo} ${creados.convocatorias.length}`,
        programaId: base.programaId,
        periodoId: base.periodoId,
        cupos: 5,
        estado,
        cerradaEn: estado === 'cerrada' ? fecha : null,
        canceladaEn: estado === 'cancelada' ? fecha : null,
        aperturaPostulaciones: new Date('2020-01-01T00:00:00Z'),
        cierrePostulaciones: new Date('2020-06-01T00:00:00Z'),
        fechaInicio: new Date('2020-07-01T00:00:00Z'),
        fechaFin: new Date('2020-09-01T00:00:00Z'),
        requisitos: { create: { tipoDocumentoId: base.tipoDocumentoId } },
      },
      include: { requisitos: true },
    });
    creados.convocatorias.push(c.id);
    // `actualizado_en` lo fija Prisma al crear: se lleva atrás para que no cuente como fecha de referencia.
    await prisma.$executeRaw`UPDATE convocatorias SET actualizado_en = ${fecha} WHERE id = ${c.id}`;
    return c;
  }

  /** Postulación con su último cambio de estado en `cambio` y, si se pide, `n` archivos de documentos. */
  async function postulacion(usuarioId: string, c: Awaited<ReturnType<typeof convocatoria>>, estado: EstadoPostulacion, cambio: Date, nArchivos = 0, enviada = true) {
    const p = await prisma.postulacion.create({
      data: { convocatoriaId: c.id, postulanteId: usuarioId, estado, datosEnviados: enviada ? { nombres: 'Prueba', correo: 'x@correo.example' } : undefined, enviadaEn: enviada ? cambio : null, validadaEn: ['validada', 'admitida', 'lista_espera'].includes(estado) ? cambio : null, creadoEn: cambio },
    });
    creados.postulaciones.push(p.id);
    await prisma.historialPostulacion.create({ data: { postulacionId: p.id, estadoNuevo: estado, creadoEn: cambio } });
    const ids: string[] = [];
    if (nArchivos) {
      const doc = await prisma.documentoPostulacion.create({ data: { postulacionId: p.id, requisitoId: c.requisitos[0]!.id } });
      for (let i = 0; i < nArchivos; i += 1) ids.push((await archivo(usuarioId, doc.id)).id);
    }
    return { ...p, archivoIds: ids };
  }

  async function archivo(subidoPorId: string, documentoId?: string, estado: 'activo' | 'archivado' = 'activo') {
    const preparado = await archivos.guardarGenerado(Buffer.from(`contenido ${randomBytes(6).toString('hex')}`), 'cedula-de-prueba.pdf', 'application/pdf');
    const a = await prisma.archivo.create({ data: { ...preparado, subidoPorId, estado } });
    creados.archivos.push(a.id);
    if (documentoId) await prisma.archivoDocumento.create({ data: { documentoId, archivoId: a.id } });
    return a;
  }

  /** Una matrícula para la postulación (admitida), con su comprobante. */
  async function matricular(p: { id: string; convocatoriaId: string; postulanteId: string }, estado: 'vigente' | 'finalizada' | 'retirada') {
    const comprobante = await archivo(admin.id);
    const cupo = await prisma.asignacionCupo.create({ data: { convocatoriaId: p.convocatoriaId, postulacionId: p.id } });
    creados.cupos.push(cupo.id);
    const m = await prisma.matricula.create({
      data: {
        codigo: randomBytes(8).toString('hex').toUpperCase(),
        postulacionId: p.id,
        convocatoriaId: p.convocatoriaId,
        estudianteId: p.postulanteId,
        asignacionCupoId: cupo.id,
        responsableId: admin.id,
        comprobanteId: comprobante.id,
        estado,
        finalizadaEn: estado === 'finalizada' ? new Date() : null,
        retiradaEn: estado === 'retirada' ? new Date() : null,
        motivoRetiro: estado === 'retirada' ? 'Prueba' : null,
        retiradaPorId: estado === 'retirada' ? admin.id : null,
      },
    });
    creados.matriculas.push(m.id);
    return m;
  }

  const estadoArchivo = (id: string) => prisma.archivo.findUniqueOrThrow({ where: { id } });
  const eventosAuditoria = (accion: string, recursoId: string) => prisma.auditoria.findMany({ where: { accion, recursoId }, orderBy: { creadoEn: 'asc' } });

  beforeAll(async () => {
    dotenv.config({ path: '../../.env' });
    dotenv.config({ path: '.env', override: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    almacenamiento = new AlmacenamientoMemoria();
    const auditoria = new AuditoriaService(prisma);
    archivos = new ArchivosService({ get: () => undefined } as unknown as ConfigService, auditoria, almacenamiento);
    candidatos = new CandidatosRetencion(prisma);
    anonimizacion = new AnonimizacionService(prisma, auditoria, archivos, candidatos);
    configuracion = new RetencionService(prisma, auditoria, candidatos);
    tarea = new RetencionTareaService(prisma, auditoria, archivos, candidatos, anonimizacion, configuracion);
    postulaciones = new PostulacionesService(prisma, auditoria, archivos, new NotificacionesService(prisma), { get: () => 'America/Guayaquil' } as unknown as ConfigService);

    const a = await prisma.usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } });
    admin = { id: a.id, direccionIp: '::1' };
    const f = await prisma.configuracionRetencion.findUniqueOrThrow({ where: { id: 'retencion' } });
    original = Object.fromEntries(CAMPOS.map((c) => [c, f[c]]));

    const facultad = await prisma.facultad.create({ data: { codigo: `RT${sufijo}`, nombre: 'Facultad de retención' }, select: { id: true } });
    const programa = await prisma.programa.create({ data: { codigo: `RT${sufijo}`, nombre: 'Programa de retención', facultadId: facultad.id, modalidad: 'virtual' }, select: { id: true } });
    const periodo = await prisma.periodoAcademico.create({ data: { codigo: `RT${sufijo}`, nombre: 'Período de retención', fechaInicio: new Date('2020-01-01T00:00:00Z'), fechaFin: new Date('2030-01-01T00:00:00Z') }, select: { id: true } });
    await prisma.programaPeriodo.create({ data: { programaId: programa.id, periodoId: periodo.id } });
    const tipo = await prisma.tipoDocumento.create({ data: { codigo: `rt-${sufijo}`, nombre: 'Documento de retención' }, select: { id: true } });
    base = { facultadId: facultad.id, programaId: programa.id, periodoId: periodo.id, tipoDocumentoId: tipo.id };
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.configuracionRetencion.update({ where: { id: 'retencion' }, data: original });
    const deUsuarios = { usuarioId: { in: creados.usuarios } };
    await prisma.envioNotificacion.deleteMany({ where: { notificacion: deUsuarios } });
    await prisma.notificacion.deleteMany({ where: deUsuarios });
    await prisma.eventoNotificacion.deleteMany({ where: { OR: [{ claveEvento: { startsWith: `ret-${sufijo}-` } }, { claveEvento: { startsWith: `ajeno-${sufijo}-` } }] } });
    await prisma.preferenciaNotificacion.deleteMany({ where: deUsuarios });
    await prisma.contactoEmergencia.deleteMany({ where: deUsuarios });
    await prisma.sesion.deleteMany({ where: deUsuarios });
    await prisma.tokenCuenta.deleteMany({ where: deUsuarios });
    await prisma.matricula.deleteMany({ where: { id: { in: creados.matriculas } } });
    await prisma.asignacionCupo.deleteMany({ where: { id: { in: creados.cupos } } });
    await prisma.documentoPostulacion.deleteMany({ where: { postulacionId: { in: creados.postulaciones } } });
    // Solo se elimina una postulación en Borrador (D-030): se devuelve a Borrador antes de borrarla.
    const enPostulaciones = await prisma.postulacion.findMany({ where: { postulanteId: { in: creados.usuarios } }, select: { id: true } });
    const ids = [...new Set([...creados.postulaciones, ...enPostulaciones.map((p) => p.id)])];
    await prisma.$executeRaw`DELETE FROM eventos_notificacion WHERE datos->>'postulacionId' = ANY(${ids}::text[])`.catch(() => undefined);
    await prisma.postulacion.updateMany({ where: { id: { in: ids } }, data: { estado: 'borrador' } });
    await prisma.postulacion.deleteMany({ where: { id: { in: ids } } });
    await prisma.archivo.deleteMany({ where: { OR: [{ id: { in: creados.archivos } }, { subidoPorId: { in: creados.usuarios } }] } });
    await prisma.convocatoria.deleteMany({ where: { id: { in: creados.convocatorias } } });
    await prisma.usuarioRol.deleteMany({ where: { usuarioId: { in: creados.usuarios } } });
    await prisma.usuario.deleteMany({ where: { id: { in: creados.usuarios } } });
    await prisma.tipoDocumento.deleteMany({ where: { id: base.tipoDocumentoId } });
    await prisma.programaPeriodo.deleteMany({ where: { programaId: base.programaId } });
    await prisma.periodoAcademico.deleteMany({ where: { id: base.periodoId } });
    await prisma.programa.deleteMany({ where: { id: base.programaId } });
    await prisma.facultad.deleteMany({ where: { id: base.facultadId } });
    await prisma.$disconnect();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  // ============================================================================================ configuración

  describe('configuración (D-400, D-401)', () => {
    it('la instalación nace apagada y sin plazos: la fila única lo declara por defecto', async () => {
      const [aplicar] = await prisma.$queryRaw<{ column_default: string }[]>`SELECT column_default FROM information_schema.columns WHERE table_name = 'configuracion_retencion' AND column_name = 'aplicar'`;
      expect(aplicar!.column_default).toBe('false');
      const nulos = await prisma.$queryRaw<{ column_name: string; column_default: string | null }[]>`SELECT column_name, column_default FROM information_schema.columns WHERE table_name = 'configuracion_retencion' AND column_name IN ('documentos_anios', 'anonimizacion_anios', 'auditoria_anios', 'sesiones_dias', 'notificaciones_meses')`;
      expect(nulos).toHaveLength(5);
      for (const c of nulos) expect(c.column_default).toBeNull();
      await expect(prisma.$executeRaw`INSERT INTO configuracion_retencion (id) VALUES ('otra')`).rejects.toThrow();
    });

    it('guarda con versión, audita solo lo cambiado, no sube la versión si no hay cambios y responde 409 con una versión obsoleta', async () => {
      await configurar({});
      const v0 = await configuracion.ver();
      expect(v0).toMatchObject({ aplicar: false, plazos: NINGUNO, expedientePermanente: true, auditoriaPurgable: false, ultimaEjecucion: null });
      expect(v0.rangos.auditoriaAnios).toEqual({ min: 5, max: 50, unidad: 'años' });
      expect(v0.sugeridos).toEqual({ documentosAnios: 2, anonimizacionAnios: 2, auditoriaAnios: 5, sesionesDias: 90, notificacionesMeses: 12 });
      const desde = new Date();

      const v1 = await configuracion.actualizar(admin, { version: v0.version, aplicar: false, documentosAnios: 2, anonimizacionAnios: 3, sesionesDias: 90 });
      expect(v1).toMatchObject({ version: v0.version + 1, aplicar: false, plazos: { documentosAnios: 2, anonimizacionAnios: 3, auditoriaAnios: null, sesionesDias: 90, notificacionesMeses: null } });
      expect(v1.actualizadoPor?.nombre).toEqual(expect.any(String));
      const ev = await prisma.auditoria.findMany({ where: { accion: 'retencion.configuracion_actualizada', actorId: admin.id, creadoEn: { gte: desde } } });
      expect(ev).toHaveLength(1);
      expect(ev[0]).toMatchObject({ recurso: 'configuracion_retencion', recursoId: 'retencion', programaId: null, valorAnterior: { documentosAnios: null, anonimizacionAnios: null, sesionesDias: null }, valorNuevo: { documentosAnios: 2, anonimizacionAnios: 3, sesionesDias: 90 } });
      expect(ev[0]!.valorNuevo).not.toHaveProperty('aplicar');

      const igual = await configuracion.actualizar(admin, { version: v1.version, aplicar: false, documentosAnios: 2, anonimizacionAnios: 3, sesionesDias: 90 });
      expect(igual.version).toBe(v1.version);
      expect(await prisma.auditoria.count({ where: { accion: 'retencion.configuracion_actualizada', actorId: admin.id, creadoEn: { gte: desde } } })).toBe(1);

      expect(await error(configuracion.actualizar(admin, { version: v0.version, aplicar: true }))).toMatchObject({ estado: 409, cuerpo: { error: 'version-obsoleta' } });
      const activar = await configuracion.actualizar(admin, { version: v1.version, aplicar: true, documentosAnios: 2, anonimizacionAnios: 3, sesionesDias: 90 });
      expect(activar.aplicar).toBe(true);
    });

    it('rechaza plazos fuera de rango y una anonimización anterior al borrado de los documentos (400), sin cambiar nada', async () => {
      await configurar({});
      const { version } = await configuracion.ver();
      for (const malo of [{ documentosAnios: 0 }, { documentosAnios: 21 }, { auditoriaAnios: 4 }, { sesionesDias: 29 }, { notificacionesMeses: 121 }, { documentosAnios: 3, anonimizacionAnios: 2 }, { anonimizacionAnios: 2 }]) {
        const e = await error(configuracion.actualizar(admin, { version, aplicar: false, ...malo }));
        expect(e).toMatchObject({ estado: 400, cuerpo: { error: 'plazos-invalidos' } });
        expect(e.cuerpo.mensaje).toEqual(expect.any(String));
      }
      expect((await configuracion.ver()).version).toBe(version);
    });
  });

  // ============================================================================================ documentos

  describe('documentos de postulaciones (D-402…D-404)', () => {
    it('la vista previa coincide con lo que la tarea borra; lo no elegible y lo matriculado se conserva', async () => {
      const cerradaVieja = await convocatoria('cerrada', hace(3));
      const cerradaReciente = await convocatoria('cerrada', haceDias(180));
      const cancelada = await convocatoria('cancelada', hace(3));
      const abierta = await convocatoria('abierta', hace(3));
      const [u1, u2, u3, u4, u5, u6, u7, u8] = await Promise.all([usuario(), usuario(), usuario(), usuario(), usuario(), usuario(), usuario(), usuario()]);
      const eliminables = [
        await postulacion(u1.id, cerradaVieja, 'no_admitida', hace(3), 2),
        await postulacion(u2.id, cancelada, 'en_revision', hace(3), 1),
        await postulacion(u3.id, cerradaVieja, 'borrador', hace(3), 1, false),
        await postulacion(u7.id, cerradaVieja, 'admitida', hace(3), 1),
      ];
      const conservables = [
        await postulacion(u4.id, cerradaReciente, 'no_admitida', haceDias(180), 1), // dentro del plazo
        await postulacion(u5.id, cerradaVieja, 'validada', hace(3), 1), // no cuenta como no admitida
        await postulacion(u6.id, abierta, 'no_admitida', hace(3), 1), // convocatoria en marcha
      ];
      const matriculada = await postulacion(u8.id, cerradaVieja, 'admitida', hace(3), 2);
      await matricular(matriculada, 'finalizada');
      // Una postulación vieja pero con un cambio de estado reciente (D-403): el plazo corre desde el último cambio.
      const u9 = await usuario();
      const reciente = await postulacion(u9.id, cerradaVieja, 'no_admitida', haceDias(60), 1);
      conservables.push(reciente);

      const alcance = alcanceDe(...creados.usuarios.slice(-9));
      await configurar({ documentosAnios: 2, aplicar: true });
      const previa = await configuracion.previsualizar(AHORA, alcance);
      expect(previa.documentos).toEqual({ postulaciones: 4, archivos: 5 });
      expect(previa.anonimizaciones).toBeNull();
      expect(previa.sesiones).toBeNull();
      expect(previa.notificaciones).toBeNull();
      expect(previa.auditoria).toEqual({ plazoAnios: null, purgable: false });

      const r = await tarea.ejecutar(AHORA, { alcance });
      expect(r.resultado).toBe('completa');
      expect(r.conteos).toMatchObject({ postulaciones: previa.documentos!.postulaciones, archivosEliminados: previa.documentos!.archivos, usuariosAnonimizados: 0 });

      for (const p of eliminables) {
        for (const id of p.archivoIds) {
          const a = await estadoArchivo(id);
          expect(a).toMatchObject({ estado: 'eliminado', nombreOriginal: 'documento-eliminado.pdf' });
          expect(a.eliminadoEn).toBeInstanceOf(Date);
          expect(await almacenamiento.existe(a.claveAlmacenamiento)).toBe(false);
          // Descarga: 404 (D-404).
          expect((await error(archivos.abrir(a, { actorId: admin.id, auditar: true, contexto: {} }))).estado).toBe(404);
        }
        const [ev] = await eventosAuditoria('postulacion.documentos_eliminados_retencion', p.id);
        expect(ev).toMatchObject({ actorId: null, recurso: 'postulacion', valorNuevo: { origen: 'plazo', plazoAnios: 2, archivos: p.archivoIds.length } });
        expect(ev!.programaId).toBe(base.programaId);
      }
      for (const p of [...conservables, matriculada]) {
        for (const id of p.archivoIds) {
          const a = await estadoArchivo(id);
          expect(a).toMatchObject({ estado: 'activo', nombreOriginal: 'cedula-de-prueba.pdf', eliminadoEn: null });
          expect(await almacenamiento.existe(a.claveAlmacenamiento)).toBe(true);
        }
        expect(await eventosAuditoria('postulacion.documentos_eliminados_retencion', p.id)).toHaveLength(0);
      }
      // La fila de la postulación y la matrícula siguen intactas.
      expect(await prisma.postulacion.count({ where: { id: { in: [...eliminables, ...conservables, matriculada].map((p) => p.id) } } })).toBe(9);
      expect(await prisma.matricula.count({ where: { postulacionId: matriculada.id, estado: 'finalizada' } })).toBe(1);
      const ejecucion = (await prisma.auditoria.findMany({ where: { accion: 'retencion.ejecutada', actorId: null }, orderBy: { creadoEn: 'desc' }, take: 1 }))[0]!;
      expect(ejecucion.valorNuevo).toMatchObject({ resultado: 'completa', postulaciones: 4, archivosEliminados: 5, errores: 0 });
      expect((await configuracion.ver()).ultimaEjecucion).toMatchObject({ resultado: 'completa', conteos: { postulaciones: 4, archivosEliminados: 5 } });

      // Repetir no encuentra nada más.
      expect((await configuracion.previsualizar(AHORA, alcance)).documentos).toEqual({ postulaciones: 0, archivos: 0 });
      expect((await tarea.ejecutar(AHORA, { alcance })).conteos.postulaciones).toBe(0);
    });

    it('con «aplicar» apagado la tarea no borra nada, aunque haya plazos y datos vencidos', async () => {
      const c = await convocatoria('cerrada', hace(4));
      const u = await usuario();
      const p = await postulacion(u.id, c, 'no_admitida', hace(4), 1);
      const alcance = alcanceDe(u.id);
      await configurar({ documentosAnios: 1, anonimizacionAnios: 1, sesionesDias: 30, notificacionesMeses: 1, aplicar: false });
      expect((await configuracion.previsualizar(AHORA, alcance)).documentos).toEqual({ postulaciones: 1, archivos: 1 });
      const r = await tarea.ejecutar(AHORA, { alcance });
      expect(r.resultado).toBe('interrumpida');
      expect(r.conteos).toMatchObject({ postulaciones: 0, archivosEliminados: 0, usuariosAnonimizados: 0 });
      expect(await tarea.ejecutarSiCorresponde(new Date('2026-12-08T09:00:00Z'), { alcance })).toBeNull();
      expect((await estadoArchivo(p.archivoIds[0]!)).estado).toBe('activo');
      expect((await prisma.usuario.findUniqueOrThrow({ where: { id: u.id } })).anonimizadoEn).toBeNull();
    });

    it('sin plazo de documentos (conservar) tampoco se borra nada con «aplicar» activado', async () => {
      const c = await convocatoria('cerrada', hace(4));
      const u = await usuario();
      const p = await postulacion(u.id, c, 'no_admitida', hace(4), 1);
      await configurar({ aplicar: true, sesionesDias: 30 });
      const r = await tarea.ejecutar(AHORA, { alcance: alcanceDe(u.id) });
      expect(r.conteos.postulaciones).toBe(0);
      expect((await estadoArchivo(p.archivoIds[0]!)).estado).toBe('activo');
    });

    it('los archivos sueltos de borradores descartados se borran pasado el plazo, solo los de la auditoría de descarte', async () => {
      const u = await usuario();
      const viejo = await archivo(u.id, undefined, 'archivado');
      const reciente = await archivo(u.id, undefined, 'archivado');
      const sinAuditoria = await archivo(u.id, undefined, 'archivado');
      const descarte = (archivoId: string, creadoEn: Date) =>
        prisma.auditoria.create({ data: { actorId: admin.id, accion: 'postulacion.borrador_descartado', recurso: 'postulacion', recursoId: `borrador-${archivoId}`, valorAnterior: { convocatoriaId: 'x', archivos: [archivoId] }, creadoEn } });
      await descarte(viejo.id, hace(3));
      await descarte(reciente.id, haceDias(30));
      const alcance = alcanceDe(u.id);
      await configurar({ documentosAnios: 2, aplicar: true });
      expect((await configuracion.previsualizar(AHORA, alcance)).archivosSueltos).toBe(1);
      const r = await tarea.ejecutar(AHORA, { alcance });
      expect(r.conteos).toMatchObject({ archivosSueltos: 1, postulaciones: 0 });
      expect(await estadoArchivo(viejo.id)).toMatchObject({ estado: 'eliminado', nombreOriginal: 'documento-eliminado.pdf' });
      expect(await almacenamiento.existe(viejo.claveAlmacenamiento)).toBe(false);
      expect((await estadoArchivo(reciente.id)).estado).toBe('archivado');
      expect((await estadoArchivo(sinAuditoria.id)).estado).toBe('archivado');
      const [ev] = await prisma.auditoria.findMany({ where: { accion: 'postulacion.documentos_eliminados_retencion', recurso: 'archivo', creadoEn: { gte: new Date(AHORA.getTime() - 60_000) } }, orderBy: { creadoEn: 'desc' }, take: 1 });
      expect(ev!.valorNuevo).toMatchObject({ origen: 'borradores_descartados', archivoIds: [viejo.id] });
    });

    it('si el contenido no se puede borrar, la fila ya es «eliminado» y la siguiente ejecución lo reintenta', async () => {
      const c = await convocatoria('cerrada', hace(3));
      const u = await usuario();
      const p = await postulacion(u.id, c, 'no_admitida', hace(3), 1);
      const alcance = alcanceDe(u.id);
      await configurar({ documentosAnios: 2, aplicar: true });
      const falla = jest.spyOn(archivos, 'eliminarContenido').mockRejectedValue(new Error('disco no disponible'));
      const r1 = await tarea.ejecutar(AHORA, { alcance });
      expect(r1.resultado).toBe('con_errores');
      expect(falla).toHaveBeenCalledTimes(3);
      const a = await estadoArchivo(p.archivoIds[0]!);
      expect(a.estado).toBe('eliminado');
      expect(await almacenamiento.existe(a.claveAlmacenamiento)).toBe(true);
      expect((await error(archivos.abrir(a, { actorId: admin.id, auditar: false, contexto: {} }))).estado).toBe(404);

      jest.restoreAllMocks();
      const r2 = await tarea.ejecutar(AHORA, { alcance });
      expect(r2.resultado).toBe('completa');
      expect(await almacenamiento.existe(a.claveAlmacenamiento)).toBe(false);
    });
  });

  // ============================================================================================ anonimización automática

  describe('anonimización automática (D-405)', () => {
    it('anonimiza solo cuentas de postulante sin matrícula con todas sus postulaciones vencidas, con el formato de D-405', async () => {
      const cerrada = await convocatoria('cerrada', hace(3));
      const cancelada = await convocatoria('cancelada', hace(3));
      const abierta = await convocatoria('abierta', hace(3));
      const si1 = await usuario();
      const si2 = await usuario();
      const conMatricula = await usuario();
      const conTutor = await usuario({ roles: ['postulante', 'tutor'] });
      const protegida = await usuario({ protegida: true });
      const conPendiente = await usuario();
      const reciente = await usuario();
      const sinPostulaciones = await usuario();
      const pSi1 = await postulacion(si1.id, cerrada, 'no_admitida', hace(3), 1);
      await postulacion(si2.id, cancelada, 'en_revision', hace(3), 0);
      const pMat = await postulacion(conMatricula.id, cerrada, 'admitida', hace(3), 1);
      await matricular(pMat, 'retirada');
      await postulacion(conTutor.id, cerrada, 'no_admitida', hace(3));
      await postulacion(protegida.id, cerrada, 'no_admitida', hace(3));
      await postulacion(conPendiente.id, cerrada, 'no_admitida', hace(3));
      await postulacion(conPendiente.id, abierta, 'recibida', hace(3));
      const cerradaReciente = await convocatoria('cerrada', haceDias(100));
      await postulacion(reciente.id, cerradaReciente, 'no_admitida', haceDias(100));
      // Datos que se borran con la cuenta.
      await prisma.contactoEmergencia.create({ data: { usuarioId: si1.id, nombre: 'Contacto', telefono: '+593990000077' } });
      await prisma.sesion.create({ data: { usuarioId: si1.id, tokenHash: randomBytes(16).toString('hex') } });
      await prisma.tokenCuenta.create({ data: { usuarioId: si1.id, tipo: 'recuperacion_contrasena', tokenHash: randomBytes(16).toString('hex'), expiraEn: new Date(Date.now() + 3_600_000) } });
      await prisma.preferenciaNotificacion.create({ data: { usuarioId: si1.id, categoria: 'admisiones', canal: 'correo', activo: false } });

      const todos = [si1, si2, conMatricula, conTutor, protegida, conPendiente, reciente, sinPostulaciones];
      const alcance = alcanceDe(...todos.map((u) => u.id));
      await configurar({ documentosAnios: 2, anonimizacionAnios: 2, aplicar: true });
      const previa = await configuracion.previsualizar(AHORA, alcance);
      expect(previa.anonimizaciones).toBe(2);

      const r = await tarea.ejecutar(AHORA, { alcance });
      expect(r.resultado).toBe('completa');
      expect(r.conteos.usuariosAnonimizados).toBe(previa.anonimizaciones);

      const a = await prisma.usuario.findUniqueOrThrow({ where: { id: si1.id } });
      expect(a).toMatchObject({
        nombres: 'Persona',
        apellidos: 'anonimizada',
        correo: `anonimizado-${si1.id}@anonimizado.invalid`,
        numeroIdentificacion: `ANON-${si1.id}`,
        telefono: '—',
        fechaNacimiento: null,
        direccion: null,
        contrasenaHash: null,
        correoVerificadoEn: null,
        estado: 'inactivo',
      });
      expect(a.anonimizadoEn).toBeInstanceOf(Date);
      expect(await prisma.contactoEmergencia.count({ where: { usuarioId: si1.id } })).toBe(0);
      expect(await prisma.sesion.count({ where: { usuarioId: si1.id } })).toBe(0);
      expect(await prisma.tokenCuenta.count({ where: { usuarioId: si1.id } })).toBe(0);
      expect(await prisma.preferenciaNotificacion.count({ where: { usuarioId: si1.id } })).toBe(0);
      expect((await prisma.postulacion.findUniqueOrThrow({ where: { id: pSi1.id } })).datosEnviados).toEqual({ anonimizado: true });
      expect((await prisma.postulacion.findUniqueOrThrow({ where: { id: pSi1.id } })).estado).toBe('no_admitida');
      expect((await estadoArchivo(pSi1.archivoIds[0]!)).estado).toBe('eliminado');
      const [ev] = await eventosAuditoria('usuario.anonimizado', si1.id);
      expect(ev).toMatchObject({ actorId: null, recurso: 'usuario', valorNuevo: { origen: 'retencion', contactosEmergencia: 1, sesiones: 1, enlacesCuenta: 1, preferencias: 1 } });
      // La auditoría no guarda lo que se quitó.
      expect(JSON.stringify(ev)).not.toContain(si1.correo);
      expect(JSON.stringify(ev)).not.toContain(si1.numeroIdentificacion);
      expect(await prisma.usuario.findUniqueOrThrow({ where: { id: si2.id } })).toMatchObject({ nombres: 'Persona', estado: 'inactivo' });

      for (const u of [conMatricula, conTutor, protegida, conPendiente, reciente, sinPostulaciones]) {
        const fila = await prisma.usuario.findUniqueOrThrow({ where: { id: u.id } });
        expect(fila).toMatchObject({ nombres: 'Prueba', correo: u.correo, estado: 'activo', anonimizadoEn: null });
      }
      // Con matrícula, los documentos de admisión se conservan.
      expect((await estadoArchivo(pMat.archivoIds[0]!)).estado).toBe('activo');
    });
  });

  // ============================================================================================ sesiones, tokens y notificaciones

  describe('sesiones, tokens de cuenta y notificaciones (D-406…D-408)', () => {
    async function escenarioSesiones(u: { id: string }) {
      const sesion = (data: { creadaEn?: Date; ultimaActividadEn: Date; revocadaEn?: Date }) => prisma.sesion.create({ data: { usuarioId: u.id, tokenHash: randomBytes(16).toString('hex'), ...data }, select: { id: true } });
      const token = (data: { usadoEn?: Date; expiraEn: Date }) => prisma.tokenCuenta.create({ data: { usuarioId: u.id, tipo: 'verificacion_correo', tokenHash: randomBytes(16).toString('hex'), ...data }, select: { id: true } });
      return {
        sesionesBorrables: [await sesion({ ultimaActividadEn: haceDias(200), revocadaEn: haceDias(200) }), await sesion({ ultimaActividadEn: haceDias(200) }), await sesion({ ultimaActividadEn: haceDias(120) })],
        sesionesQueSeQuedan: [await sesion({ ultimaActividadEn: haceDias(1) }), await sesion({ ultimaActividadEn: haceDias(200), revocadaEn: haceDias(10) })],
        tokensBorrables: [await token({ usadoEn: haceDias(200), expiraEn: haceDias(199) }), await token({ expiraEn: haceDias(200) })],
        tokensQueSeQuedan: [await token({ expiraEn: haceDias(10) }), await token({ usadoEn: haceDias(5), expiraEn: haceDias(4) }), await token({ expiraEn: new Date(Date.now() + 3_600_000) })],
      };
    }
    const existen = (ids: { id: string }[], tabla: 'sesion' | 'tokenCuenta') =>
      (prisma[tabla] as unknown as { count: (a: unknown) => Promise<number> }).count({ where: { id: { in: ids.map((i) => i.id) } } });

    it('purga sesiones y tokens vencidos (vista previa = tarea) y deja los vigentes', async () => {
      const u = await usuario();
      const e = await escenarioSesiones(u);
      const alcance = alcanceDe(u.id);
      await configurar({ sesionesDias: 90, aplicar: true });
      const previa = await configuracion.previsualizar(AHORA, alcance);
      expect(previa).toMatchObject({ sesiones: 3, enlacesCuenta: 2, documentos: null, anonimizaciones: null, notificaciones: null });
      const r = await tarea.ejecutar(AHORA, { alcance });
      expect(r.conteos).toMatchObject({ sesiones: previa.sesiones, enlacesCuenta: previa.enlacesCuenta });
      expect(await existen(e.sesionesBorrables, 'sesion')).toBe(0);
      expect(await existen(e.sesionesQueSeQuedan, 'sesion')).toBe(2);
      expect(await existen(e.tokensBorrables, 'tokenCuenta')).toBe(0);
      expect(await existen(e.tokensQueSeQuedan, 'tokenCuenta')).toBe(3);
    });

    it('trabaja por lotes y se detiene en el tope por ejecución: lo que falta sigue en la siguiente', async () => {
      const u = await usuario();
      const e = await escenarioSesiones(u);
      const alcance = alcanceDe(u.id);
      await configurar({ sesionesDias: 90, aplicar: true });
      const r1 = await tarea.ejecutar(AHORA, { alcance, lote: 1, tope: 2 });
      expect(r1).toMatchObject({ resultado: 'parcial', conteos: { sesiones: 2, enlacesCuenta: 2 } });
      expect(await existen(e.sesionesBorrables, 'sesion')).toBe(1);
      const r2 = await tarea.ejecutar(AHORA, { alcance, lote: 2, tope: 100 });
      expect(r2).toMatchObject({ resultado: 'completa', conteos: { sesiones: 1, enlacesCuenta: 0 } });
      expect(await existen(e.sesionesBorrables, 'sesion')).toBe(0);
    });

    it('relee «aplicar» antes de cada lote: si se apaga a mitad de camino, se detiene', async () => {
      const u = await usuario();
      const e = await escenarioSesiones(u);
      const alcance = alcanceDe(u.id);
      await configurar({ sesionesDias: 90, aplicar: true });
      const original = configuracion.fila.bind(configuracion);
      // Cuando el primer lote ya borró algo, la configuración «se apaga».
      jest.spyOn(configuracion, 'fila').mockImplementation(async () => {
        const fila = await original();
        return (await existen(e.sesionesBorrables, 'sesion')) < 3 ? { ...fila, aplicar: false } : fila;
      });
      const r = await tarea.ejecutar(AHORA, { alcance, lote: 1 });
      expect(r.resultado).toBe('interrumpida');
      expect(r.conteos.sesiones).toBe(1);
      expect(await existen(e.sesionesBorrables, 'sesion')).toBe(2);
    });

    it('purga notificaciones en el orden envíos → notificaciones → eventos, respetando envíos pendientes y eventos sin procesar', async () => {
      const [u1, u2] = [await usuario(), await usuario()];
      const alcance = alcanceDe(u1.id, u2.id);
      const vieja = hace(2);
      const evento = (n: string, data: { creadoEn: Date; procesadoEn: Date | null }) =>
        prisma.eventoNotificacion.create({ data: { tipo: 'postulacion_recibida', claveEvento: `ret-${sufijo}-${n}`, recurso: 'postulacion', recursoId: `ret-${sufijo}-${n}`, datos: {}, ...data } });
      const notificacion = (eventoId: string, usuarioId: string, creadaEn: Date) => prisma.notificacion.create({ data: { eventoId, usuarioId, tipo: 'postulacion_recibida', titulo: 'Prueba', cuerpo: 'Prueba', creadaEn } });
      const envio = (notificacionId: string, estado: 'fallido' | 'pendiente') => prisma.envioNotificacion.create({ data: { notificacionId, canal: 'correo', estado } });

      const e1 = await evento('1', { creadoEn: vieja, procesadoEn: vieja });
      const n1 = await notificacion(e1.id, u1.id, vieja);
      const v1 = await envio(n1.id, 'fallido');
      const e2 = await evento('2', { creadoEn: vieja, procesadoEn: vieja });
      const n2 = await notificacion(e2.id, u1.id, vieja);
      const v2 = await envio(n2.id, 'pendiente');
      const e3 = await evento('3', { creadoEn: haceDias(5), procesadoEn: haceDias(5) });
      const n3 = await notificacion(e3.id, u2.id, haceDias(5));
      const e4 = await evento('4', { creadoEn: vieja, procesadoEn: vieja });
      const e5 = await evento('5', { creadoEn: vieja, procesadoEn: null });
      // Un evento de alguien fuera del alcance de la prueba no se toca aunque sea viejo.
      const e6 = await prisma.eventoNotificacion.create({ data: { tipo: 'postulacion_recibida', claveEvento: `ajeno-${sufijo}-6`, recurso: 'postulacion', recursoId: `ajeno-${sufijo}-6`, datos: {}, creadoEn: vieja, procesadoEn: vieja } });
      const ajeno = await usuario();
      const n6 = await notificacion(e6.id, ajeno.id, vieja);

      await configurar({ notificacionesMeses: 12, aplicar: true });
      const previa = await configuracion.previsualizar(AHORA, alcance);
      expect(previa.notificaciones).toEqual({ envios: 1, notificaciones: 1, eventos: 2 });
      const r = await tarea.ejecutar(AHORA, { alcance });
      expect(r.conteos).toMatchObject({ envios: 1, notificaciones: 1, eventos: 2 });

      expect(await prisma.envioNotificacion.findUnique({ where: { id: v1.id } })).toBeNull();
      expect(await prisma.notificacion.findUnique({ where: { id: n1.id } })).toBeNull();
      expect(await prisma.eventoNotificacion.findUnique({ where: { id: e1.id } })).toBeNull();
      expect(await prisma.eventoNotificacion.findUnique({ where: { id: e4.id } })).toBeNull();
      // Con un envío pendiente se conservan el envío, la notificación y su evento.
      expect(await prisma.envioNotificacion.findUnique({ where: { id: v2.id } })).not.toBeNull();
      expect(await prisma.notificacion.findUnique({ where: { id: n2.id } })).not.toBeNull();
      expect(await prisma.eventoNotificacion.findUnique({ where: { id: e2.id } })).not.toBeNull();
      expect(await prisma.notificacion.findUnique({ where: { id: n3.id } })).not.toBeNull();
      expect(await prisma.eventoNotificacion.findUnique({ where: { id: e5.id } })).not.toBeNull();
      expect(await prisma.notificacion.findUnique({ where: { id: n6.id } })).not.toBeNull();
      expect(await prisma.eventoNotificacion.findUnique({ where: { id: e6.id } })).not.toBeNull();
    });
  });

  // ============================================================================================ reclamo del día

  describe('reclamo del día (D-406)', () => {
    it('solo una instancia reclama cada día y solo con la retención activada', async () => {
      await configurar({ aplicar: false });
      expect(await tarea.reclamarDia('2099-01-01')).toBe(false);
      await configurar({ aplicar: true });
      const resultados = await Promise.all(Array.from({ length: 6 }, () => tarea.reclamarDia('2099-01-01')));
      expect(resultados.filter(Boolean)).toHaveLength(1);
      expect(await tarea.reclamarDia('2099-01-01')).toBe(false);
      expect(await tarea.reclamarDia('2098-12-31')).toBe(false); // un día anterior no se reclama
      expect(await tarea.reclamarDia('2099-01-02')).toBe(true);
    });

    it('no corre antes de las 03:00 locales ni dos veces el mismo día; al día siguiente vuelve a correr', async () => {
      const u = await usuario();
      const alcance = alcanceDe(u.id);
      await configurar({ sesionesDias: 90, aplicar: true });
      // 07:59 UTC = 02:59 en Guayaquil.
      expect(await tarea.ejecutarSiCorresponde(new Date('2026-12-07T07:59:00Z'), { alcance })).toBeNull();
      const primera = await tarea.ejecutarSiCorresponde(new Date('2026-12-07T08:00:00Z'), { alcance });
      expect(primera?.resultado).toBe('completa');
      expect((await configuracion.ver()).ultimoDiaEjecutado).toBe('07/12/2026');
      expect(await tarea.ejecutarSiCorresponde(new Date('2026-12-07T20:00:00Z'), { alcance })).toBeNull();
      expect(await tarea.ejecutarSiCorresponde(new Date('2026-12-08T08:30:00Z'), { alcance })).not.toBeNull();
    });

    it('dos ejecuciones simultáneas del mismo día: una sola trabaja', async () => {
      await configurar({ sesionesDias: 90, aplicar: true });
      const alcance = alcanceDe();
      const ahora = new Date('2026-12-09T09:00:00Z');
      const resultados = await Promise.all([tarea.ejecutarSiCorresponde(ahora, { alcance }), tarea.ejecutarSiCorresponde(ahora, { alcance }), tarea.ejecutarSiCorresponde(ahora, { alcance })]);
      expect(resultados.filter((r) => r !== null)).toHaveLength(1);
    });
  });

  // ============================================================================================ pedido de eliminación (E)

  describe('anonimización por pedido (D-411)', () => {
    const dto = (u: { numeroIdentificacion: string }, motivo = 'Pedido de eliminación recibido por correo') => ({ motivo, confirmacion: u.numeroIdentificacion });

    it('niega con cuenta protegida, roles institucionales, matrícula vigente, postulación en curso, confirmación incorrecta, ya anonimizada y cuenta inexistente', async () => {
      const cerrada = await convocatoria('cerrada', hace(3));
      const abierta = await convocatoria('abierta', haceDias(10));
      const protegida = await usuario({ protegida: true });
      const tutor = await usuario({ roles: ['postulante', 'tutor'] });
      const conMatricula = await usuario();
      await matricular(await postulacion(conMatricula.id, cerrada, 'admitida', haceDias(30)), 'vigente');
      const enCurso = await usuario();
      await postulacion(enCurso.id, abierta, 'en_revision', haceDias(5));
      const normal = await usuario();

      expect(await error(anonimizacion.anonimizarPorPedido(admin, protegida.id, dto(protegida)))).toMatchObject({ estado: 409, cuerpo: { error: 'cuenta-protegida' } });
      expect(await error(anonimizacion.anonimizarPorPedido(admin, tutor.id, dto(tutor)))).toMatchObject({ estado: 409, cuerpo: { error: 'rol-institucional' } });
      expect(await error(anonimizacion.anonimizarPorPedido(admin, admin.id, dto({ numeroIdentificacion: '9900000001' })))).toMatchObject({ estado: 409 });
      expect(await error(anonimizacion.anonimizarPorPedido(admin, conMatricula.id, dto(conMatricula)))).toMatchObject({ estado: 409, cuerpo: { error: 'matricula-vigente' } });
      expect(await error(anonimizacion.anonimizarPorPedido(admin, enCurso.id, dto(enCurso)))).toMatchObject({ estado: 409, cuerpo: { error: 'postulacion-en-curso' } });
      expect(await error(anonimizacion.anonimizarPorPedido(admin, normal.id, { motivo: 'Pedido', confirmacion: '0000000000' }))).toMatchObject({ estado: 400, cuerpo: { error: 'confirmacion-incorrecta' } });
      expect(await error(anonimizacion.anonimizarPorPedido(admin, 'no-existe', dto(normal)))).toMatchObject({ estado: 404 });
      for (const u of [protegida, tutor, conMatricula, enCurso, normal]) expect((await prisma.usuario.findUniqueOrThrow({ where: { id: u.id } })).anonimizadoEn).toBeNull();

      await anonimizacion.anonimizarPorPedido(admin, normal.id, { motivo: 'Pedido', confirmacion: ` ${normal.numeroIdentificacion} ` });
      expect(await error(anonimizacion.anonimizarPorPedido(admin, normal.id, dto(normal)))).toMatchObject({ estado: 409, cuerpo: { error: 'ya-anonimizada' } });
    });

    it('describe antes lo que se haría y lo que se conserva; anonimiza y conserva matrícula, comprobante y documentos de admisión', async () => {
      const cerrada = await convocatoria('cerrada', haceDias(60));
      const cancelada = await convocatoria('cancelada', haceDias(10));
      const u = await usuario();
      const pNoAdmitida = await postulacion(u.id, cerrada, 'no_admitida', haceDias(60), 2);
      const pMatriculada = await postulacion(u.id, cancelada, 'admitida', haceDias(60), 1);
      const matricula = await matricular(pMatriculada, 'finalizada');
      await prisma.contactoEmergencia.create({ data: { usuarioId: u.id, nombre: 'Contacto', telefono: '+593990000077' } });
      await prisma.sesion.createMany({ data: [{ usuarioId: u.id, tokenHash: randomBytes(16).toString('hex') }, { usuarioId: u.id, tokenHash: randomBytes(16).toString('hex') }] });
      await prisma.tokenCuenta.create({ data: { usuarioId: u.id, tipo: 'recuperacion_contrasena', tokenHash: randomBytes(16).toString('hex'), expiraEn: new Date(Date.now() + 3_600_000) } });
      const ev = await prisma.eventoNotificacion.create({ data: { tipo: 'postulacion_recibida', claveEvento: `ret-${sufijo}-pedido`, recurso: 'postulacion', recursoId: pNoAdmitida.id, datos: {} } });
      const notificacion = await prisma.notificacion.create({ data: { eventoId: ev.id, usuarioId: u.id, tipo: 'postulacion_recibida', titulo: 'Prueba', cuerpo: 'Prueba' } });
      await prisma.envioNotificacion.create({ data: { notificacionId: notificacion.id, canal: 'correo', estado: 'enviado' } });
      const suelto = await archivo(u.id, undefined, 'archivado');
      await prisma.auditoria.create({ data: { actorId: admin.id, accion: 'postulacion.borrador_descartado', recurso: 'postulacion', recursoId: `borrador-${suelto.id}`, valorAnterior: { archivos: [suelto.id] } } });
      const comprobante = await estadoArchivo(matricula.comprobanteId);

      const d = await anonimizacion.diagnosticar(u.id);
      expect(d).toMatchObject({
        permitido: true,
        impedimentos: [],
        usuario: { id: u.id, anonimizadoEn: null },
        seBorrara: { contactosEmergencia: 1, sesiones: 2, enlacesCuenta: 1, notificaciones: 1, archivosEliminados: 3, postulacionesAnonimizadas: 2 },
        seConserva: { matriculas: 1, comprobantes: 1, documentosDeAdmision: 1 },
      });
      expect(d.limites.length).toBeGreaterThan(0);

      const r = await anonimizacion.anonimizarPorPedido(admin, u.id, dto(u, '  Solicitud de la persona  '));
      expect(r.usuario.id).toBe(u.id);
      expect(r.borrado).toMatchObject({ contactosEmergencia: 1, sesiones: 2, enlacesCuenta: 1, notificaciones: 1, archivosEliminados: 3, postulacionesAnonimizadas: 2 });

      expect(await prisma.usuario.findUniqueOrThrow({ where: { id: u.id } })).toMatchObject({ nombres: 'Persona', apellidos: 'anonimizada', correo: `anonimizado-${u.id}@anonimizado.invalid`, numeroIdentificacion: `ANON-${u.id}`, estado: 'inactivo', contrasenaHash: null });
      expect(await prisma.contactoEmergencia.count({ where: { usuarioId: u.id } })).toBe(0);
      expect(await prisma.sesion.count({ where: { usuarioId: u.id } })).toBe(0);
      expect(await prisma.tokenCuenta.count({ where: { usuarioId: u.id } })).toBe(0);
      expect(await prisma.notificacion.count({ where: { usuarioId: u.id } })).toBe(0);
      for (const id of [...pNoAdmitida.archivoIds, suelto.id]) {
        expect((await estadoArchivo(id)).estado).toBe('eliminado');
      }
      // Lo que se conserva: la matrícula, su comprobante y los documentos de la postulación matriculada.
      expect(await prisma.matricula.findUniqueOrThrow({ where: { id: matricula.id } })).toMatchObject({ estado: 'finalizada', estudianteId: u.id });
      expect(await estadoArchivo(comprobante.id)).toMatchObject({ estado: 'activo', nombreOriginal: comprobante.nombreOriginal });
      expect(await almacenamiento.existe(comprobante.claveAlmacenamiento)).toBe(true);
      expect((await estadoArchivo(pMatriculada.archivoIds[0]!)).estado).toBe('activo');
      expect((await prisma.postulacion.findUniqueOrThrow({ where: { id: pMatriculada.id } })).datosEnviados).toEqual({ anonimizado: true });
      // Los eventos de notificación (solo identificadores) siguen; lo borrado son las notificaciones de la persona.
      expect(await prisma.eventoNotificacion.findUnique({ where: { id: ev.id } })).not.toBeNull();

      const [evento] = await eventosAuditoria('usuario.anonimizado', u.id);
      expect(evento).toMatchObject({ actorId: admin.id, recurso: 'usuario', motivo: 'Solicitud de la persona', valorNuevo: { origen: 'pedido', contactosEmergencia: 1 } });
      expect(JSON.stringify(evento)).not.toContain(u.correo);
      expect(JSON.stringify(evento)).not.toContain(u.numeroIdentificacion);
      expect(await eventosAuditoria('postulacion.documentos_eliminados_retencion', pNoAdmitida.id)).toHaveLength(1);
      expect(await eventosAuditoria('postulacion.documentos_eliminados_retencion', pMatriculada.id)).toHaveLength(0);

      // Una cuenta anonimizada ya no cumple ninguna regla automática ni se puede anonimizar otra vez.
      expect((await anonimizacion.diagnosticar(u.id)).permitido).toBe(false);
    });
  });

  // ============================================================================================ crear postulación

  describe('crear una postulación con una cuenta inactiva o anonimizada (D-405, D-411)', () => {
    it('falla con 409 «cuenta-no-disponible» y no deja ninguna postulación', async () => {
      const abierta = await convocatoria('abierta', haceDias(1));
      const inactiva = await usuario({ estado: 'inactivo' });
      const anonimizada = await usuario();
      await anonimizacion.anonimizarPorPedido(admin, anonimizada.id, { motivo: 'Pedido', confirmacion: anonimizada.numeroIdentificacion });
      for (const u of [inactiva, anonimizada]) {
        const e = await error(postulaciones.crear({ id: u.id, direccionIp: '::1' }, abierta.id));
        expect(e).toMatchObject({ estado: 409, cuerpo: { error: 'cuenta-no-disponible' } });
        expect(await prisma.postulacion.count({ where: { postulanteId: u.id } })).toBe(0);
      }
    });
  });
});

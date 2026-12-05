import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BadRequestException, ConflictException, ExecutionContext, ForbiddenException, NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import dotenv from 'dotenv';
import { ArchivosService } from '../archivos/archivos.service.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { localEnZona } from '../comun/zona-horaria.js';
import { ConvocatoriasService } from '../convocatorias/convocatorias.service.js';
import { TutoresService } from '../cursos/tutores.service.js';
import { MatriculasService } from '../matriculas/matriculas.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { GestionSeguimientoController, MiSeguimientoController, TutorSeguimientoController } from './seguimiento.controller.js';
import { SeguimientoService } from './seguimiento.service.js';

/**
 * Seguimiento académico (§13.1; D-278…D-288) contra la base local. Solo con PRUEBAS_BD=true:
 *   PRUEBAS_BD=true pnpm test -- seguimiento.integracion
 * Crea sus datos ficticios y los borra al terminar (la limpieza fija `app.limpieza_pruebas`); la auditoría es inalterable y se conserva.
 */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

describeBd('Seguimiento académico (base local)', () => {
  let prisma: PrismaService;
  let convocatorias: ConvocatoriasService;
  let tutoresSrv: TutoresService;
  let servicio: SeguimientoService;
  let carpeta: string;
  let admin: { id: string; direccionIp: string };
  const base: { facultadId?: string; programaId?: string; otroProgramaId?: string; periodoId?: string } = {};
  const sufijo = randomBytes(4).toString('hex');
  const fijos: string[] = [];
  const postulacionesCreadas: string[] = [];
  let contador = 0;
  const DIA = 24 * 3_600_000;

  const FECHAS = {
    aperturaPostulaciones: new Date('2026-09-14T00:00:00Z'),
    cierrePostulaciones: new Date('2026-10-16T00:00:00Z'),
    fechaInicio: new Date('2026-11-02T00:00:00Z'),
    fechaFin: new Date('2027-01-29T00:00:00Z'),
  };

  async function paso(accion: () => Promise<unknown>): Promise<void> {
    try {
      await accion();
    } catch (error) {
      console.warn('Limpieza de seguimiento.integracion:', error instanceof Error ? error.message : error);
    }
  }

  const usuarioFijo = async (rol: 'tutor' | 'postulante', correo: string, nombres: string, numero: number) => {
    const u = await prisma.usuario.upsert({
      where: { correo },
      create: {
        tipoIdentificacion: 'cedula',
        numeroIdentificacion: `99000093${String(numero).padStart(2, '0')}`,
        nombres,
        apellidos: 'Pruebas de seguimiento',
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
    const estudianteId = await usuarioFijo('postulante', `estudiante.pruebas-seguimiento.${indice + 1}@correo.example`, `Estudiante${indice + 1}`, indice + 1);
    const p = await prisma.postulacion.create({ data: { convocatoriaId, postulanteId: estudianteId, estado: 'admitida', datosEnviados: {}, enviadaEn: new Date(), validadaEn: new Date() }, select: { id: true } });
    postulacionesCreadas.push(p.id);
    const cupo = await prisma.asignacionCupo.create({ data: { convocatoriaId, postulacionId: p.id, asignadoPorId: admin.id }, select: { id: true } });
    const archivo = await prisma.archivo.create({
      data: { claveAlmacenamiento: `seguimiento-${sufijo}-${randomBytes(6).toString('hex')}`, nombreOriginal: 'c.pdf', tamano: 1, formato: 'pdf', tipoMime: 'application/pdf', checksum: 'a'.repeat(64), subidoPorId: admin.id },
      select: { id: true },
    });
    const m = await prisma.matricula.create({
      data: { codigo: randomBytes(8).toString('hex').toUpperCase(), postulacionId: p.id, convocatoriaId, estudianteId, asignacionCupoId: cupo.id, responsableId: admin.id, comprobanteId: archivo.id },
      select: { id: true },
    });
    await prisma.historialMatricula.create({ data: { matriculaId: m.id, estadoAnterior: null, estadoNuevo: 'vigente', actorId: admin.id } });
    return { estudianteId, matriculaId: m.id };
  };

  /** Curso En curso con dos asignaturas: el tutor 1 solo alcanza A (si `conTutor`); el tutor 2 tiene el curso completo. */
  const escenario = async (opciones: { n?: number; conTutor?: boolean; programaId?: string } = {}) => {
    contador += 1;
    const vista = await convocatorias.crear(admin, {
      nombre: `Seguimiento ${sufijo} ${contador}`,
      descripcion: 'Descripción de integración',
      programaId: opciones.programaId ?? base.programaId!,
      periodoId: base.periodoId!,
      cupos: 50,
    });
    await prisma.convocatoria.update({ where: { id: vista.id }, data: { estado: 'en_curso', ...FECHAS } });
    const curso = await prisma.curso.findUniqueOrThrow({ where: { convocatoriaId: vista.id } });
    const a = await prisma.asignatura.create({ data: { cursoId: curso.id, nombre: 'Redacción' }, select: { id: true } });
    const b = await prisma.asignatura.create({ data: { cursoId: curso.id, nombre: 'Metodología' }, select: { id: true } });
    const tutorId = await usuarioFijo('tutor', 'tutor.pruebas-seguimiento@posgrado.example', 'Tutor', 50);
    const tutor2Id = await usuarioFijo('tutor', 'tutor2.pruebas-seguimiento@posgrado.example', 'TutorDos', 51);
    if (opciones.conTutor !== false) {
      await tutoresSrv.asignar(admin, curso.id, { tutorId, asignaturaId: a.id });
      await tutoresSrv.asignar(admin, curso.id, { tutorId: tutor2Id });
    }
    const estudiantes: Awaited<ReturnType<typeof nuevoEstudiante>>[] = [];
    for (let i = 0; i < (opciones.n ?? 1); i += 1) estudiantes.push(await nuevoEstudiante(vista.id, i));
    return {
      convocatoriaId: vista.id,
      cursoId: curso.id,
      asignaturaA: a.id,
      asignaturaB: b.id,
      tutor: { id: tutorId, direccionIp: '::1' },
      tutor2: { id: tutor2Id, direccionIp: '::2' },
      estudiantes,
    };
  };
  type Escenario = Awaited<ReturnType<typeof escenario>>;

  const hace = (ms: number) => localEnZona(new Date(Date.now() - ms));
  const enDias = (n: number) => new Date(Date.now() + n * DIA).toISOString().slice(0, 10);
  const contacto = (extra: Record<string, unknown> = {}) => ({ tipo: 'contacto_tutoria' as const, medio: 'llamada' as const, resultado: 'contactado' as const, fechaContacto: hace(3_600_000), descripcion: 'Se conversó sobre el avance.', ...extra });
  const registrar = (e: Escenario, extra: Record<string, unknown> = {}, tutor = e.tutor) => servicio.crearRegistro(tutor, e.estudiantes[0]!.matriculaId, contacto(extra) as never);
  /** Ejecuta SQL de prueba y devuelve el mensaje del error (o null si no falló). */
  const sqlFalla = async (sql: string, ...params: unknown[]): Promise<string | null> => {
    try {
      await prisma.$executeRawUnsafe(sql, ...params);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  };

  beforeAll(async () => {
    dotenv.config({ path: '../../.env' });
    dotenv.config({ path: '.env', override: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    carpeta = await mkdtemp(join(tmpdir(), 'seguimiento-'));
    const config = { get: (k: string) => (k === 'TIME_ZONE' ? 'America/Guayaquil' : k === 'ALMACENAMIENTO_DIR' ? carpeta : undefined) } as unknown as ConfigService;
    const raiz = await prisma.usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } });
    admin = { id: raiz.id, direccionIp: '::1' };
    const auditoria = new AuditoriaService(prisma);
    tutoresSrv = new TutoresService(prisma, auditoria);
    const archivos = new ArchivosService(config, auditoria);
    convocatorias = new ConvocatoriasService(prisma, auditoria, config, new MatriculasService(prisma, auditoria, archivos, config));
    servicio = new SeguimientoService(prisma, auditoria);

    const facultad = await prisma.facultad.create({ data: { codigo: `ZS${sufijo}`, nombre: 'Facultad de integración (seguimiento)' }, select: { id: true } });
    base.facultadId = facultad.id;
    const programa = await prisma.programa.create({ data: { codigo: `ZS${sufijo}`, nombre: 'Programa de integración (seguimiento)', facultadId: facultad.id, modalidad: 'virtual' }, select: { id: true } });
    base.programaId = programa.id;
    const otro = await prisma.programa.create({ data: { codigo: `ZT${sufijo}`, nombre: 'Otro programa de integración (seguimiento)', facultadId: facultad.id, modalidad: 'virtual' }, select: { id: true } });
    base.otroProgramaId = otro.id;
    const periodo = await prisma.periodoAcademico.create({
      data: { codigo: `ZS${sufijo}`, nombre: 'Período de integración (seguimiento)', fechaInicio: new Date('2026-09-01T00:00:00Z'), fechaFin: new Date('2027-08-01T00:00:00Z') },
      select: { id: true },
    });
    base.periodoId = periodo.id;
    await prisma.programaPeriodo.create({ data: { programaId: programa.id, periodoId: periodo.id } });
    await prisma.programaPeriodo.create({ data: { programaId: otro.id, periodoId: periodo.id } });
  });

  afterAll(async () => {
    if (!prisma) return;
    try {
      const programas = [base.programaId, base.otroProgramaId].filter((x): x is string => !!x);
      const convocatoriasIds = (await prisma.convocatoria.findMany({ where: { programaId: { in: programas } }, select: { id: true } })).map((c) => c.id);
      const cursosIds = (await prisma.curso.findMany({ where: { convocatoriaId: { in: convocatoriasIds } }, select: { id: true } })).map((c) => c.id);
      const asignaturasIds = (await prisma.asignatura.findMany({ where: { cursoId: { in: cursosIds } }, select: { id: true } })).map((a) => a.id);
      const mats = await prisma.matricula.findMany({ where: { convocatoriaId: { in: convocatoriasIds } }, select: { id: true, comprobanteId: true } });
      const matIds = mats.map((m) => m.id);
      await paso(() =>
        prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT set_config('app.limpieza_pruebas', 'si', true)`;
          await tx.historialCompromiso.deleteMany({ where: { compromiso: { matriculaId: { in: matIds } } } });
          await tx.compromiso.deleteMany({ where: { matriculaId: { in: matIds } } });
          await tx.registroSeguimiento.deleteMany({ where: { matriculaId: { in: matIds }, reemplazaAId: { not: null } } });
          await tx.registroSeguimiento.deleteMany({ where: { matriculaId: { in: matIds } } });
        }),
      );
      await paso(() => prisma.asignacionTutor.deleteMany({ where: { cursoId: { in: cursosIds } } }));
      await paso(() => prisma.historialMatricula.deleteMany({ where: { matriculaId: { in: matIds } } }));
      await paso(() => prisma.matricula.deleteMany({ where: { id: { in: matIds } } }));
      await paso(() => prisma.archivo.deleteMany({ where: { id: { in: mats.map((m) => m.comprobanteId) } } }));
      await paso(() => prisma.asignacionCupo.deleteMany({ where: { convocatoriaId: { in: convocatoriasIds } } }));
      await paso(() => prisma.decisionAdmision.deleteMany({ where: { postulacionId: { in: postulacionesCreadas } } }));
      await paso(() => prisma.postulacion.updateMany({ where: { id: { in: postulacionesCreadas } }, data: { estado: 'borrador' } }));
      await paso(() => prisma.postulacion.deleteMany({ where: { id: { in: postulacionesCreadas } } }));
      await paso(() => prisma.asignatura.deleteMany({ where: { id: { in: asignaturasIds } } }));
      await paso(() => prisma.curso.deleteMany({ where: { id: { in: cursosIds } } }));
      await paso(() => prisma.convocatoria.deleteMany({ where: { id: { in: convocatoriasIds } } }));
      await paso(() => prisma.usuario.updateMany({ where: { id: { in: fijos } }, data: { estado: 'inactivo' } }));
      await paso(() => prisma.programaPeriodo.deleteMany({ where: { programaId: { in: programas } } }));
      if (base.periodoId) await paso(() => prisma.periodoAcademico.deleteMany({ where: { id: base.periodoId } }));
      await paso(() => prisma.programa.deleteMany({ where: { id: { in: programas } } }));
      if (base.facultadId) await paso(() => prisma.facultad.deleteMany({ where: { id: base.facultadId } }));
    } finally {
      if (carpeta) await rm(carpeta, { recursive: true, force: true });
      await prisma.$disconnect();
    }
  });

  // ------------------------------------------------------------------ alcance del tutor

  it('el tutor lista y abre solo matrículas de su alcance; otro curso es 404', async () => {
    const e = await escenario({ n: 2 });
    const ajeno = await escenario({ conTutor: false });
    const lista = await servicio.listarTutor(e.tutor.id, {});
    const ids = lista.estudiantes.map((x) => x.matriculaId);
    expect(ids).toEqual(expect.arrayContaining(e.estudiantes.map((x) => x.matriculaId)));
    expect(ids).not.toContain(ajeno.estudiantes[0]!.matriculaId);
    await expect(servicio.detalleTutor(e.tutor.id, ajeno.estudiantes[0]!.matriculaId)).rejects.toBeInstanceOf(NotFoundException);
    await expect(servicio.listarTutor(e.tutor.id, { cursoId: ajeno.cursoId })).rejects.toBeInstanceOf(NotFoundException);
    await expect(servicio.crearRegistro(e.tutor, ajeno.estudiantes[0]!.matriculaId, contacto() as never)).rejects.toBeInstanceOf(NotFoundException);
    await expect(servicio.crearCompromiso(e.tutor, ajeno.estudiantes[0]!.matriculaId, { descripcion: 'x', fechaLimite: enDias(3) })).rejects.toBeInstanceOf(NotFoundException);
    const ficha = lista.estudiantes.find((x) => x.matriculaId === e.estudiantes[0]!.matriculaId)!;
    expect(ficha.conteos).toEqual({ registros: 0, compromisosPendientes: 0, compromisosVencidos: 0 });
  });

  it('el filtro de asignatura exige que el tutor la alcance y registrar con una que no alcanza es 404', async () => {
    const e = await escenario();
    await expect(servicio.listarTutor(e.tutor.id, { asignaturaId: e.asignaturaB })).rejects.toBeInstanceOf(NotFoundException);
    await expect(servicio.listarTutor(e.tutor.id, { asignaturaId: e.asignaturaA })).resolves.toBeDefined();
    await expect(registrar(e, { asignaturaId: e.asignaturaB })).rejects.toBeInstanceOf(NotFoundException);
    // El tutor del curso completo sí alcanza B.
    await expect(registrar(e, { asignaturaId: e.asignaturaB }, e.tutor2)).resolves.toBeDefined();
    const { registro } = await registrar(e, { asignaturaId: e.asignaturaA });
    expect(registro.asignatura).toEqual({ id: e.asignaturaA, nombre: 'Redacción' });
    const lista = await servicio.listarTutor(e.tutor.id, { asignaturaId: e.asignaturaA });
    expect(lista.estudiantes[0]!.conteos.registros).toBe(1); // solo el de la asignatura A
  });

  // ------------------------------------------------------------------ registros

  it('valida el contacto de tutoría, el tipo y la fecha', async () => {
    const e = await escenario();
    await expect(registrar(e, { medio: undefined })).rejects.toBeInstanceOf(BadRequestException);
    await expect(registrar(e, { tipo: 'observacion' })).rejects.toBeInstanceOf(BadRequestException); // observación con medio
    await expect(registrar(e, { fechaContacto: localEnZona(new Date(Date.now() + 2 * DIA)) })).rejects.toMatchObject({ response: { error: 'fecha-futura' } });
    await expect(registrar(e, { descripcion: '   ' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(registrar(e, { descripcion: 'x'.repeat(2001) })).rejects.toBeInstanceOf(BadRequestException);
    const { registro } = await registrar(e, { tipo: 'seguimiento', medio: undefined, resultado: undefined });
    expect(registro).toMatchObject({ tipo: 'seguimiento', medio: null, resultado: null, anulacion: null, autor: { id: e.tutor.id } });
  });

  it('anular: solo el autor, con motivo, una vez, con corrección enlazada y auditoría (D-280, D-282, D-287)', async () => {
    const e = await escenario();
    const { registro } = await registrar(e);
    await expect(servicio.anularRegistro(e.tutor2, registro.id, { motivo: 'Error de captura' })).rejects.toMatchObject({ response: { error: 'solo-el-autor' } });
    await expect(servicio.anularRegistro(e.tutor, registro.id, { motivo: '  ' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(servicio.anularRegistro(e.tutor, registro.id, { motivo: 'ab' })).rejects.toBeInstanceOf(BadRequestException);
    const r = await servicio.anularRegistro(e.tutor, registro.id, { motivo: 'Error de captura', reemplazo: contacto({ descripcion: 'Descripción corregida.' }) as never });
    expect(r.registro.anulacion).toMatchObject({ motivo: 'Error de captura', anuladoPor: { id: e.tutor.id } });
    expect(r.registro.reemplazadoPorId).toBe(r.reemplazo!.id);
    expect(r.reemplazo!.reemplazaAId).toBe(registro.id);
    await expect(servicio.anularRegistro(e.tutor, registro.id, { motivo: 'Otra vez' })).rejects.toMatchObject({ response: { error: 'ya-anulado' } });
    const auditoria = await prisma.auditoria.findMany({ where: { accion: 'seguimiento.registro_anulado', recursoId: registro.id } });
    expect(auditoria).toHaveLength(1);
    expect(auditoria[0]).toMatchObject({ actorId: e.tutor.id, motivo: 'Error de captura' });
    const detalle = await servicio.detalleTutor(e.tutor2.id, e.estudiantes[0]!.matriculaId);
    expect(detalle.registros).toHaveLength(2); // el anulado se conserva con su anulación
    const lista = await servicio.listarTutor(e.tutor.id, {});
    expect(lista.estudiantes.find((x) => x.matriculaId === e.estudiantes[0]!.matriculaId)!.conteos.registros).toBe(1); // los anulados no cuentan
  });

  it('anular sin corrección tampoco reemplaza nada', async () => {
    const e = await escenario();
    const { registro } = await registrar(e);
    const r = await servicio.anularRegistro(e.tutor, registro.id, { motivo: 'Registro duplicado' });
    expect(r.reemplazo).toBeNull();
    expect(r.registro.reemplazadoPorId).toBeNull();
  });

  // ------------------------------------------------------------------ compromisos

  it('compromisos: transiciones desde pendiente, motivo obligatorio, historial y auditoría (D-281, D-287)', async () => {
    const e = await escenario();
    const m = e.estudiantes[0]!.matriculaId;
    await expect(servicio.crearCompromiso(e.tutor, m, { descripcion: 'Entregar el borrador', fechaLimite: enDias(-1) })).rejects.toMatchObject({ response: { error: 'fecha-pasada' } });
    await expect(servicio.crearCompromiso(e.tutor, m, { descripcion: 'Entregar el borrador', fechaLimite: '2026-02-31' })).rejects.toBeInstanceOf(BadRequestException);
    const { registro } = await registrar(e);
    const { compromiso } = await servicio.crearCompromiso(e.tutor, m, { descripcion: 'Entregar el borrador', fechaLimite: enDias(5), registroId: registro.id });
    expect(compromiso).toMatchObject({ estado: 'pendiente', vencido: false, registroId: registro.id });
    expect(compromiso.fechaLimite.texto).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
    expect(compromiso.historial).toHaveLength(1);

    await expect(servicio.cambiarEstadoCompromiso(e.tutor, compromiso.id, { estado: 'no_cumplido' })).rejects.toMatchObject({ response: { error: 'motivo-obligatorio' } });
    await expect(servicio.cambiarEstadoCompromiso(e.tutor, compromiso.id, { estado: 'cancelado', motivo: ' ' })).rejects.toMatchObject({ response: { error: 'motivo-obligatorio' } });
    const r = await servicio.cambiarEstadoCompromiso(e.tutor2, compromiso.id, { estado: 'no_cumplido', motivo: 'No entregó' });
    expect(r.compromiso.estado).toBe('no_cumplido');
    expect(r.compromiso.historial.map((h) => [h.estadoAnterior, h.estadoNuevo, h.motivo])).toEqual([
      [null, 'pendiente', null],
      ['pendiente', 'no_cumplido', 'No entregó'],
    ]);
    await expect(servicio.cambiarEstadoCompromiso(e.tutor, compromiso.id, { estado: 'cumplido' })).rejects.toMatchObject({ response: { error: 'transicion-invalida' } });
    const auditoria = await prisma.auditoria.findMany({ where: { accion: 'seguimiento.compromiso_estado', recursoId: compromiso.id } });
    expect(auditoria).toHaveLength(1);
    expect(auditoria[0]).toMatchObject({ actorId: e.tutor2.id, motivo: 'No entregó', valorAnterior: { estado: 'pendiente' } });

    // Un compromiso no se enlaza a un registro anulado ni a uno de otra matrícula.
    const anulado = await servicio.anularRegistro(e.tutor, registro.id, { motivo: 'Error de captura' });
    await expect(servicio.crearCompromiso(e.tutor, m, { descripcion: 'Otro', fechaLimite: enDias(5), registroId: anulado.registro.id })).rejects.toBeInstanceOf(ConflictException);
    await expect(servicio.crearCompromiso(e.tutor, m, { descripcion: 'Otro', fechaLimite: enDias(5), registroId: 'no-existe' })).rejects.toBeInstanceOf(NotFoundException);
  });

  it('un compromiso pendiente cuya fecha límite pasó figura como vencido en la lista y el detalle', async () => {
    const e = await escenario();
    const m = e.estudiantes[0]!.matriculaId;
    await prisma.compromiso.create({ data: { matriculaId: m, autorId: e.tutor.id, descripcion: 'Vencido ayer', fechaLimite: new Date(`${enDias(-2)}T00:00:00Z`) } });
    await prisma.compromiso.create({ data: { matriculaId: m, autorId: e.tutor.id, descripcion: 'Vence mañana', fechaLimite: new Date(`${enDias(2)}T00:00:00Z`) } });
    const lista = await servicio.listarTutor(e.tutor.id, {});
    expect(lista.estudiantes.find((x) => x.matriculaId === m)!.conteos).toMatchObject({ compromisosPendientes: 2, compromisosVencidos: 1 });
    const detalle = await servicio.detalleTutor(e.tutor.id, m);
    expect(detalle.compromisos.map((c) => [c.descripcion, c.vencido])).toEqual([['Vencido ayer', true], ['Vence mañana', false]]);
  });

  // ------------------------------------------------------------------ estados (D-284)

  it('retirada: solo lectura y fuera de la lista por defecto', async () => {
    const e = await escenario({ n: 2 });
    const [a, b] = e.estudiantes;
    await registrar(e);
    await prisma.matricula.update({ where: { id: a!.matriculaId }, data: { estado: 'retirada', retiradaEn: new Date(), motivoRetiro: 'Prueba', retiradaPorId: admin.id } });
    const ids = (r: { estudiantes: { matriculaId: string }[] }) => r.estudiantes.map((x) => x.matriculaId);
    expect(ids(await servicio.listarTutor(e.tutor.id, {}))).not.toContain(a!.matriculaId);
    expect(ids(await servicio.listarTutor(e.tutor.id, {}))).toContain(b!.matriculaId);
    expect(ids(await servicio.listarTutor(e.tutor.id, { incluirRetiradas: 'true' }))).toContain(a!.matriculaId);
    const detalle = await servicio.detalleTutor(e.tutor.id, a!.matriculaId);
    expect(detalle.matricula.puedeEscribir).toBe(false);
    expect(detalle.registros).toHaveLength(1);
    await expect(servicio.crearRegistro(e.tutor, a!.matriculaId, contacto() as never)).rejects.toMatchObject({ response: { error: 'seguimiento-solo-lectura' } });
    await expect(servicio.crearCompromiso(e.tutor, a!.matriculaId, { descripcion: 'x', fechaLimite: enDias(3) })).rejects.toMatchObject({ response: { error: 'seguimiento-solo-lectura' } });
    await expect(servicio.anularRegistro(e.tutor, detalle.registros[0]!.id, { motivo: 'Motivo' })).rejects.toMatchObject({ response: { error: 'seguimiento-solo-lectura' } });
  });

  it('curso Suspendido: solo lectura; Finalizado: se escribe; Cancelado: 404 para el tutor', async () => {
    const e = await escenario();
    const m = e.estudiantes[0]!.matriculaId;
    const { registro } = await registrar(e);
    const { compromiso } = await servicio.crearCompromiso(e.tutor, m, { descripcion: 'Pendiente', fechaLimite: enDias(4) });

    await prisma.convocatoria.update({ where: { id: e.convocatoriaId }, data: { estado: 'suspendida', estadoAnterior: 'en_curso', motivoEstado: 'Prueba' } });
    await expect(registrar(e)).rejects.toMatchObject({ response: { error: 'seguimiento-solo-lectura' } });
    await expect(servicio.cambiarEstadoCompromiso(e.tutor, compromiso.id, { estado: 'cumplido' })).rejects.toMatchObject({ response: { error: 'seguimiento-solo-lectura' } });
    await expect(servicio.anularRegistro(e.tutor, registro.id, { motivo: 'Motivo' })).rejects.toMatchObject({ response: { error: 'seguimiento-solo-lectura' } });
    expect((await servicio.detalleTutor(e.tutor.id, m)).matricula.puedeEscribir).toBe(false);

    await prisma.convocatoria.update({ where: { id: e.convocatoriaId }, data: { estado: 'cerrada', estadoAnterior: null, motivoEstado: null, cerradaEn: new Date() } });
    await expect(registrar(e)).resolves.toBeDefined();
    await expect(servicio.cambiarEstadoCompromiso(e.tutor, compromiso.id, { estado: 'cumplido' })).resolves.toBeDefined();

    await prisma.convocatoria.update({ where: { id: e.convocatoriaId }, data: { estado: 'cancelada', estadoAnterior: null, motivoEstado: 'Prueba', cerradaEn: null } });
    await expect(servicio.detalleTutor(e.tutor.id, m)).rejects.toBeInstanceOf(NotFoundException);
    await expect(registrar(e)).rejects.toBeInstanceOf(NotFoundException);
    expect((await servicio.listarTutor(e.tutor.id, {})).estudiantes.map((x) => x.matriculaId)).not.toContain(m);
  });

  // ------------------------------------------------------------------ gestión (solo lectura)

  it('gestión: el administrador ve todo y el coordinador solo sus programas; fuera de alcance es 404', async () => {
    const e = await escenario();
    const otro = await escenario({ conTutor: false, programaId: base.otroProgramaId });
    await registrar(e, { tipo: 'observacion', medio: undefined, resultado: undefined, descripcion: 'Nota interna.' });
    const m = e.estudiantes[0]!.matriculaId;
    const mOtro = otro.estudiantes[0]!.matriculaId;

    const admin1 = await servicio.listarGestion({ programaId: base.programaId }, undefined);
    expect(admin1.estudiantes.map((x) => x.matriculaId)).toContain(m);
    expect(admin1.estudiantes[0]).toMatchObject({ programa: { id: base.programaId }, convocatoria: { id: expect.any(String) } });
    const todo = (await servicio.listarGestion({}, undefined)).estudiantes.map((x) => x.matriculaId);
    expect(todo).toEqual(expect.arrayContaining([m, mOtro]));

    const coordinador = [base.programaId!];
    const lista = (await servicio.listarGestion({}, coordinador)).estudiantes.map((x) => x.matriculaId);
    expect(lista).toContain(m);
    expect(lista).not.toContain(mOtro);
    await expect(servicio.listarGestion({ programaId: base.otroProgramaId }, coordinador)).rejects.toBeInstanceOf(NotFoundException);
    expect((await servicio.listarGestion({ convocatoriaId: otro.convocatoriaId }, coordinador)).estudiantes).toHaveLength(0);
    await expect(servicio.detalleGestion(mOtro, coordinador)).rejects.toBeInstanceOf(NotFoundException);
    await expect(servicio.detalleGestion('no-existe', undefined)).rejects.toBeInstanceOf(NotFoundException);
    const detalle = await servicio.detalleGestion(m, coordinador);
    expect(detalle.matricula.puedeEscribir).toBe(false);
    expect(detalle.registros.map((r) => r.tipo)).toEqual(['observacion']); // la coordinación sí ve las observaciones internas
    expect((await servicio.listarGestion({ cursoId: e.cursoId }, undefined)).estudiantes).toHaveLength(1);
  });

  it('los controladores exigen el rol: el tutor no entra en gestión ni el estudiante en el seguimiento del tutor', () => {
    const guard = new RolesGuard(new Reflector());
    const contexto = (clase: new (...a: never[]) => unknown, metodo: string, roles: string[]) =>
      ({
        getHandler: () => (clase.prototype as Record<string, () => void>)[metodo],
        getClass: () => clase,
        switchToHttp: () => ({ getRequest: () => ({ usuario: { roles } }) }),
      }) as unknown as ExecutionContext;
    expect(() => guard.canActivate(contexto(GestionSeguimientoController, 'listar', ['tutor']))).toThrow(ForbiddenException);
    expect(guard.canActivate(contexto(GestionSeguimientoController, 'listar', ['coordinador']))).toBe(true);
    expect(() => guard.canActivate(contexto(TutorSeguimientoController, 'listar', ['postulante']))).toThrow(ForbiddenException);
    expect(() => guard.canActivate(contexto(TutorSeguimientoController, 'listar', ['coordinador']))).toThrow(ForbiddenException);
    expect(guard.canActivate(contexto(MiSeguimientoController, 'listar', ['postulante']))).toBe(true);
    expect(() => guard.canActivate(contexto(MiSeguimientoController, 'listar', ['tutor']))).toThrow(ForbiddenException);
  });

  // ------------------------------------------------------------------ estudiante

  it('el estudiante ve solo lo suyo: sin observaciones, sin anulados y sin autoría (D-283)', async () => {
    const e = await escenario({ n: 2 });
    const [yo, otro] = e.estudiantes;
    const sobre = (m: string, extra: Record<string, unknown>) => servicio.crearRegistro(e.tutor, m, contacto(extra) as never);
    await sobre(yo!.matriculaId, { descripcion: 'Contacto visible.' });
    await sobre(yo!.matriculaId, { tipo: 'seguimiento', medio: undefined, resultado: undefined, descripcion: 'Seguimiento visible.' });
    await sobre(yo!.matriculaId, { tipo: 'observacion', medio: undefined, resultado: undefined, descripcion: 'Observación interna.' });
    const { registro: anulable } = await sobre(yo!.matriculaId, { descripcion: 'Registro anulado.' });
    await servicio.anularRegistro(e.tutor, anulable.id, { motivo: 'Error de captura' });
    await sobre(otro!.matriculaId, { descripcion: 'Contacto de otra persona.' });
    const { compromiso } = await servicio.crearCompromiso(e.tutor, yo!.matriculaId, { descripcion: 'Mi compromiso', fechaLimite: enDias(3) });
    await servicio.cambiarEstadoCompromiso(e.tutor, compromiso.id, { estado: 'cancelado', motivo: 'Cambio de plan' });
    await servicio.crearCompromiso(e.tutor, otro!.matriculaId, { descripcion: 'Compromiso ajeno', fechaLimite: enDias(3) });

    const { cursos } = await servicio.miSeguimiento(yo!.estudianteId);
    const c = cursos.find((x) => x.matriculaId === yo!.matriculaId)!;
    expect(cursos.map((x) => x.matriculaId)).not.toContain(otro!.matriculaId);
    expect(c.registros.map((r) => r.descripcion).sort()).toEqual(['Contacto visible.', 'Seguimiento visible.']);
    expect(c.compromisos.map((x) => x.descripcion)).toEqual(['Mi compromiso']);
    expect(c.compromisos[0]!.historial.map((h) => h.estadoNuevo)).toEqual(['pendiente', 'cancelado']);
    const texto = JSON.stringify(cursos);
    expect(texto).not.toContain('Observación interna');
    expect(texto).not.toContain('Registro anulado');
    expect(texto).not.toContain('ajen');
    expect(texto).not.toContain(e.tutor.id); // sin autoría
    expect(texto).not.toMatch(/riesgo/i);
    expect(texto).not.toContain('Error de captura'); // el motivo de anulación no se expone
  });

  it('el estudiante retirado no ve seguimiento', async () => {
    const e = await escenario();
    await registrar(e);
    await prisma.matricula.update({ where: { id: e.estudiantes[0]!.matriculaId }, data: { estado: 'retirada', retiradaEn: new Date(), motivoRetiro: 'Prueba', retiradaPorId: admin.id } });
    expect((await servicio.miSeguimiento(e.estudiantes[0]!.estudianteId)).cursos.map((c) => c.matriculaId)).not.toContain(e.estudiantes[0]!.matriculaId);
  });

  // ------------------------------------------------------------------ disparadores (SQL directo)

  describe('disparadores y restricciones de la base', () => {
    it('un registro solo admite el UPDATE de anulación, una vez, y nunca DELETE', async () => {
      const e = await escenario();
      const { registro } = await registrar(e);
      expect(await sqlFalla(`UPDATE registros_seguimiento SET descripcion = 'Cambiada' WHERE id = $1`, registro.id)).toMatch(/no se modifica|solo se anula/);
      expect(await sqlFalla(`UPDATE registros_seguimiento SET autor_id = $2 WHERE id = $1`, registro.id, e.tutor2.id)).toMatch(/solo se anula/);
      expect(await sqlFalla(`DELETE FROM registros_seguimiento WHERE id = $1`, registro.id)).toMatch(/no se borra/);
      // Anulación incompleta: la restricción de todo o nada.
      expect(await sqlFalla(`UPDATE registros_seguimiento SET anulado_por_id = $2 WHERE id = $1`, registro.id, e.tutor.id)).toMatch(/solo se anula/);
      expect(await sqlFalla(`UPDATE registros_seguimiento SET anulado_por_id = $2, anulado_en = now(), motivo_anulacion = 'ab' WHERE id = $1`, registro.id, e.tutor.id)).toMatch(/registros_seguimiento_anulacion/);
      expect(await sqlFalla(`UPDATE registros_seguimiento SET anulado_por_id = $2, anulado_en = now(), motivo_anulacion = 'Motivo válido' WHERE id = $1`, registro.id, e.tutor.id)).toBeNull();
      expect(await sqlFalla(`UPDATE registros_seguimiento SET motivo_anulacion = 'Otro motivo' WHERE id = $1`, registro.id)).toMatch(/solo se anula/);
      expect(await sqlFalla(`DELETE FROM registros_seguimiento WHERE id = $1`, registro.id)).toMatch(/no se borra/);
    });

    it('el compromiso solo cambia el estado (desde pendiente) y no se borra; el historial solo se inserta', async () => {
      const e = await escenario();
      const { compromiso } = await servicio.crearCompromiso(e.tutor, e.estudiantes[0]!.matriculaId, { descripcion: 'Compromiso', fechaLimite: enDias(3) });
      expect(await sqlFalla(`UPDATE compromisos SET descripcion = 'Cambiada' WHERE id = $1`, compromiso.id)).toMatch(/solo cambia el estado/);
      expect(await sqlFalla(`UPDATE compromisos SET fecha_limite = '2030-01-01' WHERE id = $1`, compromiso.id)).toMatch(/solo cambia el estado/);
      expect(await sqlFalla(`UPDATE compromisos SET estado = 'pendiente' WHERE id = $1`, compromiso.id)).toMatch(/solo cambia desde pendiente/);
      expect(await sqlFalla(`DELETE FROM compromisos WHERE id = $1`, compromiso.id)).toMatch(/no se borra/);
      expect(await sqlFalla(`UPDATE compromisos SET estado = 'cumplido' WHERE id = $1`, compromiso.id)).toBeNull();
      expect(await sqlFalla(`UPDATE compromisos SET estado = 'cancelado' WHERE id = $1`, compromiso.id)).toMatch(/solo cambia desde pendiente/);
      expect(await sqlFalla(`UPDATE historial_compromisos SET motivo = 'x' WHERE compromiso_id = $1`, compromiso.id)).toMatch(/no se modifica/);
      expect(await sqlFalla(`DELETE FROM historial_compromisos WHERE compromiso_id = $1`, compromiso.id)).toMatch(/no se borra/);
      // El historial exige motivo en «no cumplido» y «cancelado».
      expect(await sqlFalla(`INSERT INTO historial_compromisos (id, compromiso_id, estado_anterior, estado_nuevo, actor_id) VALUES ('h-${sufijo}', $1, 'pendiente', 'cancelado', $2)`, compromiso.id, e.tutor.id)).toMatch(/historial_compromisos_motivo/);
    });

    it('un compromiso nace pendiente y la descripción tiene 1–2000 caracteres', async () => {
      const e = await escenario();
      const m = e.estudiantes[0]!.matriculaId;
      expect(await sqlFalla(`INSERT INTO compromisos (id, matricula_id, autor_id, descripcion, fecha_limite, estado) VALUES ('c1-${sufijo}', $1, $2, 'x', '2030-01-01', 'cumplido')`, m, e.tutor.id)).toMatch(/nace pendiente/);
      expect(await sqlFalla(`INSERT INTO compromisos (id, matricula_id, autor_id, descripcion, fecha_limite) VALUES ('c2-${sufijo}', $1, $2, '', '2030-01-01')`, m, e.tutor.id)).toMatch(/compromisos_descripcion/);
    });

    it('la matrícula y el curso deben corresponder; el contacto exige medio y resultado; no hay fecha futura', async () => {
      const e = await escenario();
      const otro = await escenario({ conTutor: false });
      const m = e.estudiantes[0]!.matriculaId;
      const insertar = (id: string, cursoId: string, tipo: string, medio: string | null, resultado: string | null, fecha: string) =>
        sqlFalla(
          `INSERT INTO registros_seguimiento (id, matricula_id, curso_id, autor_id, tipo, medio, resultado, fecha_contacto, descripcion) VALUES ($1, $2, $3, $4, $5::tipo_registro_seguimiento, $6::medio_contacto, $7::resultado_contacto, $8::timestamptz, 'Descripción')`,
          `${id}-${sufijo}`, m, cursoId, e.tutor.id, tipo, medio, resultado, fecha,
        );
      expect(await insertar('r1', otro.cursoId, 'observacion', null, null, new Date().toISOString())).toMatch(/no corresponde al curso/);
      expect(await insertar('r2', e.cursoId, 'contacto_tutoria', null, null, new Date().toISOString())).toMatch(/registros_seguimiento_contacto/);
      expect(await insertar('r3', e.cursoId, 'observacion', 'llamada', null, new Date().toISOString())).toMatch(/registros_seguimiento_contacto/);
      expect(await insertar('r4', e.cursoId, 'observacion', null, null, new Date(Date.now() + 2 * DIA).toISOString())).toMatch(/no puede ser futura/);
      expect(await insertar('r5', e.cursoId, 'observacion', null, null, new Date().toISOString())).toBeNull();
      // La corrección solo reemplaza un registro anulado de la misma matrícula.
      expect(await sqlFalla(`INSERT INTO registros_seguimiento (id, matricula_id, curso_id, autor_id, tipo, fecha_contacto, descripcion, reemplaza_a_id) VALUES ($1, $2, $3, $4, 'observacion', now(), 'Corrección', $5)`, `r6-${sufijo}`, m, e.cursoId, e.tutor.id, `r5-${sufijo}`)).toMatch(/reemplazar un registro anulado/);
    });
  });
});

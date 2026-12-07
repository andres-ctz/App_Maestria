import { randomBytes } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BadRequestException, ConflictException, NotFoundException, PayloadTooLargeException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import dotenv from 'dotenv';
import { ArchivosService, type ArchivoRecibido } from '../archivos/archivos.service.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { localEnZona } from '../comun/zona-horaria.js';
import { ConvocatoriasService } from '../convocatorias/convocatorias.service.js';
import { CursosService } from '../cursos/cursos.service.js';
import { TutoresService } from '../cursos/tutores.service.js';
import { GruposService } from '../grupos/grupos.service.js';
import { MatriculasService } from '../matriculas/matriculas.service.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ActividadesService } from './actividades.service.js';
import type { ActividadDto } from './dto.js';
import { CalificacionesService } from './calificaciones.service.js';
import { EntregasService } from './entregas.service.js';

/**
 * Actividades y entregas (§10, fase A) contra la base de datos local. Solo con PRUEBAS_BD=true:
 *   PRUEBAS_BD=true pnpm test -- actividades.integracion
 * Crea sus propios datos ficticios (facultad, programa, período, cursos, tutores, estudiantes con matrícula) y los borra al
 * terminar, aunque una prueba falle. La auditoría es inalterable y referencia a quien actuó: por eso el tutor y los estudiantes que
 * ACTÚAN son usuarios de prueba fijos y reutilizables de esta suite (…pruebas-actividades…, upsert por correo) que no se borran y
 * se dejan inactivos. Los intentos y las entregas están protegidos contra borrado: la limpieza fija `app.limpieza_pruebas` en su
 * transacción. Necesita ClamAV (los archivos se analizan de verdad).
 */
const describeBd = process.env.PRUEBAS_BD === 'true' ? describe : describe.skip;

type ErrorHttp = BadRequestException | ConflictException | NotFoundException | PayloadTooLargeException;
const esHttp = (e: unknown): e is ErrorHttp => e instanceof BadRequestException || e instanceof ConflictException || e instanceof NotFoundException || e instanceof PayloadTooLargeException;

async function codigo(promesa: Promise<unknown>): Promise<string> {
  try {
    await promesa;
  } catch (e) {
    if (esHttp(e)) return (e.getResponse() as { error: string }).error;
    throw e;
  }
  throw new Error('Se esperaba un error');
}

function codigos(resultados: PromiseSettledResult<unknown>[]): string[] {
  return resultados.map((r) => {
    if (r.status === 'fulfilled') return 'ok';
    const e = r.reason as { getResponse?: () => { error: string }; message?: string };
    return e.getResponse ? e.getResponse().error : `INESPERADO: ${e.message ?? String(r.reason)}`;
  });
}

describeBd('Actividades y entregas — PostgreSQL, servicios y concurrencia (base local)', () => {
  let prisma: PrismaService;
  let convocatorias: ConvocatoriasService;
  let cursos: CursosService;
  let tutores: TutoresService;
  let matriculas: MatriculasService;
  let grupos: GruposService;
  let archivosSrv: ArchivosService;
  let actividades: ActividadesService;
  let entregas: EntregasService;
  let calificaciones: CalificacionesService;
  let admin: { id: string; direccionIp: string };
  let carpeta: string;
  const base: { facultadId?: string; programaId?: string; periodoId?: string } = {};
  const sufijo = randomBytes(4).toString('hex');
  const fijos: string[] = [];
  const postulacionesCreadas: string[] = [];
  let contador = 0;

  const FECHAS = {
    aperturaPostulaciones: new Date('2026-09-14T00:00:00Z'),
    cierrePostulaciones: new Date('2026-10-16T00:00:00Z'),
    fechaInicio: new Date('2026-11-02T00:00:00Z'),
    fechaFin: new Date('2027-01-29T00:00:00Z'),
  };
  const HORA = 3_600_000;
  const DIA = 24 * HORA;
  const en = (ms: number) => localEnZona(new Date(Date.now() + ms));

  async function paso(accion: () => Promise<unknown>): Promise<void> {
    try {
      await accion();
    } catch (error) {
      console.warn('Limpieza de actividades.integracion:', error instanceof Error ? error.message : error);
    }
  }

  const usuarioFijo = async (rol: 'tutor' | 'postulante', correo: string, nombres: string, numero: number) => {
    const u = await prisma.usuario.upsert({
      where: { correo },
      create: {
        tipoIdentificacion: 'cedula',
        numeroIdentificacion: `99000030${String(numero).padStart(2, '0')}`,
        nombres,
        apellidos: 'Pruebas de actividades',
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
    const estudianteId = await usuarioFijo('postulante', `estudiante.pruebas-actividades.${indice + 1}@correo.example`, `Estudiante${indice + 1}`, indice + 1);
    const p = await prisma.postulacion.create({
      data: { convocatoriaId, postulanteId: estudianteId, estado: 'admitida', datosEnviados: {}, enviadaEn: new Date(), validadaEn: new Date() },
      select: { id: true },
    });
    postulacionesCreadas.push(p.id);
    const cupo = await prisma.asignacionCupo.create({ data: { convocatoriaId, postulacionId: p.id, asignadoPorId: admin.id }, select: { id: true } });
    const archivo = await prisma.archivo.create({
      data: { claveAlmacenamiento: `actividades-${sufijo}-${randomBytes(6).toString('hex')}`, nombreOriginal: 'c.pdf', tamano: 1, formato: 'pdf', tipoMime: 'application/pdf', checksum: 'a'.repeat(64), subidoPorId: admin.id },
      select: { id: true },
    });
    const m = await prisma.matricula.create({
      data: { codigo: randomBytes(8).toString('hex').toUpperCase(), postulacionId: p.id, convocatoriaId, estudianteId, asignacionCupoId: cupo.id, responsableId: admin.id, comprobanteId: archivo.id },
      select: { id: true },
    });
    await prisma.historialMatricula.create({ data: { matriculaId: m.id, estadoAnterior: null, estadoNuevo: 'vigente', actorId: admin.id } });
    return { estudianteId, matriculaId: m.id, actor: { id: estudianteId, direccionIp: '::1' } };
  };

  /** Curso En curso con una asignatura, un tutor asignado al curso completo y `n` estudiantes con matrícula Vigente. */
  const escenario = async (n = 0, desde = 0, variante = 0) => {
    contador += 1;
    const vista = await convocatorias.crear(admin, { nombre: `Actividades ${sufijo} ${contador}`, descripcion: 'Descripción de integración', programaId: base.programaId!, periodoId: base.periodoId!, cupos: 50 });
    await prisma.convocatoria.update({ where: { id: vista.id }, data: { estado: 'en_curso', ...FECHAS } });
    const curso = await prisma.curso.findUniqueOrThrow({ where: { convocatoriaId: vista.id } });
    const asignatura = await prisma.asignatura.create({ data: { cursoId: curso.id, nombre: 'Redacción' }, select: { id: true } });
    const tutorId = await usuarioFijo('tutor', variante ? 'tutor.b.pruebas-actividades@posgrado.example' : 'tutor.pruebas-actividades@posgrado.example', 'Tutor', variante ? 52 : 50);
    await tutores.asignar(admin, curso.id, { tutorId });
    const otroId = await usuarioFijo('tutor', 'tutor2.pruebas-actividades@posgrado.example', 'TutorAjeno', 51);
    const estudiantes: Awaited<ReturnType<typeof nuevoEstudiante>>[] = [];
    for (let i = 0; i < n; i += 1) estudiantes.push(await nuevoEstudiante(vista.id, desde + i));
    return { convocatoriaId: vista.id, cursoId: curso.id, asignaturaId: asignatura.id, tutor: { id: tutorId, direccionIp: '::1' }, otroTutor: { id: otroId, direccionIp: '::1' }, estudiantes };
  };
  type Escenario = Awaited<ReturnType<typeof escenario>>;

  const dto = (extra: Partial<ActividadDto> = {}): ActividadDto => ({
    titulo: `Ensayo ${++contador}`,
    descripcion: 'Descripción',
    instrucciones: 'Instrucciones',
    fechaPublicacion: en(-HORA),
    fechaVencimiento: en(DIA),
    intentosMaximos: 2,
    modalidad: 'individual',
    ...extra,
  });

  const publicada = async (e: Escenario, extra: Partial<ActividadDto> = {}) => {
    const a = await actividades.crear(e.tutor, e.asignaturaId, dto(extra));
    return actividades.publicar(e.tutor, a.id);
  };

  const pdf = (nombre = 'tarea.pdf', extra = ''): ArchivoRecibido => {
    const buffer = Buffer.from(`%PDF-1.4\n% ${randomBytes(8).toString('hex')} ${extra}\n%%EOF`);
    return { originalname: nombre, mimetype: 'application/pdf', size: buffer.length, buffer };
  };

  const enviar = (est: { actor: { id: string; direccionIp: string } }, actividadId: string, vistos = 0, archivos: ArchivoRecibido[] = [pdf()], comentario?: string) =>
    entregas.enviarIntento(est.actor, actividadId, archivos, { intentosVistos: vistos, comentario }, new Date());

  const conjuntoDe = async (e: Escenario, modo: 'manual' | 'inscripcion' = 'manual', cantidad = 2) => {
    const { conjunto } = await grupos.crearConjunto(e.tutor, e.asignaturaId, { nombre: `Conjunto ${++contador}`, modo, cantidadGrupos: cantidad, capacidadMaxima: 5, capacidadMinima: 2 });
    return conjunto;
  };

  const cantidadArchivosEnDisco = async (): Promise<number> => {
    let total = 0;
    const recorrer = async (dir: string): Promise<void> => {
      for (const ent of await readdir(dir, { withFileTypes: true })) {
        if (ent.isDirectory()) await recorrer(join(dir, ent.name));
        else total += 1;
      }
    };
    await recorrer(carpeta);
    return total;
  };

  /** El estudiante de prueba figura en varios cursos de esta suite: se toma el del escenario. */
  const miCurso = async (estudianteId: string, cursoId: string) => (await entregas.misActividades(estudianteId)).cursos.find((c) => c.id === cursoId);

  const auditorias = (accion: string, recursoId?: string) => prisma.auditoria.count({ where: { accion, ...(recursoId ? { recursoId } : {}) } });

  beforeAll(async () => {
    dotenv.config({ path: '../../.env' });
    dotenv.config({ path: '.env', override: true });
    prisma = new PrismaService({ getOrThrow: () => process.env.DATABASE_URL } as unknown as ConfigService);
    carpeta = await mkdtemp(join(tmpdir(), 'actividades-'));
    const config = {
      get: (k: string) => (k === 'TIME_ZONE' ? 'America/Guayaquil' : k === 'ALMACENAMIENTO_DIR' ? carpeta : k === 'CLAMAV_HOST' ? process.env.CLAMAV_HOST : k === 'CLAMAV_PORT' ? process.env.CLAMAV_PORT : undefined),
    } as unknown as ConfigService;
    const raiz = await prisma.usuario.findFirstOrThrow({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } });
    admin = { id: raiz.id, direccionIp: '::1' };
    const auditoria = new AuditoriaService(prisma);
    cursos = new CursosService(prisma, auditoria);
    tutores = new TutoresService(prisma, auditoria);
    grupos = new GruposService(prisma, auditoria);
    archivosSrv = new ArchivosService(config, auditoria);
    matriculas = new MatriculasService(prisma, auditoria, archivosSrv, new NotificacionesService(prisma), config);
    convocatorias = new ConvocatoriasService(prisma, auditoria, config, matriculas);
    actividades = new ActividadesService(prisma, auditoria, archivosSrv);
    calificaciones = new CalificacionesService(prisma, auditoria, archivosSrv);
    entregas = new EntregasService(prisma, auditoria, archivosSrv, calificaciones);

    const facultad = await prisma.facultad.create({ data: { codigo: `ZA${sufijo}`, nombre: 'Facultad de integración (actividades)' }, select: { id: true } });
    base.facultadId = facultad.id;
    const programa = await prisma.programa.create({ data: { codigo: `ZA${sufijo}`, nombre: 'Programa de integración (actividades)', facultadId: facultad.id, modalidad: 'virtual' }, select: { id: true } });
    base.programaId = programa.id;
    const periodo = await prisma.periodoAcademico.create({
      data: { codigo: `ZA${sufijo}`, nombre: 'Período de integración (actividades)', fechaInicio: new Date('2026-09-01T00:00:00Z'), fechaFin: new Date('2027-08-01T00:00:00Z') },
      select: { id: true },
    });
    base.periodoId = periodo.id;
    await prisma.programaPeriodo.create({ data: { programaId: programa.id, periodoId: periodo.id } });
  });

  afterAll(async () => {
    if (!prisma) return;
    try {
      const convocatoriasIds = base.programaId ? (await prisma.convocatoria.findMany({ where: { programaId: base.programaId }, select: { id: true } })).map((c) => c.id) : [];
      const cursosIds = (await prisma.curso.findMany({ where: { convocatoriaId: { in: convocatoriasIds } }, select: { id: true } })).map((c) => c.id);
      const asignaturasIds = (await prisma.asignatura.findMany({ where: { cursoId: { in: cursosIds } }, select: { id: true } })).map((a) => a.id);
      const conjuntosIds = (await prisma.conjuntoGrupos.findMany({ where: { asignaturaId: { in: asignaturasIds } }, select: { id: true } })).map((c) => c.id);
      const actividadesIds = (await prisma.actividad.findMany({ where: { asignaturaId: { in: asignaturasIds } }, select: { id: true } })).map((a) => a.id);
      const mats = await prisma.matricula.findMany({ where: { convocatoriaId: { in: convocatoriasIds } }, select: { id: true, comprobanteId: true } });
      const archivosDeActividad = (await prisma.archivoActividad.findMany({ where: { actividadId: { in: actividadesIds } }, select: { archivoId: true } })).map((x) => x.archivoId);
      const intentosIds = (await prisma.intentoEntrega.findMany({ where: { entrega: { actividadId: { in: actividadesIds } } }, select: { id: true } })).map((x) => x.id);
      const archivosDeIntento = (await prisma.archivoIntento.findMany({ where: { intentoId: { in: intentosIds } }, select: { archivoId: true } })).map((x) => x.archivoId);
      const calificacionesIds = (await prisma.calificacion.findMany({ where: { entrega: { actividadId: { in: actividadesIds } } }, select: { id: true } })).map((x) => x.id);
      const archivosDeRetro = (await prisma.archivoRetroalimentacion.findMany({ where: { calificacionId: { in: calificacionesIds } }, select: { archivoId: true } })).map((x) => x.archivoId);
      // Los envíos están protegidos contra borrado: solo la limpieza de las pruebas lo permite, dentro de su transacción.
      await paso(() =>
        prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT set_config('app.limpieza_pruebas', 'si', true)`;
          await tx.archivoRetroalimentacion.deleteMany({ where: { calificacionId: { in: calificacionesIds } } });
          await tx.versionCalificacion.deleteMany({ where: { calificacionId: { in: calificacionesIds } } });
          await tx.integranteCalificacion.deleteMany({ where: { calificacionId: { in: calificacionesIds } } });
          await tx.calificacion.deleteMany({ where: { id: { in: calificacionesIds } } });
          await tx.integranteIntento.deleteMany({ where: { intentoId: { in: intentosIds } } });
          await tx.archivoIntento.deleteMany({ where: { intentoId: { in: intentosIds } } });
          await tx.intentoEntrega.deleteMany({ where: { id: { in: intentosIds } } });
          await tx.entrega.deleteMany({ where: { actividadId: { in: actividadesIds } } });
          await tx.cambioDisponibilidadActividad.deleteMany({ where: { actividadId: { in: actividadesIds } } });
        }),
      );
      await paso(() => prisma.archivoActividad.deleteMany({ where: { actividadId: { in: actividadesIds } } }));
      // También los adjuntos de borradores borrados (el archivo se conserva archivado): son de los usuarios fijos de esta suite.
      await paso(() => prisma.archivo.deleteMany({ where: { OR: [{ id: { in: [...archivosDeActividad, ...archivosDeIntento, ...archivosDeRetro] } }, { subidoPorId: { in: fijos } }] } }));
      await paso(() => prisma.versionActividad.deleteMany({ where: { actividadId: { in: actividadesIds } } }));
      await paso(() => prisma.actividad.deleteMany({ where: { id: { in: actividadesIds } } }));
      await paso(() => prisma.pertenenciaGrupo.deleteMany({ where: { conjuntoId: { in: conjuntosIds } } }));
      await paso(() => prisma.grupo.deleteMany({ where: { conjuntoId: { in: conjuntosIds } } }));
      await paso(() => prisma.conjuntoGrupos.deleteMany({ where: { id: { in: conjuntosIds } } }));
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
      await prisma.$disconnect();
      if (carpeta) await rm(carpeta, { recursive: true, force: true });
    }
  });

  // ------------------------------------------------------------------------------- restricciones de la base

  it('los CHECK de la actividad rechazan fechas, intentos y modalidad incoherentes aunque el INSERT sea directo', async () => {
    const e = await escenario();
    const c = await conjuntoDe(e);
    const ahora = Date.now();
    const crear = (data: object) =>
      prisma.actividad.create({
        data: { asignaturaId: e.asignaturaId, titulo: 'X', fechaPublicacion: new Date(ahora), fechaVencimiento: new Date(ahora + DIA), vencimientoVigente: new Date(ahora + DIA), intentosMaximos: 1, modalidad: 'individual', creadoPorId: e.tutor.id, ...data, ...('fechaVencimiento' in data ? { vencimientoVigente: data.fechaVencimiento } : {}) } as never,
      });
    await expect(crear({ fechaVencimiento: new Date(ahora) })).rejects.toThrow(); // vencimiento = publicación
    await expect(crear({ intentosMaximos: 0 })).rejects.toThrow();
    await expect(crear({ intentosMaximos: 11 })).rejects.toThrow();
    await expect(crear({ modalidad: 'grupal' })).rejects.toThrow(); // grupal sin conjunto
    await expect(crear({ conjuntoId: c.id })).rejects.toThrow(); // individual con conjunto
    await expect(crear({ titulo: 'x'.repeat(201) })).rejects.toThrow();
    await expect(crear({ modalidad: 'grupal', conjuntoId: c.id })).resolves.toBeDefined();
  });

  it('un conjunto de otra asignatura no sirve (clave compuesta → 400 claro) y el archivado, 409', async () => {
    const e = await escenario();
    const otra = await prisma.asignatura.create({ data: { cursoId: e.cursoId, nombre: 'Otra asignatura' }, select: { id: true } });
    const { conjunto: ajeno } = await grupos.crearConjunto(e.tutor, otra.id, { nombre: 'Ajeno', modo: 'manual', cantidadGrupos: 1, capacidadMaxima: 2 });
    await expect(codigo(actividades.crear(e.tutor, e.asignaturaId, dto({ modalidad: 'grupal', conjuntoId: ajeno.id })))).resolves.toBe('conjunto-invalido');
    await expect(codigo(actividades.crear(e.tutor, e.asignaturaId, dto({ modalidad: 'grupal', conjuntoId: 'inexistente' })))).resolves.toBe('conjunto-invalido');
    await expect(prisma.actividad.create({ data: { asignaturaId: e.asignaturaId, titulo: 'X', fechaPublicacion: new Date(), fechaVencimiento: new Date(Date.now() + DIA), vencimientoVigente: new Date(Date.now() + DIA), intentosMaximos: 1, modalidad: 'grupal', conjuntoId: ajeno.id, creadoPorId: e.tutor.id } })).rejects.toThrow();
    await expect(codigo(actividades.crear(e.tutor, e.asignaturaId, dto({ modalidad: 'grupal' })))).resolves.toBe('conjunto-requerido');
    await expect(codigo(actividades.crear(e.tutor, e.asignaturaId, dto({ conjuntoId: ajeno.id })))).resolves.toBe('conjunto-no-admitido');
    const propio = await conjuntoDe(e);
    await grupos.archivarConjunto(e.tutor, propio.id);
    await expect(codigo(actividades.crear(e.tutor, e.asignaturaId, dto({ modalidad: 'grupal', conjuntoId: propio.id })))).resolves.toBe('conjunto-archivado'); // D-155
  });

  it('lo enviado es inmutable: sin UPDATE, sin DELETE, con plazo y orden comprobados por la base', async () => {
    const e = await escenario(1);
    const a = await publicada(e);
    const r = await enviar(e.estudiantes[0]!, a.id, 0, [pdf(), pdf('b.pdf')], ' Mi comentario ');
    const intento = await prisma.intentoEntrega.findUniqueOrThrow({ where: { id: r.intento.id }, include: { archivos: true } });
    expect(intento.comentario).toBe('Mi comentario');
    await expect(prisma.intentoEntrega.update({ where: { id: intento.id }, data: { comentario: 'otro' } })).rejects.toThrow(/no se modifica/);
    await expect(prisma.intentoEntrega.delete({ where: { id: intento.id } })).rejects.toThrow(/no se borra/);
    await expect(prisma.archivoIntento.update({ where: { id: intento.archivos[0]!.id }, data: { orden: 3 } })).rejects.toThrow(/no se modifica/);
    await expect(prisma.archivoIntento.delete({ where: { id: intento.archivos[0]!.id } })).rejects.toThrow(/no se borra/);
    await expect(prisma.entrega.delete({ where: { id: intento.entregaId } })).rejects.toThrow();
    await expect(prisma.entrega.update({ where: { id: intento.entregaId }, data: { matriculaId: null } })).rejects.toThrow();
    const nuevo = (data: object) => prisma.intentoEntrega.create({ data: { entregaId: intento.entregaId, numero: 2, enviadoEn: new Date(), enviadoPorId: e.estudiantes[0]!.estudianteId, matriculaEnviaId: e.estudiantes[0]!.matriculaId, plazoAplicado: new Date(Date.now() + HORA), ...data } as never });
    await expect(nuevo({ numero: 1 })).rejects.toMatchObject({ code: 'P2002' });
    await expect(nuevo({ plazoAplicado: new Date(Date.now() - HORA) })).rejects.toThrow(); // enviado fuera de plazo
    await expect(nuevo({ comentario: 'x'.repeat(2001) })).rejects.toThrow();
    await expect(prisma.archivoIntento.create({ data: { intentoId: intento.id, archivoId: intento.archivos[0]!.archivoId, orden: 3 } })).rejects.toMatchObject({ code: 'P2002' }); // un archivo, un intento
    await expect(nuevo({})).resolves.toBeDefined();
  });

  it('las claves de la entrega: sujeto según la modalidad, matrícula del curso y grupo del conjunto de la actividad', async () => {
    const a = await escenario(1);
    const b = await escenario(1, 3);
    const ind = await publicada(a);
    const c = await conjuntoDe(a);
    const gru = await publicada(a, { modalidad: 'grupal', conjuntoId: c.id });
    const crear = (data: object) => prisma.entrega.create({ data: data as never });
    const m = a.estudiantes[0]!;
    await expect(crear({ actividadId: ind.id, modalidad: 'individual' })).rejects.toThrow(); // sin matrícula
    await expect(crear({ actividadId: ind.id, modalidad: 'individual', matriculaId: m.matriculaId, grupoId: c.grupos[0]!.id, conjuntoId: c.id })).rejects.toThrow();
    await expect(crear({ actividadId: ind.id, modalidad: 'grupal', grupoId: c.grupos[0]!.id, conjuntoId: c.id })).rejects.toThrow(); // modalidad ≠ actividad
    await expect(crear({ actividadId: gru.id, modalidad: 'individual', matriculaId: m.matriculaId })).rejects.toThrow();
    await expect(crear({ actividadId: ind.id, modalidad: 'individual', matriculaId: b.estudiantes[0]!.matriculaId })).rejects.toThrow(/matrícula/); // otro curso
    const otro = await conjuntoDe(a);
    await expect(crear({ actividadId: gru.id, modalidad: 'grupal', grupoId: otro.grupos[0]!.id, conjuntoId: otro.id })).rejects.toThrow(); // conjunto ≠ actividad
    await expect(crear({ actividadId: gru.id, modalidad: 'grupal', grupoId: otro.grupos[0]!.id, conjuntoId: c.id })).rejects.toThrow(); // grupo de otro conjunto
    await expect(crear({ actividadId: gru.id, modalidad: 'grupal', grupoId: c.grupos[0]!.id, conjuntoId: c.id })).resolves.toBeDefined();
  });

  // ------------------------------------------------------------------------------- tutor: ciclo de vida

  it('borrador e invisibles: ni la actividad ni sus adjuntos se ven antes de la publicación; D-142 y D-143', async () => {
    const e = await escenario(1);
    const est = e.estudiantes[0]!;
    let a = await actividades.crear(e.tutor, e.asignaturaId, dto({ fechaPublicacion: en(2 * HORA), fechaVencimiento: en(DIA) }));
    expect(a).toMatchObject({ estado: 'borrador', disponibilidad: 'borrador', version: 1, intentosMaximos: 2 });
    expect(a.permisos).toMatchObject({ publicar: true, borrar: true, retirarPublicacion: false, libre: true, motivoObligatorio: false });
    a = await actividades.agregarAdjunto(e.tutor, a.id, pdf('guia.pdf'), null);
    const adjuntoId = a.adjuntos[0]!.archivoId;
    expect(await miCurso(est.estudianteId, e.cursoId)).toMatchObject({ asignaturas: [] });
    await expect(codigo(entregas.detalleParaEstudiante(est.estudianteId, a.id))).resolves.toBe('no-encontrado');
    await expect(codigo(actividades.adjuntoParaDescargar(est.estudianteId, a.id, adjuntoId, { tipo: 'estudiante' }))).resolves.toBe('no-encontrado');

    a = await actividades.publicar(e.tutor, a.id); // programada: publicada pero aún no visible
    expect(a).toMatchObject({ estado: 'publicada', disponibilidad: 'programada', version: 3 });
    expect(a.permisos).toMatchObject({ retirarPublicacion: true, borrar: false, motivoObligatorio: true });
    await expect(codigo(actividades.publicar(e.tutor, a.id))).resolves.toBe('ya-publicada');
    expect((await miCurso(est.estudianteId, e.cursoId))!.asignaturas).toHaveLength(0);
    await expect(codigo(actividades.adjuntoParaDescargar(est.estudianteId, a.id, adjuntoId, { tipo: 'estudiante' }))).resolves.toBe('no-encontrado');
    await expect(codigo(enviar(est, a.id))).resolves.toBe('no-encontrado');

    await expect(codigo(actividades.retirarPublicacion(e.tutor, a.id, ' '))).resolves.toBe('motivo-obligatorio');
    a = await actividades.retirarPublicacion(e.tutor, a.id, 'Faltaba la guía final');
    expect(a).toMatchObject({ estado: 'borrador', disponibilidad: 'borrador' });
    expect(a.registroDisponibilidad.map((x) => x.tipo)).toEqual(['publicada', 'publicacion_retirada']);
    await expect(codigo(actividades.borrar(e.tutor, a.id))).resolves.toBe('actividad-con-historial'); // estuvo publicada
    a = await actividades.publicar(e.tutor, a.id); // segundo ciclo
    expect(a.registroDisponibilidad.filter((x) => x.tipo === 'publicada').map((x) => x.ciclo)).toEqual([1, 2]);

    // Programada: edición libre (fechas incluidas) pero con motivo; luego la publicación pasa a ser visible.
    await expect(codigo(actividades.editar(e.tutor, a.id, dto({ titulo: 'Nuevo' })))).resolves.toBe('motivo-obligatorio');
    a = await actividades.editar(e.tutor, a.id, dto({ titulo: 'Ensayo visible', fechaPublicacion: en(-HORA), fechaVencimiento: en(DIA), motivo: 'Se adelanta' }));
    expect(a).toMatchObject({ titulo: 'Ensayo visible', disponibilidad: 'abierta' });
    expect(a.historial[0]).toMatchObject({ motivo: 'Se adelanta' });
    expect(a.historial[0]!.campos).toEqual(expect.arrayContaining(['titulo', 'fechaPublicacion']));
    await expect(codigo(actividades.retirarPublicacion(e.tutor, a.id, 'Ya es visible'))).resolves.toBe('ya-visible');

    // D-153: ni publicar ni adjuntar en borrador ni lo hecho antes de ser visible cuentan como «actualizada».
    expect((await entregas.detalleParaEstudiante(est.estudianteId, a.id)).actualizadaEn).toBeNull();
    // Visible: el estudiante la ve, con su adjunto, y descargarlo audita (no es el autor).
    const lista = await miCurso(est.estudianteId, e.cursoId);
    expect(lista!.asignaturas[0]!.actividades[0]).toMatchObject({ id: a.id, estado: 'pendiente', disponibilidad: 'abierta', intentosUsados: 0, intentosRestantes: 2, puedeEntregar: true, actualizadaEn: null }); // D-153: lo editado antes de ser visible no cuenta
    const antes = await auditorias('archivo.descargado');
    const d = await actividades.adjuntoParaDescargar(est.estudianteId, a.id, adjuntoId, { tipo: 'estudiante' });
    d.contenido.destroy();
    expect(d.nombreOriginal).toBe('guia.pdf');
    expect(await auditorias('archivo.descargado')).toBe(antes + 1);
    // D-313: el tutor que lo subió no audita; el adjunto en cuarentena es un 404 para todos.
    (await actividades.adjuntoParaDescargar(e.tutor.id, a.id, adjuntoId, { tipo: 'tutor' })).contenido.destroy();
    expect(await auditorias('archivo.descargado')).toBe(antes + 1);
    await prisma.archivo.update({ where: { id: adjuntoId }, data: { estado: 'en_cuarentena' } });
    await expect(codigo(actividades.adjuntoParaDescargar(est.estudianteId, a.id, adjuntoId, { tipo: 'estudiante' }))).resolves.toBe('no-encontrado');
    await expect(codigo(actividades.adjuntoParaDescargar(e.tutor.id, a.id, adjuntoId, { tipo: 'tutor' }))).resolves.toBe('no-encontrado');
    await prisma.archivo.update({ where: { id: adjuntoId }, data: { estado: 'activo' } });

    // D-143 con la actividad visible y sin intentos.
    await expect(codigo(actividades.editar(e.tutor, a.id, dto({ titulo: a.titulo, fechaVencimiento: en(2 * DIA), motivo: 'x yz' })))).resolves.toBe('fechas-no-editables');
    await expect(codigo(actividades.editar(e.tutor, a.id, dto({ titulo: a.titulo, fechaPublicacion: en(-HORA), fechaVencimiento: en(DIA), motivo: '' })))).resolves.toBe('motivo-obligatorio');
    const antesVersion = a.version;
    a = await actividades.editar(e.tutor, a.id, dto({ titulo: a.titulo, descripcion: 'Descripción nueva', fechaPublicacion: a.fechaPublicacion.local, fechaVencimiento: a.fechaVencimiento.local, intentosMaximos: 3, motivo: 'Aclaración' }));
    expect(a.version).toBe(antesVersion + 1);
    expect(a).toMatchObject({ descripcion: 'Descripción nueva', intentosMaximos: 3 });
    expect((await entregas.detalleParaEstudiante(est.estudianteId, a.id)).actualizadaEn).toMatchObject({ texto: expect.stringMatching(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/) });
    expect(await auditorias('actividad.editada', a.id)).toBeGreaterThanOrEqual(2);
    // Sin cambios no hay versión nueva.
    const igual = await actividades.editar(e.tutor, a.id, dto({ titulo: a.titulo, descripcion: 'Descripción nueva', fechaPublicacion: a.fechaPublicacion.local, fechaVencimiento: a.fechaVencimiento.local, intentosMaximos: 3, motivo: 'Nada' }));
    expect(igual.version).toBe(a.version);

    // Con un intento, ya no se baja el máximo ni se cambia la modalidad (D-143); los textos y subir intentos, sí.
    await enviar(est, a.id, 0);
    const base2 = { titulo: a.titulo, fechaPublicacion: a.fechaPublicacion.local, fechaVencimiento: a.fechaVencimiento.local, motivo: 'Cambio' };
    await expect(codigo(actividades.editar(e.tutor, a.id, dto({ ...base2, intentosMaximos: 2 })))).resolves.toBe('intentos-no-reducibles');
    const c = await conjuntoDe(e);
    await expect(codigo(actividades.editar(e.tutor, a.id, dto({ ...base2, intentosMaximos: 3, modalidad: 'grupal', conjuntoId: c.id })))).resolves.toBe('modalidad-no-editable');
    a = await actividades.editar(e.tutor, a.id, dto({ ...base2, intentosMaximos: 4 }));
    expect(a.intentosMaximos).toBe(4);
    expect(a.permisos).toMatchObject({ modalidadYConjunto: false, bajarIntentos: false });
  });

  it('adjuntos: tipos de D-137, hasta 10, retirar no borra y el motivo es obligatorio tras publicar (D-153)', async () => {
    const e = await escenario(1);
    let a = await actividades.crear(e.tutor, e.asignaturaId, dto());
    const zip: ArchivoRecibido = { originalname: 'a.zip', mimetype: 'application/zip', size: 6, buffer: Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0]) };
    await expect(codigo(actividades.agregarAdjunto(e.tutor, a.id, zip, null))).resolves.toBe('formato-no-permitido');
    await expect(codigo(actividades.agregarAdjunto(e.tutor, a.id, undefined, null))).resolves.toBe('archivo-vacio');
    for (let i = 0; i < 10; i += 1) a = await actividades.agregarAdjunto(e.tutor, a.id, pdf(`g${i}.pdf`), null);
    expect(a.adjuntos.filter((x) => x.vigente)).toHaveLength(10);
    const enDisco = await cantidadArchivosEnDisco();
    await expect(codigo(actividades.agregarAdjunto(e.tutor, a.id, pdf('once.pdf'), null))).resolves.toBe('demasiados-adjuntos');
    expect(await cantidadArchivosEnDisco()).toBe(enDisco); // el archivo recién guardado se descartó
    a = await actividades.publicar(e.tutor, a.id);
    const primero = a.adjuntos[0]!.archivoId;
    await expect(codigo(actividades.quitarAdjunto(e.tutor, a.id, primero, null))).resolves.toBe('motivo-obligatorio');
    a = await actividades.quitarAdjunto(e.tutor, a.id, primero, 'Versión antigua');
    expect(a.adjuntos.find((x) => x.archivoId === primero)).toMatchObject({ vigente: false, retiradoEn: expect.any(String) });
    expect(a.totalAdjuntos).toBe(9);
    await expect(codigo(actividades.quitarAdjunto(e.tutor, a.id, primero, 'Otra vez'))).resolves.toBe('no-encontrado');
    // El estudiante no descarga un adjunto retirado; el tutor sí (historial).
    await expect(codigo(actividades.adjuntoParaDescargar(e.estudiantes[0]!.estudianteId, a.id, primero, { tipo: 'estudiante' }))).resolves.toBe('no-encontrado');
    const d = await actividades.adjuntoParaDescargar(e.tutor.id, a.id, primero, { tipo: 'tutor' });
    d.contenido.destroy();
  });

  it('borrar solo un borrador; fechas y zona: la hora local se guarda en America/Guayaquil', async () => {
    const e = await escenario();
    const a = await actividades.crear(e.tutor, e.asignaturaId, dto({ fechaPublicacion: '2027-03-01T08:30', fechaVencimiento: '2027-12-31T23:59' }));
    expect(a.fechaPublicacion).toEqual({ iso: '2027-03-01T13:30:00.000Z', texto: '01/03/2027 08:30', local: '2027-03-01T08:30' });
    expect(a.fechaVencimiento).toMatchObject({ iso: '2028-01-01T04:59:00.000Z', texto: '31/12/2027 23:59' });
    await expect(codigo(actividades.crear(e.tutor, e.asignaturaId, dto({ fechaPublicacion: '2027-03-01T08:30Z' })))).resolves.toBe('fecha-invalida');
    await expect(codigo(actividades.crear(e.tutor, e.asignaturaId, dto({ fechaPublicacion: '2027-02-30T08:30' })))).resolves.toBe('fecha-invalida');
    await expect(codigo(actividades.crear(e.tutor, e.asignaturaId, dto({ fechaPublicacion: '2027-03-02T08:30', fechaVencimiento: '2027-03-01T08:30' })))).resolves.toBe('fechas-incoherentes');
    await expect(codigo(actividades.publicar(e.tutor, a.id).then(() => actividades.publicar(e.tutor, a.id)))).resolves.toBe('ya-publicada');
    const b = await actividades.crear(e.tutor, e.asignaturaId, dto());
    await actividades.agregarAdjunto(e.tutor, b.id, pdf(), null);
    const restantes = await actividades.borrar(e.tutor, b.id);
    expect(restantes.actividades.map((x) => x.id)).not.toContain(b.id);
    expect(await auditorias('actividad.borrada', b.id)).toBe(1);
    await expect(codigo(actividades.detalleParaTutor(e.tutor.id, b.id))).resolves.toBe('no-encontrado');
    // Un vencimiento pasado no se publica.
    const vieja = await actividades.crear(e.tutor, e.asignaturaId, dto({ fechaPublicacion: en(-2 * DIA), fechaVencimiento: en(-DIA) }));
    await expect(codigo(actividades.publicar(e.tutor, vieja.id))).resolves.toBe('vencimiento-pasado');
  });

  it('QA-13: el estudiante no puede entregar a una actividad no publicada (404) ni a una publicada vencida sin concesiones (cerrada)', async () => {
    const e = await escenario(1);
    const est = e.estudiantes[0]!;
    const borrador = await actividades.crear(e.tutor, e.asignaturaId, dto());
    await expect(codigo(enviar(est, borrador.id))).resolves.toBe('no-encontrado');
    const vencida = await publicada(e, { fechaPublicacion: en(-3 * HORA), fechaVencimiento: en(HORA) });
    await prisma.actividad.update({ where: { id: vencida.id }, data: { fechaPublicacion: new Date(Date.now() - 3 * HORA), fechaVencimiento: new Date(Date.now() - HORA), vencimientoVigente: new Date(Date.now() - HORA) } });
    await expect(codigo(enviar(est, vencida.id))).resolves.toBe('actividad-cerrada');
  });

  it('alcance: otro tutor, ids cruzados y estados del curso (D-140): todo 404 o 409 sin filtrar datos', async () => {
    const e = await escenario(1);
    const f = await escenario(1, 2, 1);
    const a = await publicada(e);
    // Un tutor sin asignación y el tutor de otro curso (otra cuenta) no ven ni tocan nada.
    for (const t of [e.otroTutor, f.tutor]) {
      await expect(codigo(actividades.detalleParaTutor(t.id, a.id))).resolves.toBe('no-encontrado');
      await expect(codigo(actividades.editar(t, a.id, dto()))).resolves.toBe('no-encontrado');
      await expect(codigo(actividades.publicar(t, a.id))).resolves.toBe('no-encontrado');
      await expect(codigo(actividades.borrar(t, a.id))).resolves.toBe('no-encontrado');
      await expect(codigo(actividades.agregarAdjunto(t, a.id, pdf(), null))).resolves.toBe('no-encontrado');
      await expect(codigo(actividades.deAsignaturaParaTutor(t.id, e.asignaturaId))).resolves.toBe('no-encontrado');
      await expect(codigo(actividades.crear(t, e.asignaturaId, dto()))).resolves.toBe('no-encontrado');
      await expect(codigo(entregas.resumenDeActividad(a.id, { tipo: 'tutor', usuarioId: t.id }))).resolves.toBe('no-encontrado');
    }
    // Administración fuera de su alcance (coordinador sin programas).
    await expect(codigo(actividades.detalleParaGestion(a.id, []))).resolves.toBe('no-encontrado');
    await expect(codigo(actividades.deCursoParaGestion(e.cursoId, []))).resolves.toBe('no-encontrado');
    await expect(actividades.detalleParaGestion(a.id, undefined)).resolves.toMatchObject({ id: a.id });
    await expect(actividades.deCursoParaGestion(e.cursoId, [base.programaId!])).resolves.toMatchObject({ asignaturas: [{ actividades: [{ id: a.id }] }] });
    // Estudiante de otro curso.
    await expect(codigo(entregas.detalleParaEstudiante(f.estudiantes[0]!.estudianteId, a.id))).resolves.toBe('no-encontrado');
    await expect(codigo(enviar(f.estudiantes[0]!, a.id))).resolves.toBe('no-encontrado');

    // Suspendido: consulta sí, escritura 409 y entregas 409; después se reanuda.
    await convocatorias.cambiarEstado(admin, e.convocatoriaId, 'suspender', 'Presupuesto');
    await expect(codigo(actividades.crear(e.tutor, e.asignaturaId, dto()))).resolves.toBe('actividades-solo-lectura');
    await expect(codigo(actividades.editar(e.tutor, a.id, dto({ motivo: 'prueba' })))).resolves.toBe('actividades-solo-lectura');
    await expect(actividades.detalleParaTutor(e.tutor.id, a.id)).resolves.toMatchObject({ soloLectura: true });
    await expect(codigo(enviar(e.estudiantes[0]!, a.id))).resolves.toBe('entregas-solo-lectura');
    await convocatorias.cambiarEstado(admin, e.convocatoriaId, 'reanudar');
    await expect(enviar(e.estudiantes[0]!, a.id)).resolves.toBeDefined();
    // En preparación se crea y se publica (visible, D-148), pero no se entrega.
    await prisma.convocatoria.update({ where: { id: f.convocatoriaId }, data: { estado: 'preparacion' } });
    const b = await publicada(f);
    expect(b.avisos.join(' ')).toMatch(/curso aún no ha comenzado/);
    await expect(codigo(enviar(f.estudiantes[0]!, b.id))).resolves.toBe('curso-no-iniciado');
    const vista = await entregas.detalleParaEstudiante(f.estudiantes[0]!.estudianteId, b.id);
    expect(vista).toMatchObject({ puedeEntregar: false, motivoSinEntrega: 'curso-no-iniciado' });
    // Cancelado: no hay acceso.
    await convocatorias.cambiarEstado(admin, e.convocatoriaId, 'cancelar', 'Error');
    await expect(codigo(actividades.detalleParaTutor(e.tutor.id, a.id))).resolves.toBe('no-encontrado');
    await expect(codigo(entregas.detalleParaEstudiante(e.estudiantes[0]!.estudianteId, a.id))).resolves.toBe('no-encontrado');
  });

  it('no se quita una asignatura con actividades (D-152)', async () => {
    const e = await escenario();
    await actividades.crear(e.tutor, e.asignaturaId, dto());
    await prisma.convocatoria.update({ where: { id: e.convocatoriaId }, data: { estado: 'preparacion' } }); // con el curso En curso no se quita nada (D-129)
    await expect(codigo(cursos.quitarAsignatura(admin, e.asignaturaId))).resolves.toBe('asignatura-con-actividades');
    await expect(prisma.asignatura.delete({ where: { id: e.asignaturaId } })).rejects.toMatchObject({ code: 'P2003' });
  });

  it('el registro de disponibilidad es idempotente y no condiciona el comportamiento (§10.2)', async () => {
    const e = await escenario(1);
    const a = await publicada(e, { fechaPublicacion: en(-2 * HORA), fechaVencimiento: en(HORA) });
    const filas = async () => (await prisma.cambioDisponibilidadActividad.findMany({ where: { actividadId: a.id }, })).map((x) => `${x.tipo}:${x.ciclo}:${x.origen}`).sort();
    expect(await filas()).toEqual(['abierta:1:sistema', 'publicada:1:usuario']); // publicar con fecha pasada la deja abierta
    await actividades.registrarDisponibilidad();
    await actividades.registrarDisponibilidad();
    expect(await filas()).toEqual(['abierta:1:sistema', 'publicada:1:usuario']);
    // Vence: el comportamiento ya es «cerrada» aunque nadie haya registrado nada todavía.
    await prisma.actividad.update({ where: { id: a.id }, data: { fechaPublicacion: new Date(Date.now() - 3 * HORA), fechaVencimiento: new Date(Date.now() - HORA), vencimientoVigente: new Date(Date.now() - HORA) } });
    expect(await filas()).toEqual(['abierta:1:sistema', 'publicada:1:usuario']);
    await expect(codigo(enviar(e.estudiantes[0]!, a.id))).resolves.toBe('actividad-cerrada');
    const total = await Promise.all([actividades.registrarDisponibilidad(), actividades.registrarDisponibilidad()]);
    expect(total.length).toBe(2);
    expect(await filas()).toEqual(['abierta:1:sistema', 'cerrada:1:sistema', 'publicada:1:usuario']);
    const cerrada = await prisma.cambioDisponibilidadActividad.findFirstOrThrow({ where: { actividadId: a.id, tipo: 'cerrada' } });
    expect(cerrada.efectivoEn.getTime()).toBe((await prisma.actividad.findUniqueOrThrow({ where: { id: a.id } })).fechaVencimiento.getTime());
    await expect(prisma.cambioDisponibilidadActividad.update({ where: { id: cerrada.id }, data: { motivo: 'x' } })).rejects.toThrow(/no se modifica/);
    expect(await miCurso(e.estudiantes[0]!.estudianteId, e.cursoId)).toMatchObject({ asignaturas: [{ actividades: [{ estado: 'vencida', disponibilidad: 'cerrada', puedeEntregar: false }] }] });
  });

  // ------------------------------------------------------------------------------- entregas individuales

  it('un intento: validaciones de archivos, intentos vistos, máximo, comentario y descarte (D-136, D-137, D-144, D-150)', async () => {
    const e = await escenario(2);
    const [est, otro] = e.estudiantes;
    const a = await publicada(e, { intentosMaximos: 2 });
    const zip: ArchivoRecibido = { originalname: 'a.zip', mimetype: 'application/zip', size: 6, buffer: Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0]) };
    await expect(codigo(enviar(est!, a.id, 0, []))).resolves.toBe('archivos-requeridos');
    await expect(codigo(enviar(est!, a.id, 0, Array.from({ length: 6 }, (_, i) => pdf(`${i}.pdf`))))).resolves.toBe('demasiados-archivos');
    // Un archivo válido seguido de uno rechazado: ninguno queda, ni en la base ni en disco.
    const enDisco = await cantidadArchivosEnDisco();
    await expect(codigo(enviar(est!, a.id, 0, [pdf('bueno.pdf'), zip]))).resolves.toBe('formato-no-permitido');
    await expect(codigo(enviar(est!, a.id, 0, [pdf('bueno.pdf'), { originalname: 'roto.pdf', mimetype: 'application/pdf', size: 5, buffer: Buffer.from('texto') }]))).resolves.toBe('firma-incoherente');
    expect(await cantidadArchivosEnDisco()).toBe(enDisco);
    expect(await prisma.intentoEntrega.count({ where: { entrega: { actividadId: a.id } } })).toBe(0);
    expect(await prisma.archivo.count({ where: { subidoPorId: est!.estudianteId, nombreOriginal: 'bueno.pdf' } })).toBe(0);

    await expect(codigo(enviar(est!, a.id, 1))).resolves.toBe('intentos-cambiaron'); // vio 1 pero lleva 0
    const r1 = await enviar(est!, a.id, 0, [pdf('uno.pdf'), pdf('dos.pdf')], '  Primer envío ');
    expect(r1.intento).toMatchObject({ numero: 1, comentario: 'Primer envío', enviadoPor: { correo: 'estudiante.pruebas-actividades.1@correo.example' }, integrantes: [] });
    expect(r1.intento.archivos.map((x) => x.nombre)).toEqual(['uno.pdf', 'dos.pdf']);
    expect(r1.intento.enviadoEn.texto).toMatch(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/);
    expect(r1.actividad).toMatchObject({ estado: 'entregada', intentosUsados: 1, intentosRestantes: 1, puedeEntregar: true });
    expect(await auditorias('entrega.intento_enviado', r1.intento.id)).toBe(1); // por recurso: otras suites envían a la vez
    await expect(codigo(enviar(est!, a.id, 0))).resolves.toBe('intentos-cambiaron');
    const r2 = await enviar(est!, a.id, 1);
    expect(r2.intento.numero).toBe(2);
    expect(r2.actividad).toMatchObject({ intentosRestantes: 0, puedeEntregar: false, motivoSinEntrega: 'intentos-agotados' });
    await expect(codigo(enviar(est!, a.id, 2))).resolves.toBe('intentos-agotados');
    expect(r2.actividad.intentos.map((i) => i.numero)).toEqual([1, 2]);
    // Cada estudiante tiene su propia entrega.
    expect((await entregas.detalleParaEstudiante(otro!.estudianteId, a.id)).intentos).toHaveLength(0);
    expect(await prisma.entrega.count({ where: { actividadId: a.id } })).toBe(1);

    // El tutor ve quién entregó y quién falta (D-141) y el detalle de la entrega.
    const resumen = await entregas.resumenDeActividad(a.id, { tipo: 'tutor', usuarioId: e.tutor.id });
    expect(resumen.totales).toEqual({ esperados: 2, entregaron: 1, faltan: 1 });
    const sujeto = resumen.sujetos.find((s) => s.matriculaId === est!.matriculaId)!;
    expect(sujeto).toMatchObject({ tipo: 'estudiante', estado: 'entregada', intentosUsados: 2, intentosPermitidos: 2, ultimoEnvio: { numero: 2 } });
    expect(resumen.sujetos.find((s) => s.matriculaId === otro!.matriculaId)).toMatchObject({ estado: 'pendiente', intentosUsados: 0, entregaId: null });
    const detalle = await entregas.detalleDeEntrega(sujeto.entregaId!, { tipo: 'tutor', usuarioId: e.tutor.id });
    expect(detalle.entrega.intentos.map((i) => i.numero)).toEqual([1, 2]);
    await expect(codigo(entregas.detalleDeEntrega(sujeto.entregaId!, { tipo: 'tutor', usuarioId: e.otroTutor.id }))).resolves.toBe('no-encontrado');
  });

  it('descargas de intentos: tutor, administración y el propio estudiante; todo lo demás, 404 uniforme (D-147)', async () => {
    const e = await escenario(2);
    const f = await escenario(1, 3, 1);
    const [est, otro] = e.estudiantes;
    const a = await publicada(e);
    const r = await enviar(est!, a.id, 0);
    const intentoId = r.intento.id;
    const archivoId = r.intento.archivos[0]!.archivoId;
    const leer = async (p: ReturnType<EntregasService['archivoDeIntento']>) => {
      const d = await p;
      d.contenido.destroy();
      return d.nombreOriginal;
    };
    const auditoriasAntes = await auditorias('archivo.descargado', archivoId);
    await expect(leer(entregas.archivoDeIntento(est!.estudianteId, intentoId, archivoId, { tipo: 'estudiante' }))).resolves.toBe('tarea.pdf');
    expect(await auditorias('archivo.descargado', archivoId)).toBe(auditoriasAntes); // el autor no audita
    await expect(leer(entregas.archivoDeIntento(e.tutor.id, intentoId, archivoId, { tipo: 'tutor' }))).resolves.toBe('tarea.pdf');
    await expect(leer(entregas.archivoDeIntento(admin.id, intentoId, archivoId, { tipo: 'gestion', programas: undefined }))).resolves.toBe('tarea.pdf');
    await expect(leer(entregas.archivoDeIntento(admin.id, intentoId, archivoId, { tipo: 'gestion', programas: [base.programaId!] }))).resolves.toBe('tarea.pdf');
    expect(await auditorias('archivo.descargado', archivoId)).toBe(auditoriasAntes + 3);
    const bloqueados: [string, { tipo: 'tutor' } | { tipo: 'estudiante' } | { tipo: 'gestion'; programas?: string[] }][] = [
      [otro!.estudianteId, { tipo: 'estudiante' }], // compañero de curso
      [f.estudiantes[0]!.estudianteId, { tipo: 'estudiante' }], // otro curso
      [e.otroTutor.id, { tipo: 'tutor' }],
      [f.tutor.id, { tipo: 'tutor' }],
      [admin.id, { tipo: 'gestion', programas: [] }],
    ];
    for (const [i, [usuario, quien]] of bloqueados.entries()) await expect(codigo(entregas.archivoDeIntento(usuario, intentoId, archivoId, quien)).catch((x: Error) => `caso ${i}: ${x.message}`)).resolves.toBe('no-encontrado');
    // Ids cruzados: un archivo de otro intento o inexistente nunca resuelve.
    const g = await enviar(otro!, a.id, 0);
    await expect(codigo(entregas.archivoDeIntento(est!.estudianteId, intentoId, g.intento.archivos[0]!.archivoId, { tipo: 'estudiante' }))).resolves.toBe('no-encontrado');
    await expect(codigo(entregas.archivoDeIntento(est!.estudianteId, g.intento.id, g.intento.archivos[0]!.archivoId, { tipo: 'estudiante' }))).resolves.toBe('no-encontrado');
    await expect(codigo(entregas.archivoDeIntento(est!.estudianteId, intentoId, 'nada', { tipo: 'estudiante' }))).resolves.toBe('no-encontrado');
    // En cuarentena nadie lo descarga.
    await prisma.archivo.update({ where: { id: archivoId }, data: { estado: 'en_cuarentena' } });
    await expect(codigo(entregas.archivoDeIntento(e.tutor.id, intentoId, archivoId, { tipo: 'tutor' }))).resolves.toBe('no-encontrado');
  });

  it('con el curso Finalizado el estudiante consulta sus entregas pero no entrega (D-126, D-140)', async () => {
    const e = await escenario(1);
    const a = await publicada(e);
    const est = e.estudiantes[0]!;
    const r = await enviar(est, a.id, 0);
    await convocatorias.cambiarEstado(admin, e.convocatoriaId, 'cerrar');
    const lista = await miCurso(est.estudianteId, e.cursoId);
    expect(lista).toMatchObject({ soloLectura: true, asignaturas: [{ actividades: [{ id: a.id, estado: 'entregada', puedeEntregar: false }] }] });
    const detalle = await entregas.detalleParaEstudiante(est.estudianteId, a.id);
    expect(detalle.intentos).toHaveLength(1);
    await expect(codigo(enviar(est, a.id, 1))).resolves.toBe('entregas-solo-lectura');
    const d = await entregas.archivoDeIntento(est.estudianteId, r.intento.id, r.intento.archivos[0]!.archivoId, { tipo: 'estudiante' });
    d.contenido.destroy();
    await expect(codigo(actividades.editar(e.tutor, a.id, dto({ motivo: 'prueba' })))).resolves.toBe('actividades-solo-lectura');
  });

  // ------------------------------------------------------------------------------- entregas grupales

  it('grupal: sin grupo no se entrega; el grupo cuenta los intentos, se guarda quién cargó y la fotografía (D-138, D-145, D-151)', async () => {
    const e = await escenario(4);
    const [a, b, c, d] = e.estudiantes;
    const cj = await conjuntoDe(e, 'manual', 2);
    const [g1, g2] = cj.grupos.map((g) => g.id);
    const act = await publicada(e, { modalidad: 'grupal', conjuntoId: cj.id, intentosMaximos: 2 });
    expect(act.conjunto).toMatchObject({ id: cj.id, archivado: false });

    // Sin grupo: aviso y 409.
    expect(await entregas.detalleParaEstudiante(a!.estudianteId, act.id)).toMatchObject({ sinGrupo: true, puedeEntregar: false, motivoSinEntrega: 'sin-grupo', miGrupo: null });
    await expect(codigo(enviar(a!, act.id))).resolves.toBe('sin-grupo');
    let resumen = await entregas.resumenDeActividad(act.id, { tipo: 'tutor', usuarioId: e.tutor.id });
    expect(resumen.sinGrupo).toHaveLength(4);
    expect(resumen.sujetos).toHaveLength(2);

    await grupos.asignar(e.tutor, g1!, { matriculaId: a!.matriculaId });
    await grupos.asignar(e.tutor, g1!, { matriculaId: b!.matriculaId });
    await grupos.asignar(e.tutor, g2!, { matriculaId: c!.matriculaId });
    resumen = await entregas.resumenDeActividad(act.id, { tipo: 'tutor', usuarioId: e.tutor.id });
    expect(resumen.sinGrupo.map((x) => x.matriculaId)).toEqual([d!.matriculaId]);
    expect(resumen.gruposPorDebajoDelMinimo).toEqual([{ grupoId: g2, nombre: 'Grupo 2', totalIntegrantes: 1, capacidadMinima: 2 }]); // D-151: solo aviso

    const r1 = await enviar(a!, act.id, 0, [pdf('grupo.pdf')], 'Entrega del grupo');
    expect(r1.intento.enviadoPor.correo).toBe('estudiante.pruebas-actividades.1@correo.example');
    expect(r1.intento.integrantes.map((i) => i.correo).sort()).toEqual(['estudiante.pruebas-actividades.1@correo.example', 'estudiante.pruebas-actividades.2@correo.example']);
    expect(r1.actividad).toMatchObject({ intentosUsados: 1, miGrupo: { nombre: 'Grupo 1', totalIntegrantes: 2 } });
    // El compañero ve el intento y los intentos cuentan por grupo (D-144).
    const vistaB = await entregas.detalleParaEstudiante(b!.estudianteId, act.id);
    expect(vistaB).toMatchObject({ estado: 'entregada', intentosUsados: 1 });
    expect(vistaB.intentos[0]!.enviadoPor.correo).toBe('estudiante.pruebas-actividades.1@correo.example');
    await expect(codigo(enviar(b!, act.id, 0))).resolves.toBe('intentos-cambiaron');
    const r2 = await enviar(b!, act.id, 1);
    expect(r2.intento).toMatchObject({ numero: 2, enviadoPor: { correo: 'estudiante.pruebas-actividades.2@correo.example' } });
    await expect(codigo(enviar(a!, act.id, 2))).resolves.toBe('intentos-agotados');
    // Otro grupo y quien no tiene grupo no ven nada (D-145).
    expect((await entregas.detalleParaEstudiante(c!.estudianteId, act.id)).intentos).toHaveLength(0);
    const archivoG = r1.intento.archivos[0]!.archivoId;
    for (const x of [c!, d!]) await expect(codigo(entregas.archivoDeIntento(x.estudianteId, r1.intento.id, archivoG, { tipo: 'estudiante' }))).resolves.toBe('no-encontrado');

    // Cambios de grupo: quien sale conserva el acceso por la fotografía; quien entra lo recibe por ser integrante vigente.
    const pertB = (await prisma.pertenenciaGrupo.findFirstOrThrow({ where: { matriculaId: b!.matriculaId, fechaFin: null } })).id;
    await grupos.mover(e.tutor, pertB, { grupoDestinoId: g2!, motivo: 'Reubicación' });
    await expect(entregas.archivoDeIntento(b!.estudianteId, r1.intento.id, archivoG, { tipo: 'estudiante' }).then((x) => { x.contenido.destroy(); })).resolves.toBeUndefined(); // en la fotografía
    expect((await entregas.detalleParaEstudiante(b!.estudianteId, act.id)).intentos.map((i) => i.numero)).toEqual([1, 2]);
    await grupos.asignar(e.tutor, g1!, { matriculaId: d!.matriculaId });
    await expect(entregas.archivoDeIntento(d!.estudianteId, r1.intento.id, archivoG, { tipo: 'estudiante' }).then((x) => { x.contenido.destroy(); })).resolves.toBeUndefined(); // integrante vigente
    expect(await prisma.integranteIntento.count({ where: { intentoId: r1.intento.id } })).toBe(2); // la fotografía no cambia
    // El grupo del que salió B sigue con 2 intentos usados; B, ya en el grupo 2, entrega por el grupo 2 (sus propios intentos).
    const rB = await enviar(b!, act.id, 0);
    expect(rB.intento.integrantes.map((i) => i.correo).sort()).toEqual(['estudiante.pruebas-actividades.2@correo.example', 'estudiante.pruebas-actividades.3@correo.example']);
    expect(await prisma.entrega.count({ where: { actividadId: act.id } })).toBe(2);
    // Un conjunto archivado con la actividad ya creada se conserva con aviso (D-155).
    resumen = await entregas.resumenDeActividad(act.id, { tipo: 'tutor', usuarioId: e.tutor.id });
    expect(resumen.sujetos.map((s) => [s.nombre, s.intentosUsados])).toEqual([['Grupo 1', 2], ['Grupo 2', 1]]);
  });

  // ------------------------------------------------------------------------------- concurrencia

  it('concurrencia: varios envíos del mismo estudiante con los mismos intentos vistos aceptan uno solo', async () => {
    const e = await escenario(1);
    const a = await publicada(e, { intentosMaximos: 5 });
    const r = await Promise.allSettled(Array.from({ length: 8 }, (_, i) => enviar(e.estudiantes[0]!, a.id, 0, [pdf(`c${i}.pdf`)])));
    const c = codigos(r);
    expect(c.filter((x) => x === 'ok')).toHaveLength(1);
    expect(c.filter((x) => x === 'intentos-cambiaron')).toHaveLength(7);
    expect(await prisma.intentoEntrega.count({ where: { entrega: { actividadId: a.id } } })).toBe(1);
    expect(await prisma.entrega.count({ where: { actividadId: a.id } })).toBe(1);
    // Los archivos de los envíos rechazados se descartaron: solo queda el aceptado.
    expect(await prisma.archivoIntento.count({ where: { intento: { entrega: { actividadId: a.id } } } })).toBe(1);
  });

  it('concurrencia: envíos sucesivos del mismo estudiante numeran 1…N sin huecos y nunca pasan del máximo', async () => {
    const e = await escenario(1);
    const a = await publicada(e, { intentosMaximos: 3 });
    for (let ronda = 0; ronda < 3; ronda += 1) {
      const r = await Promise.allSettled([0, 1, 2].map(() => enviar(e.estudiantes[0]!, a.id, ronda)));
      expect(codigos(r).filter((x) => x === 'ok')).toHaveLength(1);
      expect(codigos(r).filter((x) => x.startsWith('INESPERADO'))).toEqual([]);
    }
    const numeros = (await prisma.intentoEntrega.findMany({ where: { entrega: { actividadId: a.id } }, orderBy: { numero: 'asc' } })).map((i) => i.numero);
    expect(numeros).toEqual([1, 2, 3]);
    const r = await Promise.allSettled([0, 1].map(() => enviar(e.estudiantes[0]!, a.id, 3)));
    expect(codigos(r)).toEqual(['intentos-agotados', 'intentos-agotados']);
  });

  it('concurrencia grupal: dos integrantes con un intento restante, y la primera entrega simultánea crea una sola fila (D-144)', async () => {
    const e = await escenario(2);
    const [a, b] = e.estudiantes;
    const cj = await conjuntoDe(e, 'manual', 1);
    await grupos.asignar(e.tutor, cj.grupos[0]!.id, { matriculaId: a!.matriculaId });
    await grupos.asignar(e.tutor, cj.grupos[0]!.id, { matriculaId: b!.matriculaId });
    const act = await publicada(e, { modalidad: 'grupal', conjuntoId: cj.id, intentosMaximos: 1 });
    const r = await Promise.allSettled([enviar(a!, act.id, 0), enviar(b!, act.id, 0)]);
    const c = codigos(r);
    expect(c.filter((x) => x === 'ok')).toHaveLength(1);
    expect(c.filter((x) => x === 'intentos-cambiaron' || x === 'intentos-agotados')).toHaveLength(1);
    expect(await prisma.entrega.count({ where: { actividadId: act.id } })).toBe(1);
    expect(await prisma.intentoEntrega.count({ where: { entrega: { actividadId: act.id } } })).toBe(1);
    expect(await prisma.integranteIntento.count({ where: { intento: { entrega: { actividadId: act.id } } } })).toBe(2);
  });

  it('concurrencia: envío y mover al integrante dejan una fotografía coherente con el grupo de la entrega', async () => {
    const e = await escenario(2);
    const [a, b] = e.estudiantes;
    const cj = await conjuntoDe(e, 'manual', 2);
    const [g1, g2] = cj.grupos.map((g) => g.id);
    await grupos.asignar(e.tutor, g1!, { matriculaId: a!.matriculaId });
    await grupos.asignar(e.tutor, g1!, { matriculaId: b!.matriculaId });
    const act = await publicada(e, { modalidad: 'grupal', conjuntoId: cj.id });
    const pert = (await prisma.pertenenciaGrupo.findFirstOrThrow({ where: { matriculaId: a!.matriculaId, fechaFin: null } })).id;
    const r = await Promise.allSettled([enviar(a!, act.id, 0), grupos.mover(e.tutor, pert, { grupoDestinoId: g2!, motivo: 'Reubicación' })]);
    expect(codigos(r).filter((x) => x.startsWith('INESPERADO'))).toEqual([]);
    const intento = await prisma.intentoEntrega.findFirst({ where: { entrega: { actividadId: act.id } }, include: { entrega: true, integrantes: { include: { pertenencia: true } } } });
    if (r[0].status === 'fulfilled') {
      expect(intento).not.toBeNull();
      // Todos los integrantes de la fotografía estaban en el grupo de la entrega al enviar.
      for (const i of intento!.integrantes) expect(i.pertenencia.grupoId).toBe(intento!.entrega.grupoId);
      expect(intento!.integrantes.some((i) => i.matriculaId === a!.matriculaId)).toBe(true);
    } else {
      expect(intento).toBeNull();
    }
  });

  it('concurrencia: envío y retiro de la matrícula, o suspensión o cancelación del curso: o entra antes o falla limpio', async () => {
    const e = await escenario(3);
    const [a, b, c] = e.estudiantes;
    const act = await publicada(e);
    const retiro = await Promise.allSettled([enviar(a!, act.id, 0), matriculas.retirar(admin, a!.matriculaId, 'Retiro de prueba')]);
    expect(codigos(retiro)).toEqual(expect.not.arrayContaining([expect.stringMatching(/^INESPERADO/)]));
    expect(retiro[1]!.status).toBe('fulfilled');
    const enviado = retiro[0]!.status === 'fulfilled';
    expect(await prisma.intentoEntrega.count({ where: { entrega: { actividadId: act.id, matriculaId: a!.matriculaId } } })).toBe(enviado ? 1 : 0);
    if (!enviado) expect(codigos(retiro)[0]).toBe('no-encontrado');
    await expect(codigo(enviar(a!, act.id, enviado ? 1 : 0))).resolves.toBe('no-encontrado'); // ya retirada

    const susp = await Promise.allSettled([enviar(b!, act.id, 0), convocatorias.cambiarEstado(admin, e.convocatoriaId, 'suspender', 'Presupuesto')]);
    expect(codigos(susp).filter((x) => x.startsWith('INESPERADO'))).toEqual([]);
    expect(susp[1]!.status).toBe('fulfilled');
    if (susp[0].status === 'rejected') expect(codigos(susp)[0]).toBe('entregas-solo-lectura');
    await convocatorias.cambiarEstado(admin, e.convocatoriaId, 'reanudar');

    const canc = await Promise.allSettled([enviar(c!, act.id, 0), convocatorias.cambiarEstado(admin, e.convocatoriaId, 'cancelar', 'Error')]);
    expect(codigos(canc).filter((x) => x.startsWith('INESPERADO'))).toEqual([]);
    if (canc[0].status === 'rejected') expect(['no-encontrado', 'entregas-solo-lectura']).toContain(codigos(canc)[0]);
  });

  it('concurrencia: envío y edición del tutor se serializan; bajar intentos nunca deja más intentos que el máximo', async () => {
    const e = await escenario(1);
    const a = await publicada(e, { intentosMaximos: 3 });
    const base2 = { titulo: a.titulo, fechaPublicacion: a.fechaPublicacion.local, fechaVencimiento: a.fechaVencimiento.local };
    const r = await Promise.allSettled([
      enviar(e.estudiantes[0]!, a.id, 0),
      actividades.editar(e.tutor, a.id, dto({ ...base2, intentosMaximos: 1, motivo: 'Bajar intentos' })),
      actividades.editar(e.tutor, a.id, dto({ ...base2, descripcion: 'Texto', intentosMaximos: 3, motivo: 'Aclarar' })),
    ]);
    expect(codigos(r).filter((x) => x.startsWith('INESPERADO'))).toEqual([]);
    const final = await prisma.actividad.findUniqueOrThrow({ where: { id: a.id } });
    const usados = await prisma.intentoEntrega.count({ where: { entrega: { actividadId: a.id } } });
    expect(usados).toBeLessThanOrEqual(final.intentosMaximos);
    const versiones = await prisma.versionActividad.findMany({ where: { actividadId: a.id }, orderBy: { version: 'asc' } });
    expect(versiones.map((v) => v.version)).toEqual(Array.from({ length: final.version }, (_, i) => i + 1)); // sin saltos ni repeticiones
  });

  it('concurrencia: crear una actividad con un conjunto y archivarlo a la vez no dejan un estado incoherente (D-155)', async () => {
    const e = await escenario(0);
    const cj = await conjuntoDe(e, 'manual', 1);
    const r = await Promise.allSettled([actividades.crear(e.tutor, e.asignaturaId, dto({ modalidad: 'grupal', conjuntoId: cj.id })), grupos.archivarConjunto(e.tutor, cj.id)]);
    expect(codigos(r).filter((x) => x.startsWith('INESPERADO'))).toEqual([]);
    expect(r[1]!.status).toBe('fulfilled');
    if (r[0].status === 'rejected') expect(codigos(r)[0]).toBe('conjunto-archivado');
    else expect(await prisma.actividad.count({ where: { asignaturaId: e.asignaturaId } })).toBe(1);
  });

  // ------------------------------------------------------------------------------- endurecimiento de la revisión

  it('D-153: una actividad publicada sin editar no tiene «actualizada»; solo cuenta lo editado ya visible', async () => {
    const e = await escenario(1);
    const est = e.estudiantes[0]!;
    let a = await actividades.crear(e.tutor, e.asignaturaId, dto());
    a = await actividades.agregarAdjunto(e.tutor, a.id, pdf('guia.pdf'), null); // sube la versión, pero en borrador
    a = await actividades.publicar(e.tutor, a.id); // y publicar también
    expect(a.version).toBe(3);
    expect((await entregas.detalleParaEstudiante(est.estudianteId, a.id)).actualizadaEn).toBeNull();
    expect((await miCurso(est.estudianteId, e.cursoId))!.asignaturas[0]!.actividades[0]!.actualizadaEn).toBeNull();
    await new Promise((r) => setTimeout(r, 15));
    await actividades.editar(e.tutor, a.id, dto({ titulo: a.titulo, descripcion: 'Cambio visible', fechaPublicacion: a.fechaPublicacion.local, fechaVencimiento: a.fechaVencimiento.local, motivo: 'Aclaración' }));
    expect((await miCurso(est.estudianteId, e.cursoId))!.asignaturas[0]!.actividades[0]!.actualizadaEn).not.toBeNull();
  });

  it('el retiro de la publicación exige margen y el temporizador no registra «abierta» de lo retirado; efectivoEn de «abierta»', async () => {
    const e = await escenario(0);
    let a = await actividades.crear(e.tutor, e.asignaturaId, dto({ fechaPublicacion: en(30_000), fechaVencimiento: en(DIA) }));
    a = await actividades.publicar(e.tutor, a.id);
    await expect(codigo(actividades.retirarPublicacion(e.tutor, a.id, 'Falta poco'))).resolves.toBe('ya-visible'); // < 1 minuto
    expect(a.permisos.retirarPublicacion).toBe(false);
    let b = await actividades.crear(e.tutor, e.asignaturaId, dto({ fechaPublicacion: en(2 * HORA), fechaVencimiento: en(DIA) }));
    b = await actividades.publicar(e.tutor, b.id);
    b = await actividades.retirarPublicacion(e.tutor, b.id, 'Se retira');
    // Aunque su fecha ya pasara, lo retirado (borrador) no se registra como abierto.
    await prisma.actividad.update({ where: { id: b.id }, data: { fechaPublicacion: new Date(Date.now() - HORA), fechaVencimiento: new Date(Date.now() + HORA), vencimientoVigente: new Date(Date.now() + HORA) } });
    await actividades.registrarDisponibilidad();
    expect((await prisma.cambioDisponibilidadActividad.findMany({ where: { actividadId: b.id } })).map((x) => x.tipo).sort()).toEqual(['publicacion_retirada', 'publicada']);
    // Publicar con la fecha ya pasada: «abierta» queda con el instante de la publicación, no con la fecha programada.
    const antes = Date.now();
    const c = await publicada(e, { fechaPublicacion: en(-2 * HORA) });
    const abierta = await prisma.cambioDisponibilidadActividad.findFirstOrThrow({ where: { actividadId: c.id, tipo: 'abierta' } });
    expect(abierta.efectivoEn.getTime()).toBeGreaterThanOrEqual(antes - 1000);
    // El temporizador, con una programada que llega a su hora, usa la fecha programada.
    const d = await publicada(e, { fechaPublicacion: en(HORA), fechaVencimiento: en(DIA) });
    const fecha = new Date(Date.now() + HORA);
    await prisma.actividad.update({ where: { id: d.id }, data: { fechaPublicacion: new Date(Date.now() - 1000), fechaVencimiento: new Date(Date.now() + HORA), vencimientoVigente: new Date(Date.now() + HORA) } });
    await actividades.registrarDisponibilidad(new Date());
    const publicadaEn = await prisma.cambioDisponibilidadActividad.findFirstOrThrow({ where: { actividadId: d.id, tipo: 'publicada' } });
    const abiertaD = await prisma.cambioDisponibilidadActividad.findFirstOrThrow({ where: { actividadId: d.id, tipo: 'abierta' } });
    expect(abiertaD.efectivoEn.getTime()).toBe(Math.max((await prisma.actividad.findUniqueOrThrow({ where: { id: d.id } })).fechaPublicacion.getTime(), publicadaEn.efectivoEn.getTime()));
    expect(fecha.getTime()).toBeGreaterThan(Date.now());
  });

  it('administración solo consulta: vista de solo lectura, sin permisos y sin listas de escritura (D-133)', async () => {
    const e = await escenario(1);
    const a = await publicada(e);
    const v = await actividades.detalleParaGestion(a.id, undefined);
    expect(v.soloLectura).toBe(true);
    expect(Object.values(v.permisos).every((x) => x === false)).toBe(true);
    const t = await actividades.detalleParaTutor(e.tutor.id, a.id);
    expect(t.soloLectura).toBe(false);
    expect(t.permisos.gestion).toBe(true);
  });

  it('descargas de adjuntos: ids de A con archivo de B, otro curso y coordinador ajeno, siempre 404', async () => {
    const e = await escenario(1);
    const f = await escenario(1, 2, 1);
    let a = await publicada(e);
    let b = await publicada(e);
    a = await actividades.agregarAdjunto(e.tutor, a.id, pdf('a.pdf'), 'Guía A');
    b = await actividades.agregarAdjunto(e.tutor, b.id, pdf('b.pdf'), 'Guía B');
    const adjA = a.adjuntos[0]!.archivoId;
    const adjB = b.adjuntos[0]!.archivoId;
    const quien = { tipo: 'estudiante' } as const;
    await expect(codigo(actividades.adjuntoParaDescargar(e.estudiantes[0]!.estudianteId, a.id, adjB, quien))).resolves.toBe('no-encontrado'); // mezcla
    await expect(codigo(actividades.adjuntoParaDescargar(e.tutor.id, a.id, adjB, { tipo: 'tutor' }))).resolves.toBe('no-encontrado');
    await expect(codigo(actividades.adjuntoParaDescargar(admin.id, a.id, adjB, { tipo: 'gestion' }))).resolves.toBe('no-encontrado');
    await expect(codigo(actividades.adjuntoParaDescargar(f.estudiantes[0]!.estudianteId, a.id, adjA, quien))).resolves.toBe('no-encontrado'); // otro curso
    await expect(codigo(actividades.adjuntoParaDescargar(f.tutor.id, a.id, adjA, { tipo: 'tutor' }))).resolves.toBe('no-encontrado');
    await expect(codigo(actividades.adjuntoParaDescargar(admin.id, a.id, adjA, { tipo: 'gestion', programas: [] }))).resolves.toBe('no-encontrado'); // coordinador ajeno
    const ok = await actividades.adjuntoParaDescargar(e.estudiantes[0]!.estudianteId, a.id, adjA, quien);
    ok.contenido.destroy();
  });

  it('curso Cancelado: administración y coordinador (sus programas) consultan y descargan; tutor y estudiante, 404', async () => {
    const e = await escenario(1);
    const est = e.estudiantes[0]!;
    let a = await publicada(e);
    a = await actividades.agregarAdjunto(e.tutor, a.id, pdf('guia.pdf'), 'Guía');
    const r = await enviar(est, a.id, 0);
    const adj = a.adjuntos[0]!.archivoId;
    const arch = r.intento.archivos[0]!.archivoId;
    await convocatorias.cambiarEstado(admin, e.convocatoriaId, 'cancelar', 'Error');
    for (const programas of [undefined, [base.programaId!]]) {
      await expect(actividades.detalleParaGestion(a.id, programas)).resolves.toMatchObject({ soloLectura: true });
      await expect(actividades.deCursoParaGestion(e.cursoId, programas)).resolves.toBeDefined();
      const resumen = await entregas.resumenDeActividad(a.id, { tipo: 'gestion', programas });
      expect(resumen.actividad.id).toBe(a.id);
      (await actividades.adjuntoParaDescargar(admin.id, a.id, adj, { tipo: 'gestion', programas })).contenido.destroy();
      (await entregas.archivoDeIntento(admin.id, r.intento.id, arch, { tipo: 'gestion', programas })).contenido.destroy();
    }
    await expect(codigo(actividades.adjuntoParaDescargar(e.tutor.id, a.id, adj, { tipo: 'tutor' }))).resolves.toBe('no-encontrado');
    await expect(codigo(entregas.archivoDeIntento(e.tutor.id, r.intento.id, arch, { tipo: 'tutor' }))).resolves.toBe('no-encontrado');
    await expect(codigo(actividades.adjuntoParaDescargar(est.estudianteId, a.id, adj, { tipo: 'estudiante' }))).resolves.toBe('no-encontrado');
    await expect(codigo(entregas.archivoDeIntento(est.estudianteId, r.intento.id, arch, { tipo: 'estudiante' }))).resolves.toBe('no-encontrado');
    await expect(codigo(entregas.resumenDeActividad(a.id, { tipo: 'tutor', usuarioId: e.tutor.id }))).resolves.toBe('no-encontrado');
  });

  it('totales sobre los mismos sujetos y detalle de una entrega cuyo sujeto ya no figura (retirado, grupo archivado)', async () => {
    const e = await escenario(3);
    const [a, b, c] = e.estudiantes;
    const ind = await publicada(e);
    const ra = await enviar(a!, ind.id, 0);
    await enviar(b!, ind.id, 0);
    let lista = await actividades.deAsignaturaParaTutor(e.tutor.id, e.asignaturaId);
    expect(lista.actividades.find((x) => x.id === ind.id)).toMatchObject({ entregaron: 2, esperados: 3 });
    await matriculas.retirar(admin, a!.matriculaId, 'Retiro de prueba');
    lista = await actividades.deAsignaturaParaTutor(e.tutor.id, e.asignaturaId);
    expect(lista.actividades.find((x) => x.id === ind.id)).toMatchObject({ entregaron: 1, esperados: 2 }); // el retirado ya no cuenta en ninguno
    const entregaA = (await prisma.entrega.findFirstOrThrow({ where: { actividadId: ind.id, matriculaId: a!.matriculaId } })).id;
    const det = await entregas.detalleDeEntrega(entregaA, { tipo: 'tutor', usuarioId: e.tutor.id });
    expect(det.entrega.sujeto).toMatchObject({ tipo: 'estudiante', retirado: true, grupoArchivado: false, intentosUsados: 1 });
    expect(det.entrega.intentos[0]!.id).toBe(ra.intento.id);
    const resumen = await entregas.resumenDeActividad(ind.id, { tipo: 'tutor', usuarioId: e.tutor.id });
    expect(resumen.totales).toEqual({ esperados: 2, entregaron: 1, faltan: 1 });
    expect(resumen.sujetos.every((s) => s.retirado === false && s.grupoArchivado === false)).toBe(true);

    // Grupo archivado después de entregar.
    const cj = await conjuntoDe(e, 'manual', 2);
    const [g1, g2] = cj.grupos.map((g) => g.id);
    await grupos.asignar(e.tutor, g1!, { matriculaId: b!.matriculaId });
    await grupos.asignar(e.tutor, g2!, { matriculaId: c!.matriculaId });
    const gru = await publicada(e, { modalidad: 'grupal', conjuntoId: cj.id });
    await enviar(b!, gru.id, 0);
    const pert = (await prisma.pertenenciaGrupo.findFirstOrThrow({ where: { matriculaId: b!.matriculaId, fechaFin: null } })).id;
    await grupos.quitar(e.tutor, pert, 'Sale del grupo');
    await grupos.archivarGrupo(e.tutor, g1!);
    const entregaG = (await prisma.entrega.findFirstOrThrow({ where: { actividadId: gru.id } })).id;
    const detG = await entregas.detalleDeEntrega(entregaG, { tipo: 'tutor', usuarioId: e.tutor.id });
    expect(detG.entrega.sujeto).toMatchObject({ tipo: 'grupo', grupoArchivado: true, intentosUsados: 1 });
    const lg = (await actividades.deAsignaturaParaTutor(e.tutor.id, e.asignaturaId)).actividades.find((x) => x.id === gru.id);
    expect(lg).toMatchObject({ entregaron: 0, esperados: 1 }); // el grupo archivado ya no cuenta (ni entre los esperados ni entre los que entregaron)
  });

  it('la base protege: registro sin borrado, adjuntos coherentes e inmutables, fotografía solo de integrantes del grupo de la entrega', async () => {
    const e = await escenario(2);
    const [a, b] = e.estudiantes;
    let act = await publicada(e);
    act = await actividades.agregarAdjunto(e.tutor, act.id, pdf('g.pdf'), 'Guía');
    const cambio = await prisma.cambioDisponibilidadActividad.findFirstOrThrow({ where: { actividadId: act.id } });
    await expect(prisma.cambioDisponibilidadActividad.delete({ where: { id: cambio.id } })).rejects.toThrow(/no se borra/);
    const adjunto = await prisma.archivoActividad.findFirstOrThrow({ where: { actividadId: act.id } });
    await expect(prisma.archivoActividad.update({ where: { id: adjunto.id }, data: { vigente: false } })).rejects.toThrow(); // vigente ⇔ sin retiro
    await expect(prisma.archivoActividad.update({ where: { id: adjunto.id }, data: { retiradoEn: new Date() } })).rejects.toThrow();
    await expect(prisma.archivoActividad.update({ where: { id: adjunto.id }, data: { vigente: false, retiradoEn: new Date() } })).resolves.toBeDefined();
    const otra = await publicada(e);
    await expect(prisma.archivoActividad.update({ where: { id: adjunto.id }, data: { actividadId: otra.id } })).rejects.toThrow(/no cambia/);

    const cj = await conjuntoDe(e, 'manual', 2);
    const [g1, g2] = cj.grupos.map((g) => g.id);
    await grupos.asignar(e.tutor, g1!, { matriculaId: a!.matriculaId });
    await grupos.asignar(e.tutor, g2!, { matriculaId: b!.matriculaId });
    const gru = await publicada(e, { modalidad: 'grupal', conjuntoId: cj.id });
    const r = await enviar(a!, gru.id, 0);
    const deB = await prisma.pertenenciaGrupo.findFirstOrThrow({ where: { matriculaId: b!.matriculaId, fechaFin: null } });
    const deA = await prisma.pertenenciaGrupo.findFirstOrThrow({ where: { matriculaId: a!.matriculaId, fechaFin: null } });
    const integrante = (data: object) => prisma.integranteIntento.create({ data: { intentoId: r.intento.id, ...data } as never });
    await expect(integrante({ pertenenciaId: deB.id, matriculaId: b!.matriculaId, estudianteId: b!.estudianteId })).rejects.toThrow(/no es del grupo/); // otro grupo
    await expect(integrante({ pertenenciaId: deB.id, matriculaId: a!.matriculaId, estudianteId: a!.estudianteId })).rejects.toThrow(); // matrícula ≠ pertenencia (clave compuesta)
    expect(deA.matriculaId).toBe(a!.matriculaId);
  });

  // ------------------------------------------------------------------------------- calificación (fase B, D-160…D-167)

  /** Lleva el vencimiento al pasado sin tocar los intentos (la regla `enviado_en < plazo_aplicado` ya se cumplió al enviar). */
  const vencer = (actividadId: string) => prisma.actividad.update({ where: { id: actividadId }, data: { fechaVencimiento: new Date(Date.now() - 1000), vencimientoVigente: new Date(Date.now() - 1000), fechaPublicacion: new Date(Date.now() - 2 * DIA) } });

  it('calificar individual: intento que cuenta, borrador sin motivo, publicar y luego motivo obligatorio; el estudiante solo ve lo publicado (D-161, D-164)', async () => {
    const e = await escenario(2, 10);
    const [a, b] = e.estudiantes;
    const act = await publicada(e, { intentosMaximos: 3 });
    const r1 = await enviar(a!, act.id, 0);
    const r2 = await enviar(a!, act.id, 1);
    const entregaId = (await prisma.entrega.findFirstOrThrow({ where: { actividadId: act.id, matriculaId: a!.matriculaId } })).id;

    // Otro tutor no alcanza la entrega; el intento debe ser de esta entrega; nota con 3 decimales, 400.
    await expect(codigo(calificaciones.calificar(e.otroTutor, entregaId, { intentoId: r2.intento.id, nota: 80 }))).resolves.toBe('no-encontrado');
    await expect(codigo(calificaciones.calificar(e.tutor, entregaId, { intentoId: 'otro', nota: 80 }))).resolves.toBe('intento-invalido');
    await expect(codigo(calificaciones.calificar(e.tutor, entregaId, { intentoId: r2.intento.id, nota: 80.555 }))).resolves.toBe('nota-invalida');

    let c = await calificaciones.calificar(e.tutor, entregaId, { intentoId: r2.intento.id, nota: 80, retroalimentacion: 'Buen trabajo' });
    expect(c).toMatchObject({ nota: 80, intentoNumero: 2, sinEntrega: false, retroalimentacion: 'Buen trabajo', hayIntentoPosterior: false });
    // Antes de publicar: cambiar la nota no exige motivo; cambiar el intento, sí (D-164).
    c = await calificaciones.calificar(e.tutor, entregaId, { intentoId: r2.intento.id, nota: 82.5, retroalimentacion: 'Buen trabajo' });
    expect(c.nota).toBe(82.5);
    await expect(codigo(calificaciones.calificar(e.tutor, entregaId, { intentoId: r1.intento.id, nota: 82.5 }))).resolves.toBe('motivo-obligatorio');
    // El estudiante todavía no ve nada.
    expect((await entregas.detalleParaEstudiante(a!.estudianteId, act.id)).calificacion).toBeNull();
    expect((await miCurso(a!.estudianteId, e.cursoId))!.asignaturas[0]!.actividades[0]!.nota).toBeNull();

    // Publicar (D-161): una sola vez; después cambiar la nota exige motivo.
    await calificaciones.publicar(e.tutor, act.id);
    await expect(codigo(calificaciones.publicar(e.tutor, act.id))).resolves.toBe('calificaciones-ya-publicadas');
    const vista = await entregas.detalleParaEstudiante(a!.estudianteId, act.id);
    expect(vista.calificacion).toMatchObject({ nota: 82.5, intentoNumero: 2, retroalimentacion: 'Buen trabajo', ajustada: false });
    expect((await miCurso(a!.estudianteId, e.cursoId))!.asignaturas[0]!.actividades[0]!.nota).toBe(82.5);
    await expect(codigo(calificaciones.calificar(e.tutor, entregaId, { intentoId: r2.intento.id, nota: 90, retroalimentacion: 'Buen trabajo' }))).resolves.toBe('motivo-obligatorio');
    c = await calificaciones.calificar(e.tutor, entregaId, { intentoId: r2.intento.id, nota: 90, retroalimentacion: 'Buen trabajo', motivo: 'Revisión del ensayo' });
    expect(c.historial.map((h) => h.tipo)).toEqual(['nota_modificada', 'nota_modificada', 'calificada']);
    expect(c.historial[0]).toMatchObject({ motivo: 'Revisión del ensayo', detalle: 'Nota 82,5 → 90' });

    // Penalización (§10.6): con motivo; la resultante nunca baja de 0; se guarda la original.
    c = await calificaciones.penalizar(e.tutor, entregaId, { puntos: 15.25, motivo: 'Entrega fuera del acuerdo' });
    expect(c).toMatchObject({ notaOriginal: 90, penalizacion: 15.25, nota: 74.75, motivoPenalizacion: 'Entrega fuera del acuerdo' });
    c = await calificaciones.calificar(e.tutor, entregaId, { intentoId: r2.intento.id, nota: 10, retroalimentacion: 'Buen trabajo', motivo: 'Corrección' });
    expect(c).toMatchObject({ notaOriginal: 10, penalizacion: 15.25, nota: 0 });
    c = await calificaciones.penalizar(e.tutor, entregaId, { puntos: 0, motivo: 'Se retira la penalización' });
    expect(c).toMatchObject({ penalizacion: 0, nota: 10, motivoPenalizacion: null });
    // Individual: no hay ajustes.
    await expect(codigo(calificaciones.ajustar(e.tutor, entregaId, a!.matriculaId, { nota: 50, justificacion: 'x y z' }))).resolves.toBe('ajuste-solo-grupal');

    // Por revisar: B no entregó (no aparece); A ya está calificada. Un intento nuevo de A la vuelve a poner por revisar.
    expect((await calificaciones.porRevisar(e.tutor.id)).entregas.some((x) => x.entregaId === entregaId)).toBe(false);
    await enviar(a!, act.id, 2);
    const pendientes = (await calificaciones.porRevisar(e.tutor.id)).entregas.filter((x) => x.entregaId === entregaId);
    expect(pendientes).toEqual([expect.objectContaining({ motivo: 'intento-posterior', intentos: 3 })]);
    expect((await calificaciones.detalleDeEntrega(entregaId))!.hayIntentoPosterior).toBe(true);

    // «Sin entrega» solo tras el vencimiento (D-162), y no a quien entregó.
    await expect(codigo(calificaciones.registrarSinEntrega(e.tutor, act.id, { todos: true }))).resolves.toBe('actividad-abierta');
    await vencer(act.id);
    await expect(codigo(calificaciones.registrarSinEntrega(e.tutor, act.id, { matriculaId: a!.matriculaId }))).resolves.toBe('ya-entrego');
    expect(await calificaciones.registrarSinEntrega(e.tutor, act.id, { todos: true })).toEqual({ registradas: 1, omitidas: 1 });
    expect(await calificaciones.registrarSinEntrega(e.tutor, act.id, { todos: true })).toEqual({ registradas: 0, omitidas: 2 });
    const vistaB = await entregas.detalleParaEstudiante(b!.estudianteId, act.id);
    expect(vistaB.calificacion).toMatchObject({ nota: 0, sinEntrega: true, intentoNumero: null }); // ya publicadas: se ve al momento
    const resumen = await entregas.resumenDeActividad(act.id, { tipo: 'tutor', usuarioId: e.tutor.id });
    expect(resumen.sujetos.map((s) => [s.estado, s.calificacion?.nota, s.calificacion?.sinEntrega])).toEqual(
      expect.arrayContaining([['entregada', 10, false], ['vencida', 0, true]]),
    );
    expect(resumen.calificaciones).toMatchObject({ calificadas: 2, puedeCalificar: true, puedePublicar: false, puedeRegistrarSinEntrega: true });
    expect(await auditorias('calificacion.publicadas', act.id)).toBe(1);
  });

  it('grupal: la nota se aplica a la fotografía, ajustes individuales y D-160 (conserva la del grupo anterior)', async () => {
    const e = await escenario(3, 20);
    const [a, b, c] = e.estudiantes;
    const cj = await conjuntoDe(e, 'manual', 2);
    const [g1, g2] = cj.grupos.map((g) => g.id);
    await grupos.asignar(e.tutor, g1!, { matriculaId: a!.matriculaId });
    await grupos.asignar(e.tutor, g1!, { matriculaId: b!.matriculaId });
    await grupos.asignar(e.tutor, g2!, { matriculaId: c!.matriculaId });
    const act = await publicada(e, { modalidad: 'grupal', conjuntoId: cj.id, intentosMaximos: 2 });
    const r1 = await enviar(a!, act.id, 0);
    // B se va al grupo 2 y el grupo 2 entrega con B en su fotografía.
    const pertB = (await prisma.pertenenciaGrupo.findFirstOrThrow({ where: { matriculaId: b!.matriculaId, fechaFin: null } })).id;
    await grupos.mover(e.tutor, pertB, { grupoDestinoId: g2!, motivo: 'Reubicación' });
    const r2 = await enviar(c!, act.id, 0);
    const e1 = (await prisma.entrega.findFirstOrThrow({ where: { actividadId: act.id, grupoId: g1 } })).id;
    const e2 = (await prisma.entrega.findFirstOrThrow({ where: { actividadId: act.id, grupoId: g2 } })).id;

    let c1 = await calificaciones.calificar(e.tutor, e1, { intentoId: r1.intento.id, nota: 90 });
    expect(c1.integrantes.map((x) => [x.matriculaId, x.nota])).toEqual(expect.arrayContaining([[a!.matriculaId, 90], [b!.matriculaId, 90]]));
    await calificaciones.calificar(e.tutor, e2, { intentoId: r2.intento.id, nota: 60 });
    // Ajuste de A (D-167): con justificación; si cambia la nota del grupo, el ajuste se mantiene.
    await expect(codigo(calificaciones.ajustar(e.tutor, e1, c!.matriculaId, { nota: 50, justificacion: 'No participó' }))).resolves.toBe('no-encontrado');
    c1 = await calificaciones.ajustar(e.tutor, e1, a!.matriculaId, { nota: 75, justificacion: 'Participación parcial' });
    c1 = await calificaciones.calificar(e.tutor, e1, { intentoId: r1.intento.id, nota: 95 });
    expect(c1.ajustes).toBe(1);
    expect(c1.integrantes.find((x) => x.matriculaId === a!.matriculaId)).toMatchObject({ nota: 75, notaAjustada: 75, justificacion: 'Participación parcial' });
    expect(c1.integrantes.find((x) => x.matriculaId === b!.matriculaId)).toMatchObject({ nota: 95, notaAjustada: null });

    await calificaciones.publicar(e.tutor, act.id);
    expect((await entregas.detalleParaEstudiante(a!.estudianteId, act.id)).calificacion).toMatchObject({ nota: 75, ajustada: true, grupoNombre: 'Grupo 1' });
    // D-160: B figura en las dos fotografías y conserva la del grupo anterior (la que se envió primero).
    expect((await entregas.detalleParaEstudiante(b!.estudianteId, act.id)).calificacion).toMatchObject({ nota: 95, grupoNombre: 'Grupo 1' });
    expect((await entregas.detalleParaEstudiante(c!.estudianteId, act.id)).calificacion).toMatchObject({ nota: 60, grupoNombre: 'Grupo 2' });
    // Quitar el ajuste también exige justificación y queda en el historial.
    c1 = await calificaciones.ajustar(e.tutor, e1, a!.matriculaId, { nota: null, justificacion: 'Se revisó la participación' });
    expect(c1.historial[0]).toMatchObject({ tipo: 'ajuste_individual', motivo: 'Se revisó la participación' });
    expect((await entregas.detalleParaEstudiante(a!.estudianteId, act.id)).calificacion).toMatchObject({ nota: 95, ajustada: false });
  });

  it('retroalimentación con archivos: hasta 5, motivo tras publicar; el estudiante descarga solo lo publicado y lo suyo', async () => {
    const e = await escenario(2, 30);
    const [a, b] = e.estudiantes;
    const act = await publicada(e);
    const r = await enviar(a!, act.id, 0);
    const entregaId = (await prisma.entrega.findFirstOrThrow({ where: { actividadId: act.id, matriculaId: a!.matriculaId } })).id;
    await expect(codigo(calificaciones.agregarArchivo(e.tutor, entregaId, pdf('corregido.pdf'), null))).resolves.toBe('sin-calificacion');
    await calificaciones.calificar(e.tutor, entregaId, { intentoId: r.intento.id, nota: 70 });
    let c = await calificaciones.agregarArchivo(e.tutor, entregaId, pdf('corregido.pdf'), null);
    const archivoId = c.archivos[0]!.archivoId;
    // Sin publicar: el estudiante no descarga.
    await expect(codigo(calificaciones.archivoParaDescargar(a!.estudianteId, c.id, archivoId, { tipo: 'estudiante' }))).resolves.toBe('no-encontrado');
    await calificaciones.publicar(e.tutor, act.id);
    await expect(calificaciones.archivoParaDescargar(a!.estudianteId, c.id, archivoId, { tipo: 'estudiante' }).then((x) => { x.contenido.destroy(); })).resolves.toBeUndefined();
    // D-313: la persona dueña no audita; la gestión sí; en cuarentena, 404.
    expect(await auditorias('archivo.descargado', archivoId)).toBe(0);
    (await calificaciones.archivoParaDescargar(admin.id, c.id, archivoId, { tipo: 'gestion', programas: undefined })).contenido.destroy();
    expect(await auditorias('archivo.descargado', archivoId)).toBe(1);
    await prisma.archivo.update({ where: { id: archivoId }, data: { estado: 'en_cuarentena' } });
    await expect(codigo(calificaciones.archivoParaDescargar(a!.estudianteId, c.id, archivoId, { tipo: 'estudiante' }))).resolves.toBe('no-encontrado');
    await expect(codigo(calificaciones.archivoParaDescargar(admin.id, c.id, archivoId, { tipo: 'gestion', programas: undefined }))).resolves.toBe('no-encontrado');
    await prisma.archivo.update({ where: { id: archivoId }, data: { estado: 'activo' } });
    await expect(codigo(calificaciones.archivoParaDescargar(b!.estudianteId, c.id, archivoId, { tipo: 'estudiante' }))).resolves.toBe('no-encontrado');
    await expect(codigo(calificaciones.archivoParaDescargar(e.otroTutor.id, c.id, archivoId, { tipo: 'tutor' }))).resolves.toBe('no-encontrado');
    // Tras publicar: motivo obligatorio para agregar o quitar; quitar no borra (el tutor ve el historial).
    await expect(codigo(calificaciones.agregarArchivo(e.tutor, entregaId, pdf('otro.pdf'), null))).resolves.toBe('motivo-obligatorio');
    for (let i = 0; i < 4; i += 1) c = await calificaciones.agregarArchivo(e.tutor, entregaId, pdf(`extra${i}.pdf`), 'Material adicional');
    await expect(codigo(calificaciones.agregarArchivo(e.tutor, entregaId, pdf('sexto.pdf'), 'Material adicional'))).resolves.toBe('demasiados-archivos');
    c = await calificaciones.quitarArchivo(e.tutor, entregaId, archivoId, 'Versión equivocada');
    expect(c.archivos.find((x) => x.archivoId === archivoId)).toMatchObject({ vigente: false });
    expect((await entregas.detalleParaEstudiante(a!.estudianteId, act.id)).calificacion!.archivos).toHaveLength(4);
    await expect(codigo(calificaciones.archivoParaDescargar(a!.estudianteId, c.id, archivoId, { tipo: 'estudiante' }))).resolves.toBe('no-encontrado');
  });

  it('estado del curso (D-166): Suspendido solo consulta; Finalizado califica; Cancelado sin acceso del tutor', async () => {
    const e = await escenario(1, 40);
    const [a] = e.estudiantes;
    const act = await publicada(e);
    const r = await enviar(a!, act.id, 0);
    const entregaId = (await prisma.entrega.findFirstOrThrow({ where: { actividadId: act.id } })).id;
    await prisma.convocatoria.update({ where: { id: e.convocatoriaId }, data: { estado: 'suspendida', estadoAnterior: 'en_curso' } });
    await expect(codigo(calificaciones.calificar(e.tutor, entregaId, { intentoId: r.intento.id, nota: 80 }))).resolves.toBe('calificaciones-solo-lectura');
    expect((await entregas.resumenDeActividad(act.id, { tipo: 'tutor', usuarioId: e.tutor.id })).calificaciones).toMatchObject({ puedeCalificar: false });
    await prisma.convocatoria.update({ where: { id: e.convocatoriaId }, data: { estado: 'en_curso', estadoAnterior: null } });
    await convocatorias.cambiarEstado(admin, e.convocatoriaId, 'cerrar');
    await expect(calificaciones.calificar(e.tutor, entregaId, { intentoId: r.intento.id, nota: 80 })).resolves.toMatchObject({ nota: 80 });
    // Cancelado (D-159): el tutor ya no alcanza la entrega.
    const e2 = await escenario(1, 45);
    const act2 = await publicada(e2);
    const r2 = await enviar(e2.estudiantes[0]!, act2.id, 0);
    const entrega2 = (await prisma.entrega.findFirstOrThrow({ where: { actividadId: act2.id } })).id;
    await convocatorias.cambiarEstado(admin, e2.convocatoriaId, 'cancelar', 'Error');
    await expect(codigo(calificaciones.calificar(e2.tutor, entrega2, { intentoId: r2.intento.id, nota: 85 }))).resolves.toBe('no-encontrado');
  });

  it('concurrencia: dos calificaciones a la vez de la misma entrega dejan versiones consecutivas; publicar no se duplica', async () => {
    const e = await escenario(1, 70);
    const [a] = e.estudiantes;
    const act = await publicada(e);
    const r = await enviar(a!, act.id, 0);
    const entregaId = (await prisma.entrega.findFirstOrThrow({ where: { actividadId: act.id } })).id;
    const res = await Promise.allSettled([70, 71, 72, 73].map((nota) => calificaciones.calificar(e.tutor, entregaId, { intentoId: r.intento.id, nota })));
    expect(codigos(res)).toEqual(['ok', 'ok', 'ok', 'ok']);
    const versiones = await prisma.versionCalificacion.findMany({ where: { calificacion: { entregaId } }, orderBy: { version: 'asc' }, select: { version: true } });
    expect(versiones.map((v) => v.version)).toEqual([1, 2, 3, 4]);
    expect(await prisma.calificacion.count({ where: { entregaId } })).toBe(1);
    const pub = await Promise.allSettled([calificaciones.publicar(e.tutor, act.id), calificaciones.publicar(e.tutor, act.id)]);
    expect(codigos(pub).sort()).toEqual(['calificaciones-ya-publicadas', 'ok']);
  });

  it('la base protege la calificación: notas, penalización con motivo, «Sin entrega» coherente, historial inmutable', async () => {
    const e = await escenario(1, 60);
    const [a] = e.estudiantes;
    const act = await publicada(e);
    const r = await enviar(a!, act.id, 0);
    const entregaId = (await prisma.entrega.findFirstOrThrow({ where: { actividadId: act.id } })).id;
    const c = await calificaciones.calificar(e.tutor, entregaId, { intentoId: r.intento.id, nota: 80 });
    await expect(prisma.calificacion.update({ where: { id: c.id }, data: { nota: 50 } })).rejects.toThrow(); // nota ≠ original − penalización
    await expect(prisma.calificacion.update({ where: { id: c.id }, data: { penalizacion: 5, nota: 75 } })).rejects.toThrow(); // sin motivo
    await expect(prisma.calificacion.update({ where: { id: c.id }, data: { sinEntrega: true } })).rejects.toThrow(); // con intento
    await expect(prisma.calificacion.update({ where: { id: c.id }, data: { notaOriginal: 101, nota: 101 } })).rejects.toThrow();
    await expect(prisma.versionCalificacion.updateMany({ where: { calificacionId: c.id }, data: { motivo: 'x' } })).rejects.toThrow(/no se modifica/);
    await expect(prisma.versionCalificacion.deleteMany({ where: { calificacionId: c.id } })).rejects.toThrow(/no se borra/);
    await expect(prisma.calificacion.delete({ where: { id: c.id } })).rejects.toThrow(/no se borra/);
    await expect(prisma.integranteCalificacion.updateMany({ where: { calificacionId: c.id }, data: { notaAjustada: 50, justificacion: 'x' } })).rejects.toThrow(/individual/);
  });
});

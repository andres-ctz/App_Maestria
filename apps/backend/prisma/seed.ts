/**
 * Datos ficticios para el desarrollo local (D-008). Coinciden con las cuentas de
 * demostración del frontend (`apps/frontend/lib/mock-data.ts`).
 *
 * - Cédulas 99########, teléfonos +593 y correos con dominio .example.
 * - Contraseña: si existe SEED_CONTRASENA_DEMO en el .env local (no versionado), todas las cuentas
 *   ficticias la reciben con hash Argon2id. Si no existe, quedan sin contraseña y no pueden iniciar sesión.
 *   Nunca se escribe una contraseña en el repositorio.
 * - Idempotente: se puede ejecutar varias veces sin duplicar registros.
 *
 * Uso: `pnpm prisma:seed` (desde apps/backend, con la base levantada y migrada).
 */
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, resolve } from 'node:path';
import dotenv from 'dotenv';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, type Rol, type EstadoUsuario } from '../src/generated/prisma/client.js';
import { cumplePoliticaContrasena, hashContrasena } from '../src/auth/credenciales.js';
import { formatearCodigo, generarComprobante, nuevoCodigo } from '../src/matriculas/comprobante.js';

dotenv.config({ path: '../../.env' });
dotenv.config({ path: '.env', override: true });

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('Falta DATABASE_URL. Copia .env.example a .env en la raíz del repositorio.');
}
if (process.env.NODE_ENV === 'production') {
  throw new Error('El seed de datos ficticios no se ejecuta en producción.');
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString, options: '-c TimeZone=UTC' }) /* ver OPCIONES_SESION_PG en src/prisma/prisma.service.ts */ });

interface UsuarioFicticio {
  cedula: string;
  nombres: string;
  apellidos: string;
  correo: string;
  telefono: string;
  roles: Rol[];
  estado?: EstadoUsuario;
  protegida?: boolean;
}

const usuarios: UsuarioFicticio[] = [
  { cedula: '9900000001', nombres: 'Ricardo', apellidos: 'Salazar', correo: 'rsalazar@posgrado.example', telefono: '+593990000001', roles: ['administrador'], protegida: true },
  { cedula: '9900000002', nombres: 'Verónica', apellidos: 'Andrade', correo: 'vandrade@posgrado.example', telefono: '+593990000002', roles: ['administrador'], protegida: true },
  { cedula: '9900000003', nombres: 'Marisol', apellidos: 'Herrera', correo: 'mherrera@posgrado.example', telefono: '+593990000003', roles: ['coordinador'] },
  { cedula: '9900000004', nombres: 'Fernando', apellidos: 'Rojas', correo: 'frojas@posgrado.example', telefono: '+593990000004', roles: ['coordinador'] },
  { cedula: '9900000005', nombres: 'Jorge', apellidos: 'Paredes', correo: 'jparedes@posgrado.example', telefono: '+593990000005', roles: ['tutor', 'coordinador'] },
  { cedula: '9900000006', nombres: 'Lucía', apellidos: 'Quishpe', correo: 'lquishpe@posgrado.example', telefono: '+593990000006', roles: ['tutor'] },
  { cedula: '9900000007', nombres: 'Andrés', apellidos: 'Villacís', correo: 'avillacis@posgrado.example', telefono: '+593990000007', roles: ['tutor'] },
  { cedula: '9900000008', nombres: 'Carla', apellidos: 'Benítez', correo: 'cbenitez@posgrado.example', telefono: '+593990000008', roles: ['tutor'], estado: 'inactivo' },
  { cedula: '9900000009', nombres: 'Valeria', apellidos: 'Gutiérrez Ramos', correo: 'valeria.gutierrez@correo.example', telefono: '+593990000009', roles: ['postulante'] },
  { cedula: '9900000010', nombres: 'Isabella', apellidos: 'Chávez Rojas', correo: 'isabella.chavez@correo.example', telefono: '+593990000010', roles: ['postulante'] },
];

async function main(): Promise<void> {
  const contrasenaDemo = process.env.SEED_CONTRASENA_DEMO?.trim();
  if (contrasenaDemo && !cumplePoliticaContrasena(contrasenaDemo)) {
    throw new Error('SEED_CONTRASENA_DEMO no cumple la política: 8 caracteres, mayúsculas, minúsculas y números.');
  }
  const contrasenaHash = contrasenaDemo ? await hashContrasena(contrasenaDemo) : null;

  for (const u of usuarios) {
    const datos = {
      tipoIdentificacion: 'cedula' as const,
      numeroIdentificacion: u.cedula,
      nombres: u.nombres,
      apellidos: u.apellidos,
      telefono: u.telefono,
      estado: u.estado ?? 'activo',
      protegida: u.protegida ?? false,
      // Las cuentas del seed se consideran verificadas para poder probar el inicio de sesión.
      correoVerificadoEn: new Date(),
      contrasenaHash,
    };

    const usuario = await prisma.usuario.upsert({
      where: { correo: u.correo },
      create: { ...datos, correo: u.correo },
      update: datos,
    });

    await prisma.usuarioRol.createMany({
      data: u.roles.map((rol) => ({ usuarioId: usuario.id, rol })),
      skipDuplicates: true,
    });
  }


  await sembrarEstructuraInstitucional();
  await sembrarConfiguracionInstitucional();
  await sembrarConvocatorias();
  await sembrarMatricula();
  await sembrarGrupos();

  const total = await prisma.usuario.count();
  console.log(
    `Seed completado: ${total} usuarios ficticios ${contrasenaHash ? 'con' : 'sin'} contraseña de demostración.`,
  );
}

/**
 * Configuración institucional (§3, D-373): la demostración parte confirmada y con contacto ficticio. Solo se completa una fila aún sin
 * confirmar: volver a sembrar no pisa lo que un administrador ya guardó.
 */
async function sembrarConfiguracionInstitucional(): Promise<void> {
  await prisma.configuracionInstitucional.updateMany({
    where: { id: 'institucion', confirmadaEn: null },
    data: { correoContacto: 'contacto@posgrado.example', telefonoContacto: '+593 2 000 0000', confirmadaEn: new Date() },
  });
}

/**
 * Facultades, programas y períodos de ejemplo (§4), los mismos programas que usan las pantallas del
 * frontend. Asignaciones de coordinadores (§2.4): Marisol Herrera en Gestión Pública y Educación
 * Superior, Fernando Rojas en Ingeniería de Software y Jorge Paredes en Salud Pública.
 */
async function sembrarEstructuraInstitucional(): Promise<void> {
  const facultades = [
    { codigo: 'FCS', nombre: 'Facultad de Ciencias Sociales' },
    { codigo: 'FED', nombre: 'Facultad de Educación' },
    { codigo: 'FIN', nombre: 'Facultad de Ingeniería' },
    { codigo: 'FCSA', nombre: 'Facultad de Ciencias de la Salud' },
  ];
  const idFacultad: Record<string, string> = {};
  for (const f of facultades) {
    const fila = await prisma.facultad.upsert({ where: { codigo: f.codigo }, create: f, update: { nombre: f.nombre }, select: { id: true } });
    idFacultad[f.codigo] = fila.id;
  }

  const periodos = [
    { codigo: '2026-I', nombre: 'Período 2026-I', fechaInicio: new Date('2026-03-02T00:00:00Z'), fechaFin: new Date('2026-08-28T00:00:00Z') },
    { codigo: '2026-II', nombre: 'Período 2026-II', fechaInicio: new Date('2026-09-07T00:00:00Z'), fechaFin: new Date('2027-02-26T00:00:00Z') },
  ];
  const idPeriodo: Record<string, string> = {};
  for (const pe of periodos) {
    const fila = await prisma.periodoAcademico.upsert({ where: { codigo: pe.codigo }, create: pe, update: {}, select: { id: true } });
    idPeriodo[pe.codigo] = fila.id;
  }

  const programas = [
    { codigo: 'MGP', nombre: 'Maestría en Gestión Pública', facultad: 'FCS', modalidad: 'hibrida' as const, duracionValor: 18, coordinador: 'jparedes@posgrado.example' },
    { codigo: 'MES', nombre: 'Maestría en Educación Superior', facultad: 'FED', modalidad: 'virtual' as const, duracionValor: 3, coordinador: 'mherrera@posgrado.example' },
    { codigo: 'MIS', nombre: 'Maestría en Ingeniería de Software', facultad: 'FIN', modalidad: 'presencial' as const, duracionValor: 24, coordinador: 'frojas@posgrado.example' },
    { codigo: 'MSP', nombre: 'Maestría en Salud Pública', facultad: 'FCSA', modalidad: 'hibrida' as const, duracionValor: 18, coordinador: 'jparedes@posgrado.example' },
  ];
  // Marisol coordina también Gestión Pública.
  const asignacionesExtra = [{ programa: 'MGP', coordinador: 'mherrera@posgrado.example' }];

  const admin = await prisma.usuario.findUnique({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } });
  if (!admin) return;

  const idPrograma: Record<string, string> = {};
  for (const pr of programas) {
    const datos = {
      nombre: pr.nombre,
      facultadId: idFacultad[pr.facultad],
      modalidad: pr.modalidad,
      duracionValor: pr.duracionValor,
      duracionUnidad: pr.codigo === 'MES' ? ('periodos' as const) : ('meses' as const),
      descripcion: `Programa de ejemplo para el entorno local: ${pr.nombre}.`,
    };
    const fila = await prisma.programa.upsert({ where: { codigo: pr.codigo }, create: { codigo: pr.codigo, ...datos }, update: datos, select: { id: true } });
    idPrograma[pr.codigo] = fila.id;
    for (const periodoId of Object.values(idPeriodo)) {
      await prisma.programaPeriodo.upsert({
        where: { programaId_periodoId: { programaId: fila.id, periodoId } },
        create: { programaId: fila.id, periodoId, asignadoPorId: admin.id },
        update: {},
      });
    }
  }

  const asignaciones = [...programas.map((p) => ({ programa: p.codigo, coordinador: p.coordinador })), ...asignacionesExtra];
  for (const a of asignaciones) {
    const coordinador = await prisma.usuario.findUnique({ where: { correo: a.coordinador }, select: { id: true } });
    if (!coordinador) continue;
    const vigente = await prisma.asignacionCoordinador.findFirst({
      where: { coordinadorId: coordinador.id, programaId: idPrograma[a.programa], estado: { not: 'finalizada' } },
      select: { id: true },
    });
    if (!vigente) {
      await prisma.asignacionCoordinador.create({
        data: { coordinadorId: coordinador.id, programaId: idPrograma[a.programa], asignadoPorId: admin.id, motivo: 'Datos de ejemplo' },
      });
    }
  }
}

/**
 * Tipos de documento (D-023) y tres convocatorias de ejemplo del período 2026-II: una abierta, una
 * programada y una en borrador. Las fechas son ficticias; los estados automáticos los ajusta el backend.
 */
async function sembrarConvocatorias(): Promise<void> {
  const tipos = [
    { codigo: 'CEDULA', nombre: 'Documento de identidad', descripcion: 'Cédula o pasaporte vigente, por ambos lados.' },
    { codigo: 'TITULO', nombre: 'Título de tercer nivel', descripcion: 'Título registrado en la entidad nacional competente.' },
    { codigo: 'HOJA-VIDA', nombre: 'Hoja de vida', descripcion: null },
    { codigo: 'NOTAS', nombre: 'Certificado de calificaciones', descripcion: 'Récord académico de la carrera de grado.' },
    { codigo: 'CARTA-MOTIVACION', nombre: 'Carta de motivación', descripcion: null },
  ];
  const idTipo: Record<string, string> = {};
  for (const t of tipos) {
    const fila = await prisma.tipoDocumento.upsert({ where: { codigo: t.codigo }, create: t, update: {}, select: { id: true } });
    idTipo[t.codigo] = fila.id;
  }

  const periodo = await prisma.periodoAcademico.findUnique({ where: { codigo: '2026-II' }, select: { id: true } });
  if (!periodo) return;
  const f = (iso: string) => new Date(`${iso}T00:00:00Z`);
  const convocatorias = [
    {
      programa: 'MGP', nombre: 'Curso preparatorio de Gestión Pública 2026-II', estado: 'abierta' as const, cupos: 30,
      fechas: { aperturaPostulaciones: f('2026-11-16'), cierrePostulaciones: f('2026-12-18'), fechaInicio: f('2027-01-04'), fechaFin: f('2027-02-26') },
      requisitos: ['CEDULA', 'TITULO', 'HOJA-VIDA'],
    },
    {
      programa: 'MIS', nombre: 'Curso preparatorio de Ingeniería de Software 2026-II', estado: 'programada' as const, cupos: 20,
      fechas: { aperturaPostulaciones: f('2026-12-14'), cierrePostulaciones: f('2027-01-08'), fechaInicio: f('2027-01-18'), fechaFin: f('2027-02-26') },
      requisitos: ['CEDULA', 'TITULO', 'NOTAS'],
    },
    {
      programa: 'MES', nombre: 'Curso preparatorio de Educación Superior 2026-II', estado: 'borrador' as const, cupos: 25,
      fechas: {},
      requisitos: ['CEDULA', 'CARTA-MOTIVACION'],
    },
  ];
  for (const c of convocatorias) {
    const programa = await prisma.programa.findUnique({ where: { codigo: c.programa }, select: { id: true } });
    if (!programa) continue;
    const existe = await prisma.convocatoria.findFirst({ where: { programaId: programa.id, nombre: c.nombre }, select: { id: true } });
    if (existe) {
      await asegurarCurso(existe.id);
      continue;
    }
    const creada = await prisma.convocatoria.create({
      data: {
        nombre: c.nombre,
        descripcion: `Convocatoria de ejemplo para el entorno local.`,
        informacionPublica: 'Curso preparatorio con clases sincrónicas y tutorías. Datos ficticios.',
        programaId: programa.id,
        periodoId: periodo.id,
        estado: c.estado,
        cupos: c.cupos,
        ...c.fechas,
        requisitos: {
          create: c.requisitos.map((codigo, i) => ({ tipoDocumentoId: idTipo[codigo], obligatorio: codigo !== 'CARTA-MOTIVACION', orden: i + 1 })),
        },
      },
      select: { id: true },
    });
    await asegurarCurso(creada.id);
  }
}

/** Curso de la convocatoria (D-076), buscar-o-crear: nombre y descripción copiados de ella (D-078). */
async function asegurarCurso(convocatoriaId: string): Promise<string | null> {
  const convocatoria = await prisma.convocatoria.findUnique({ where: { id: convocatoriaId }, select: { id: true, nombre: true, descripcion: true } });
  if (!convocatoria) return null;
  const curso = await prisma.curso.upsert({
    where: { convocatoriaId },
    create: { convocatoriaId, nombre: convocatoria.nombre, descripcion: convocatoria.descripcion },
    update: {},
    select: { id: true },
  });
  return curso.id;
}

/** Estructura de ejemplo del curso de Valeria (§9): un módulo con dos asignaturas y una asignatura directa. Idempotente. */
async function sembrarEstructuraCurso(cursoId: string): Promise<void> {
  // El único por nombre es un índice sin distinguir mayúsculas (D-081): Prisma no lo modela, por eso no hay upsert.
  const modulo =
    (await prisma.moduloCurso.findFirst({ where: { cursoId, nombre: { equals: 'Fundamentos', mode: 'insensitive' } }, select: { id: true } })) ??
    (await prisma.moduloCurso.create({
      data: { cursoId, nombre: 'Fundamentos', descripcion: 'Bases de escritura y de investigación. Datos ficticios.', orden: 1 },
      select: { id: true },
    }));
  const asignaturas = [
    { nombre: 'Redacción Académica', moduloId: modulo.id, orden: 1, descripcion: 'Estructura de textos académicos y citación.' },
    { nombre: 'Metodología de la Investigación', moduloId: modulo.id, orden: 2, descripcion: 'Diseño de una investigación y fuentes.' },
    { nombre: 'Estadística Básica', moduloId: null, orden: 1, descripcion: 'Estadística descriptiva para el curso.' },
  ];
  for (const a of asignaturas) {
    const existe = await prisma.asignatura.findFirst({ where: { cursoId, nombre: { equals: a.nombre, mode: 'insensitive' } }, select: { id: true } });
    if (!existe) await prisma.asignatura.create({ data: { cursoId, ...a }, select: { id: true } });
  }
}

/**
 * Asignaciones de tutores del curso de Valeria (§9.3): Quishpe al curso completo, Villacís a una asignatura y una
 * asignación finalizada de Paredes con su motivo, para ver el historial. Idempotente.
 */
async function sembrarTutoresCurso(cursoId: string, adminId: string): Promise<void> {
  const tutor = (correo: string) => prisma.usuario.findUnique({ where: { correo }, select: { id: true } });
  const asignatura = (nombre: string) => prisma.asignatura.findFirst({ where: { cursoId, nombre: { equals: nombre, mode: 'insensitive' } }, select: { id: true } });
  const [quishpe, villacis, paredes, redaccion, estadistica] = await Promise.all([
    tutor('lquishpe@posgrado.example'),
    tutor('avillacis@posgrado.example'),
    tutor('jparedes@posgrado.example'),
    asignatura('Redacción Académica'),
    asignatura('Estadística Básica'),
  ]);
  const crear = async (tutorId: string | undefined, asignaturaId: string | null, extra: { estado: 'finalizada'; fechaFin: Date; motivo: string } | null) => {
    if (!tutorId) return;
    if (await prisma.asignacionTutor.findFirst({ where: { tutorId, cursoId, asignaturaId, estado: extra ? 'finalizada' : { not: 'finalizada' } }, select: { id: true } })) return;
    await prisma.asignacionTutor.create({
      data: { tutorId, cursoId, asignaturaId, asignadoPorId: adminId, fechaInicio: new Date('2026-10-26T15:00:00Z'), ...extra },
    });
  };
  await crear(quishpe?.id, null, null);
  if (redaccion) await crear(villacis?.id, redaccion.id, null);
  if (estadistica) await crear(paredes?.id, estadistica.id, { estado: 'finalizada', fechaFin: new Date('2026-11-09T15:00:00Z'), motivo: 'Cambio de carga docente. Datos ficticios.' });
}

/**
 * Grupos de estudiantes (§9.4) en «Redacción Académica» del curso de Valeria: un conjunto manual con Valeria en el Grupo 1
 * y una pertenencia anterior ya cerrada (historial), y un conjunto por inscripción con la inscripción abierta. Idempotente.
 */
async function sembrarGrupos(): Promise<void> {
  const valeria = await prisma.usuario.findUnique({ where: { correo: 'valeria.gutierrez@correo.example' }, select: { id: true } });
  const quishpe = await prisma.usuario.findUnique({ where: { correo: 'lquishpe@posgrado.example' }, select: { id: true } });
  const matricula =
    valeria && (await prisma.matricula.findFirst({ where: { estudianteId: valeria.id, estado: 'vigente' }, select: { id: true, convocatoria: { select: { curso: { select: { id: true } } } } } }));
  const cursoId = matricula?.convocatoria.curso?.id;
  if (!valeria || !quishpe || !matricula || !cursoId) return;
  const asignatura = await prisma.asignatura.findFirst({ where: { cursoId, nombre: { equals: 'Redacción Académica', mode: 'insensitive' } }, select: { id: true } });
  if (!asignatura) return;
  const existe = (nombre: string) => prisma.conjuntoGrupos.findFirst({ where: { asignaturaId: asignatura.id, nombre: { equals: nombre, mode: 'insensitive' } }, select: { id: true } });
  const grupos = (capacidadMaxima: number, cantidad: number, capacidadMinima: number | null) =>
    Array.from({ length: cantidad }, (_, i) => ({ nombre: `Grupo ${i + 1}`, orden: i + 1, capacidadMaxima, capacidadMinima }));

  if (!(await existe('Grupos de lectura'))) {
    const conjunto = await prisma.conjuntoGrupos.create({
      data: { asignaturaId: asignatura.id, nombre: 'Grupos de lectura', descripcion: 'Conjunto manual de ejemplo. Datos ficticios.', modo: 'manual', creadoPorId: quishpe.id, grupos: { create: grupos(5, 2, 2) } },
      select: { id: true, grupos: { select: { id: true, nombre: true }, orderBy: { orden: 'asc' } } },
    });
    const [g1, g2] = conjunto.grupos;
    const inicio = new Date('2026-11-09T15:00:00Z');
    const fin = new Date('2026-11-16T15:00:00Z');
    const base = { conjuntoId: conjunto.id, matriculaId: matricula.id, estudianteId: valeria.id, origen: 'tutor' as const, registradoPorId: quishpe.id };
    // Historial: primero estuvo en el Grupo 2 y la movieron al Grupo 1.
    await prisma.pertenenciaGrupo.create({
      data: { ...base, grupoId: g2!.id, fechaInicio: inicio, fechaFin: fin, causaFin: 'movido', motivoFin: 'Equilibrar los grupos. Datos ficticios.', finalizadoPorId: quishpe.id },
    });
    await prisma.pertenenciaGrupo.create({ data: { ...base, grupoId: g1!.id, fechaInicio: fin, motivoInicio: 'Equilibrar los grupos. Datos ficticios.' } });
  }
  if (!(await existe('Grupos del ensayo final'))) {
    await prisma.conjuntoGrupos.create({
      data: {
        asignaturaId: asignatura.id,
        nombre: 'Grupos del ensayo final',
        descripcion: 'Inscripción abierta de ejemplo: cada estudiante elige un grupo. Datos ficticios.',
        modo: 'inscripcion',
        inscripcionAbierta: true,
        creadoPorId: quishpe.id,
        grupos: { create: grupos(3, 3, null) },
      },
    });
  }
}

/**
 * Valeria Gutiérrez: postulación admitida con su cupo y una matrícula vigente (§8), en una convocatoria
 * propia «En curso» del programa de Gestión Pública. Con SEED_CONTRASENA_DEMO ya puede iniciar sesión y
 * ver su comprobante. Idempotente. El código de verificación se imprime al crearla.
 */
async function sembrarMatricula(): Promise<void> {
  const admin = await prisma.usuario.findUnique({ where: { correo: 'rsalazar@posgrado.example' }, select: { id: true } });
  const valeria = await prisma.usuario.findUnique({ where: { correo: 'valeria.gutierrez@correo.example' }, select: { id: true, nombres: true, apellidos: true, numeroIdentificacion: true } });
  const programa = await prisma.programa.findUnique({ where: { codigo: 'MGP' }, select: { id: true, nombre: true } });
  const periodo = await prisma.periodoAcademico.findUnique({ where: { codigo: '2026-II' }, select: { id: true } });
  if (!admin || !valeria || !programa || !periodo) return;

  const nombre = 'Curso preparatorio de Gestión Pública 2026-II (en curso)';
  const f = (iso: string) => new Date(`${iso}T00:00:00Z`);
  let convocatoria = await prisma.convocatoria.findFirst({ where: { programaId: programa.id, nombre }, select: { id: true } });
  convocatoria ??= await prisma.convocatoria.create({
    data: {
      nombre,
      descripcion: 'Convocatoria de ejemplo para el entorno local.',
      informacionPublica: 'Curso preparatorio ya iniciado. Datos ficticios.',
      programaId: programa.id,
      periodoId: periodo.id,
      estado: 'en_curso',
      cupos: 20,
      aperturaPostulaciones: f('2026-09-14'),
      cierrePostulaciones: f('2026-10-16'),
      fechaInicio: f('2026-11-02'),
      fechaFin: f('2027-01-29'),
    },
    select: { id: true },
  });
  const cursoId = await asegurarCurso(convocatoria.id);
  if (cursoId) {
    await sembrarEstructuraCurso(cursoId);
    await sembrarTutoresCurso(cursoId, admin.id);
  }

  const postulacion = await prisma.postulacion.upsert({
    where: { convocatoriaId_postulanteId: { convocatoriaId: convocatoria.id, postulanteId: valeria.id } },
    create: {
      convocatoriaId: convocatoria.id,
      postulanteId: valeria.id,
      estado: 'admitida',
      datosEnviados: {},
      enviadaEn: new Date('2026-10-05T15:00:00Z'),
      validadaEn: new Date('2026-10-20T15:00:00Z'),
    },
    update: {},
    select: { id: true },
  });
  // Toda admisión tiene su decisión (§7), como la deja el servicio de admisiones.
  if (!(await prisma.decisionAdmision.findFirst({ where: { postulacionId: postulacion.id, resultado: 'admitida' }, select: { id: true } }))) {
    await prisma.decisionAdmision.create({
      data: { postulacionId: postulacion.id, resultado: 'admitida', responsableId: admin.id, observaciones: 'Documentación completa. Datos ficticios.', creadoEn: new Date('2026-10-20T15:00:00Z') },
    });
  }
  if (await prisma.matricula.findUnique({ where: { postulacionId: postulacion.id }, select: { id: true } })) return;

  let asignacion = await prisma.asignacionCupo.findFirst({ where: { postulacionId: postulacion.id, liberadaEn: null }, select: { id: true } });
  asignacion ??= await prisma.asignacionCupo.create({
    data: { convocatoriaId: convocatoria.id, postulacionId: postulacion.id, asignadoPorId: admin.id, creadoEn: new Date('2026-10-20T15:00:00Z') },
    select: { id: true },
  });

  const codigo = nuevoCodigo();
  const matriculadaEn = new Date('2026-11-02T14:00:00Z');
  const pdf = await generarComprobante({
    codigo,
    estudiante: { nombres: valeria.nombres, apellidos: valeria.apellidos, identificacion: valeria.numeroIdentificacion },
    programa: programa.nombre,
    convocatoria: nombre,
    matriculadaEn,
    urlVerificacion: `${(process.env.URL_FRONTEND ?? 'http://localhost:3000').replace(/\/+$/, '')}/verificar/${formatearCodigo(codigo)}`,
    zona: process.env.TIME_ZONE ?? 'America/Guayaquil',
  });
  const dir = process.env.ALMACENAMIENTO_DIR ?? 'storage';
  const raiz = isAbsolute(dir) ? dir : resolve(process.cwd(), dir);
  const clave = `${matriculadaEn.getUTCFullYear()}/${String(matriculadaEn.getUTCMonth() + 1).padStart(2, '0')}/${randomUUID()}`;
  await mkdir(dirname(resolve(raiz, clave)), { recursive: true });
  await writeFile(resolve(raiz, clave), pdf, { flag: 'wx', mode: 0o640 });

  try {
    await prisma.$transaction(async (tx) => {
      const comprobante = await tx.archivo.create({
        data: {
          claveAlmacenamiento: clave,
          nombreOriginal: `comprobante-matricula-${codigo}.pdf`,
          tamano: pdf.length,
          formato: 'pdf',
          tipoMime: 'application/pdf',
          checksum: createHash('sha256').update(pdf).digest('hex'),
          subidoPorId: admin.id,
        },
        select: { id: true },
      });
      const m = await tx.matricula.create({
        data: {
          codigo,
          postulacionId: postulacion.id,
          convocatoriaId: convocatoria.id,
          estudianteId: valeria.id,
          asignacionCupoId: asignacion.id,
          matriculadaEn,
          responsableId: admin.id,
          comprobanteId: comprobante.id,
        },
        select: { id: true },
      });
      await tx.historialMatricula.create({ data: { matriculaId: m.id, estadoAnterior: null, estadoNuevo: 'vigente', actorId: admin.id, creadoEn: matriculadaEn } });
    });
  } catch (error) {
    // Si la transacción falla, el PDF escrito no queda huérfano.
    await rm(resolve(raiz, clave), { force: true });
    throw error;
  }
  console.log(`Matrícula de ejemplo creada. Código de verificación: ${formatearCodigo(codigo)}`);
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

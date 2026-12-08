/**
 * Lógica del escenario de demostración (`pnpm escenario-demo`): promedio final (D-387), reporte final en PDF (D-388, D-420) y riesgo académico
 * (D-389…D-399). Sin efectos al importarla: la usan el comando (`escenario-demo.ts`) y su prueba de integración.
 *
 * Todo pasa por los SERVICIOS de la aplicación (convocatorias, cursos/asignaturas, admisiones, matrículas, tutores, plantillas y planes de
 * calificación, publicación de calificaciones, cierres), de modo que se respetan reglas, auditoría y recálculo del riesgo. Escrituras directas
 * con Prisma (las mismas que hacen las pruebas de integración, porque el servicio exige fechas futuras o el flujo completo del estudiante):
 *  - usuarios (cuentas ficticias) y postulaciones ya «validadas» (el flujo de documentos de §6 no es parte de la demostración);
 *  - el paso de la convocatoria a «En preparación» con fechas ya vividas (el servicio solo admite fechas futuras al programar);
 *  - actividades ya vencidas, y sus entregas, intentos y calificaciones (el tutor las crearía con vencimiento futuro y el estudiante entregaría).
 */
import type { ConfigService } from '@nestjs/config';
import { ArchivosService } from '../archivos/archivos.service.js';
import { AdmisionesService } from '../admisiones/admisiones.service.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { CalificacionesService } from '../actividades/calificaciones.service.js';
import { CierresCalificacionService } from '../calificaciones/cierres.service.js';
import { CalculoCalificacionesService } from '../calificaciones/calculo.service.js';
import { MisCalificacionesService } from '../calificaciones/mis-calificaciones.service.js';
import { PlanesCalificacionService } from '../calificaciones/planes.service.js';
import { PlantillasCalificacionService } from '../calificaciones/plantillas.service.js';
import { ConvocatoriasService } from '../convocatorias/convocatorias.service.js';
import { CursosService } from '../cursos/cursos.service.js';
import { TutoresService } from '../cursos/tutores.service.js';
import { InstitucionService } from '../institucion/institucion.service.js';
import { MatriculasService } from '../matriculas/matriculas.service.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { recalcularTodosLosCursos } from '../riesgo/recalcular.js';

export const NOMBRE_CURSO_A = 'Demostración · curso finalizado';
export const NOMBRE_CURSO_B = 'Demostración · riesgo en curso';
export const NOMBRE_PLANTILLA = 'Demostración · Tareas 60 / Proyecto 40';

const DIA = 24 * 3_600_000;
const IP = '::1';

export interface ServiciosEscenario {
  prisma: PrismaService;
  convocatorias: ConvocatoriasService;
  cursos: CursosService;
  admisiones: AdmisionesService;
  matriculas: MatriculasService;
  tutores: TutoresService;
  plantillas: PlantillasCalificacionService;
  planes: PlanesCalificacionService;
  calificaciones: CalificacionesService;
  cierres: CierresCalificacionService;
  mis: MisCalificacionesService;
}

/** Construye los servicios como lo hacen las pruebas de integración (sin los módulos de la API: no arrancan sus tareas periódicas). */
export function crearServicios(prisma: PrismaService, config: ConfigService): ServiciosEscenario {
  const auditoria = new AuditoriaService(prisma);
  const archivos = new ArchivosService(config, auditoria);
  const institucion = new InstitucionService(prisma, auditoria, archivos);
  const notificaciones = new NotificacionesService(prisma);
  const matriculas = new MatriculasService(prisma, auditoria, archivos, notificaciones, config, institucion);
  const calculo = new CalculoCalificacionesService(prisma);
  return {
    prisma,
    convocatorias: new ConvocatoriasService(prisma, auditoria, config, matriculas, notificaciones),
    cursos: new CursosService(prisma, auditoria),
    admisiones: new AdmisionesService(prisma, auditoria, notificaciones, config),
    matriculas,
    tutores: new TutoresService(prisma, auditoria),
    plantillas: new PlantillasCalificacionService(prisma, auditoria),
    planes: new PlanesCalificacionService(prisma, auditoria),
    calificaciones: new CalificacionesService(prisma, auditoria, archivos, notificaciones),
    cierres: new CierresCalificacionService(prisma, auditoria, calculo, notificaciones),
    mis: new MisCalificacionesService(prisma, institucion),
  };
}

export interface ParametrosEscenario {
  programaId: string;
  periodoId: string;
  /** Quien actúa como administración (queda en la auditoría). */
  admin: { id: string; direccionIp: string };
  tutorCorreo: string;
  /** Hash de la contraseña de demostración, o `null` (cuentas sin contraseña). */
  contrasenaHash: string | null;
  /** Texto que se añade al final de los nombres de las convocatorias (solo la prueba lo usa, para no chocar con la demostración real). */
  etiqueta?: string;
  /** Cédulas `cedulaBase`, `cedulaBase + 1`, … (10 dígitos, `99########`). */
  cedulaBase?: number;
  /** Correo de cada alias; por defecto `<alias>@correo.example`. */
  correo?: (alias: string) => string;
  /** Avisos de lo que se va haciendo. */
  registrar?: (mensaje: string) => void;
}

export interface FilaCuenta {
  cuenta: string;
  nombre: string;
  curso: string;
  esperado: string;
  obtenido: string;
  coincide: boolean;
}

export interface ResultadoEscenario {
  creado: { cursoA: boolean; cursoB: boolean };
  filas: FilaCuenta[];
}

interface CuentaDef {
  alias: string;
  nombres: string;
  apellidos: string;
  curso: 'A' | 'B';
  esperado: string;
}

// Notas: en el curso A cada asignatura tiene Tareas (60) y Proyecto (40) con la misma nota, así la nota final es esa nota.
const CUENTAS: CuentaDef[] = [
  { alias: 'camila.andrade', nombres: 'Camila', apellidos: 'Andrade Mora', curso: 'A', esperado: 'Promedio 84,33 · Aprobado' },
  { alias: 'sebastian.loor', nombres: 'Sebastián', apellidos: 'Loor Intriago', curso: 'A', esperado: 'Promedio 77,33 · No aprobado' },
  { alias: 'gabriela.tipan', nombres: 'Gabriela', apellidos: 'Tipán Cevallos', curso: 'B', esperado: 'Riesgo Bajo' },
  { alias: 'mateo.zambrano', nombres: 'Mateo', apellidos: 'Zambrano Vera', curso: 'B', esperado: 'Riesgo Medio' },
  { alias: 'paola.cedeno', nombres: 'Paola', apellidos: 'Cedeño Barrezueta', curso: 'B', esperado: 'Riesgo Alto' },
  { alias: 'luis.arevalo', nombres: 'Luis', apellidos: 'Arévalo Tapia', curso: 'B', esperado: 'Riesgo Bajo (pocos datos)' },
];
const ASIGNATURAS_A = [
  { nombre: 'Metodología de la investigación', notas: { 'camila.andrade': 90, 'sebastian.loor': 90 } },
  { nombre: 'Razonamiento cuantitativo', notas: { 'camila.andrade': 85, 'sebastian.loor': 80 } },
  { nombre: 'Redacción académica', notas: { 'camila.andrade': 78, 'sebastian.loor': 62 } },
] as const;

const FECHAS_A = {
  aperturaPostulaciones: new Date('2026-08-03T00:00:00Z'),
  cierrePostulaciones: new Date('2026-09-04T00:00:00Z'),
  fechaInicio: new Date('2026-09-14T00:00:00Z'),
  fechaFin: new Date('2026-11-27T00:00:00Z'),
};
const FECHAS_B = {
  aperturaPostulaciones: new Date('2026-09-14T00:00:00Z'),
  cierrePostulaciones: new Date('2026-10-16T00:00:00Z'),
  fechaInicio: new Date('2026-11-02T00:00:00Z'),
  fechaFin: new Date('2027-01-29T00:00:00Z'),
};

type Estudiante = { alias: string; usuarioId: string; matriculaId: string };

/** ¿Existe ya el escenario? Se identifica por el nombre fijo de la convocatoria. `completo` dice si llegó a su último paso. */
async function estadoDelCurso(prisma: PrismaService, programaId: string, nombre: string): Promise<{ existe: boolean; completo: boolean }> {
  const c = await prisma.convocatoria.findFirst({ where: { programaId, nombre }, select: { id: true, estado: true, matriculas: { select: { riesgoActualId: true } } } });
  if (!c) return { existe: false, completo: false };
  const conRiesgo = c.matriculas.length > 0 && c.matriculas.every((m) => m.riesgoActualId !== null);
  return { existe: true, completo: nombre.startsWith(NOMBRE_CURSO_A) ? c.estado === 'cerrada' && conRiesgo : conRiesgo && c.matriculas.length === CUENTAS.filter((x) => x.curso === 'B').length };
}

export async function prepararEscenarioDemo(s: ServiciosEscenario, p: ParametrosEscenario): Promise<ResultadoEscenario> {
  const log = p.registrar ?? (() => undefined);
  const etiqueta = p.etiqueta ? ` ${p.etiqueta}` : '';
  const nombreA = `${NOMBRE_CURSO_A}${etiqueta}`;
  const nombreB = `${NOMBRE_CURSO_B}${etiqueta}`;
  const correoDe = p.correo ?? ((alias: string) => `${alias}@correo.example`);
  const cedulaBase = p.cedulaBase ?? 9_900_000_101;

  const antesA = await estadoDelCurso(s.prisma, p.programaId, nombreA);
  const antesB = await estadoDelCurso(s.prisma, p.programaId, nombreB);
  for (const [nombre, e] of [[nombreA, antesA], [nombreB, antesB]] as const) {
    if (e.existe && !e.completo) {
      throw new Error(`La convocatoria «${nombre}» existe pero quedó incompleta (una ejecución anterior se interrumpió). No se puede reparar ni borrar: la base lo impide. Revísala desde la aplicación.`);
    }
  }

  const tutor = await s.prisma.usuario.findUnique({ where: { correo: p.tutorCorreo }, select: { id: true } });
  if (!tutor) throw new Error(`No existe la cuenta de tutor ${p.tutorCorreo}. Carga antes los datos de ejemplo (pnpm prisma:seed).`);
  const quienTutor = { id: tutor.id, direccionIp: IP };

  // Cuentas ficticias de los estudiantes (upsert por correo: repetir no duplica).
  const usuarios = new Map<string, string>();
  for (const [i, c] of CUENTAS.entries()) {
    if ((c.curso === 'A' && antesA.existe) || (c.curso === 'B' && antesB.existe)) continue;
    const datos = {
      tipoIdentificacion: 'cedula' as const,
      numeroIdentificacion: String(cedulaBase + i),
      nombres: c.nombres,
      apellidos: c.apellidos,
      telefono: `+59399${String(cedulaBase + i).slice(-7)}`,
      estado: 'activo' as const,
      correoVerificadoEn: new Date(),
      contrasenaHash: p.contrasenaHash,
    };
    const u = await s.prisma.usuario.upsert({
      where: { correo: correoDe(c.alias) },
      create: { ...datos, correo: correoDe(c.alias), roles: { create: [{ rol: 'postulante' }] } },
      update: datos,
      select: { id: true },
    });
    usuarios.set(c.alias, u.id);
  }

  // Plantilla de calificación compartida por ambos cursos (se reutiliza si ya existe).
  const nombrePlantilla = `${NOMBRE_PLANTILLA}${etiqueta}`;
  let plantilla = await s.prisma.plantillaCalificacion.findFirst({ where: { nombre: nombrePlantilla, estado: 'activa' }, select: { id: true } });
  if (!plantilla && (!antesA.existe || !antesB.existe)) {
    const creada = await s.plantillas.crear(p.admin, { nombre: nombrePlantilla, categorias: [{ nombre: 'Tareas', puntos: 60 }, { nombre: 'Proyecto', puntos: 40 }] });
    await s.plantillas.activar(p.admin, creada.id);
    plantilla = { id: creada.id };
    log(`Plantilla «${nombrePlantilla}» creada y activada.`);
  }

  const cursosNuevos: string[] = [];
  if (!antesA.existe) {
    cursosNuevos.push(await construirCursoA());
  }
  if (!antesB.existe) {
    cursosNuevos.push(await construirCursoB());
  }
  if (cursosNuevos.length) {
    // Deja el riesgo de cada matrícula asentado con los criterios vigentes, sin avisos (los de «Alto» ya salieron al publicar las notas).
    await recalcularTodosLosCursos(s.prisma, new Date(), cursosNuevos);
  }

  return { creado: { cursoA: !antesA.existe, cursoB: !antesB.existe }, filas: await leerFilas(s, p, correoDe, nombreA, nombreB) };

  // ----------------------------------------------------------------------------------------------------------------- curso A

  async function construirCursoA(): Promise<string> {
    const base = await crearBase(nombreA, FECHAS_A, ['camila.andrade', 'sebastian.loor']);
    const asignaturas: Array<{ id: string; def: (typeof ASIGNATURAS_A)[number] }> = [];
    for (const def of ASIGNATURAS_A) asignaturas.push({ id: await crearAsignatura(base.cursoId, def.nombre), def });
    await s.tutores.asignar(p.admin, base.cursoId, { tutorId: tutor!.id, motivo: 'Demostración' });
    for (const a of asignaturas) {
      const plan = await asignarPlan(a.id);
      for (const [categoria, puntos, titulo] of [['Tareas', 60, 'Tareas'], ['Proyecto', 40, 'Proyecto final']] as const) {
        const act = await crearActividad(a.id, `${titulo} · ${a.def.nombre}`, true);
        await s.planes.crearPonderacion(quienTutor, a.id, { categoriaPlanId: plan.categoria(categoria), actividadId: act, puntos });
        for (const e of base.estudiantes) await calificar(act, e, a.def.notas[e.alias as 'camila.andrade' | 'sebastian.loor']);
        await s.calificaciones.publicar(quienTutor, act);
      }
    }
    const cerradas = await s.cierres.cerrarCurso(p.admin, base.cursoId);
    if (cerradas.noCerradas) throw new Error(`No se pudieron cerrar todas las asignaturas del curso A: ${JSON.stringify(cerradas.resultados.filter((r) => r.estado === 'no-cerrado'))}`);
    const publicadas = await s.cierres.publicarCurso(p.admin, base.cursoId);
    if (publicadas.noPublicadas) throw new Error('No se pudieron publicar todos los cierres del curso A.');
    await s.convocatorias.cambiarEstado(p.admin, base.convocatoriaId, 'cerrar', undefined);
    log(`Curso A «${nombreA}» listo: 3 asignaturas calificadas, cierres publicados, curso finalizado.`);
    return base.cursoId;
  }

  // ----------------------------------------------------------------------------------------------------------------- curso B

  async function construirCursoB(): Promise<string> {
    const alias = ['gabriela.tipan', 'mateo.zambrano', 'paola.cedeno', 'luis.arevalo'];
    const base = await crearBase(nombreB, FECHAS_B, alias);
    const [gabriela, mateo, paola, luis] = alias.map((a) => base.estudiantes.find((e) => e.alias === a)!) as [Estudiante, Estudiante, Estudiante, Estudiante];
    const b1 = await crearAsignatura(base.cursoId, 'Metodología de la investigación');
    const b2 = await crearAsignatura(base.cursoId, 'Redacción académica');
    await s.tutores.asignar(p.admin, base.cursoId, { tutorId: tutor!.id, motivo: 'Demostración' });

    // Asignatura 1: Tareas = T1 (50) + T2 (10); Proyecto (40). Las tres ya vencidas y con notas publicadas.
    const plan1 = await asignarPlan(b1);
    const t1 = await crearActividad(b1, 'Tarea 1 · Metodología', true);
    const t2 = await crearActividad(b1, 'Tarea 2 · Metodología', true);
    const pr = await crearActividad(b1, 'Proyecto · Metodología', true);
    await s.planes.crearPonderacion(quienTutor, b1, { categoriaPlanId: plan1.categoria('Tareas'), actividadId: t1, puntos: 50 });
    await s.planes.crearPonderacion(quienTutor, b1, { categoriaPlanId: plan1.categoria('Tareas'), actividadId: t2, puntos: 10 });
    await s.planes.crearPonderacion(quienTutor, b1, { categoriaPlanId: plan1.categoria('Proyecto'), actividadId: pr, puntos: 40 });
    // Gabriela (Bajo): todo calificado y por encima de 70.
    for (const [act, nota] of [[t1, 85], [t2, 80], [pr, 78]] as const) await calificar(act, gabriela, nota);
    // Mateo (Medio): lo calificado rinde 61,67 % y aún queda el proyecto por calificar (entregado, sin nota): todavía alcanza 70.
    await calificar(t1, mateo, 62);
    await calificar(t2, mateo, 60);
    await entregarSinCalificar(pr, mateo);
    // Paola (Alto): perdió el proyecto de 40 puntos («Sin entrega») y con lo restante ya no llega a 70.
    await calificar(t1, paola, 85);
    await calificar(t2, paola, 80);
    await calificar(pr, paola, 'sin-entrega');
    // Luis (pocos datos): solo tiene calificada la Tarea 2 (10 de 100 puntos, menos del 15 %).
    await calificar(t2, luis, 80);

    // Asignatura 2: mismo plan; solo la Tarea 1 está calificada y publicada, el resto sigue abierto.
    const plan2 = await asignarPlan(b2);
    const u1 = await crearActividad(b2, 'Tarea 1 · Redacción', true);
    const u2 = await crearActividad(b2, 'Tarea 2 · Redacción', false);
    const up = await crearActividad(b2, 'Proyecto · Redacción', false);
    await s.planes.crearPonderacion(quienTutor, b2, { categoriaPlanId: plan2.categoria('Tareas'), actividadId: u1, puntos: 50 });
    await s.planes.crearPonderacion(quienTutor, b2, { categoriaPlanId: plan2.categoria('Tareas'), actividadId: u2, puntos: 10 });
    await s.planes.crearPonderacion(quienTutor, b2, { categoriaPlanId: plan2.categoria('Proyecto'), actividadId: up, puntos: 40 });
    for (const e of [gabriela, mateo, paola]) await calificar(u1, e, 85);

    // Publicar con el servicio recalcula el riesgo en la misma transacción; al volverse Alto, Paola genera los avisos de riesgo alto (D-393).
    for (const act of [t1, t2, pr, u1]) await s.calificaciones.publicar(quienTutor, act);
    log(`Curso B «${nombreB}» listo: 2 asignaturas en curso con notas publicadas parcialmente.`);
    return base.cursoId;
  }

  // ----------------------------------------------------------------------------------------------------------------- piezas

  /** Convocatoria (servicio) → «En preparación» con sus fechas → asignaturas → postulaciones validadas → admisión y matrícula (servicios) → «En curso». */
  async function crearBase(nombre: string, fechas: typeof FECHAS_A, aliases: string[]) {
    const vista = await s.convocatorias.crear(p.admin, {
      nombre,
      descripcion: 'Escenario reproducible para la demostración (datos ficticios).',
      programaId: p.programaId,
      periodoId: p.periodoId,
      cupos: 10,
    });
    // El servicio solo programa con fechas futuras: aquí se fija el estado y las fechas ya vividas (como en las pruebas de integración).
    await s.prisma.convocatoria.update({ where: { id: vista.id }, data: { estado: 'preparacion', ...fechas } });
    const curso = await s.prisma.curso.findUniqueOrThrow({ where: { convocatoriaId: vista.id }, select: { id: true } });
    const estudiantes: Estudiante[] = [];
    for (const alias of aliases) {
      const usuarioId = usuarios.get(alias)!;
      const post = await s.prisma.postulacion.create({
        data: { convocatoriaId: vista.id, postulanteId: usuarioId, estado: 'validada', datosEnviados: {}, enviadaEn: new Date(Date.now() - 20 * DIA), validadaEn: new Date(Date.now() - 15 * DIA) },
        select: { id: true },
      });
      await s.admisiones.decidir(p.admin, post.id, { resultado: 'admitida', observaciones: 'Documentación completa. Datos ficticios.' });
      const m = await s.matriculas.registrar(p.admin, post.id);
      estudiantes.push({ alias, usuarioId, matriculaId: m.id });
    }
    await s.convocatorias.cambiarEstado(p.admin, vista.id, 'iniciar', undefined);
    return { convocatoriaId: vista.id, cursoId: curso.id, estudiantes };
  }

  async function crearAsignatura(cursoId: string, nombre: string): Promise<string> {
    return (await s.cursos.crearAsignatura(p.admin, cursoId, { nombre })).asignaturaId;
  }

  async function asignarPlan(asignaturaId: string) {
    const { plan } = await s.planes.asignarPlantilla(quienTutor, { tipo: 'tutor', usuarioId: tutor!.id }, asignaturaId, plantilla!.id);
    return { categoria: (nombre: string) => plan!.categorias.find((c) => c.nombre === nombre)!.id };
  }

  /** Actividad individual publicada; `vencida` la deja cerrada hace 10 días (con calificaciones), si no vence en 2 semanas. */
  async function crearActividad(asignaturaId: string, titulo: string, vencida: boolean): Promise<string> {
    const vence = new Date(Date.now() + (vencida ? -10 : 14) * DIA);
    const a = await s.prisma.actividad.create({
      data: {
        asignaturaId,
        titulo,
        fechaPublicacion: new Date(Date.now() - 30 * DIA),
        fechaVencimiento: vence,
        vencimientoVigente: vence,
        intentosMaximos: 1,
        modalidad: 'individual',
        creadoPorId: tutor!.id,
        estado: 'publicada',
      },
      select: { id: true },
    });
    return a.id;
  }

  async function entrega(actividadId: string, e: Estudiante) {
    const ent = await s.prisma.entrega.create({ data: { actividadId, modalidad: 'individual', matriculaId: e.matriculaId }, select: { id: true } });
    const intento = await s.prisma.intentoEntrega.create({
      data: { entregaId: ent.id, numero: 1, enviadoEn: new Date(Date.now() - 12 * DIA), enviadoPorId: e.usuarioId, matriculaEnviaId: e.matriculaId, plazoAplicado: new Date(Date.now() - 10 * DIA) },
      select: { id: true },
    });
    return { entregaId: ent.id, intentoId: intento.id };
  }

  async function entregarSinCalificar(actividadId: string, e: Estudiante): Promise<void> {
    await entrega(actividadId, e);
  }

  /** Nota de una actividad: entrega con un intento calificado, o «Sin entrega» (nota 0, sin intento) aplicada a la matrícula. */
  async function calificar(actividadId: string, e: Estudiante, nota: number | 'sin-entrega'): Promise<void> {
    let c: { id: string };
    if (nota === 'sin-entrega') {
      const ent = await s.prisma.entrega.create({ data: { actividadId, modalidad: 'individual', matriculaId: e.matriculaId }, select: { id: true } });
      c = await s.prisma.calificacion.create({ data: { entregaId: ent.id, intentoId: null, sinEntrega: true, notaOriginal: 0, nota: 0, calificadoPorId: tutor!.id }, select: { id: true } });
    } else {
      const { entregaId, intentoId } = await entrega(actividadId, e);
      c = await s.prisma.calificacion.create({ data: { entregaId, intentoId, notaOriginal: nota, nota, calificadoPorId: tutor!.id }, select: { id: true } });
    }
    await s.prisma.integranteCalificacion.create({ data: { calificacionId: c.id, matriculaId: e.matriculaId } });
  }
}

/** Lee de la base lo que cada cuenta muestra hoy (promedio y resultado, o nivel de riesgo) y lo compara con lo esperado. */
async function leerFilas(s: ServiciosEscenario, p: ParametrosEscenario, correoDe: (alias: string) => string, nombreA: string, nombreB: string): Promise<FilaCuenta[]> {
  const filas: FilaCuenta[] = [];
  for (const c of CUENTAS) {
    const correo = correoDe(c.alias);
    const u = await s.prisma.usuario.findUnique({ where: { correo }, select: { id: true } });
    const nombreCurso = c.curso === 'A' ? nombreA : nombreB;
    let obtenido = 'sin datos';
    if (u) {
      const m = await s.prisma.matricula.findFirst({
        where: { estudianteId: u.id, convocatoria: { nombre: nombreCurso, programaId: p.programaId } },
        select: { id: true, riesgoActual: { select: { nivel: true, indicadores: true } } },
      });
      if (m && c.curso === 'A') {
        const curso = (await s.mis.listar(u.id, m.id)).cursos[0];
        obtenido = curso?.promedioCurso ? `Promedio ${curso.promedioCurso.replace('.', ',')} · ${curso.aprobadoCurso ? 'Aprobado' : 'No aprobado'}` : 'sin promedio';
      } else if (m?.riesgoActual) {
        const nivel = m.riesgoActual.nivel;
        const pocos = nivel === 'bajo' && (m.riesgoActual.indicadores as { asignaturas: Array<{ pocosDatos: boolean }> }).asignaturas.every((a) => a.pocosDatos);
        obtenido = `Riesgo ${nivel ? nivel[0]!.toUpperCase() + nivel.slice(1) : 'sin calcular'}${pocos ? ' (pocos datos)' : ''}`;
      }
    }
    filas.push({ cuenta: correo, nombre: `${c.nombres} ${c.apellidos}`, curso: nombreCurso, esperado: c.esperado, obtenido, coincide: obtenido === c.esperado });
  }
  return filas;
}

/**
 * Lógica de la simulación para pruebas manuales (`pnpm simulacion`): un escenario rico, con datos ficticios, para recorrer a mano TODOS los roles.
 * Sin efectos al importarla: la usan el comando (`simulacion.ts`) y su prueba de integración.
 *
 * Todo pasa por los SERVICIOS de la aplicación (convocatorias, postulaciones, admisiones, matrículas, tutores, planes de calificación,
 * actividades, entregas, calificaciones, plazos, grupos, evaluaciones), de modo que se respetan reglas, auditoría y notificaciones.
 * Escrituras directas con Prisma, las mismas que usan las pruebas de integración porque el servicio no las permite:
 *  - cuentas ficticias de postulantes (upsert por correo);
 *  - el calendario de las convocatorias ya vivido (el servicio solo programa con fechas futuras) y el paso a «En preparación»;
 *  - actividades ya vencidas (se crean con vencimiento futuro, reciben sus entregas y luego se mueven sus fechas).
 *
 * Tres escenarios (idempotente: se identifican por el nombre fijo de su convocatoria):
 *  A. Ingeniería de Software: convocatoria ABIERTA con 11 postulaciones en todos los estados previos al cierre.
 *  B. Gestión Pública: convocatoria en ADMISIÓN (postulaciones cerradas) con admitidos, lista de espera y una oferta de vacante vigente.
 *  C. Gestión Pública: curso EN CURSO con 8 estudiantes, 2 asignaturas, tutores, grupos, actividades, una evaluación y una extensión de plazo.
 */
import type { ConfigService } from '@nestjs/config';
import PDFDocument from 'pdfkit';
import { ActividadesService } from '../actividades/actividades.service.js';
import type { ActividadDto, SolicitudPlazoDto } from '../actividades/dto.js';
import { CalificacionesService } from '../actividades/calificaciones.service.js';
import { EntregasService } from '../actividades/entregas.service.js';
import { PlazosService } from '../actividades/plazos.service.js';
import { ArchivosService, type ArchivoRecibido } from '../archivos/archivos.service.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { localEnZona } from '../comun/zona-horaria.js';
import { hoyEnZona } from '../convocatorias/convocatorias.service.js';
import { BancoService } from '../evaluaciones/banco.service.js';
import { PlazosEvaluacionService } from '../evaluaciones/plazos-evaluacion.service.js';
import { EvaluacionesService } from '../evaluaciones/evaluaciones.service.js';
import { RendicionService } from '../evaluaciones/rendicion.service.js';
import type { EvaluacionDto, PreguntaDto } from '../evaluaciones/dto.js';
import { GruposService } from '../grupos/grupos.service.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { PostulacionesService } from '../postulaciones/postulaciones.service.js';
import { recalcularTodosLosCursos } from '../riesgo/recalcular.js';
import { crearServicios, type ServiciosEscenario } from './escenario-demo.logica.js';

export const NOMBRE_ABIERTA = 'Simulación · Ingeniería de Software (postulaciones abiertas)';
export const NOMBRE_ADMISION = 'Simulación · Gestión Pública (admisiones en curso)';
export const NOMBRE_CURSO = 'Simulación · Gestión Pública (curso en marcha)';
export const NOMBRE_PLANTILLA = 'Simulación · Tareas 60 / Proyecto 40';

const HORA = 3_600_000;
const DIA = 24 * HORA;
const IP = '::1';
const FIN_PERIODO = '2027-02-26';

export interface ServiciosSimulacion extends ServiciosEscenario {
  postulaciones: PostulacionesService;
  actividades: ActividadesService;
  entregas: EntregasService;
  calificacionesActividad: CalificacionesService;
  plazos: PlazosService;
  grupos: GruposService;
  banco: BancoService;
  evaluaciones: EvaluacionesService;
  rendicion: RendicionService;
}

/** Construye los servicios como lo hacen las pruebas de integración (sin los módulos de la API: no arrancan sus tareas periódicas). */
export function crearServiciosSimulacion(prisma: ServiciosEscenario['prisma'], config: ConfigService): ServiciosSimulacion {
  const base = crearServicios(prisma, config);
  const auditoria = new AuditoriaService(prisma);
  const archivos = new ArchivosService(config, auditoria);
  const notificaciones = new NotificacionesService(prisma);
  const calificacionesActividad = new CalificacionesService(prisma, auditoria, archivos, notificaciones);
  return {
    ...base,
    postulaciones: new PostulacionesService(prisma, auditoria, archivos, notificaciones, config),
    actividades: new ActividadesService(prisma, auditoria, archivos),
    entregas: new EntregasService(prisma, auditoria, archivos, calificacionesActividad, notificaciones),
    calificacionesActividad,
    plazos: new PlazosService(prisma, auditoria, new PlazosEvaluacionService(prisma, auditoria)),
    grupos: new GruposService(prisma, auditoria),
    banco: new BancoService(prisma, auditoria),
    evaluaciones: new EvaluacionesService(prisma, auditoria, notificaciones),
    rendicion: new RendicionService(prisma, auditoria, archivos),
  };
}

export interface ParametrosSimulacion {
  /** Programas por código; deben existir los dos (los trae el seed). */
  programas: { MIS: string; MGP: string };
  periodoId: string;
  /** Administración (queda en la auditoría). */
  admin: { id: string; direccionIp: string };
  /** Correos de las cuentas del seed que intervienen. */
  cuentas: { frojas: string; jparedes: string; lquishpe: string; avillacis: string; valeria: string; isabella: string };
  /** Hash de la contraseña de demostración, o `null` (cuentas sin contraseña). */
  contrasenaHash: string | null;
  zona: string;
  /** Cédulas `cedulaBase`, `cedulaBase + 1`, … (10 dígitos, `99########`). */
  cedulaBase?: number;
  /** Correo de cada alias de las cuentas nuevas; por defecto `<alias>@correo.example`. */
  correo?: (alias: string) => string;
  registrar?: (mensaje: string) => void;
}

export interface FilaGuia {
  cuenta: string;
  rol: string;
  probar: string;
}

export interface ResultadoSimulacion {
  creado: { abierta: boolean; admision: boolean; curso: boolean };
  filas: FilaGuia[];
}

interface Persona {
  alias: string;
  nombres: string;
  apellidos: string;
}

// Cuentas nuevas (postulantes y estudiantes), con cédulas consecutivas a partir de `cedulaBase` en este orden.
const POSTULANTES_ABIERTA: Persona[] = [
  { alias: 'carolina.mena', nombres: 'Carolina', apellidos: 'Mena Zambrano' },
  { alias: 'diego.ponce', nombres: 'Diego', apellidos: 'Ponce Alvarado' },
  { alias: 'andrea.vera', nombres: 'Andrea', apellidos: 'Vera Cedeño' },
  { alias: 'santiago.chiriboga', nombres: 'Santiago', apellidos: 'Chiriboga León' },
  { alias: 'daniela.cajas', nombres: 'Daniela', apellidos: 'Cajas Pazmiño' },
  { alias: 'esteban.naranjo', nombres: 'Esteban', apellidos: 'Naranjo Burbano' },
  { alias: 'monica.yanez', nombres: 'Mónica', apellidos: 'Yánez Tapia' },
  { alias: 'patricio.guaman', nombres: 'Patricio', apellidos: 'Guamán Ullauri' },
  { alias: 'veronica.sarango', nombres: 'Verónica', apellidos: 'Sarango Jaramillo' },
  { alias: 'rodrigo.cobos', nombres: 'Rodrigo', apellidos: 'Cobos Estrella' },
];
const POSTULANTES_ADMISION: Persona[] = [
  { alias: 'tatiana.moreira', nombres: 'Tatiana', apellidos: 'Moreira Intriago' },
  { alias: 'javier.cevallos', nombres: 'Javier', apellidos: 'Cevallos Bravo' },
  { alias: 'lorena.alban', nombres: 'Lorena', apellidos: 'Albán Torres' },
  { alias: 'fabian.mosquera', nombres: 'Fabián', apellidos: 'Mosquera Ruiz' },
  { alias: 'gabriela.espinoza', nombres: 'Gabriela', apellidos: 'Espinoza Lara' },
  { alias: 'cristian.solorzano', nombres: 'Cristian', apellidos: 'Solórzano Vélez' },
  { alias: 'alexandra.pilco', nombres: 'Alexandra', apellidos: 'Pilco Chimbo' },
  { alias: 'marco.tipantuna', nombres: 'Marco', apellidos: 'Tipantuña Aguirre' },
  { alias: 'jessica.rivadeneira', nombres: 'Jéssica', apellidos: 'Rivadeneira Salas' },
];
const ESTUDIANTES_CURSO: Persona[] = [
  { alias: 'paul.arboleda', nombres: 'Paúl', apellidos: 'Arboleda Cruz' },
  { alias: 'karina.delgado', nombres: 'Karina', apellidos: 'Delgado Ochoa' },
  { alias: 'nestor.heredia', nombres: 'Néstor', apellidos: 'Heredia Mora' },
  { alias: 'silvana.bastidas', nombres: 'Silvana', apellidos: 'Bastidas Páez' },
  { alias: 'henry.maldonado', nombres: 'Henry', apellidos: 'Maldonado Ríos' },
  { alias: 'tamara.vallejo', nombres: 'Tamara', apellidos: 'Vallejo Cuesta' },
  { alias: 'wilson.toapanta', nombres: 'Wilson', apellidos: 'Toapanta Ayala' },
];
const TODAS = [...POSTULANTES_ABIERTA, ...POSTULANTES_ADMISION, ...ESTUDIANTES_CURSO];

/** Postulaciones de la convocatoria abierta, en el orden de `POSTULANTES_ABIERTA` (Isabella se suma aparte). */
const ESTADOS_ABIERTA = ['borrador', 'borrador con un documento', 'recibida', 'recibida', 'en_revision', 'en_revision', 'pendiente_correccion', 'validada', 'validada', 'no_admitida'] as const;

type Actor = { id: string; direccionIp: string };
type Alumno = { alias: string; usuarioId: string; matriculaId: string; actor: Actor };

/** PDF pequeño y legible, generado con la misma librería que los comprobantes. */
function pdfDe(titulo: string, lineas: string[]): Promise<ArchivoRecibido> {
  return new Promise((resolver, rechazar) => {
    const doc = new PDFDocument({ size: 'A4', margin: 56 });
    const partes: Buffer[] = [];
    doc.on('data', (p: Buffer) => partes.push(p));
    doc.on('error', rechazar);
    doc.on('end', () => {
      const buffer = Buffer.concat(partes);
      resolver({ originalname: `${titulo.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.pdf`, mimetype: 'application/pdf', size: buffer.length, buffer });
    });
    doc.fontSize(16).text(titulo);
    doc.moveDown().fontSize(11);
    for (const l of lineas) doc.text(l);
    doc.moveDown().fontSize(9).text('Documento ficticio generado por la simulación. Sin valor legal.');
    doc.end();
  });
}

type Estado = { existe: boolean; completo: boolean };

export async function prepararSimulacion(s: ServiciosSimulacion, p: ParametrosSimulacion): Promise<ResultadoSimulacion> {
  const log = p.registrar ?? (() => undefined);
  const correoDe = p.correo ?? ((alias: string) => `${alias}@correo.example`);
  const cedulaBase = p.cedulaBase ?? 9_905_000_001;
  const hoy = hoyEnZona(p.zona);
  const dia = (n: number): string => new Date(hoy.getTime() + n * DIA).toISOString().slice(0, 10);
  const en = (ms: number): string => localEnZona(new Date(Date.now() + ms), p.zona);
  const admin = p.admin;

  // ------------------------------------------------------------------------------------------------- qué existe ya
  const estado = async (nombre: string, completo: () => Promise<boolean>): Promise<Estado> => {
    const c = await s.prisma.convocatoria.findFirst({ where: { nombre, programaId: { in: [p.programas.MIS, p.programas.MGP] } }, select: { id: true } });
    return { existe: !!c, completo: c ? await completo() : false };
  };
  const idDe = async (nombre: string) => (await s.prisma.convocatoria.findFirstOrThrow({ where: { nombre, programaId: { in: [p.programas.MIS, p.programas.MGP] } }, select: { id: true } })).id;
  const antesA = await estado(NOMBRE_ABIERTA, async () => (await s.prisma.postulacion.count({ where: { convocatoriaId: await idDe(NOMBRE_ABIERTA) } })) === POSTULANTES_ABIERTA.length + 1);
  const antesB = await estado(NOMBRE_ADMISION, async () => (await s.prisma.ofertaVacante.count({ where: { convocatoriaId: await idDe(NOMBRE_ADMISION) } })) > 0);
  const antesC = await estado(NOMBRE_CURSO, async () => (await s.prisma.solicitudPlazo.count({ where: { actividad: { asignatura: { curso: { convocatoriaId: await idDe(NOMBRE_CURSO) } } } } })) > 0);
  for (const [nombre, e] of [[NOMBRE_ABIERTA, antesA], [NOMBRE_ADMISION, antesB], [NOMBRE_CURSO, antesC]] as const) {
    if (e.existe && !e.completo) {
      throw new Error(`La convocatoria «${nombre}» existe pero quedó incompleta (una ejecución anterior se interrumpió). No se puede reparar ni borrar: la base lo impide. Revísala desde la aplicación.`);
    }
  }

  // ------------------------------------------------------------------------------------------------- cuentas
  const usuario = async (correo: string): Promise<{ id: string }> => {
    const u = await s.prisma.usuario.findUnique({ where: { correo }, select: { id: true } });
    if (!u) throw new Error(`No existe la cuenta ${correo}. Carga antes los datos de ejemplo (pnpm prisma:seed).`);
    return u;
  };
  const frojas = await usuario(p.cuentas.frojas);
  const jparedes = await usuario(p.cuentas.jparedes);
  const lquishpe = await usuario(p.cuentas.lquishpe);
  const avillacis = await usuario(p.cuentas.avillacis);
  const valeria = await usuario(p.cuentas.valeria);
  const isabella = await usuario(p.cuentas.isabella);
  const coordMIS: Actor = { id: frojas.id, direccionIp: IP };
  const coordMGP: Actor = { id: jparedes.id, direccionIp: IP };
  const tutorA: Actor = { id: lquishpe.id, direccionIp: IP };
  const tutorB: Actor = { id: avillacis.id, direccionIp: IP };

  const usuarios = new Map<string, string>();
  const crearCuentas = async (personas: Persona[]) => {
    for (const persona of personas) {
      const i = TODAS.indexOf(persona);
      const cedula = String(cedulaBase + i);
      const datos = {
        tipoIdentificacion: 'cedula' as const,
        numeroIdentificacion: cedula,
        nombres: persona.nombres,
        apellidos: persona.apellidos,
        telefono: `+59399${cedula.slice(-7)}`,
        estado: 'activo' as const,
        correoVerificadoEn: new Date(),
        contrasenaHash: p.contrasenaHash,
      };
      const u = await s.prisma.usuario.upsert({
        where: { correo: correoDe(persona.alias) },
        create: { ...datos, correo: correoDe(persona.alias), roles: { create: [{ rol: 'postulante' }] } },
        update: datos,
        select: { id: true },
      });
      usuarios.set(persona.alias, u.id);
    }
  };

  const tiposDocumento = await s.prisma.tipoDocumento.findMany({ where: { codigo: { in: ['CEDULA', 'TITULO', 'HOJA-VIDA'] } }, select: { id: true, codigo: true } });
  if (tiposDocumento.length < 3) throw new Error('Faltan los tipos de documento del seed (CEDULA, TITULO, HOJA-VIDA). Ejecuta antes pnpm prisma:seed.');

  // ------------------------------------------------------------------------------------------------- A · convocatoria abierta
  if (!antesA.existe) await construirAbierta();
  // ------------------------------------------------------------------------------------------------- B · admisión
  if (!antesB.existe) await construirAdmision();
  // ------------------------------------------------------------------------------------------------- C · curso en curso
  if (!antesC.existe) await construirCurso();

  return { creado: { abierta: !antesA.existe, admision: !antesB.existe, curso: !antesC.existe }, filas: guia() };

  // ============================================================================================================ piezas comunes

  /** Convocatoria por el servicio, con fechas coherentes, en estado Abierta (programar con la apertura ya cumplida la abre en el acto). */
  async function convocatoriaAbierta(nombre: string, programaId: string, cupos: number, fechas: { apertura: number; cierre: number; inicio: number }, descripcion: string): Promise<string> {
    const vista = await s.convocatorias.crear(admin, {
      nombre,
      descripcion,
      informacionPublica: 'Datos ficticios de la simulación para pruebas manuales.',
      programaId,
      periodoId: p.periodoId,
      cupos,
      aperturaPostulaciones: dia(fechas.apertura),
      cierrePostulaciones: dia(fechas.cierre),
      fechaInicio: dia(fechas.inicio),
      fechaFin: FIN_PERIODO,
    });
    return vista.id;
  }

  async function programar(convocatoriaId: string): Promise<void> {
    const v = await s.convocatorias.cambiarEstado(admin, convocatoriaId, 'programar', undefined);
    if (v.estado !== 'abierta') throw new Error(`La convocatoria quedó «${v.estado}» y no «abierta»: revisa las fechas de la simulación.`);
  }

  /** Cierra el plazo de postulaciones (calendario ya vivido) y deja que el cambio automático la pase a «En preparación», con sus avisos. */
  async function cerrarPostulaciones(convocatoriaId: string, hace: number): Promise<void> {
    await s.prisma.convocatoria.update({ where: { id: convocatoriaId }, data: { cierrePostulaciones: new Date(hoy.getTime() - hace * DIA) } });
    await s.convocatorias.sincronizar();
  }

  /** Postulación sin requisitos: crear → enviar → validar (la coordinación valida a mano, D-051). */
  async function validada(alias: string, convocatoriaId: string, coordinador: Actor, programas: string[]): Promise<string> {
    const actor = { id: usuarios.get(alias)!, direccionIp: IP };
    const post = await s.postulaciones.crear(actor, convocatoriaId);
    await s.postulaciones.enviar(actor, post.id);
    await s.postulaciones.validar(coordinador, post.id, programas);
    return post.id;
  }

  // ============================================================================================================ A

  async function construirAbierta(): Promise<void> {
    await crearCuentas(POSTULANTES_ABIERTA);
    const id = await convocatoriaAbierta(NOMBRE_ABIERTA, p.programas.MIS, 25, { apertura: -7, cierre: 14, inicio: 21 }, 'Convocatoria abierta de la simulación (cierra en dos semanas).');
    for (const t of ['CEDULA', 'TITULO', 'HOJA-VIDA']) await s.convocatorias.agregarRequisito(admin, id, { tipoDocumentoId: tiposDocumento.find((x) => x.codigo === t)!.id, obligatorio: true });
    await programar(id);
    const programas = [p.programas.MIS];

    const subir = async (actor: Actor, postulacionId: string, solo?: number): Promise<void> => {
      const vista = await s.postulaciones.miPostulacion(actor.id, postulacionId);
      for (const [i, d] of vista.documentos.entries()) {
        if (solo !== undefined && i >= solo) break;
        const archivo = await pdfDe(`${d.requisito.nombre} · ${vista.postulante.apellidos}`, [`Postulante: ${vista.postulante.nombres} ${vista.postulante.apellidos}`, `Identificación: ${vista.postulante.identificacion}`]);
        await s.postulaciones.subirArchivo(actor, postulacionId, d.requisito.id, archivo);
      }
    };
    const revisar = async (postulacionId: string, resultado: 'aprobado' | 'rechazado', cuales: (i: number) => boolean, observacion?: string) => {
      const vista = await s.postulaciones.buscar(postulacionId, programas);
      for (const [i, d] of vista.documentos.entries()) {
        if (cuales(i)) await s.postulaciones.revisarDocumento(coordMIS, postulacionId, d.documentoId!, resultado, observacion, programas);
      }
    };
    const corregir = async (postulacionId: string, motivo: string) => {
      const vista = await s.postulaciones.buscar(postulacionId, programas);
      await s.postulaciones.solicitarCorreccion(coordMIS, postulacionId, [vista.documentos[1]!.documentoId!], motivo, programas);
    };

    for (const [i, persona] of POSTULANTES_ABIERTA.entries()) {
      const actor: Actor = { id: usuarios.get(persona.alias)!, direccionIp: IP };
      const post = await s.postulaciones.crear(actor, id);
      const objetivo = ESTADOS_ABIERTA[i]!;
      if (objetivo === 'borrador') continue;
      if (objetivo === 'borrador con un documento') {
        await subir(actor, post.id, 1);
        continue;
      }
      await subir(actor, post.id);
      await s.postulaciones.enviar(actor, post.id);
      if (objetivo === 'en_revision') await revisar(post.id, 'aprobado', (k) => k === 0);
      if (objetivo === 'pendiente_correccion') {
        await revisar(post.id, 'rechazado', (k) => k === 1, 'El título está cortado: sube el escaneo completo.');
        await corregir(post.id, 'Falta el título completo. Sube de nuevo el documento indicado.');
      }
      if (objetivo === 'validada') {
        await revisar(post.id, 'aprobado', () => true);
        await s.postulaciones.validar(coordMIS, post.id, programas);
      }
      if (objetivo === 'no_admitida') await s.postulaciones.noAdmitir(coordMIS, post.id, 'La persona ya no desea continuar con el proceso.', programas);
    }
    // Isabella (cuenta del seed): documentos enviados y una corrección pendiente, para probar el reenvío desde su cuenta.
    const actorIsabella: Actor = { id: isabella.id, direccionIp: IP };
    const postIsabella = await s.postulaciones.crear(actorIsabella, id);
    await subir(actorIsabella, postIsabella.id);
    await s.postulaciones.enviar(actorIsabella, postIsabella.id);
    await revisar(postIsabella.id, 'rechazado', (k) => k === 1, 'El título no se lee bien: vuelve a subirlo.');
    await corregir(postIsabella.id, 'Sube de nuevo el título de tercer nivel con mejor resolución.');
    log(`Convocatoria abierta «${NOMBRE_ABIERTA}» lista: ${POSTULANTES_ABIERTA.length + 1} postulaciones en todos los estados.`);
  }

  // ============================================================================================================ B

  async function construirAdmision(): Promise<void> {
    await crearCuentas(POSTULANTES_ADMISION);
    const id = await convocatoriaAbierta(NOMBRE_ADMISION, p.programas.MGP, 5, { apertura: -30, cierre: 1, inicio: 14 }, 'Convocatoria de la simulación con las admisiones en marcha.');
    await programar(id);
    const programas = [p.programas.MGP];
    const [a1, a2, a3, a4, e1, e2, e3, rechazada, sinDecidir] = POSTULANTES_ADMISION;
    const ids: Record<string, string> = {};
    for (const persona of [a1, a2, a3, a4, e1, e2, e3, rechazada, sinDecidir]) ids[persona!.alias] = await validada(persona!.alias, id, coordMGP, programas);
    for (const persona of [a1, a2, a3, a4]) await s.admisiones.decidir(coordMGP, ids[persona!.alias]!, { resultado: 'admitida', observaciones: 'Cumple los requisitos. Datos ficticios.' }, programas);
    for (const persona of [e1, e2, e3]) await s.admisiones.decidir(coordMGP, ids[persona!.alias]!, { resultado: 'lista_espera', observaciones: 'Sin cupo por ahora: queda en la lista de espera.' }, programas);
    await s.admisiones.decidir(coordMGP, ids[rechazada!.alias]!, { resultado: 'no_admitida', observaciones: 'No alcanza el perfil mínimo del programa. Datos ficticios.' }, programas);
    // El primero de la lista de espera recibe una oferta vigente (reserva el último cupo).
    await s.admisiones.ofrecer(coordMGP, ids[e1!.alias]!, { fechaLimite: dia(5) }, programas);
    await cerrarPostulaciones(id, 1);
    log(`Convocatoria en admisión «${NOMBRE_ADMISION}» lista: 4 admitidos, lista de espera de 3, una oferta vigente, 1 no admitido y 1 validado sin decisión.`);
  }

  // ============================================================================================================ C

  async function construirCurso(): Promise<void> {
    await crearCuentas(ESTUDIANTES_CURSO);
    const id = await convocatoriaAbierta(NOMBRE_CURSO, p.programas.MGP, 12, { apertura: -60, cierre: 1, inicio: 2 }, 'Curso en marcha de la simulación: calificaciones, bandeja del tutor, evaluación y extensión de plazo.');
    await programar(id);
    const programas = [p.programas.MGP];
    const estudiantes: Alumno[] = [];
    const quienes = [{ alias: 'valeria', usuarioId: valeria.id }, ...ESTUDIANTES_CURSO.map((e) => ({ alias: e.alias, usuarioId: usuarios.get(e.alias)! }))];
    const postulaciones: Array<{ alias: string; usuarioId: string; postulacionId: string }> = [];
    for (const q of quienes) {
      const actor = { id: q.usuarioId, direccionIp: IP };
      const post = await s.postulaciones.crear(actor, id);
      await s.postulaciones.enviar(actor, post.id);
      await s.postulaciones.validar(coordMGP, post.id, programas);
      await s.admisiones.decidir(coordMGP, post.id, { resultado: 'admitida', observaciones: 'Documentación completa. Datos ficticios.' }, programas);
      postulaciones.push({ ...q, postulacionId: post.id });
    }
    // Calendario ya vivido: el curso empezó hace dos semanas (el servicio solo programa con fechas futuras).
    await s.prisma.convocatoria.update({
      where: { id },
      data: { estado: 'preparacion', aperturaPostulaciones: new Date(hoy.getTime() - 60 * DIA), cierrePostulaciones: new Date(hoy.getTime() - 25 * DIA), fechaInicio: new Date(hoy.getTime() - 14 * DIA) },
    });
    for (const q of postulaciones) {
      const m = await s.matriculas.registrar(admin, q.postulacionId);
      estudiantes.push({ alias: q.alias, usuarioId: q.usuarioId, matriculaId: m.id, actor: { id: q.usuarioId, direccionIp: IP } });
    }
    await s.convocatorias.cambiarEstado(admin, id, 'iniciar', undefined);
    const curso = await s.prisma.curso.findUniqueOrThrow({ where: { convocatoriaId: id }, select: { id: true } });
    const por = (alias: string) => estudiantes.find((e) => e.alias === alias)!;

    // Plantilla y asignaturas con sus tutores.
    let plantilla = await s.prisma.plantillaCalificacion.findFirst({ where: { nombre: NOMBRE_PLANTILLA, estado: 'activa' }, select: { id: true } });
    if (!plantilla) {
      const creada = await s.plantillas.crear(admin, { nombre: NOMBRE_PLANTILLA, categorias: [{ nombre: 'Tareas', puntos: 60 }, { nombre: 'Proyecto', puntos: 40 }] });
      await s.plantillas.activar(admin, creada.id);
      plantilla = { id: creada.id };
    }
    const asig1 = (await s.cursos.crearAsignatura(admin, curso.id, { nombre: 'Razonamiento cuantitativo' })).asignaturaId;
    const asig2 = (await s.cursos.crearAsignatura(admin, curso.id, { nombre: 'Escritura académica' })).asignaturaId;
    await s.tutores.asignar(admin, curso.id, { tutorId: lquishpe.id, asignaturaId: asig1, motivo: 'Simulación' });
    await s.tutores.asignar(admin, curso.id, { tutorId: avillacis.id, asignaturaId: asig2, motivo: 'Simulación' });
    const plan1 = await asignarPlan(asig1, tutorA);
    const plan2 = await asignarPlan(asig2, tutorB);

    // ---- Razonamiento cuantitativo (Quishpe): Tarea 1 calificada y publicada, Tarea 2 por revisar, proyecto futuro, quiz en línea, grupos.
    const t1 = await actividad(tutorA, asig1, 'Tarea 1 · Operaciones y porcentajes', 1, 'Resuelve los ejercicios del módulo 1.');
    const t2 = await actividad(tutorA, asig1, 'Tarea 2 · Razonamiento lógico', 3, 'Entrega tu resolución en PDF.');
    const pf = await actividad(tutorA, asig1, 'Proyecto final · Caso de análisis de datos', 28, 'Informe breve con tus conclusiones.');
    await ponderar(tutorA, asig1, plan1('Tareas'), { actividadId: t1 }, 40);
    await ponderar(tutorA, asig1, plan1('Tareas'), { actividadId: t2 }, 20);
    await ponderar(tutorA, asig1, plan1('Proyecto'), { actividadId: pf }, 30);
    const notasT1: Record<string, number | 'sin-entrega'> = { valeria: 88, 'paul.arboleda': 92, 'karina.delgado': 75, 'nestor.heredia': 81, 'silvana.bastidas': 58, 'henry.maldonado': 69, 'tamara.vallejo': 'sin-entrega', 'wilson.toapanta': 78 };
    await calificarTodas(tutorA, t1, notasT1, por);
    // Tarea 2: cinco entregas por revisar; Silvana y Wilson aún no entregan y su tutora pide una extensión de plazo.
    for (const alias of ['valeria', 'paul.arboleda', 'karina.delgado', 'nestor.heredia', 'henry.maldonado']) await entregar(por(alias), t2);

    const quiz = await crearQuiz(tutorA, asig1, plan1('Proyecto'), por);

    // Grupos de estudio (2 grupos de 4).
    const { conjunto } = await s.grupos.crearConjunto(tutorA, asig1, { nombre: 'Grupos de estudio', descripcion: 'Dos grupos para el trabajo colaborativo.', modo: 'manual', cantidadGrupos: 2, capacidadMaxima: 5, capacidadMinima: 2 });
    const orden = estudiantes.map((e) => e.alias);
    for (const [i, alias] of orden.entries()) await s.grupos.asignar(tutorA, conjunto.grupos[i % 2]!.id, { matriculaId: por(alias).matriculaId });

    // ---- Escritura académica (Villacís): Ensayo 1 calificado y publicado, Ensayo 2 por revisar, ensayo final futuro.
    const e1 = await actividad(tutorB, asig2, 'Ensayo 1 · Tesis y argumentos', 1, 'Redacta un ensayo de 600 palabras.');
    const e2 = await actividad(tutorB, asig2, 'Ensayo 2 · Citas y referencias', 4, 'Aplica el formato de citas del curso.');
    const ef = await actividad(tutorB, asig2, 'Ensayo final · Propuesta de investigación', 30, 'Presenta tu propuesta con bibliografía.');
    await ponderar(tutorB, asig2, plan2('Tareas'), { actividadId: e1 }, 30);
    await ponderar(tutorB, asig2, plan2('Tareas'), { actividadId: e2 }, 30);
    await ponderar(tutorB, asig2, plan2('Proyecto'), { actividadId: ef }, 40);
    const notasE1: Record<string, number | 'sin-entrega'> = { valeria: 90, 'paul.arboleda': 84, 'karina.delgado': 95, 'nestor.heredia': 72, 'silvana.bastidas': 80, 'henry.maldonado': 66, 'tamara.vallejo': 74, 'wilson.toapanta': 88 };
    await calificarTodas(tutorB, e1, notasE1, por);
    for (const alias of ['valeria', 'karina.delgado', 'wilson.toapanta']) await entregar(por(alias), e2);

    // ---- Extensión de plazo pendiente de aprobación (coordinación o administración).
    const solicitud: SolicitudPlazoDto = {
      tipo: 'extension',
      alcance: 'seleccionados',
      matriculaIds: [por('silvana.bastidas').matriculaId, por('wilson.toapanta').matriculaId],
      nuevaFecha: en(6 * DIA),
      motivo: 'Problemas de conectividad comprobados en su zona de residencia.',
    };
    await s.plazos.solicitar(tutorA, t2, solicitud);

    // El riesgo queda asentado con los criterios vigentes, sin avisos adicionales a los que ya salieron al publicar las notas.
    await recalcularTodosLosCursos(s.prisma, new Date(), [curso.id]);
    log(`Curso en marcha «${NOMBRE_CURSO}» listo: ${estudiantes.length} estudiantes, 2 asignaturas, evaluación «${quiz}» abierta y una extensión de plazo pendiente.`);
  }

  // ============================================================================================================ piezas del curso

  async function asignarPlan(asignaturaId: string, tutor: Actor): Promise<(categoria: string) => string> {
    const { plan } = await s.planes.asignarPlantilla(tutor, { tipo: 'tutor', usuarioId: tutor.id }, asignaturaId, (await s.prisma.plantillaCalificacion.findFirstOrThrow({ where: { nombre: NOMBRE_PLANTILLA, estado: 'activa' }, select: { id: true } })).id);
    return (nombre: string) => plan!.categorias.find((c) => c.nombre === nombre)!.id;
  }

  async function ponderar(tutor: Actor, asignaturaId: string, categoriaPlanId: string, elemento: { actividadId?: string; evaluacionId?: string }, puntos: number): Promise<void> {
    await s.planes.crearPonderacion(tutor, asignaturaId, { categoriaPlanId, ...elemento, puntos });
  }

  /** Actividad individual publicada que vence dentro de `venceEnDias` días. */
  async function actividad(tutor: Actor, asignaturaId: string, titulo: string, venceEnDias: number, instrucciones: string): Promise<string> {
    const dto: ActividadDto = {
      titulo,
      descripcion: 'Actividad de la simulación (datos ficticios).',
      instrucciones,
      fechaPublicacion: en(-HORA),
      fechaVencimiento: en(venceEnDias * DIA),
      intentosMaximos: 2,
      modalidad: 'individual',
    };
    const creada = await s.actividades.crear(tutor, asignaturaId, dto);
    await s.actividades.publicar(tutor, creada.id);
    return creada.id;
  }

  async function entregar(alumno: Alumno, actividadId: string): Promise<void> {
    const archivo = await pdfDe(`Entrega de ${alumno.alias}`, [`Estudiante: ${alumno.alias}`, 'Contenido ficticio de la entrega.']);
    await s.entregas.enviarIntento(alumno.actor, actividadId, [archivo], { intentosVistos: 0 }, new Date());
  }

  /** Todos entregan (salvo quien tiene «sin-entrega»), la actividad vence y se califica y se publica. */
  async function calificarTodas(tutor: Actor, actividadId: string, notas: Record<string, number | 'sin-entrega'>, por: (alias: string) => Alumno): Promise<void> {
    for (const [alias, nota] of Object.entries(notas)) if (nota !== 'sin-entrega') await entregar(por(alias), actividadId);
    // Calendario ya vivido: la actividad venció hace diez días (el servicio solo crea con vencimiento futuro).
    const vencida = new Date(Math.floor((Date.now() - 10 * DIA) / 60_000) * 60_000);
    await s.prisma.actividad.update({ where: { id: actividadId }, data: { fechaPublicacion: new Date(vencida.getTime() - 20 * DIA), fechaVencimiento: vencida, vencimientoVigente: vencida } });
    for (const [alias, nota] of Object.entries(notas)) {
      if (nota === 'sin-entrega') {
        await s.calificacionesActividad.registrarSinEntrega(tutor, actividadId, { matriculaId: por(alias).matriculaId });
        continue;
      }
      const entrega = await s.prisma.entrega.findFirstOrThrow({ where: { actividadId, matriculaId: por(alias).matriculaId }, select: { id: true, intentos: { select: { id: true }, orderBy: { numero: 'desc' }, take: 1 } } });
      await s.calificacionesActividad.calificar(tutor, entrega.id, { intentoId: entrega.intentos[0]!.id, nota, retroalimentacion: nota >= 70 ? 'Buen trabajo. Datos ficticios.' : 'Revisa los criterios de la rúbrica y vuelve a intentarlo en la próxima.' });
    }
    await s.calificacionesActividad.publicar(tutor, actividadId);
  }

  /** Evaluación en línea abierta (3 preguntas, una abierta), con dos intentos ya rendidos; los demás pueden rendirla. */
  async function crearQuiz(tutor: Actor, asignaturaId: string, categoriaPlanId: string, por: (alias: string) => Alumno): Promise<string> {
    const pregunta = (extra: PreguntaDto): PreguntaDto => extra;
    const q1 = await s.banco.crear(tutor, asignaturaId, pregunta({ tipo: 'seleccion_unica', enunciado: '¿Cuánto es el 15 % de 200?', opciones: [{ texto: '30', correcta: true }, { texto: '15', correcta: false }, { texto: '45', correcta: false }] }));
    const q2 = await s.banco.crear(tutor, asignaturaId, pregunta({ tipo: 'verdadero_falso', enunciado: 'Si todos los A son B y todos los B son C, entonces todos los A son C.', verdadera: true }));
    const q3 = await s.banco.crear(tutor, asignaturaId, pregunta({ tipo: 'respuesta_corta', enunciado: 'Explica con tus palabras qué es una proporción.', respuestaModelo: 'Relación de igualdad entre dos razones.' }));
    const dto: EvaluacionDto = {
      titulo: 'Quiz 1 · Razonamiento numérico',
      instrucciones: 'Tienes 30 minutos y dos intentos. Datos ficticios.',
      fechaPublicacion: en(-3 * HORA),
      fechaApertura: en(-2 * HORA),
      fechaCierre: en(5 * DIA),
      duracionMinutos: 30,
      intentosMaximos: 2,
      navegacion: 'libre',
    };
    const ev = await s.evaluaciones.crear(tutor, asignaturaId, dto);
    await s.evaluaciones.definirPreguntas(tutor, ev.id, {
      elementos: [{ tipo: 'pregunta', preguntaId: q1.id, puntos: 4 }, { tipo: 'pregunta', preguntaId: q2.id, puntos: 3 }, { tipo: 'pregunta', preguntaId: q3.id, puntos: 3 }],
    });
    await s.evaluaciones.publicar(tutor, ev.id);
    await ponderar(tutor, asignaturaId, categoriaPlanId, { evaluacionId: ev.id }, 10);
    // Paúl rinde todo bien y Karina falla la de selección: el tutor tiene intentos que revisar (la pregunta abierta se corrige a mano).
    for (const [alias, aciertos] of [['paul.arboleda', true], ['karina.delgado', false]] as const) {
      const alumno = por(alias);
      const intentoId = (await s.rendicion.iniciar(alumno.actor, ev.id, new Date())).intento.id;
      const preguntas = await s.prisma.preguntaIntento.findMany({ where: { intentoId }, select: { id: true, versionPregunta: { select: { tipo: true, opciones: { select: { id: true, correcta: true } } } } } });
      for (const pi of preguntas) {
        const v = pi.versionPregunta;
        if (v.tipo === 'respuesta_corta') await s.rendicion.responder(alumno.actor, intentoId, pi.id, { texto: 'Es una igualdad entre dos razones.' }, new Date());
        else await s.rendicion.responder(alumno.actor, intentoId, pi.id, { opcionIds: v.opciones.filter((o) => o.correcta === aciertos).map((o) => o.id).slice(0, 1) }, new Date());
      }
      await s.rendicion.enviar(alumno.actor, intentoId, new Date());
    }
    return dto.titulo;
  }

  // ============================================================================================================ guía

  function guia(): FilaGuia[] {
    const corr = correoDe;
    return [
      { cuenta: 'rsalazar@posgrado.example / vandrade@posgrado.example', rol: 'Administración (cuentas protegidas)', probar: 'Ver las tres convocatorias de «Simulación ·», aprobar o rechazar la extensión de plazo pendiente, revisar la auditoría y las notificaciones generadas, reasignar coordinación o tutores.' },
      { cuenta: 'jparedes@posgrado.example', rol: 'Coordinación (MGP y MSP) y tutor', probar: 'Admisiones de «Gestión Pública (admisiones en curso)»: decidir al validado sin decisión, ver la lista de espera ordenada y la oferta vigente; aprobar la extensión de plazo del curso en marcha; reportes del curso.' },
      { cuenta: 'mherrera@posgrado.example', rol: 'Coordinación (MGP y MES)', probar: 'Lo mismo que Paredes sobre Gestión Pública: curso en marcha (grupos, actividades, riesgo, cierres) y la extensión pendiente.' },
      { cuenta: 'frojas@posgrado.example', rol: 'Coordinación (MIS)', probar: `Revisión de la convocatoria abierta de Ingeniería de Software: 11 postulaciones (2 borradores no se ven, recibidas, en revisión, pendientes de corrección, validadas, no admitida): aprobar o rechazar documentos, pedir corrección y validar.` },
      { cuenta: 'lquishpe@posgrado.example', rol: 'Tutora de «Razonamiento cuantitativo»', probar: 'Bandeja «Por revisar» (5 entregas de la Tarea 2 y el intento del quiz con pregunta abierta), calificar, la extensión de plazo que ella misma pidió (pendiente), grupos de estudio, quiz abierto y el riesgo de sus estudiantes.' },
      { cuenta: 'avillacis@posgrado.example', rol: 'Tutor de «Escritura académica»', probar: 'Bandeja con 3 entregas del Ensayo 2, Ensayo 1 ya calificado y publicado, Ensayo final futuro y plan de calificación.' },
      { cuenta: 'valeria.gutierrez@correo.example', rol: 'Estudiante', probar: 'Mis cursos: tiene el curso de la simulación además del suyo del seed. Ver notas publicadas (88 y 90), rendir el Quiz 1 (aún sin intentos), entregas de la Tarea 2 y del Ensayo 2, y su grupo de estudio.' },
      { cuenta: 'isabella.chavez@correo.example', rol: 'Postulante', probar: 'Mi postulación a Ingeniería de Software en «Pendiente de corrección»: ver el motivo, volver a subir el título y reenviar la corrección.' },
      { cuenta: `${corr('paul.arboleda')}, ${corr('karina.delgado')}`, rol: 'Estudiantes con quiz rendido', probar: 'Resultados del Quiz 1 y la nota de la Tarea 1; Paúl 92, Karina 75.' },
      { cuenta: `${corr('silvana.bastidas')}, ${corr('wilson.toapanta')}`, rol: 'Estudiantes con extensión pendiente', probar: 'Aún no entregan la Tarea 2: su plazo se amplía solo si se aprueba la extensión. Silvana (58 en la Tarea 1) queda en riesgo Medio.' },
      { cuenta: corr('tamara.vallejo'), rol: 'Estudiante en riesgo', probar: '«Sin entrega» en la Tarea 1 (40 puntos): riesgo Alto, con el aviso a la coordinación y a la tutora. Henry (69 en la Tarea 1) queda en riesgo Medio.' },
      { cuenta: `${corr('tatiana.moreira')} … ${corr('jessica.rivadeneira')}`, rol: 'Postulantes de la convocatoria en admisión', probar: 'Primero de la lista de espera con una oferta de vacante vigente (aceptar o rechazar), segundo y tercero en espera, admitidos (matrícula pendiente), una no admitida.' },
      { cuenta: `${corr('carolina.mena')} … ${corr('rodrigo.cobos')}`, rol: 'Postulantes de la convocatoria abierta', probar: 'Un borrador vacío, otro con un documento, recibidas, en revisión, con corrección solicitada, validadas y una no admitida: iniciar sesión como cada uno y ver su estado.' },
    ];
  }
}

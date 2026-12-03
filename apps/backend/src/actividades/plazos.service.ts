import { Injectable } from '@nestjs/common';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { instanteEnZona } from '../comun/zona-horaria.js';
import { tutorAlcanzaAsignatura } from '../cursos/alcance-tutor.js';
import { ETIQUETA_ESTADO_CURSO, estadoDeCurso } from '../cursos/estado.js';
import { leerEstadoBloqueando } from '../cursos/estructura.js';
import { matriculasVisibles } from '../cursos/tutores.service.js';
import { Prisma, type EstadoConvocatoria } from '../generated/prisma/client.js';
import { conflicto, noEncontrado, solicitudIncorrecta, textoOpcional } from '../institucional/comun.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Actor } from '../usuarios/usuarios.service.js';
import { OPCIONES_TX, foto } from './actividades.service.js';
import type { ResolucionPlazoDto, SolicitudPlazoDto } from './dto.js';
import { cancelarPendientesPorSistema, concesionesDeActividades, concesionesDelSujeto } from './plazos.js';
import { disponibilidad, gestionPlazos, plazoEfectivo, type Disponibilidad, type ModalidadActividad } from './reglas.js';
import { fechaHoraVista, resumenDeCurso, type CursoResumenActividades, type FechaHoraVista, type PersonaVista } from './vistas.js';

type Tx = Prisma.TransactionClient;

/** Quién actúa: un tutor con alcance sobre la asignatura, o administración (administrador global o coordinador de sus programas). */
export type QuienPlazos = { tipo: 'tutor'; usuarioId: string } | { tipo: 'gestion'; usuarioId: string; programas?: string[] };

// ------------------------------------------------------------------------------- vistas

export interface DestinatarioPlazoVista {
  tipo: 'estudiante' | 'grupo';
  matriculaId: string | null;
  grupoId: string | null;
  nombre: string;
}

export interface SolicitudPlazoVista {
  id: string;
  actividad: { id: string; titulo: string; asignaturaId: string; modalidad: ModalidadActividad };
  asignatura: { id: string; nombre: string };
  curso: CursoResumenActividades;
  tipo: 'extension' | 'reapertura';
  alcance: 'todos' | 'seleccionados';
  nuevaFecha: FechaHoraVista;
  motivo: string;
  /** Concesión directa del coordinador o administrador. */
  directa: boolean;
  estado: 'pendiente' | 'aprobada' | 'rechazada' | 'cancelada';
  solicitadoPor: PersonaVista;
  solicitadoEn: FechaHoraVista;
  resueltoPor: PersonaVista | null;
  resueltoEn: FechaHoraVista | null;
  motivoResolucion: string | null;
  /** Plazo general vigente justo antes de aprobar. */
  vencimientoAnterior: FechaHoraVista | null;
  canceladaEn: FechaHoraVista | null;
  origenCancelacion: 'usuario' | 'sistema' | null;
  /** Vacío si el alcance es «todos». */
  destinatarios: DestinatarioPlazoVista[];
  /** La pidió quien consulta (solo ella puede cancelarla, y solo si está pendiente). */
  propia: boolean;
  /** Acciones permitidas hoy a quien consulta (D-173, D-179); los permisos reales los valida el backend al escribir. */
  puedeCancelar: boolean;
  puedeAprobar: boolean;
  puedeRechazar: boolean;
}

export interface SujetoPlazoVista {
  tipo: 'estudiante' | 'grupo';
  matriculaId: string | null;
  grupoId: string | null;
  nombre: string;
  /** Plazo que rige para el sujeto. */
  plazo: FechaHoraVista;
  extendido: boolean;
  abierto: boolean;
}

export interface PlazosDeActividadVista {
  actividad: {
    id: string;
    titulo: string;
    asignaturaId: string;
    modalidad: ModalidadActividad;
    disponibilidad: Disponibilidad;
    /** Vencimiento original (D-135). */
    fechaVencimiento: FechaHoraVista;
    /** Plazo general vigente. */
    vencimientoVigente: FechaHoraVista;
    calificacionesPublicadas: boolean;
  };
  curso: CursoResumenActividades;
  permisos: {
    /** El tutor puede pedir un plazo. */
    solicitar: boolean;
    /** Administración puede aprobar o rechazar lo pendiente y conceder directamente. */
    resolver: boolean;
    conceder: boolean;
  };
  /** Por qué no se puede pedir ni conceder ahora (nulo si se puede). */
  aviso: string | null;
  solicitudes: SolicitudPlazoVista[];
  /** Quienes pueden ser destinatarios: matrículas vigentes (individual) o grupos sin archivar (grupal), con su plazo. */
  sujetos: SujetoPlazoVista[];
}

export interface ResultadoPlazo {
  solicitud: SolicitudPlazoVista;
  /** D-177: quien ya tiene «Sin entrega» sin publicar; si entrega, el tutor deberá recalificar. */
  avisos: string[];
}

const seleccionPersona = { nombres: true, apellidos: true, correo: true } as const;

const seleccionSolicitud = {
  id: true,
  tipo: true,
  alcance: true,
  nuevaFecha: true,
  motivo: true,
  directa: true,
  estado: true,
  solicitadoPorId: true,
  solicitadoEn: true,
  resueltoEn: true,
  motivoResolucion: true,
  vencimientoAnterior: true,
  canceladoEn: true,
  origenCancelacion: true,
  solicitadoPor: { select: seleccionPersona },
  resueltoPor: { select: seleccionPersona },
  actividad: {
    select: {
      id: true,
      titulo: true,
      asignaturaId: true,
      modalidad: true,
      asignatura: { select: { id: true, nombre: true, curso: { select: { id: true, nombre: true, convocatoria: { select: { estado: true } } } } } },
    },
  },
  destinatarios: {
    select: { matriculaId: true, grupoId: true, matricula: { select: { estudiante: { select: seleccionPersona } } }, grupo: { select: { nombre: true } } },
  },
} as const satisfies Prisma.SolicitudPlazoSelect;

type FilaSolicitud = Prisma.SolicitudPlazoGetPayload<{ select: typeof seleccionSolicitud }>;

const nombreDe = (p: { nombres: string; apellidos: string }) => `${p.apellidos} ${p.nombres}`;

function vistaSolicitud(f: FilaSolicitud, usuarioId: string, gestion = false): SolicitudPlazoVista {
  const a = f.actividad;
  const estadoConv = a.asignatura.curso.convocatoria.estado;
  const pendiente = f.estado === 'pendiente';
  const propia = f.solicitadoPorId === usuarioId;
  // D-179: En curso se pide, aprueba y rechaza; Suspendido solo permite rechazar (gestión) o cancelar la propia (tutor).
  const enCurso = gestionPlazos(estadoConv) === 'gestion';
  const suspendido = estadoDeCurso(estadoConv) === 'suspendido';
  return {
    id: f.id,
    actividad: { id: a.id, titulo: a.titulo, asignaturaId: a.asignaturaId, modalidad: a.modalidad },
    asignatura: { id: a.asignatura.id, nombre: a.asignatura.nombre },
    curso: resumenDeCurso(a.asignatura.curso.id, a.asignatura.curso.nombre, a.asignatura.curso.convocatoria.estado),
    tipo: f.tipo,
    alcance: f.alcance,
    nuevaFecha: fechaHoraVista(f.nuevaFecha),
    motivo: f.motivo,
    directa: f.directa,
    estado: f.estado,
    solicitadoPor: f.solicitadoPor,
    solicitadoEn: fechaHoraVista(f.solicitadoEn),
    resueltoPor: f.resueltoPor,
    resueltoEn: f.resueltoEn ? fechaHoraVista(f.resueltoEn) : null,
    motivoResolucion: f.motivoResolucion,
    vencimientoAnterior: f.vencimientoAnterior ? fechaHoraVista(f.vencimientoAnterior) : null,
    canceladaEn: f.canceladoEn ? fechaHoraVista(f.canceladoEn) : null,
    origenCancelacion: f.origenCancelacion,
    destinatarios: f.destinatarios
      .map((d) => ({
        tipo: d.grupoId ? ('grupo' as const) : ('estudiante' as const),
        matriculaId: d.matriculaId,
        grupoId: d.grupoId,
        nombre: d.grupo?.nombre ?? (d.matricula ? nombreDe(d.matricula.estudiante) : '—'),
      }))
      .sort((x, y) => x.nombre.localeCompare(y.nombre, 'es')),
    propia,
    puedeCancelar: !gestion && pendiente && propia && (enCurso || suspendido),
    puedeAprobar: gestion && pendiente && !propia && enCurso,
    puedeRechazar: gestion && pendiente && !propia && (enCurso || suspendido),
  };
}

/** Actividad releída con los bloqueos tomados. */
interface ActividadBloqueada {
  id: string;
  titulo: string;
  estado: 'borrador' | 'publicada';
  modalidad: ModalidadActividad;
  conjuntoId: string | null;
  fechaPublicacion: Date;
  fechaVencimiento: Date;
  vencimientoVigente: Date;
  intentosMaximos: number;
  descripcion: string | null;
  instrucciones: string | null;
  version: number;
  calificacionesPublicadasEn: Date | null;
}

/** Destinatarios ya validados (con los bloqueos tomados). */
interface Destinatarios {
  matriculaIds: string[];
  grupoIds: string[];
}

/** Lo que pide una solicitud, ya validado en forma. */
interface Peticion {
  tipo: 'extension' | 'reapertura';
  alcance: 'todos' | 'seleccionados';
  nuevaFecha: Date;
  motivo: string;
  matriculaIds: string[];
  grupoIds: string[];
}

/**
 * Extensiones (§10.4) y reaperturas (§10.5), D-168…D-178. El tutor SOLICITA (motivo y nueva fecha); el coordinador del programa o el
 * administrador APRUEBAN o RECHAZAN, o CONCEDEN directamente. Solo cambia el plazo, nunca los intentos (D-170). Nada se acorta ni se
 * revoca (D-174): la nueva fecha supera el plazo vigente de cada destinatario. Con las calificaciones publicadas no se pide ni se
 * resuelve (D-171). Toda escritura, con su auditoría, ocurre en una transacción; lo que la sesión no alcanza es un 404.
 *
 * Alcance «todos»: sube el plazo general vigente de la actividad (con su versión y su registro de disponibilidad). «Seleccionados»: se
 * guarda por destinatario (matrícula o grupo) y el plazo efectivo sale de `plazoEfectivo` (`reglas.ts`).
 *
 * ORDEN DE BLOQUEOS: convocatoria FOR SHARE → alcance → actividad FOR UPDATE (solicitar y cancelar, FOR SHARE) → [matrículas FOR SHARE
 * o conjunto FOR SHARE → grupos FOR SHARE] → solicitud FOR UPDATE. Es el mismo orden que el envío de un intento (actividad FOR SHARE →
 * matrícula → conjunto → grupo), así que un envío en curso y una aprobación se serializan en la actividad.
 */
@Injectable()
export class PlazosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
  ) {}

  // ================================================================================ consulta

  /** Solicitudes de plazo y plazos por sujeto de una actividad. Tutor con alcance o administración (404 fuera del alcance). */
  async deActividad(actividadId: string, quien: QuienPlazos, ahora: Date = new Date()): Promise<PlazosDeActividadVista> {
    const a = await this.prisma.actividad.findUnique({
      where: { id: actividadId },
      select: {
        id: true,
        titulo: true,
        asignaturaId: true,
        estado: true,
        modalidad: true,
        conjuntoId: true,
        fechaPublicacion: true,
        fechaVencimiento: true,
        vencimientoVigente: true,
        calificacionesPublicadasEn: true,
        asignatura: { select: { id: true, nombre: true, curso: { select: { id: true, nombre: true, convocatoria: { select: { id: true, estado: true, programaId: true } } } } } },
      },
    });
    const noExiste = () => noEncontrado('La actividad no existe.');
    if (!a) throw noExiste();
    const conv = a.asignatura.curso.convocatoria;
    if (quien.tipo === 'tutor') {
      if (conv.estado === 'cancelada' || !(await tutorAlcanzaAsignatura(this.prisma, quien.usuarioId, a.asignaturaId))) throw noExiste();
    } else if (quien.programas && !quien.programas.includes(conv.programaId)) {
      throw noExiste();
    }
    const usuarioId = quien.usuarioId;
    const solicitudes = await this.prisma.solicitudPlazo.findMany({ where: { actividadId }, select: seleccionSolicitud, orderBy: [{ solicitadoEn: 'desc' }, { id: 'asc' }] });
    const concesiones = (await concesionesDeActividades(this.prisma, [actividadId])).get(actividadId);
    const sujetos: SujetoPlazoVista[] = [];
    const construir = (base: Pick<SujetoPlazoVista, 'tipo' | 'matriculaId' | 'grupoId' | 'nombre'>) => {
      const plazo = plazoEfectivo(a, concesionesDelSujeto(concesiones, base));
      sujetos.push({ ...base, plazo: fechaHoraVista(plazo), extendido: plazo.getTime() > a.fechaVencimiento.getTime(), abierto: plazo.getTime() > ahora.getTime() });
    };
    if (a.modalidad === 'individual') {
      const matriculas = await this.prisma.matricula.findMany({
        where: { convocatoriaId: conv.id, estado: matriculasVisibles(estadoDeCurso(conv.estado)) },
        select: { id: true, estudiante: { select: seleccionPersona } },
      });
      for (const m of matriculas) construir({ tipo: 'estudiante', matriculaId: m.id, grupoId: null, nombre: nombreDe(m.estudiante) });
    } else if (a.conjuntoId) {
      const grupos = await this.prisma.grupo.findMany({ where: { conjuntoId: a.conjuntoId, archivadoEn: null }, select: { id: true, nombre: true }, orderBy: [{ orden: 'asc' }, { id: 'asc' }] });
      for (const g of grupos) construir({ tipo: 'grupo', matriculaId: null, grupoId: g.id, nombre: g.nombre });
    }
    sujetos.sort((x, y) => x.nombre.localeCompare(y.nombre, 'es'));
    const aviso = this.motivoSinGestion(conv.estado, a, ahora);
    const puede = aviso === null;
    return {
      actividad: {
        id: a.id,
        titulo: a.titulo,
        asignaturaId: a.asignaturaId,
        modalidad: a.modalidad,
        disponibilidad: disponibilidad(a, ahora),
        fechaVencimiento: fechaHoraVista(a.fechaVencimiento),
        vencimientoVigente: fechaHoraVista(a.vencimientoVigente),
        calificacionesPublicadas: !!a.calificacionesPublicadasEn,
      },
      curso: resumenDeCurso(a.asignatura.curso.id, a.asignatura.curso.nombre, conv.estado),
      permisos: { solicitar: puede && quien.tipo === 'tutor', resolver: puede && quien.tipo === 'gestion', conceder: puede && quien.tipo === 'gestion' },
      aviso,
      solicitudes: solicitudes.map((f) => vistaSolicitud(f, usuarioId, quien.tipo === 'gestion')),
      sujetos,
    };
  }

  /** Solicitudes de los programas que la administración alcanza, de la más reciente a la más antigua; filtra por estado. */
  async listar(programas: string[] | undefined, estado?: 'pendiente' | 'aprobada' | 'rechazada' | 'cancelada', usuarioId = ''): Promise<{ solicitudes: SolicitudPlazoVista[] }> {
    const filas = await this.prisma.solicitudPlazo.findMany({
      where: { ...(estado ? { estado } : {}), ...(programas ? { actividad: { asignatura: { curso: { convocatoria: { programaId: { in: programas } } } } } } : {}) },
      select: seleccionSolicitud,
      orderBy: estado === 'pendiente' ? [{ solicitadoEn: 'asc' }, { id: 'asc' }] : [{ solicitadoEn: 'desc' }, { id: 'asc' }],
      take: 500,
    });
    return { solicitudes: filas.map((f) => vistaSolicitud(f, usuarioId, true)) };
  }

  // ================================================================================ escritura: tutor

  /** El tutor pide un plazo mayor (D-168). No cambia ningún plazo hasta que se apruebe. */
  async solicitar(actor: Actor, actividadId: string, dto: SolicitudPlazoDto, ahora: Date = new Date()): Promise<ResultadoPlazo> {
    const peticion = this.peticionDe(dto);
    const { id, avisos } = await this.prisma.$transaction(async (tx) => {
      const { actividad, convocatoriaId, fechaFinCurso } = await this.contexto(tx, actividadId, { tipo: 'tutor', usuarioId: actor.id }, 'share');
      this.exigirPlazoAbierto(actividad, ahora);
      const dest = await this.resolverDestinatarios(tx, actividad, convocatoriaId, peticion);
      await this.exigirMonotonia(tx, actividad, peticion, dest, ahora, 'solicitud');
      const s = await tx.solicitudPlazo.create({
        data: { actividadId, tipo: peticion.tipo, alcance: peticion.alcance, nuevaFecha: peticion.nuevaFecha, motivo: peticion.motivo, solicitadoPorId: actor.id, solicitadoEn: ahora },
        select: { id: true },
      });
      await this.guardarDestinatarios(tx, s.id, actividad, dest);
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'plazo.solicitado', recurso: 'solicitud_plazo', recursoId: s.id, valorNuevo: this.valorAuditado(actividad, peticion, dest, false), motivo: peticion.motivo, direccionIp: actor.direccionIp },
        tx,
      );
      return { id: s.id, avisos: [...(await this.avisosSinEntrega(tx, actividad, peticion, dest)), ...this.avisoFueraDelCurso(peticion, fechaFinCurso)] };
    }, OPCIONES_TX);
    return { solicitud: await this.vista(id, actor.id), avisos };
  }

  /** Solo la propia y solo si sigue pendiente. */
  async cancelar(actor: Actor, solicitudId: string, ahora: Date = new Date()): Promise<ResultadoPlazo> {
    await this.prisma.$transaction(async (tx) => {
      const previa = await tx.solicitudPlazo.findUnique({ where: { id: solicitudId }, select: { actividadId: true } });
      if (!previa) throw noEncontrado('La solicitud no existe.');
      await this.contexto(tx, previa.actividadId, { tipo: 'tutor', usuarioId: actor.id }, 'share', 'La solicitud no existe.', true);
      const s = await this.solicitudBloqueada(tx, solicitudId);
      if (s.solicitadoPorId !== actor.id) throw noEncontrado('La solicitud no existe.');
      if (s.estado !== 'pendiente') throw conflicto('solicitud-resuelta', 'La solicitud ya fue resuelta o cancelada.');
      await tx.solicitudPlazo.update({ where: { id: solicitudId }, data: { estado: 'cancelada', canceladoPorId: actor.id, origenCancelacion: 'usuario', canceladoEn: ahora } });
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'plazo.cancelado', recurso: 'solicitud_plazo', recursoId: solicitudId, valorAnterior: { estado: 'pendiente' }, valorNuevo: { estado: 'cancelada', actividadId: s.actividadId }, direccionIp: actor.direccionIp },
        tx,
      );
    }, OPCIONES_TX);
    return { solicitud: await this.vista(solicitudId, actor.id), avisos: [] };
  }

  // ================================================================================ escritura: administración

  /** D-168, D-174: se aprueba tal cual se pidió. D-173: no la resuelve quien la pidió. */
  async aprobar(actor: Actor, programas: string[] | undefined, solicitudId: string, dto: ResolucionPlazoDto, ahora: Date = new Date()): Promise<ResultadoPlazo> {
    const motivoResolucion = textoOpcional(dto.motivo) ?? null;
    const avisos = await this.prisma.$transaction(async (tx) => {
      const { actividad, solicitud, convocatoriaId, fechaFinCurso } = await this.contextoDeSolicitud(tx, solicitudId, { tipo: 'gestion', usuarioId: actor.id, programas });
      this.exigirPendiente(solicitud, actor);
      this.exigirPlazoAbierto(actividad, ahora);
      const peticion: Peticion = { tipo: solicitud.tipo, alcance: solicitud.alcance, nuevaFecha: solicitud.nuevaFecha, motivo: solicitud.motivo, matriculaIds: solicitud.destinatarios.flatMap((d) => (d.matriculaId ? [d.matriculaId] : [])), grupoIds: solicitud.destinatarios.flatMap((d) => (d.grupoId ? [d.grupoId] : [])) };
      // Los destinatarios se bloquean otra vez (FOR SHARE): un envío o un retiro en curso espera a esta transacción.
      const dest = await this.bloquearDestinatariosGuardados(tx, actividad, convocatoriaId, peticion);
      await this.exigirMonotonia(tx, actividad, peticion, dest, ahora, 'aprobacion');
      const vencimientoAnterior = actividad.vencimientoVigente;
      await this.aplicar(tx, actor, actividad, peticion, ahora);
      await tx.solicitudPlazo.update({ where: { id: solicitudId }, data: { estado: 'aprobada', resueltoPorId: actor.id, resueltoEn: ahora, motivoResolucion, vencimientoAnterior } });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'plazo.aprobado',
          recurso: 'solicitud_plazo',
          recursoId: solicitudId,
          valorAnterior: { estado: 'pendiente' },
          valorNuevo: { ...this.valorAuditado(actividad, peticion, dest, false), estado: 'aprobada', vencimientoAnterior: vencimientoAnterior.toISOString() },
          motivo: motivoResolucion,
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      return [...(await this.avisosSinEntrega(tx, actividad, peticion, dest)), ...this.avisoFueraDelCurso(peticion, fechaFinCurso)];
    }, OPCIONES_TX);
    return { solicitud: await this.vista(solicitudId, actor.id, true), avisos };
  }

  /** El motivo es obligatorio. D-173: no la resuelve quien la pidió. */
  async rechazar(actor: Actor, programas: string[] | undefined, solicitudId: string, dto: ResolucionPlazoDto, ahora: Date = new Date()): Promise<ResultadoPlazo> {
    const motivoResolucion = textoOpcional(dto.motivo) ?? null;
    if (!motivoResolucion || motivoResolucion.length < 3) throw solicitudIncorrecta('motivo-obligatorio', 'Escribe el motivo del rechazo.');
    await this.prisma.$transaction(async (tx) => {
      const { solicitud } = await this.contextoDeSolicitud(tx, solicitudId, { tipo: 'gestion', usuarioId: actor.id, programas }, true);
      this.exigirPendiente(solicitud, actor);
      await tx.solicitudPlazo.update({ where: { id: solicitudId }, data: { estado: 'rechazada', resueltoPorId: actor.id, resueltoEn: ahora, motivoResolucion } });
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'plazo.rechazado', recurso: 'solicitud_plazo', recursoId: solicitudId, valorAnterior: { estado: 'pendiente' }, valorNuevo: { estado: 'rechazada', actividadId: solicitud.actividadId }, motivo: motivoResolucion, direccionIp: actor.direccionIp },
        tx,
      );
    }, OPCIONES_TX);
    return { solicitud: await this.vista(solicitudId, actor.id, true), avisos: [] };
  }

  /** D-168: el coordinador del programa o el administrador conceden directamente (nace aprobada, con su motivo). */
  async conceder(actor: Actor, programas: string[] | undefined, actividadId: string, dto: SolicitudPlazoDto, ahora: Date = new Date()): Promise<ResultadoPlazo> {
    const peticion = this.peticionDe(dto);
    const { id, avisos } = await this.prisma.$transaction(async (tx) => {
      const { actividad, convocatoriaId, fechaFinCurso } = await this.contexto(tx, actividadId, { tipo: 'gestion', usuarioId: actor.id, programas }, 'update');
      this.exigirPlazoAbierto(actividad, ahora);
      const dest = await this.resolverDestinatarios(tx, actividad, convocatoriaId, peticion);
      await this.exigirMonotonia(tx, actividad, peticion, dest, ahora, 'solicitud');
      const vencimientoAnterior = actividad.vencimientoVigente;
      const s = await tx.solicitudPlazo.create({
        data: {
          actividadId,
          tipo: peticion.tipo,
          alcance: peticion.alcance,
          nuevaFecha: peticion.nuevaFecha,
          motivo: peticion.motivo,
          directa: true,
          solicitadoPorId: actor.id,
          solicitadoEn: ahora,
          estado: 'aprobada',
          resueltoPorId: actor.id,
          resueltoEn: ahora,
          vencimientoAnterior,
        },
        select: { id: true },
      });
      await this.guardarDestinatarios(tx, s.id, actividad, dest);
      await this.aplicar(tx, actor, actividad, peticion, ahora);
      // D-180: quien concede deja sin efecto sus propias solicitudes pendientes en esta actividad (las cancela el sistema).
      await cancelarPendientesPorSistema(tx, this.auditoria, { actividadId, solicitadoPorId: actor.id }, ahora, { actorId: actor.id, direccionIp: actor.direccionIp, razon: 'Plazo concedido directamente por quien lo había solicitado' });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'plazo.concedido',
          recurso: 'solicitud_plazo',
          recursoId: s.id,
          valorNuevo: { ...this.valorAuditado(actividad, peticion, dest, true), vencimientoAnterior: vencimientoAnterior.toISOString() },
          motivo: peticion.motivo,
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      return { id: s.id, avisos: [...(await this.avisosSinEntrega(tx, actividad, peticion, dest)), ...this.avisoFueraDelCurso(peticion, fechaFinCurso)] };
    }, OPCIONES_TX);
    return { solicitud: await this.vista(id, actor.id, true), avisos };
  }

  // ================================================================================ validaciones

  /** Forma de la solicitud: tipo y alcance coherentes (D-172), fecha válida y destinatarios sin repetir. */
  private peticionDe(dto: SolicitudPlazoDto): Peticion {
    const nuevaFecha = instanteEnZona(dto.nuevaFecha);
    if (!nuevaFecha) throw solicitudIncorrecta('fecha-invalida', 'La fecha y hora no es válida (AAAA-MM-DDTHH:mm, hora de Ecuador).');
    const motivo = textoOpcional(dto.motivo) ?? '';
    if (motivo.length < 3) throw solicitudIncorrecta('motivo-obligatorio', 'Escribe el motivo.');
    if (dto.tipo === 'extension' && dto.alcance !== 'seleccionados') {
      throw solicitudIncorrecta('alcance-invalido', 'Una extensión es solo para estudiantes o grupos seleccionados; para todos se pide una reapertura.');
    }
    return { tipo: dto.tipo, alcance: dto.alcance, nuevaFecha, motivo, matriculaIds: [...new Set(dto.matriculaIds ?? [])], grupoIds: [...new Set(dto.grupoIds ?? [])] };
  }

  /** La actividad está publicada y ya es visible (antes de eso sus fechas se editan) y sin calificaciones publicadas (D-171). */
  private exigirPlazoAbierto(a: ActividadBloqueada, ahora: Date): void {
    const d = disponibilidad(a, ahora);
    if (a.estado !== 'publicada' || d === 'borrador' || d === 'programada') {
      throw conflicto('actividad-no-visible', 'La actividad todavía no es visible: antes de eso se editan sus fechas.');
    }
    if (a.calificacionesPublicadasEn) {
      throw conflicto('calificaciones-publicadas', 'Las calificaciones de esta actividad ya están publicadas: no se pueden pedir ni conceder más plazos.');
    }
  }

  /** Convocatoria FOR SHARE → alcance → curso En curso → actividad FOR SHARE/UPDATE; devuelve la actividad releída. */
  private async contexto(tx: Tx, actividadId: string, quien: QuienPlazos, bloqueo: 'share' | 'update', mensajeNoExiste = 'La actividad no existe.', permitirSuspendido = false) {
    const noExiste = () => noEncontrado(mensajeNoExiste);
    const previo = await tx.actividad.findUnique({
      where: { id: actividadId },
      select: { asignaturaId: true, asignatura: { select: { curso: { select: { convocatoriaId: true, convocatoria: { select: { programaId: true } } } } } } },
    });
    if (!previo) throw noExiste();
    const convocatoriaId = previo.asignatura.curso.convocatoriaId;
    if (quien.tipo === 'gestion' && quien.programas && !quien.programas.includes(previo.asignatura.curso.convocatoria.programaId)) throw noExiste();
    const estado = await leerEstadoBloqueando(tx, convocatoriaId);
    if (quien.tipo === 'tutor' && (estado === 'cancelada' || !(await tutorAlcanzaAsignatura(tx, quien.usuarioId, previo.asignaturaId)))) throw noExiste();
    // D-179: con el curso Suspendido solo se cierra lo pendiente (rechazar o cancelar); no se pide, aprueba ni concede.
    if (gestionPlazos(estado) !== 'gestion' && !(permitirSuspendido && estadoDeCurso(estado) === 'suspendido')) {
      throw conflicto('plazos-solo-lectura', `Con el curso en estado «${ETIQUETA_ESTADO_CURSO[estadoDeCurso(estado)]}» las extensiones y reaperturas son de solo consulta.`);
    }
    if (bloqueo === 'update') await tx.$queryRaw`SELECT id FROM actividades WHERE id = ${actividadId} FOR UPDATE`;
    else await tx.$queryRaw`SELECT id FROM actividades WHERE id = ${actividadId} FOR SHARE`;
    const actividad: ActividadBloqueada = await tx.actividad.findUniqueOrThrow({
      where: { id: actividadId },
      select: {
        id: true,
        titulo: true,
        estado: true,
        modalidad: true,
        conjuntoId: true,
        fechaPublicacion: true,
        fechaVencimiento: true,
        vencimientoVigente: true,
        intentosMaximos: true,
        descripcion: true,
        instrucciones: true,
        version: true,
        calificacionesPublicadasEn: true,
      },
    });
    const { fechaFin } = await tx.convocatoria.findUniqueOrThrow({ where: { id: convocatoriaId }, select: { fechaFin: true } });
    return { actividad, convocatoriaId, estadoConvocatoria: estado, fechaFinCurso: fechaFin };
  }

  /** Para aprobar o rechazar: la actividad (FOR UPDATE) y la solicitud releída FOR UPDATE. */
  private async contextoDeSolicitud(tx: Tx, solicitudId: string, quien: QuienPlazos, permitirSuspendido = false) {
    const previa = await tx.solicitudPlazo.findUnique({ where: { id: solicitudId }, select: { actividadId: true } });
    if (!previa) throw noEncontrado('La solicitud no existe.');
    const ctx = await this.contexto(tx, previa.actividadId, quien, 'update', 'La solicitud no existe.', permitirSuspendido);
    const bloqueada = await this.solicitudBloqueada(tx, solicitudId);
    const solicitud = await tx.solicitudPlazo.findUniqueOrThrow({
      where: { id: bloqueada.id },
      select: { id: true, actividadId: true, tipo: true, alcance: true, nuevaFecha: true, motivo: true, estado: true, solicitadoPorId: true, destinatarios: { select: { matriculaId: true, grupoId: true } } },
    });
    return { ...ctx, solicitud };
  }

  private async solicitudBloqueada(tx: Tx, solicitudId: string) {
    await tx.$queryRaw`SELECT id FROM solicitudes_plazo WHERE id = ${solicitudId} FOR UPDATE`;
    const s = await tx.solicitudPlazo.findUnique({ where: { id: solicitudId }, select: { id: true, actividadId: true, estado: true, solicitadoPorId: true } });
    if (!s) throw noEncontrado('La solicitud no existe.');
    return s;
  }

  private exigirPendiente(s: { estado: string; solicitadoPorId: string }, actor: Actor): void {
    if (s.estado !== 'pendiente') throw conflicto('solicitud-resuelta', 'La solicitud ya fue resuelta o cancelada.');
    // D-173: nadie resuelve su propia solicitud (si ya no la quiere, la cancela).
    if (s.solicitadoPorId === actor.id) throw conflicto('autoaprobacion', 'No puedes resolver una solicitud que hiciste tú: cancélala o pide que la resuelva otra persona.');
  }

  /** Por qué no se puede pedir ni conceder ahora (para la vista); nulo si se puede. */
  private motivoSinGestion(estado: EstadoConvocatoria, a: { estado: 'borrador' | 'publicada'; fechaPublicacion: Date; vencimientoVigente: Date; calificacionesPublicadasEn: Date | null }, ahora: Date): string | null {
    if (gestionPlazos(estado) !== 'gestion') return `Con el curso en estado «${ETIQUETA_ESTADO_CURSO[estadoDeCurso(estado)]}» las extensiones y reaperturas son de solo consulta.`;
    const d = disponibilidad(a, ahora);
    if (a.estado !== 'publicada' || d === 'borrador' || d === 'programada') return 'La actividad todavía no es visible: antes de eso se editan sus fechas.';
    if (a.calificacionesPublicadasEn) return 'Las calificaciones ya están publicadas: no se pueden pedir ni conceder más plazos.';
    return null;
  }

  /**
   * Destinatarios de una solicitud nueva: «todos» no lleva ninguno; «seleccionados» lleva matrículas vigentes del curso
   * (individual) o grupos sin archivar del conjunto de la actividad (grupal, D-169). Se bloquean FOR SHARE.
   */
  private async resolverDestinatarios(tx: Tx, a: ActividadBloqueada, convocatoriaId: string, p: Peticion): Promise<Destinatarios> {
    const invalido = (mensaje: string) => solicitudIncorrecta('destinatarios-invalidos', mensaje);
    if (p.alcance === 'todos') {
      if (p.matriculaIds.length || p.grupoIds.length) throw invalido('Con alcance «todos» no se indican estudiantes ni grupos.');
      return { matriculaIds: [], grupoIds: [] };
    }
    if (a.modalidad === 'individual') {
      if (p.grupoIds.length) throw invalido('En una actividad individual se eligen estudiantes, no grupos.');
      if (!p.matriculaIds.length) throw invalido('Elige al menos un estudiante.');
      const ids = [...p.matriculaIds].sort();
      const filas = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM matriculas WHERE id IN (${Prisma.join(ids)}) AND convocatoria_id = ${convocatoriaId} AND estado = 'vigente' ORDER BY id FOR SHARE`;
      if (filas.length !== ids.length) throw invalido('Algún estudiante no tiene una matrícula vigente en este curso.');
      return { matriculaIds: ids, grupoIds: [] };
    }
    if (p.matriculaIds.length) throw invalido('En una actividad grupal se eligen grupos, no estudiantes.');
    if (!p.grupoIds.length) throw invalido('Elige al menos un grupo.');
    const ids = [...p.grupoIds].sort();
    await tx.$queryRaw`SELECT id FROM conjuntos_grupos WHERE id = ${a.conjuntoId!} FOR SHARE`;
    const filas = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM grupos WHERE id IN (${Prisma.join(ids)}) AND conjunto_id = ${a.conjuntoId!} AND archivado_en IS NULL ORDER BY id FOR SHARE`;
    if (filas.length !== ids.length) throw invalido('Algún grupo no existe en el conjunto de la actividad o está archivado.');
    return { matriculaIds: [], grupoIds: ids };
  }

  /**
   * Al aprobar: los destinatarios ya están guardados. Se bloquean otra vez, sin exigir que sigan vigentes: quien se retiró o el grupo
   * que se archivó entre la solicitud y la aprobación recibe un plazo que no usará (inofensivo) y no bloquea la decisión.
   */
  private async bloquearDestinatariosGuardados(tx: Tx, a: ActividadBloqueada, _convocatoriaId: string, p: Peticion): Promise<Destinatarios> {
    if (p.alcance === 'todos') return { matriculaIds: [], grupoIds: [] };
    if (p.matriculaIds.length) await tx.$queryRaw`SELECT id FROM matriculas WHERE id IN (${Prisma.join([...p.matriculaIds].sort())}) ORDER BY id FOR SHARE`;
    if (p.grupoIds.length) {
      await tx.$queryRaw`SELECT id FROM conjuntos_grupos WHERE id = ${a.conjuntoId!} FOR SHARE`;
      await tx.$queryRaw`SELECT id FROM grupos WHERE id IN (${Prisma.join([...p.grupoIds].sort())}) ORDER BY id FOR SHARE`;
    }
    return { matriculaIds: [...p.matriculaIds].sort(), grupoIds: [...p.grupoIds].sort() };
  }

  /**
   * D-174: la nueva fecha es futura y SUPERA el plazo vigente de cada destinatario (el general, si es para todos): nada se acorta.
   * Al pedirla es un 400; al aprobarla, si algo cambió desde entonces, un 409.
   */
  private async exigirMonotonia(tx: Tx, a: ActividadBloqueada, p: Peticion, dest: Destinatarios, ahora: Date, modo: 'solicitud' | 'aprobacion'): Promise<void> {
    const falla = (codigo: string, mensaje: string) => (modo === 'solicitud' ? solicitudIncorrecta(codigo, mensaje) : conflicto(codigo, mensaje));
    if (p.nuevaFecha.getTime() <= ahora.getTime()) throw falla('fecha-pasada', 'La nueva fecha debe ser posterior a este momento.');
    if (p.alcance === 'todos') {
      if (p.nuevaFecha.getTime() <= a.vencimientoVigente.getTime()) throw falla('fecha-no-posterior', 'La nueva fecha debe ser posterior al plazo vigente de la actividad.');
      return;
    }
    const concesiones = (await concesionesDeActividades(tx, [a.id])).get(a.id);
    for (const sujeto of [...dest.matriculaIds.map((matriculaId) => ({ matriculaId })), ...dest.grupoIds.map((grupoId) => ({ grupoId }))]) {
      if (p.nuevaFecha.getTime() <= plazoEfectivo(a, concesionesDelSujeto(concesiones, sujeto)).getTime()) {
        throw falla('fecha-no-posterior', 'La nueva fecha debe ser posterior al plazo vigente de cada estudiante o grupo elegido.');
      }
    }
  }

  // ================================================================================ efectos

  private async guardarDestinatarios(tx: Tx, solicitudId: string, a: ActividadBloqueada, dest: Destinatarios): Promise<void> {
    if (dest.matriculaIds.length) {
      await tx.destinatarioPlazo.createMany({ data: dest.matriculaIds.map((matriculaId) => ({ solicitudId, actividadId: a.id, modalidad: a.modalidad, matriculaId })) });
    }
    if (dest.grupoIds.length) {
      await tx.destinatarioPlazo.createMany({ data: dest.grupoIds.map((grupoId) => ({ solicitudId, actividadId: a.id, modalidad: a.modalidad, grupoId, conjuntoId: a.conjuntoId })) });
    }
  }

  /**
   * Efecto de aprobar: con «seleccionados» no cambia nada de la actividad (la concesión ya vale por su destinatario). Con «todos» sube
   * el plazo general vigente, deja su versión y registra la disponibilidad: `reabierta` (ciclo nuevo) si ya había cerrado,
   * `extendida` (mismo ciclo) si seguía abierta. La fecha de vencimiento original no se toca.
   */
  private async aplicar(tx: Tx, actor: Actor, a: ActividadBloqueada, p: Peticion, ahora: Date): Promise<void> {
    if (p.alcance !== 'todos') return;
    const adjuntos = (await tx.archivoActividad.findMany({ where: { actividadId: a.id, vigente: true }, select: { archivoId: true } })).map((x) => x.archivoId);
    const antes = { ...foto(a, adjuntos), vencimientoVigente: a.vencimientoVigente.toISOString() };
    const despues = { ...foto(a, adjuntos), vencimientoVigente: p.nuevaFecha.toISOString() };
    await tx.actividad.update({ where: { id: a.id }, data: { vencimientoVigente: p.nuevaFecha, version: { increment: 1 } } });
    await tx.versionActividad.create({ data: { actividadId: a.id, version: a.version + 1, cambiadoPorId: actor.id, motivo: p.motivo, antes, despues } });

    const ultimo = await tx.cambioDisponibilidadActividad.findFirst({ where: { actividadId: a.id }, orderBy: [{ ciclo: 'desc' }], select: { ciclo: true } });
    const ciclo = ultimo?.ciclo ?? 1;
    // El registro automático corre cada minuto: si aún no anotó la apertura (o el cierre) del ciclo que termina, se anota aquí.
    await tx.$executeRaw`
      INSERT INTO cambios_disponibilidad_actividad (id, actividad_id, tipo, ciclo, efectivo_en, registrado_en, origen)
      SELECT gen_random_uuid()::text, ${a.id}, 'abierta', ${ciclo}::int,
             GREATEST(${a.fechaPublicacion}::timestamptz, COALESCE((SELECT p.efectivo_en FROM cambios_disponibilidad_actividad p WHERE p.actividad_id = ${a.id} AND p.ciclo = ${ciclo}::int AND p.tipo = 'publicada'), ${a.fechaPublicacion}::timestamptz)),
             ${ahora}::timestamptz, 'sistema'
      WHERE NOT EXISTS (SELECT 1 FROM cambios_disponibilidad_actividad x WHERE x.actividad_id = ${a.id} AND x.ciclo = ${ciclo}::int AND x.tipo IN ('abierta', 'reabierta', 'publicacion_retirada'))
      ON CONFLICT (actividad_id, ciclo, tipo) WHERE tipo <> 'extendida' DO NOTHING`;
    const habiaCerrado = ahora.getTime() >= a.vencimientoVigente.getTime();
    if (habiaCerrado) {
      await tx.$executeRaw`
        INSERT INTO cambios_disponibilidad_actividad (id, actividad_id, tipo, ciclo, efectivo_en, registrado_en, origen)
        SELECT gen_random_uuid()::text, ${a.id}, 'cerrada', ${ciclo}::int, ${a.vencimientoVigente}::timestamptz, ${ahora}::timestamptz, 'sistema'
        WHERE NOT EXISTS (SELECT 1 FROM cambios_disponibilidad_actividad x WHERE x.actividad_id = ${a.id} AND x.ciclo = ${ciclo}::int AND x.tipo IN ('cerrada', 'publicacion_retirada'))
        ON CONFLICT (actividad_id, ciclo, tipo) WHERE tipo <> 'extendida' DO NOTHING`;
      await tx.cambioDisponibilidadActividad.create({ data: { actividadId: a.id, tipo: 'reabierta', ciclo: ciclo + 1, efectivoEn: ahora, origen: 'usuario', actorId: actor.id, motivo: p.motivo } });
    } else {
      await tx.cambioDisponibilidadActividad.create({ data: { actividadId: a.id, tipo: 'extendida', ciclo, efectivoEn: ahora, origen: 'usuario', actorId: actor.id, motivo: p.motivo } });
    }
  }

  /**
   * D-177: se puede extender el plazo a quien ya tiene «Sin entrega» (D-162) sin publicar; si entrega, el tutor recalifica. Se avisa
   * de ello en la respuesta (calificar acepta esa entrega: reemplazar un «Sin entrega» lleva motivo).
   */
  private async avisosSinEntrega(tx: Tx, a: ActividadBloqueada, p: Peticion, dest: Destinatarios): Promise<string[]> {
    const filas = await tx.entrega.findMany({
      where: {
        actividadId: a.id,
        calificacion: { sinEntrega: true },
        ...(p.alcance === 'seleccionados' ? { OR: [...(dest.matriculaIds.length ? [{ matriculaId: { in: dest.matriculaIds } }] : []), ...(dest.grupoIds.length ? [{ grupoId: { in: dest.grupoIds } }] : [])] } : {}),
      },
      select: { matricula: { select: { estudiante: { select: { nombres: true, apellidos: true } } } }, grupo: { select: { nombre: true } } },
    });
    const nombres = filas.map((f) => f.grupo?.nombre ?? (f.matricula ? nombreDe(f.matricula.estudiante) : '—')).sort((x, y) => x.localeCompare(y, 'es'));
    if (!nombres.length) return [];
    if (nombres.length > 10) return [`${nombres.length} estudiantes o grupos ya tienen registrado «Sin entrega» (nota 0, sin publicar): si entregan dentro del nuevo plazo, el tutor deberá recalificar.`];
    return nombres.map((n) => `${n} ya tiene registrado «Sin entrega» (nota 0, sin publicar): si entrega dentro del nuevo plazo, el tutor deberá recalificar.`);
  }

  /** Aviso (no rechazo): la nueva fecha cae después de la fecha de fin de la convocatoria (mismo criterio que las actividades). */
  private avisoFueraDelCurso(p: Peticion, fechaFinCurso: Date | null): string[] {
    if (!fechaFinCurso || p.nuevaFecha.getTime() < fechaFinCurso.getTime() + 86_400_000) return [];
    return ['La nueva fecha queda después de la fecha de fin del curso.'];
  }

  private valorAuditado(a: ActividadBloqueada, p: Peticion, dest: Destinatarios, directa: boolean): Prisma.InputJsonObject {
    return {
      actividadId: a.id,
      tipo: p.tipo,
      alcance: p.alcance,
      matriculaIds: dest.matriculaIds,
      grupoIds: dest.grupoIds,
      nuevaFecha: p.nuevaFecha.toISOString(),
      vencimientoVigente: a.vencimientoVigente.toISOString(),
      directa,
    };
  }

  /** Tras escribir: la vista se arma fuera de la transacción (ya confirmada). */
  private async vista(solicitudId: string, usuarioId: string, gestion = false): Promise<SolicitudPlazoVista> {
    const f = await this.prisma.solicitudPlazo.findUnique({ where: { id: solicitudId }, select: seleccionSolicitud });
    if (!f) throw noEncontrado('La solicitud no existe.');
    return vistaSolicitud(f, usuarioId, gestion);
  }
}

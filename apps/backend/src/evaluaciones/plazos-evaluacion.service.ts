import { Injectable } from '@nestjs/common';
import type { ResolucionPlazoDto } from '../actividades/dto.js';
import { nombreDe, seleccionSolicitud, vistaSolicitud, type SolicitudPlazoVista } from '../actividades/plazos-vista.js';
import type { QuienPlazos } from '../actividades/plazos.service.js';
import { cancelarPendientesPorSistema, concesionesDeEvaluaciones, concesionesDelSujeto, minutosDelSujeto } from '../actividades/plazos.js';
import { gestionPlazos } from '../actividades/reglas.js';
import { resumenDeCurso, type CursoResumenActividades } from '../actividades/vistas.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { etiquetaZona, fechaHoraVista, finDelDiaEnZona, instanteEnZona, type FechaHoraVista } from '../comun/zona-horaria.js';
import { tutorAlcanzaAsignatura } from '../cursos/alcance-tutor.js';
import { ETIQUETA_ESTADO_CURSO, estadoDeCurso } from '../cursos/estado.js';
import { leerEstadoBloqueando } from '../cursos/estructura.js';
import { asignaturaCongelada } from '../calificaciones/congelada.js';
import { matriculasVisibles } from '../cursos/tutores.service.js';
import { Prisma, type EstadoConvocatoria } from '../generated/prisma/client.js';
import { conflicto, noEncontrado, solicitudIncorrecta, textoOpcional } from '../institucional/comun.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Actor } from '../usuarios/usuarios.service.js';
import { OPCIONES_TX, type Tx } from './comun.js';
import type { SolicitudPlazoEvaluacionDto } from './dto.js';
import {
  cierreEfectivo,
  correctasVisibles,
  disponibilidadEvaluacion,
  disponibilidadParaEstudiante,
  duracionEfectiva,
  intentoVencido,
  limiteAmpliado,
  visibleParaEstudiante,
  type DisponibilidadEvaluacion,
  type MomentoRevision,
} from './reglas.js';

// ------------------------------------------------------------------------------- vistas

const NOTA_TIEMPO_NO_ALARGA_CIERRE = 'Más tiempo no alarga el cierre: si el estudiante empieza cerca del cierre, el tiempo adicional queda recortado; en ese caso pide también una extensión.';

export interface SujetoPlazoEvaluacionVista {
  tipo: 'estudiante';
  matriculaId: string;
  grupoId: null;
  nombre: string;
  /** Cierre que rige para el estudiante (cierre efectivo). */
  plazo: FechaHoraVista;
  extendido: boolean;
  abierto: boolean;
  /** Mayor concesión de «más tiempo» aprobada (0 si no tiene, D-246). */
  minutosAdicionales: number;
  /** Duración que rige para el estudiante (la de la evaluación más sus minutos adicionales). */
  duracionMinutos: number;
}

export interface PlazosDeEvaluacionVista {
  evaluacion: {
    id: string;
    titulo: string;
    asignaturaId: string;
    /** Disponibilidad general (la del cierre general vigente). */
    disponibilidad: DisponibilidadEvaluacion;
    /** Cierre original. */
    fechaCierre: FechaHoraVista;
    /** Cierre general vigente. */
    cierreVigente: FechaHoraVista;
    duracionMinutos: number;
    calificacionesPublicadas: boolean;
  };
  curso: CursoResumenActividades;
  permisos: { solicitar: boolean; resolver: boolean; conceder: boolean };
  /** Por qué no se puede pedir ni conceder ahora (nulo si se puede). */
  aviso: string | null;
  /** D-261: aclaración fija sobre el tiempo adicional. */
  notaTiempo: string;
  solicitudes: SolicitudPlazoVista[];
  /** Las matrículas vigentes del curso, con su cierre y su duración efectivos. */
  sujetos: SujetoPlazoEvaluacionVista[];
}

export interface ResultadoPlazoEvaluacion {
  solicitud: SolicitudPlazoVista;
  /** Avisos (no rechazos): D-248, D-257, D-258 y la fecha posterior al fin del curso. */
  avisos: string[];
}

/** Evaluación releída con los bloqueos tomados. */
interface EvaluacionBloqueada {
  id: string;
  titulo: string;
  estado: 'borrador' | 'publicada';
  fechaPublicacion: Date;
  fechaApertura: Date;
  fechaCierre: Date;
  cierreVigente: Date;
  duracionMinutos: number;
  intentosMaximos: number;
  verCorrectas: MomentoRevision;
  version: number;
  calificacionesPublicadasEn: Date | null;
  invalidadaEn: Date | null;
}

/** Lo que pide una solicitud, ya validado en forma. */
interface Peticion {
  tipo: 'extension' | 'reapertura' | 'tiempo';
  alcance: 'todos' | 'seleccionados';
  nuevaFecha: Date | null;
  minutos: number | null;
  motivo: string;
  matriculaIds: string[];
}

const MAX_NOMBRES_EN_AVISO = 10;

/**
 * Reaperturas, extensiones y «más tiempo» de las evaluaciones (§11.16, D-245…D-248, D-257, D-258), con el flujo de las actividades
 * (D-168…D-180, D-201): el tutor SOLICITA; el coordinador del programa o el administrador APRUEBAN o RECHAZAN, o CONCEDEN directamente.
 * Nada se acorta (D-174): una fecha supera el cierre efectivo de cada destinatario y los minutos superan los ya concedidos. Con las
 * calificaciones publicadas no se pide ni se resuelve. Toda escritura, con su auditoría, ocurre en una transacción; lo que la sesión
 * no alcanza es un 404.
 *
 * Alcance «todos» (solo reapertura): sube el cierre general vigente (con su versión y su registro de disponibilidad). «Seleccionados»:
 * se guarda por matrícula y el cierre y la duración que rigen salen de `cierreEfectivo` y `duracionEfectiva` (`reglas.ts`). Al aprobar,
 * el intento en curso que no venció amplía su límite, solo al alza (D-247).
 *
 * ORDEN DE BLOQUEOS: convocatoria FOR SHARE → alcance → evaluación FOR UPDATE (solicitar y cancelar, FOR SHARE) → matrículas FOR SHARE →
 * solicitud FOR UPDATE → intentos FOR UPDATE. Es el orden de la rendición (convocatoria → evaluación FOR SHARE → matrícula → intento),
 * así que un envío en curso y una aprobación se serializan en la evaluación.
 */
@Injectable()
export class PlazosEvaluacionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
  ) {}

  /** ¿La solicitud es de una evaluación? (las rutas de aprobar, rechazar y cancelar son comunes con las actividades). */
  async esDeEvaluacion(solicitudId: string): Promise<boolean> {
    const s = await this.prisma.solicitudPlazo.findUnique({ where: { id: solicitudId }, select: { evaluacionId: true } });
    return !!s?.evaluacionId;
  }

  // ================================================================================ consulta

  /** Solicitudes y plazos por estudiante de una evaluación. Tutor con alcance o administración (404 fuera del alcance). */
  async deEvaluacion(evaluacionId: string, quien: QuienPlazos, ahora: Date = new Date()): Promise<PlazosDeEvaluacionVista> {
    const e = await this.prisma.evaluacion.findUnique({
      where: { id: evaluacionId },
      select: {
        id: true,
        titulo: true,
        asignaturaId: true,
        estado: true,
        fechaPublicacion: true,
        fechaApertura: true,
        fechaCierre: true,
        cierreVigente: true,
        duracionMinutos: true,
        calificacionesPublicadasEn: true,
        invalidadaEn: true,
        asignatura: { select: { id: true, nombre: true, curso: { select: { id: true, nombre: true, convocatoria: { select: { id: true, estado: true, programaId: true } } } } } },
      },
    });
    const noExiste = () => noEncontrado('La evaluación no existe.');
    if (!e) throw noExiste();
    const conv = e.asignatura.curso.convocatoria;
    if (quien.tipo === 'tutor') {
      if (conv.estado === 'cancelada' || !(await tutorAlcanzaAsignatura(this.prisma, quien.usuarioId, e.asignaturaId))) throw noExiste();
    } else if (quien.programas && !quien.programas.includes(conv.programaId)) {
      throw noExiste();
    }
    const solicitudes = await this.prisma.solicitudPlazo.findMany({ where: { evaluacionId }, select: seleccionSolicitud, orderBy: [{ solicitadoEn: 'desc' }, { id: 'asc' }] });
    const concesiones = (await concesionesDeEvaluaciones(this.prisma, [evaluacionId])).get(evaluacionId);
    const matriculas = await this.prisma.matricula.findMany({
      where: { convocatoriaId: conv.id, estado: matriculasVisibles(estadoDeCurso(conv.estado)) },
      select: { id: true, estudiante: { select: { nombres: true, apellidos: true } } },
    });
    const sujetos = matriculas
      .map((m): SujetoPlazoEvaluacionVista => {
        const cierre = cierreEfectivo(e, concesionesDelSujeto(concesiones, { matriculaId: m.id }));
        const minutos = duracionEfectiva(0, minutosDelSujeto(concesiones, { matriculaId: m.id }));
        return {
          tipo: 'estudiante',
          matriculaId: m.id,
          grupoId: null,
          nombre: nombreDe(m.estudiante),
          plazo: fechaHoraVista(cierre),
          extendido: cierre.getTime() > e.fechaCierre.getTime(),
          abierto: e.invalidadaEn === null && disponibilidadParaEstudiante(e, concesionesDelSujeto(concesiones, { matriculaId: m.id }), ahora) === 'abierta',
          minutosAdicionales: minutos,
          duracionMinutos: e.duracionMinutos + minutos,
        };
      })
      .sort((x, y) => x.nombre.localeCompare(y.nombre, 'es'));
    const aviso = this.motivoSinGestion(conv.estado, e, ahora);
    const puede = aviso === null;
    return {
      evaluacion: {
        id: e.id,
        titulo: e.titulo,
        asignaturaId: e.asignaturaId,
        disponibilidad: disponibilidadEvaluacion(e, ahora),
        fechaCierre: fechaHoraVista(e.fechaCierre),
        cierreVigente: fechaHoraVista(e.cierreVigente),
        duracionMinutos: e.duracionMinutos,
        calificacionesPublicadas: !!e.calificacionesPublicadasEn,
      },
      curso: resumenDeCurso(e.asignatura.curso.id, e.asignatura.curso.nombre, conv.estado),
      permisos: { solicitar: puede && quien.tipo === 'tutor', resolver: puede && quien.tipo === 'gestion', conceder: puede && quien.tipo === 'gestion' },
      aviso,
      notaTiempo: NOTA_TIEMPO_NO_ALARGA_CIERRE,
      solicitudes: solicitudes.map((f) => vistaSolicitud(f, quien.usuarioId, quien.tipo === 'gestion')),
      sujetos,
    };
  }

  // ================================================================================ escritura: tutor

  /** El tutor pide un plazo mayor o más tiempo (D-168, D-246). No cambia nada hasta que se apruebe. */
  async solicitar(actor: Actor, evaluacionId: string, dto: SolicitudPlazoEvaluacionDto, ahora: Date = new Date()): Promise<ResultadoPlazoEvaluacion> {
    const peticion = this.peticionDe(dto);
    const { id, avisos } = await this.prisma.$transaction(async (tx) => {
      const { evaluacion, convocatoriaId, fechaFinCurso } = await this.contexto(tx, evaluacionId, { tipo: 'tutor', usuarioId: actor.id }, 'share');
      this.exigirPlazoAbierto(evaluacion, ahora);
      const dest = await this.resolverDestinatarios(tx, convocatoriaId, peticion);
      await this.exigirMonotonia(tx, evaluacion, peticion, dest, ahora, 'solicitud');
      const avisos = await this.avisos(tx, evaluacion, peticion, dest, convocatoriaId, ahora, fechaFinCurso);
      const s = await tx.solicitudPlazo.create({
        data: { evaluacionId, tipo: peticion.tipo, alcance: peticion.alcance, nuevaFecha: peticion.nuevaFecha, minutosAdicionales: peticion.minutos, motivo: peticion.motivo, solicitadoPorId: actor.id, solicitadoEn: ahora },
        select: { id: true },
      });
      await this.guardarDestinatarios(tx, s.id, evaluacionId, dest);
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'plazo.solicitado', recurso: 'solicitud_plazo', recursoId: s.id, valorNuevo: this.valorAuditado(evaluacion, peticion, dest, false), motivo: peticion.motivo, direccionIp: actor.direccionIp },
        tx,
      );
      return { id: s.id, avisos };
    }, OPCIONES_TX);
    return { solicitud: await this.vista(id, actor.id), avisos };
  }

  /** Solo la propia y solo si sigue pendiente. */
  async cancelar(actor: Actor, solicitudId: string, ahora: Date = new Date()): Promise<ResultadoPlazoEvaluacion> {
    await this.prisma.$transaction(async (tx) => {
      const previa = await tx.solicitudPlazo.findUnique({ where: { id: solicitudId }, select: { evaluacionId: true } });
      if (!previa?.evaluacionId) throw noEncontrado('La solicitud no existe.');
      await this.contexto(tx, previa.evaluacionId, { tipo: 'tutor', usuarioId: actor.id }, 'share', 'La solicitud no existe.', true);
      const s = await this.solicitudBloqueada(tx, solicitudId);
      if (s.solicitadoPorId !== actor.id) throw noEncontrado('La solicitud no existe.');
      if (s.estado !== 'pendiente') throw conflicto('solicitud-resuelta', 'La solicitud ya fue resuelta o cancelada.');
      await tx.solicitudPlazo.update({ where: { id: solicitudId }, data: { estado: 'cancelada', canceladoPorId: actor.id, origenCancelacion: 'usuario', canceladoEn: ahora } });
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'plazo.cancelado', recurso: 'solicitud_plazo', recursoId: solicitudId, valorAnterior: { estado: 'pendiente' }, valorNuevo: { estado: 'cancelada', evaluacionId: previa.evaluacionId }, direccionIp: actor.direccionIp },
        tx,
      );
    }, OPCIONES_TX);
    return { solicitud: await this.vista(solicitudId, actor.id), avisos: [] };
  }

  // ================================================================================ escritura: administración

  /** D-168, D-174: se aprueba tal cual se pidió. D-173: no la resuelve quien la pidió. */
  async aprobar(actor: Actor, programas: string[] | undefined, solicitudId: string, dto: ResolucionPlazoDto, ahora: Date = new Date()): Promise<ResultadoPlazoEvaluacion> {
    const motivoResolucion = textoOpcional(dto.motivo) ?? null;
    const avisos = await this.prisma.$transaction(async (tx) => {
      const { evaluacion, solicitud, convocatoriaId, fechaFinCurso } = await this.contextoDeSolicitud(tx, solicitudId, { tipo: 'gestion', usuarioId: actor.id, programas });
      this.exigirPendiente(solicitud, actor);
      this.exigirPlazoAbierto(evaluacion, ahora);
      const peticion: Peticion = {
        tipo: solicitud.tipo,
        alcance: solicitud.alcance,
        nuevaFecha: solicitud.nuevaFecha,
        minutos: solicitud.minutosAdicionales,
        motivo: solicitud.motivo,
        matriculaIds: solicitud.destinatarios.flatMap((d) => (d.matriculaId ? [d.matriculaId] : [])),
      };
      // Los destinatarios se bloquean otra vez (FOR SHARE): un envío o un retiro en curso espera a esta transacción.
      const dest = await this.bloquearDestinatariosGuardados(tx, peticion);
      await this.exigirMonotonia(tx, evaluacion, peticion, dest, ahora, 'aprobacion');
      const avisos = await this.avisos(tx, evaluacion, peticion, dest, convocatoriaId, ahora, fechaFinCurso);
      const vencimientoAnterior = peticion.tipo === 'tiempo' ? null : evaluacion.cierreVigente;
      await tx.solicitudPlazo.update({ where: { id: solicitudId }, data: { estado: 'aprobada', resueltoPorId: actor.id, resueltoEn: ahora, motivoResolucion, vencimientoAnterior } });
      await this.aplicar(tx, actor, evaluacion, solicitudId, peticion, dest, ahora);
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'plazo.aprobado',
          recurso: 'solicitud_plazo',
          recursoId: solicitudId,
          valorAnterior: { estado: 'pendiente' },
          valorNuevo: { ...this.valorAuditado(evaluacion, peticion, dest, false), estado: 'aprobada', ...(vencimientoAnterior ? { vencimientoAnterior: vencimientoAnterior.toISOString() } : {}) },
          motivo: motivoResolucion,
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      return avisos;
    }, OPCIONES_TX);
    return { solicitud: await this.vista(solicitudId, actor.id, true), avisos };
  }

  /** El motivo es obligatorio. D-173: no la resuelve quien la pidió. Con el curso Suspendido se puede rechazar (D-179). */
  async rechazar(actor: Actor, programas: string[] | undefined, solicitudId: string, dto: ResolucionPlazoDto, ahora: Date = new Date()): Promise<ResultadoPlazoEvaluacion> {
    const motivoResolucion = textoOpcional(dto.motivo) ?? null;
    if (!motivoResolucion || motivoResolucion.length < 3) throw solicitudIncorrecta('motivo-obligatorio', 'Escribe el motivo del rechazo.');
    await this.prisma.$transaction(async (tx) => {
      const { solicitud } = await this.contextoDeSolicitud(tx, solicitudId, { tipo: 'gestion', usuarioId: actor.id, programas }, true);
      this.exigirPendiente(solicitud, actor);
      await tx.solicitudPlazo.update({ where: { id: solicitudId }, data: { estado: 'rechazada', resueltoPorId: actor.id, resueltoEn: ahora, motivoResolucion } });
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'plazo.rechazado', recurso: 'solicitud_plazo', recursoId: solicitudId, valorAnterior: { estado: 'pendiente' }, valorNuevo: { estado: 'rechazada', evaluacionId: solicitud.evaluacionId }, motivo: motivoResolucion, direccionIp: actor.direccionIp },
        tx,
      );
    }, OPCIONES_TX);
    return { solicitud: await this.vista(solicitudId, actor.id, true), avisos: [] };
  }

  /** D-168: el coordinador del programa o el administrador conceden directamente (nace aprobada, con su motivo). */
  async conceder(actor: Actor, programas: string[] | undefined, evaluacionId: string, dto: SolicitudPlazoEvaluacionDto, ahora: Date = new Date()): Promise<ResultadoPlazoEvaluacion> {
    const peticion = this.peticionDe(dto);
    const { id, avisos } = await this.prisma.$transaction(async (tx) => {
      const { evaluacion, convocatoriaId, fechaFinCurso } = await this.contexto(tx, evaluacionId, { tipo: 'gestion', usuarioId: actor.id, programas }, 'update');
      this.exigirPlazoAbierto(evaluacion, ahora);
      const dest = await this.resolverDestinatarios(tx, convocatoriaId, peticion);
      await this.exigirMonotonia(tx, evaluacion, peticion, dest, ahora, 'solicitud');
      const avisos = await this.avisos(tx, evaluacion, peticion, dest, convocatoriaId, ahora, fechaFinCurso);
      const vencimientoAnterior = peticion.tipo === 'tiempo' ? null : evaluacion.cierreVigente;
      const s = await tx.solicitudPlazo.create({
        data: {
          evaluacionId,
          tipo: peticion.tipo,
          alcance: peticion.alcance,
          nuevaFecha: peticion.nuevaFecha,
          minutosAdicionales: peticion.minutos,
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
      await this.guardarDestinatarios(tx, s.id, evaluacionId, dest);
      await this.aplicar(tx, actor, evaluacion, s.id, peticion, dest, ahora);
      // D-180: quien concede deja sin efecto sus propias solicitudes pendientes en esta evaluación (las cancela el sistema).
      await cancelarPendientesPorSistema(tx, this.auditoria, { evaluacionId, solicitadoPorId: actor.id }, ahora, { actorId: actor.id, direccionIp: actor.direccionIp, razon: 'Plazo concedido directamente por quien lo había solicitado' });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'plazo.concedido',
          recurso: 'solicitud_plazo',
          recursoId: s.id,
          valorNuevo: { ...this.valorAuditado(evaluacion, peticion, dest, true), ...(vencimientoAnterior ? { vencimientoAnterior: vencimientoAnterior.toISOString() } : {}) },
          motivo: peticion.motivo,
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      return { id: s.id, avisos };
    }, OPCIONES_TX);
    return { solicitud: await this.vista(id, actor.id, true), avisos };
  }

  // ================================================================================ validaciones

  /** Forma de la solicitud: tipo, alcance, fecha o minutos coherentes (D-172, D-246) y destinatarios sin repetir. */
  private peticionDe(dto: SolicitudPlazoEvaluacionDto): Peticion {
    const motivo = textoOpcional(dto.motivo) ?? '';
    if (motivo.length < 3) throw solicitudIncorrecta('motivo-obligatorio', 'Escribe el motivo.');
    const matriculaIds = [...new Set(dto.matriculaIds ?? [])];
    if (dto.tipo === 'tiempo') {
      if (dto.alcance !== 'seleccionados') throw solicitudIncorrecta('alcance-invalido', '«Más tiempo» es solo para estudiantes seleccionados.');
      if (dto.nuevaFecha) throw solicitudIncorrecta('fecha-no-admitida', '«Más tiempo» se pide en minutos, sin fecha.');
      const minutos = dto.minutosAdicionales;
      if (typeof minutos !== 'number' || !Number.isInteger(minutos) || minutos < 1 || minutos > 480) throw solicitudIncorrecta('minutos-invalidos', 'Los minutos adicionales deben ser un entero de 1 a 480.');
      return { tipo: 'tiempo', alcance: 'seleccionados', nuevaFecha: null, minutos, motivo, matriculaIds };
    }
    if (dto.minutosAdicionales !== undefined && dto.minutosAdicionales !== null) throw solicitudIncorrecta('minutos-no-admitidos', 'Los minutos adicionales son solo del tipo «más tiempo».');
    const nuevaFecha = dto.nuevaFecha ? instanteEnZona(dto.nuevaFecha) : null;
    if (!nuevaFecha) throw solicitudIncorrecta('fecha-invalida', `La fecha y hora no es válida (AAAA-MM-DDTHH:mm, ${etiquetaZona()}).`);
    if (dto.tipo === 'extension' && dto.alcance !== 'seleccionados') {
      throw solicitudIncorrecta('alcance-invalido', 'Una extensión es solo para estudiantes seleccionados; para todos se pide una reapertura.');
    }
    return { tipo: dto.tipo, alcance: dto.alcance, nuevaFecha, minutos: null, motivo, matriculaIds };
  }

  /** La evaluación está publicada y ya es visible (antes de eso sus fechas se editan) y sin calificaciones publicadas (como D-171). */
  private exigirPlazoAbierto(e: EvaluacionBloqueada, ahora: Date): void {
    if (e.invalidadaEn) throw conflicto('evaluacion-invalidada', 'La evaluación está invalidada: es de solo lectura y no admite plazos.');
    if (!visibleParaEstudiante(e, ahora)) throw conflicto('evaluacion-no-visible', 'La evaluación todavía no es visible: antes de eso se editan sus fechas.');
    if (e.calificacionesPublicadasEn) throw conflicto('calificaciones-publicadas', 'Las calificaciones de esta evaluación ya están publicadas: no se pueden pedir ni conceder más plazos.');
  }

  /** Convocatoria FOR SHARE → alcance → curso En curso → evaluación FOR SHARE/UPDATE; devuelve la evaluación releída. */
  private async contexto(tx: Tx, evaluacionId: string, quien: QuienPlazos, bloqueo: 'share' | 'update', mensajeNoExiste = 'La evaluación no existe.', permitirSuspendido = false) {
    const noExiste = () => noEncontrado(mensajeNoExiste);
    const previo = await tx.evaluacion.findUnique({
      where: { id: evaluacionId },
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
    if (bloqueo === 'update') await tx.$queryRaw`SELECT id FROM evaluaciones WHERE id = ${evaluacionId} FOR UPDATE`;
    else await tx.$queryRaw`SELECT id FROM evaluaciones WHERE id = ${evaluacionId} FOR SHARE`;
    await asignaturaCongelada(tx, previo.asignaturaId);
    const evaluacion: EvaluacionBloqueada = await tx.evaluacion.findUniqueOrThrow({
      where: { id: evaluacionId },
      select: {
        id: true,
        titulo: true,
        estado: true,
        fechaPublicacion: true,
        fechaApertura: true,
        fechaCierre: true,
        cierreVigente: true,
        duracionMinutos: true,
        intentosMaximos: true,
        verCorrectas: true,
        version: true,
        calificacionesPublicadasEn: true,
        invalidadaEn: true,
      },
    });
    const { fechaFin } = await tx.convocatoria.findUniqueOrThrow({ where: { id: convocatoriaId }, select: { fechaFin: true } });
    return { evaluacion, convocatoriaId, estadoConvocatoria: estado, fechaFinCurso: fechaFin };
  }

  /** Para aprobar o rechazar: la evaluación (FOR UPDATE) y la solicitud releída FOR UPDATE. */
  private async contextoDeSolicitud(tx: Tx, solicitudId: string, quien: QuienPlazos, permitirSuspendido = false) {
    const previa = await tx.solicitudPlazo.findUnique({ where: { id: solicitudId }, select: { evaluacionId: true } });
    if (!previa?.evaluacionId) throw noEncontrado('La solicitud no existe.');
    const ctx = await this.contexto(tx, previa.evaluacionId, quien, 'update', 'La solicitud no existe.', permitirSuspendido);
    const bloqueada = await this.solicitudBloqueada(tx, solicitudId);
    const solicitud = await tx.solicitudPlazo.findUniqueOrThrow({
      where: { id: bloqueada.id },
      select: { id: true, evaluacionId: true, tipo: true, alcance: true, nuevaFecha: true, minutosAdicionales: true, motivo: true, estado: true, solicitadoPorId: true, destinatarios: { select: { matriculaId: true } } },
    });
    return { ...ctx, solicitud };
  }

  private async solicitudBloqueada(tx: Tx, solicitudId: string) {
    await tx.$queryRaw`SELECT id FROM solicitudes_plazo WHERE id = ${solicitudId} FOR UPDATE`;
    const s = await tx.solicitudPlazo.findUnique({ where: { id: solicitudId }, select: { id: true, evaluacionId: true, estado: true, solicitadoPorId: true } });
    if (!s) throw noEncontrado('La solicitud no existe.');
    return s;
  }

  private exigirPendiente(s: { estado: string; solicitadoPorId: string }, actor: Actor): void {
    if (s.estado !== 'pendiente') throw conflicto('solicitud-resuelta', 'La solicitud ya fue resuelta o cancelada.');
    // D-173: nadie resuelve su propia solicitud (si ya no la quiere, la cancela).
    if (s.solicitadoPorId === actor.id) throw conflicto('autoaprobacion', 'No puedes resolver una solicitud que hiciste tú: cancélala o pide que la resuelva otra persona.');
  }

  /** Por qué no se puede pedir ni conceder ahora (para la vista); nulo si se puede. */
  private motivoSinGestion(estado: EstadoConvocatoria, e: { estado: 'borrador' | 'publicada'; fechaPublicacion: Date; calificacionesPublicadasEn: Date | null; invalidadaEn: Date | null }, ahora: Date): string | null {
    if (gestionPlazos(estado) !== 'gestion') return `Con el curso en estado «${ETIQUETA_ESTADO_CURSO[estadoDeCurso(estado)]}» las extensiones y reaperturas son de solo consulta.`;
    if (e.invalidadaEn) return 'La evaluación está invalidada: es de solo lectura y no admite plazos.';
    if (!visibleParaEstudiante(e, ahora)) return 'La evaluación todavía no es visible: antes de eso se editan sus fechas.';
    if (e.calificacionesPublicadasEn) return 'Las calificaciones ya están publicadas: no se pueden pedir ni conceder más plazos.';
    return null;
  }

  /** Destinatarios de una solicitud nueva: «todos» no lleva ninguno; «seleccionados» lleva matrículas vigentes del curso (FOR SHARE). */
  private async resolverDestinatarios(tx: Tx, convocatoriaId: string, p: Peticion): Promise<string[]> {
    const invalido = (mensaje: string) => solicitudIncorrecta('destinatarios-invalidos', mensaje);
    if (p.alcance === 'todos') {
      if (p.matriculaIds.length) throw invalido('Con alcance «todos» no se indican estudiantes.');
      return [];
    }
    if (!p.matriculaIds.length) throw invalido('Elige al menos un estudiante.');
    const ids = [...p.matriculaIds].sort();
    const filas = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM matriculas WHERE id IN (${Prisma.join(ids)}) AND convocatoria_id = ${convocatoriaId} AND estado = 'vigente' ORDER BY id FOR SHARE`;
    if (filas.length !== ids.length) throw invalido('Algún estudiante no tiene una matrícula vigente en este curso.');
    return ids;
  }

  /**
   * Al aprobar: los destinatarios ya están guardados. Se bloquean otra vez, sin exigir que sigan vigentes: quien se retiró entre la
   * solicitud y la aprobación recibe un plazo que no usará (inofensivo) y no bloquea la decisión.
   */
  private async bloquearDestinatariosGuardados(tx: Tx, p: Peticion): Promise<string[]> {
    if (p.alcance === 'todos' || !p.matriculaIds.length) return [];
    const ids = [...p.matriculaIds].sort();
    await tx.$queryRaw`SELECT id FROM matriculas WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR SHARE`;
    return ids;
  }

  /**
   * D-174: la fecha es futura y SUPERA el cierre efectivo de cada destinatario (el general, si es para todos); los minutos SUPERAN los ya
   * concedidos a cada uno (D-246). Al pedirla es un 400; al aprobarla, si algo cambió desde entonces, un 409.
   */
  private async exigirMonotonia(tx: Tx, e: EvaluacionBloqueada, p: Peticion, dest: string[], ahora: Date, modo: 'solicitud' | 'aprobacion'): Promise<void> {
    const falla = (codigo: string, mensaje: string) => (modo === 'solicitud' ? solicitudIncorrecta(codigo, mensaje) : conflicto(codigo, mensaje));
    if (p.tipo === 'tiempo') {
      const concesiones = (await concesionesDeEvaluaciones(tx, [e.id])).get(e.id);
      for (const matriculaId of dest) {
        const vigente = duracionEfectiva(0, minutosDelSujeto(concesiones, { matriculaId }));
        if (p.minutos! <= vigente) throw falla('minutos-no-superiores', 'Los minutos adicionales deben superar los ya concedidos a cada estudiante elegido.');
      }
      return;
    }
    const nuevaFecha = p.nuevaFecha!;
    if (nuevaFecha.getTime() <= ahora.getTime()) throw falla('fecha-pasada', 'La nueva fecha debe ser posterior a este momento.');
    if (p.alcance === 'todos') {
      if (nuevaFecha.getTime() <= e.cierreVigente.getTime()) throw falla('fecha-no-posterior', 'La nueva fecha debe ser posterior al cierre vigente de la evaluación.');
      return;
    }
    const concesiones = (await concesionesDeEvaluaciones(tx, [e.id])).get(e.id);
    for (const matriculaId of dest) {
      if (nuevaFecha.getTime() <= cierreEfectivo(e, concesionesDelSujeto(concesiones, { matriculaId })).getTime()) {
        throw falla('fecha-no-posterior', 'La nueva fecha debe ser posterior al cierre vigente de cada estudiante elegido.');
      }
    }
  }

  // ================================================================================ efectos

  private async guardarDestinatarios(tx: Tx, solicitudId: string, evaluacionId: string, dest: string[]): Promise<void> {
    if (dest.length) await tx.destinatarioPlazo.createMany({ data: dest.map((matriculaId) => ({ solicitudId, evaluacionId, matriculaId })) });
  }

  /**
   * Efecto de aprobar (con la solicitud ya marcada aprobada). Con «todos» sube el cierre general vigente, deja su versión y registra la
   * disponibilidad: `reabierta` (ciclo nuevo) si ya había cerrado, `extendida` (mismo ciclo) si seguía abierta; el cierre original no se
   * toca. Con «seleccionados» la concesión ya vale por su destinatario. En ambos casos, los intentos en curso se amplían (D-247).
   */
  private async aplicar(tx: Tx, actor: Actor, e: EvaluacionBloqueada, solicitudId: string, p: Peticion, dest: string[], ahora: Date): Promise<void> {
    let cierreVigente = e.cierreVigente;
    if (p.alcance === 'todos') {
      cierreVigente = p.nuevaFecha!;
      await this.subirCierreGeneral(tx, actor, e, p, ahora);
    }
    await this.ampliarIntentos(tx, actor, e, cierreVigente, solicitudId, p, dest, ahora);
  }

  private async subirCierreGeneral(tx: Tx, actor: Actor, e: EvaluacionBloqueada, p: Peticion, ahora: Date): Promise<void> {
    const nuevo = p.nuevaFecha!;
    await tx.evaluacion.update({ where: { id: e.id }, data: { cierreVigente: nuevo, version: { increment: 1 } } });
    await tx.versionEvaluacion.create({
      data: { evaluacionId: e.id, version: e.version + 1, cambiadoPorId: actor.id, motivo: p.motivo, antes: { cierreVigente: e.cierreVigente.toISOString() }, despues: { cierreVigente: nuevo.toISOString() } },
    });
    const ultimo = await tx.cambioDisponibilidadEvaluacion.findFirst({ where: { evaluacionId: e.id }, orderBy: [{ ciclo: 'desc' }], select: { ciclo: true } });
    const ciclo = ultimo?.ciclo ?? 1;
    // El registro automático corre cada minuto: si aún no anotó la apertura (o el cierre) del ciclo que termina, se anota aquí.
    await tx.$executeRaw`
      INSERT INTO cambios_disponibilidad_evaluacion (id, evaluacion_id, tipo, ciclo, efectivo_en, registrado_en, origen)
      SELECT gen_random_uuid()::text, ${e.id}, 'abierta', ${ciclo}::int,
             GREATEST(${e.fechaApertura}::timestamptz, COALESCE((SELECT p.efectivo_en FROM cambios_disponibilidad_evaluacion p WHERE p.evaluacion_id = ${e.id} AND p.ciclo = ${ciclo}::int AND p.tipo = 'publicada'), ${e.fechaApertura}::timestamptz)),
             ${ahora}::timestamptz, 'sistema'
      WHERE NOT EXISTS (SELECT 1 FROM cambios_disponibilidad_evaluacion x WHERE x.evaluacion_id = ${e.id} AND x.ciclo = ${ciclo}::int AND x.tipo IN ('abierta', 'reabierta', 'extendida', 'publicacion_retirada'))
      ON CONFLICT (evaluacion_id, ciclo, tipo) WHERE tipo <> 'extendida' DO NOTHING`;
    const habiaCerrado = ahora.getTime() >= e.cierreVigente.getTime();
    if (habiaCerrado) {
      await tx.$executeRaw`
        INSERT INTO cambios_disponibilidad_evaluacion (id, evaluacion_id, tipo, ciclo, efectivo_en, registrado_en, origen)
        SELECT gen_random_uuid()::text, ${e.id}, 'cerrada', ${ciclo}::int, ${e.cierreVigente}::timestamptz, ${ahora}::timestamptz, 'sistema'
        WHERE NOT EXISTS (SELECT 1 FROM cambios_disponibilidad_evaluacion x WHERE x.evaluacion_id = ${e.id} AND x.ciclo = ${ciclo}::int AND x.tipo IN ('cerrada', 'publicacion_retirada'))
        ON CONFLICT (evaluacion_id, ciclo, tipo) WHERE tipo <> 'extendida' DO NOTHING`;
      await tx.cambioDisponibilidadEvaluacion.create({ data: { evaluacionId: e.id, tipo: 'reabierta', ciclo: ciclo + 1, efectivoEn: ahora, origen: 'usuario', actorId: actor.id, motivo: p.motivo } });
    } else {
      await tx.cambioDisponibilidadEvaluacion.create({ data: { evaluacionId: e.id, tipo: 'extendida', ciclo, efectivoEn: ahora, origen: 'usuario', actorId: actor.id, motivo: p.motivo } });
    }
  }

  /**
   * D-247: tras aprobar, el intento en curso que no venció amplía su límite con la duración y el cierre efectivos de su estudiante, solo
   * al alza. Alcanza a los destinatarios (seleccionados) o a todos (el cierre general subió). Cada intento se bloquea FOR UPDATE y se
   * relee: uno que acaba de cerrarse no se toca. El disparador de la base solo deja subir el límite de un intento en curso.
   */
  private async ampliarIntentos(tx: Tx, actor: Actor, e: EvaluacionBloqueada, cierreVigente: Date, solicitudId: string, p: Peticion, dest: string[], ahora: Date): Promise<void> {
    const concesiones = (await concesionesDeEvaluaciones(tx, [e.id])).get(e.id);
    const candidatos = await tx.intentoEvaluacion.findMany({
      where: { evaluacionId: e.id, estado: 'en_curso', ...(p.alcance === 'seleccionados' ? { matriculaId: { in: dest } } : {}) },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    for (const { id } of candidatos) {
      await tx.$queryRaw`SELECT id FROM intentos_evaluacion WHERE id = ${id} FOR UPDATE`;
      const i = await tx.intentoEvaluacion.findUnique({ where: { id }, select: { estado: true, matriculaId: true, iniciadoEn: true, limiteEn: true } });
      if (!i || i.estado !== 'en_curso') continue;
      const sujeto = { matriculaId: i.matriculaId };
      const cierre = cierreEfectivo({ cierreVigente }, concesionesDelSujeto(concesiones, sujeto));
      const duracion = duracionEfectiva(e.duracionMinutos, minutosDelSujeto(concesiones, sujeto));
      const nuevo = limiteAmpliado(i.limiteEn, i.iniciadoEn, duracion, cierre, ahora);
      if (!nuevo) continue;
      await tx.intentoEvaluacion.update({ where: { id }, data: { limiteEn: nuevo } });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'evaluacion.intento_limite_ampliado',
          recurso: 'intento_evaluacion',
          recursoId: id,
          valorAnterior: { limiteEn: i.limiteEn.toISOString() },
          valorNuevo: { limiteEn: nuevo.toISOString(), evaluacionId: e.id, solicitudId, tipo: p.tipo },
          motivo: p.motivo,
          direccionIp: actor.direccionIp,
        },
        tx,
      );
    }
  }

  // ================================================================================ avisos (no son rechazos)

  /**
   * Avisos de la solicitud, calculados con el estado ANTES de aplicarla: D-257 («No rendida» en borrador), D-258 (sin intentos
   * restantes), D-248 (ya vio las respuestas correctas) y la fecha posterior al fin del curso.
   */
  private async avisos(tx: Tx, e: EvaluacionBloqueada, p: Peticion, dest: string[], convocatoriaId: string, ahora: Date, fechaFinCurso: Date | null): Promise<string[]> {
    const avisos: string[] = [];
    const matriculas = await tx.matricula.findMany({
      where: { convocatoriaId, estado: 'vigente', ...(p.alcance === 'seleccionados' ? { id: { in: dest } } : {}) },
      select: {
        id: true,
        estudiante: { select: { nombres: true, apellidos: true } },
        calificacionesEvaluacion: { where: { evaluacionId: e.id, noRendida: true }, select: { id: true } },
        intentosEvaluacion: { where: { evaluacionId: e.id }, select: { estado: true, limiteEn: true } },
      },
    });
    const concesiones = (await concesionesDeEvaluaciones(tx, [e.id])).get(e.id);
    const noRendida: string[] = [];
    const sinIntentos: string[] = [];
    const vieronCorrectas: string[] = [];
    // D-260: lo de «al cierre» se revela con el mayor cierre efectivo de todos.
    const dGlobal = disponibilidadParaEstudiante(e, matriculas.flatMap((m) => concesionesDelSujeto(concesiones, { matriculaId: m.id })), ahora);
    for (const m of matriculas) {
      const nombre = nombreDe(m.estudiante);
      if (m.calificacionesEvaluacion.length) noRendida.push(nombre);
      const finalizados = m.intentosEvaluacion.filter((i) => i.estado === 'finalizado').length;
      const enCurso = m.intentosEvaluacion.some((i) => i.estado === 'en_curso' && !intentoVencido(i.limiteEn, ahora));
      if (finalizados >= e.intentosMaximos && !enCurso) sinIntentos.push(nombre);
      if (finalizados > 0) {
        const d = disponibilidadParaEstudiante(e, concesionesDelSujeto(concesiones, { matriculaId: m.id }), ahora);
        if (correctasVisibles(e.verCorrectas, true, d, { usados: m.intentosEvaluacion.length, maximos: e.intentosMaximos, enCurso }, false, dGlobal)) vieronCorrectas.push(nombre);
      }
    }
    const lista = (nombres: string[], porNombre: (n: string) => string, resumen: (n: number) => string) => {
      if (!nombres.length) return;
      nombres.sort((x, y) => x.localeCompare(y, 'es'));
      if (nombres.length > MAX_NOMBRES_EN_AVISO) avisos.push(resumen(nombres.length));
      else avisos.push(...nombres.map(porNombre));
    };
    lista(
      noRendida,
      (n) => `${n} tiene registrada «No rendida» (nota 0, sin publicar): si rinde dentro del nuevo plazo, el tutor deberá recalificar.`,
      (n) => `${n} estudiantes tienen registrada «No rendida» (nota 0, sin publicar): si rinden dentro del nuevo plazo, el tutor deberá recalificar.`,
    );
    lista(
      sinIntentos,
      (n) => `${n} ya usó todos sus intentos: no podrá rendir otra vez sin más intentos permitidos.`,
      (n) => `${n} estudiantes ya usaron todos sus intentos: no podrán rendir otra vez sin más intentos permitidos.`,
    );
    lista(
      vieronCorrectas,
      (n) => `${n} ya pudo ver las respuestas correctas: al reabrir o extender, podría compartirlas.`,
      (n) => `${n} estudiantes ya pudieron ver las respuestas correctas: al reabrir o extender, podrían compartirlas.`,
    );
    if (p.nuevaFecha && fechaFinCurso && p.nuevaFecha.getTime() >= finDelDiaEnZona(fechaFinCurso).getTime()) avisos.push('La nueva fecha queda después de la fecha de fin del curso.');
    return avisos;
  }

  private valorAuditado(e: EvaluacionBloqueada, p: Peticion, dest: string[], directa: boolean): Prisma.InputJsonObject {
    return {
      evaluacionId: e.id,
      tipo: p.tipo,
      alcance: p.alcance,
      matriculaIds: dest,
      nuevaFecha: p.nuevaFecha ? p.nuevaFecha.toISOString() : null,
      minutosAdicionales: p.minutos,
      cierreVigente: e.cierreVigente.toISOString(),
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

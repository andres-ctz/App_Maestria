import { ForbiddenException, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EstadoConvocatoria, EstadoOferta, EstadoPostulacion, Prisma, ResultadoAdmision } from '../generated/prisma/client.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { ETIQUETA_ESTADO, hoyEnZona } from '../convocatorias/convocatorias.service.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { aFecha, conflicto, deFecha, noEncontrado, solicitudIncorrecta } from '../institucional/comun.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { transicionPostulacion } from '../postulaciones/transicion.js';
import type { Actor } from '../usuarios/usuarios.service.js';
import { bloquearConvocatoria, contarOcupados } from './cupos.js';
import type { DecisionDto, OfertaDto } from './dto.js';
import { diaDelLimite, finDelDiaEnZona } from './fechas.js';
import { zonaInstitucional } from '../comun/zona-horaria.js';

type Cliente = Prisma.TransactionClient;

/** Tiempo máximo de las transacciones que bloquean la convocatoria (los bloqueos esperan en cola). */
const OPCIONES_TX = { timeout: 10_000 };

/** Estados en los que el postulante todavía puede responder una oferta pendiente. */
const ESTADOS_RESPUESTA: EstadoConvocatoria[] = ['abierta', 'preparacion'];

export interface PersonaVista {
  nombres: string;
  apellidos: string;
  correo: string;
  identificacion: string;
}

export interface OfertaVista {
  id: string;
  postulacionId: string;
  estado: EstadoOferta;
  enviadaEn: string;
  /** Último día para responder (AAAA-MM-DD, hora de Ecuador). */
  fechaLimite: string;
  respondidaEn: string | null;
  motivoAnulacion: string | null;
  motivoSalto: string | null;
  postulante: PersonaVista;
  creadaPor: string;
}

export interface MiOfertaVista {
  id: string;
  estado: EstadoOferta;
  enviadaEn: string;
  fechaLimite: string;
  respondidaEn: string | null;
  convocatoria: { id: string; nombre: string; programa: { codigo: string; nombre: string } };
  /** Solo se puede responder mientras esté pendiente y no haya vencido. */
  puedeResponder: boolean;
}

export interface ResumenAdmisiones {
  convocatoria: { id: string; nombre: string; estado: EstadoConvocatoria; programa: { id: string; codigo: string; nombre: string } };
  /** Si se pueden registrar decisiones y ofertas con la convocatoria en su estado actual (D-052). */
  admiteDecisiones: boolean;
  /** Último día (AAAA-MM-DD) que se puede poner como fecha límite de una oferta: el anterior al inicio del curso (D-063). */
  fechaLimiteMaxima: string | null;
  cupos: { total: number; asignados: number; reservadosPorOfertas: number; disponibles: number };
  validadasSinDecision: { postulacionId: string; validadaEn: string; postulante: PersonaVista }[];
  listaEspera: { posicion: number; postulacionId: string; validadaEn: string; postulante: PersonaVista; ofertaPendienteId: string | null }[];
  ofertas: OfertaVista[];
  admitidas: { postulacionId: string; asignadaEn: string; ofertaId: string | null; postulante: PersonaVista }[];
}

export interface DecisionVista {
  id: string;
  resultado: ResultadoAdmision;
  observaciones: string | null;
  creadoEn: string;
  responsable: string;
}

const persona = { select: { nombres: true, apellidos: true, correo: true, numeroIdentificacion: true } } as const;
const aPersona = (u: { nombres: string; apellidos: string; correo: string; numeroIdentificacion: string }): PersonaVista => ({
  nombres: u.nombres,
  apellidos: u.apellidos,
  correo: u.correo,
  identificacion: u.numeroIdentificacion,
});

/** Orden de la lista de espera (D-053): por fecha de validación y, si empatan, por id. */
export const ORDEN_LISTA = [{ validadaEn: 'asc' }, { id: 'asc' }] as const satisfies Prisma.PostulacionOrderByWithRelationInput[];

/**
 * Admisiones, lista de espera y ofertas de vacante (§7). Los cupos nunca se guardan: disponibles =
 * cupos − asignaciones vigentes − ofertas pendientes (D-031, D-032). Toda operación que ocupa cupos
 * bloquea antes la fila de la convocatoria, así dos personas no pueden tomar el último cupo a la vez.
 */
@Injectable()
export class AdmisionesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AdmisionesService.name);
  private temporizador?: NodeJS.Timeout;
  private readonly zona: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly notificaciones: NotificacionesService,
    config: ConfigService,
  ) {
    this.zona = config.get<string>('TIME_ZONE') ?? zonaInstitucional();
  }

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    const ejecutar = () => this.vencerCaducadas().catch((e: unknown) => this.logger.error('No se pudieron vencer las ofertas caducadas', e));
    void ejecutar();
    this.temporizador = setInterval(ejecutar, 60_000);
    this.temporizador.unref();
  }

  onModuleDestroy(): void {
    if (this.temporizador) clearInterval(this.temporizador);
  }

  // =============================================================================== gestión

  async resumen(convocatoriaId: string, programasCoordinador?: string[]): Promise<ResumenAdmisiones> {
    const c = await this.buscarConvocatoria(convocatoriaId, programasCoordinador);
    await this.vencerCaducadas({ convocatoriaId });

    const [asignadas, ofertas, validadas, lista] = await Promise.all([
      this.prisma.asignacionCupo.findMany({
        where: { convocatoriaId, liberadaEn: null },
        select: { postulacionId: true, ofertaId: true, creadoEn: true, postulacion: { select: { postulante: persona } } },
        orderBy: [{ creadoEn: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.ofertaVacante.findMany({
        where: { convocatoriaId },
        select: { ...seleccionOferta },
        orderBy: [{ enviadaEn: 'desc' }, { id: 'asc' }],
      }),
      this.prisma.postulacion.findMany({
        where: { convocatoriaId, estado: 'validada' },
        select: { id: true, validadaEn: true, postulante: persona },
        orderBy: [...ORDEN_LISTA],
      }),
      this.prisma.postulacion.findMany({
        where: { convocatoriaId, estado: 'lista_espera' },
        select: { id: true, validadaEn: true, postulante: persona, ofertas: { where: { estado: 'pendiente' }, select: { id: true } } },
        orderBy: [...ORDEN_LISTA],
      }),
    ]);
    const reservados = ofertas.filter((o) => o.estado === 'pendiente').length;
    return {
      convocatoria: { id: c.id, nombre: c.nombre, estado: c.estado, programa: c.programa },
      admiteDecisiones: this.admiteGestion(c),
      fechaLimiteMaxima: c.fechaInicio ? deFecha(new Date(c.fechaInicio.getTime() - 86_400_000)) : null,
      cupos: {
        total: c.cupos,
        asignados: asignadas.length,
        reservadosPorOfertas: reservados,
        disponibles: Math.max(0, c.cupos - asignadas.length - reservados),
      },
      validadasSinDecision: validadas.map((p) => ({ postulacionId: p.id, validadaEn: p.validadaEn!.toISOString(), postulante: aPersona(p.postulante) })),
      listaEspera: lista.map((p, i) => ({
        posicion: i + 1,
        postulacionId: p.id,
        validadaEn: p.validadaEn!.toISOString(),
        postulante: aPersona(p.postulante),
        ofertaPendienteId: p.ofertas[0]?.id ?? null,
      })),
      ofertas: ofertas.map((o) => this.aOferta(o)),
      admitidas: asignadas.map((a) => ({
        postulacionId: a.postulacionId,
        asignadaEn: a.creadoEn.toISOString(),
        ofertaId: a.ofertaId,
        postulante: aPersona(a.postulacion.postulante),
      })),
    };
  }

  async decisiones(postulacionId: string, programasCoordinador?: string[]): Promise<DecisionVista[]> {
    await this.buscarPostulacion(postulacionId, programasCoordinador);
    const filas = await this.prisma.decisionAdmision.findMany({
      where: { postulacionId },
      select: { id: true, resultado: true, observaciones: true, creadoEn: true, responsable: { select: { nombres: true, apellidos: true } } },
      orderBy: [{ creadoEn: 'asc' }, { id: 'asc' }],
    });
    return filas.map((d) => ({
      id: d.id,
      resultado: d.resultado,
      observaciones: d.observaciones,
      creadoEn: d.creadoEn.toISOString(),
      responsable: `${d.responsable.nombres} ${d.responsable.apellidos}`,
    }));
  }

  /**
   * Decisión de admisión (§7.1). Desde Validada: admitir (exige cupo), lista de espera o no admitir.
   * Una decisión ya tomada solo la cambia el administrador, con motivo (D-056); pasar de la lista de
   * espera a No admitida (D-057) también lo puede hacer el coordinador. Nunca se pasa de la lista a
   * Admitida sin una oferta (D-055).
   */
  async decidir(actor: Actor, postulacionId: string, dto: DecisionDto, programasCoordinador?: string[]) {
    const p = await this.buscarPostulacion(postulacionId, programasCoordinador);
    const esAdministrador = programasCoordinador === undefined;
    const destino = dto.resultado;
    const actual = p.estado;
    const observaciones = dto.observaciones?.trim() || null;

    if (!['validada', 'admitida', 'no_admitida', 'lista_espera'].includes(actual)) {
      throw conflicto('no-validada', 'Solo se decide sobre postulaciones validadas.');
    }
    if (actual === destino) throw conflicto('sin-cambio', 'La postulación ya tiene esa decisión.');
    const esCambio = actual !== 'validada';
    const bajaDeLista = actual === 'lista_espera' && destino === 'no_admitida';
    if (esCambio && !esAdministrador && !bajaDeLista) {
      throw new ForbiddenException({ error: 'solo-administrador', mensaje: 'Solo el administrador puede cambiar una decisión de admisión ya tomada.' });
    }
    if (actual === 'lista_espera' && destino === 'admitida') {
      throw conflicto('requiere-oferta', 'Desde la lista de espera se admite mediante una oferta de vacante.');
    }
    if (actual === 'no_admitida' && !p.validadaEn) {
      throw conflicto('no-validada', 'Esta postulación nunca fue validada: no se puede admitir ni pasar a la lista de espera.');
    }
    if ((destino === 'no_admitida' || esCambio) && (observaciones?.length ?? 0) < 3) {
      throw solicitudIncorrecta('motivo-obligatorio', esCambio ? 'Escribe el motivo del cambio de decisión.' : 'Escribe el motivo.');
    }

    await this.prisma.$transaction(async (tx) => {
      const { cupos } = await bloquearConvocatoria(tx, p.convocatoriaId);
      // D-070: con matrícula vigente o finalizada la decisión no se cambia; antes hay que retirarla.
      // Con la matrícula retirada sí se puede (se conserva como historial).
      const matricula = await tx.matricula.findUnique({ where: { postulacionId: p.id }, select: { id: true, estado: true } });
      if (matricula && matricula.estado !== 'retirada') {
        throw conflicto('tiene-matricula', 'Esta postulación tiene una matrícula vigente o finalizada: antes hay que retirarla para cambiar la decisión.');
      }
      await this.comprobarEstadoConvocatoria(tx, p.convocatoriaId);
      await this.vencer(tx, { convocatoriaId: p.convocatoriaId });
      if (destino === 'admitida') {
        const { ocupados } = await contarOcupados(tx, p.convocatoriaId);
        if (ocupados >= cupos) throw conflicto('sin-cupos', 'No quedan cupos disponibles en esta convocatoria.');
      }
      await transicionPostulacion(tx, this.auditoria, { id: p.id, estado: actual }, destino, actor, observaciones, {}, `admision.${destino}`);

      const ahora = new Date();
      if (actual === 'admitida') {
        const { count } = await tx.asignacionCupo.updateMany({
          where: { postulacionId: p.id, liberadaEn: null },
          data: { liberadaEn: ahora, motivoLiberacion: observaciones! },
        });
        if (count > 0) {
          await this.auditoria.registrar(
            { actorId: actor.id, accion: 'admision.cupo_liberado', recurso: 'postulacion', recursoId: p.id, motivo: observaciones, direccionIp: actor.direccionIp },
            tx,
          );
        }
      }
      if (actual === 'lista_espera') await this.anularPendientesDe(tx, p.id, actor, `La postulación pasó a No admitida: ${observaciones}`);
      if (destino === 'admitida') {
        const cupo = await tx.asignacionCupo.create({ data: { convocatoriaId: p.convocatoriaId, postulacionId: p.id, asignadoPorId: actor.id }, select: { id: true } });
        // D-333: la asignación de cupo se audita aparte de la decisión (§16.2).
        await this.auditoria.registrar(
          { actorId: actor.id, accion: 'admision.cupo_asignado', recurso: 'postulacion', recursoId: p.id, valorNuevo: { asignacionCupoId: cupo.id, origen: 'decision' }, direccionIp: actor.direccionIp },
          tx,
        );
      }
      const decision = await tx.decisionAdmision.create({ data: { postulacionId: p.id, resultado: destino, responsableId: actor.id, observaciones }, select: { id: true } });
      // D-293: el aviso al postulante (interna y correo) sale de la bandeja de notificaciones, en esta misma transacción.
      // D-297: no lleva el resultado, el motivo ni las observaciones; el detalle se ve en la aplicación.
      await this.notificaciones.emitir({ tipo: 'admision_resuelta', claveEvento: `admision.decision:${decision.id}`, recurso: 'postulacion', recursoId: p.id, datos: { postulacionId: p.id } }, tx);
    }, OPCIONES_TX);

    return { postulacionId: p.id, estado: destino as EstadoPostulacion, observaciones };
  }

  /**
   * Oferta de vacante para alguien de la lista de espera (§7.4, D-019). Reserva un cupo mientras esté
   * pendiente (D-032). Va al primero de la lista; saltarse a alguien exige un motivo (D-053).
   */
  async ofrecer(actor: Actor, postulacionId: string, dto: OfertaDto, programasCoordinador?: string[]): Promise<OfertaVista> {
    const p = await this.buscarPostulacion(postulacionId, programasCoordinador);
    if (p.estado !== 'lista_espera') throw conflicto('no-en-lista', 'Solo se ofrece una vacante a quien está en la lista de espera.');
    const dia = aFecha(dto.fechaLimite, 'fecha límite');
    if (deFecha(dia) <= deFecha(hoyEnZona(this.zona))) throw solicitudIncorrecta('fecha-pasada', 'La fecha límite debe ser posterior a hoy.');
    // D-063: como máximo, el día anterior al inicio del curso.
    const inicio = p.convocatoria.fechaInicio;
    if (inicio && dia.getTime() > inicio.getTime() - 86_400_000) {
      throw conflicto('fecha-limite-fuera-de-plazo', 'La fecha límite no puede ser posterior al día anterior al inicio del curso.');
    }
    const fechaLimite = finDelDiaEnZona(dto.fechaLimite, this.zona);
    const motivoSalto = dto.motivoSalto?.trim() || null;

    const id = await this.prisma.$transaction(async (tx) => {
      const { cupos } = await bloquearConvocatoria(tx, p.convocatoriaId);
      // La lectura de arriba pudo quedar vieja mientras esperábamos el bloqueo: se confirma el estado.
      const vigente = await tx.postulacion.findUnique({ where: { id: p.id }, select: { estado: true } });
      if (vigente?.estado !== 'lista_espera') throw conflicto('no-en-lista', 'Solo se ofrece una vacante a quien está en la lista de espera.');
      await this.comprobarEstadoConvocatoria(tx, p.convocatoriaId);
      await this.vencer(tx, { convocatoriaId: p.convocatoriaId });
      const { ocupados } = await contarOcupados(tx, p.convocatoriaId);
      if (ocupados >= cupos) throw conflicto('sin-cupos', 'No quedan cupos disponibles para reservar con una oferta.');
      if ((await tx.ofertaVacante.count({ where: { postulacionId: p.id, estado: 'pendiente' } })) > 0) {
        throw conflicto('oferta-pendiente', 'Esta persona ya tiene una oferta pendiente.');
      }
      // El primero de la lista que todavía no tiene una oferta pendiente.
      const primero = await tx.postulacion.findFirst({
        where: { convocatoriaId: p.convocatoriaId, estado: 'lista_espera', ofertas: { none: { estado: 'pendiente' } } },
        orderBy: [...ORDEN_LISTA],
        select: { id: true },
      });
      const salta = primero?.id !== p.id;
      if (salta && !motivoSalto) {
        throw conflicto('motivo-salto-obligatorio', 'Esta persona no es la primera de la lista de espera: escribe por qué se la salta.');
      }
      const oferta = await tx.ofertaVacante.create({
        data: {
          postulacionId: p.id,
          convocatoriaId: p.convocatoriaId,
          creadaPorId: actor.id,
          fechaLimite,
          motivoSalto: salta ? motivoSalto : null,
        },
        select: { id: true },
      });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'oferta.enviada',
          recurso: 'oferta_vacante',
          recursoId: oferta.id,
          valorNuevo: { postulacionId: p.id, fechaLimite: dto.fechaLimite, saltoLista: salta },
          motivo: salta ? motivoSalto : null,
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      await this.notificaciones.emitir({ tipo: 'oferta_vacante_enviada', claveEvento: `oferta.enviada:${oferta.id}`, recurso: 'oferta_vacante', recursoId: oferta.id, datos: { postulacionId: p.id } }, tx);
      return oferta.id;
    }, OPCIONES_TX);

    return this.buscarOferta(id);
  }

  /** Anular una oferta pendiente, con motivo (D-032). La postulación sigue en la lista con su posición (D-054). */
  async anular(actor: Actor, ofertaId: string, motivo: string, programasCoordinador?: string[]): Promise<OfertaVista> {
    const o = await this.prisma.ofertaVacante.findUnique({
      where: { id: ofertaId },
      select: { id: true, convocatoriaId: true, postulacion: { select: { convocatoria: { select: { programaId: true } } } } },
    });
    if (!o || (programasCoordinador && !programasCoordinador.includes(o.postulacion.convocatoria.programaId))) throw noEncontrado('La oferta no existe.');
    const motivoLimpio = motivo?.trim() ?? '';
    if (motivoLimpio.length < 3) throw solicitudIncorrecta('motivo-obligatorio', 'Escribe el motivo de la anulación.');

    const resultado = await this.prisma.$transaction(async (tx) => {
      await bloquearConvocatoria(tx, o.convocatoriaId);
      await this.vencer(tx, { id: o.id });
      const { count } = await tx.ofertaVacante.updateMany({
        where: { id: o.id, estado: 'pendiente' },
        data: { estado: 'anulada', motivoAnulacion: motivoLimpio, anuladaPorId: actor.id },
      });
      if (count !== 1) return false;
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'oferta.anulada',
          recurso: 'oferta_vacante',
          recursoId: o.id,
          valorAnterior: { estado: 'pendiente' },
          valorNuevo: { estado: 'anulada' },
          motivo: motivoLimpio,
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      return true;
    }, OPCIONES_TX);
    if (!resultado) throw conflicto('oferta-no-pendiente', 'Solo se anula una oferta pendiente.');
    return this.buscarOferta(o.id);
  }

  // =============================================================================== postulante

  async misOfertas(usuarioId: string): Promise<MiOfertaVista[]> {
    await this.vencerCaducadas({ postulacion: { postulanteId: usuarioId } });
    const filas = await this.prisma.ofertaVacante.findMany({
      where: { postulacion: { postulanteId: usuarioId } },
      select: {
        id: true,
        estado: true,
        enviadaEn: true,
        fechaLimite: true,
        respondidaEn: true,
        postulacion: { select: { convocatoria: { select: { id: true, nombre: true, programa: { select: { codigo: true, nombre: true } } } } } },
      },
      orderBy: [{ enviadaEn: 'desc' }, { id: 'asc' }],
    });
    return filas.map((o) => ({
      id: o.id,
      estado: o.estado,
      enviadaEn: o.enviadaEn.toISOString(),
      fechaLimite: diaDelLimite(o.fechaLimite, this.zona),
      respondidaEn: o.respondidaEn?.toISOString() ?? null,
      convocatoria: o.postulacion.convocatoria,
      puedeResponder: o.estado === 'pendiente' && o.fechaLimite.getTime() > Date.now(),
    }));
  }

  /** Aceptar: la postulación pasa a Admitida y la oferta se convierte en asignación (D-032, D-054). */
  async aceptar(actor: Actor, ofertaId: string): Promise<MiOfertaVista> {
    await this.responder(actor, ofertaId, true);
    return this.miOferta(actor.id, ofertaId);
  }

  /** Rechazar: la postulación pasa a No admitida (D-054) y el cupo se libera. */
  async rechazar(actor: Actor, ofertaId: string): Promise<MiOfertaVista> {
    await this.responder(actor, ofertaId, false);
    return this.miOferta(actor.id, ofertaId);
  }

  private async responder(actor: Actor, ofertaId: string, aceptar: boolean): Promise<void> {
    const o = await this.prisma.ofertaVacante.findUnique({
      where: { id: ofertaId },
      select: { id: true, convocatoriaId: true, postulacionId: true, postulacion: { select: { postulanteId: true } } },
    });
    // Una oferta ajena es igual que una inexistente.
    if (!o || o.postulacion.postulanteId !== actor.id) throw noEncontrado('La oferta no existe.');

    // Si vence mientras responde, el vencimiento se guarda aunque la respuesta falle: por eso se
    // devuelve el resultado y el error se lanza después de confirmar la transacción.
    const resultado = await this.prisma.$transaction(async (tx) => {
      await bloquearConvocatoria(tx, o.convocatoriaId);
      if (aceptar) {
        const c = await tx.convocatoria.findUnique({ where: { id: o.convocatoriaId }, select: { estado: true } });
        if (!c || !ESTADOS_RESPUESTA.includes(c.estado)) {
          throw conflicto('convocatoria-no-admite', `Con la convocatoria en ${ETIQUETA_ESTADO[c?.estado ?? 'cancelada']} ya no se puede aceptar la oferta.`);
        }
      }
      await this.vencer(tx, { id: o.id });
      const ahora = new Date();
      const { count } = await tx.ofertaVacante.updateMany({
        where: { id: o.id, estado: 'pendiente', fechaLimite: { gt: ahora } },
        data: { estado: aceptar ? 'aceptada' : 'rechazada', respondidaEn: ahora },
      });
      if (count !== 1) {
        const actual = await tx.ofertaVacante.findUnique({ where: { id: o.id }, select: { estado: true } });
        return actual?.estado === 'vencida' ? ('vencida' as const) : ('no-pendiente' as const);
      }
      const destino: EstadoPostulacion = aceptar ? 'admitida' : 'no_admitida';
      const motivo = aceptar ? 'Aceptó la oferta de vacante.' : 'Rechazó la oferta de vacante.';
      await transicionPostulacion(tx, this.auditoria, { id: o.postulacionId, estado: 'lista_espera' }, destino, actor, motivo, {}, aceptar ? 'admision.oferta_aceptada' : 'admision.oferta_rechazada');
      if (aceptar) {
        const cupo = await tx.asignacionCupo.create({ data: { convocatoriaId: o.convocatoriaId, postulacionId: o.postulacionId, ofertaId: o.id }, select: { id: true } });
        await this.auditoria.registrar(
          { actorId: actor.id, accion: 'admision.cupo_asignado', recurso: 'postulacion', recursoId: o.postulacionId, valorNuevo: { asignacionCupoId: cupo.id, origen: 'oferta', ofertaId: o.id }, direccionIp: actor.direccionIp },
          tx,
        );
      }
      await tx.decisionAdmision.create({ data: { postulacionId: o.postulacionId, resultado: destino as ResultadoAdmision, responsableId: actor.id, observaciones: motivo } });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: aceptar ? 'oferta.aceptada' : 'oferta.rechazada',
          recurso: 'oferta_vacante',
          recursoId: o.id,
          valorAnterior: { estado: 'pendiente' },
          valorNuevo: { estado: aceptar ? 'aceptada' : 'rechazada' },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      return 'ok' as const;
    }, OPCIONES_TX);

    if (resultado === 'vencida') throw conflicto('oferta-vencida', 'La oferta venció: ya no se puede responder.');
    if (resultado === 'no-pendiente') throw conflicto('oferta-no-pendiente', 'Esta oferta ya no está pendiente.');
  }

  private async miOferta(usuarioId: string, id: string): Promise<MiOfertaVista> {
    const todas = await this.misOfertas(usuarioId);
    const o = todas.find((x) => x.id === id);
    if (!o) throw noEncontrado('La oferta no existe.');
    return o;
  }

  // =============================================================================== vencimiento (D-059)

  /** Vence las ofertas pendientes cuya fecha límite ya pasó. Se llama al consultar, al escribir y cada minuto. */
  async vencerCaducadas(where: Prisma.OfertaVacanteWhereInput = {}): Promise<number> {
    return this.prisma.$transaction((tx) => this.vencer(tx, where), OPCIONES_TX);
  }

  private async vencer(tx: Cliente, where: Prisma.OfertaVacanteWhereInput): Promise<number> {
    const caducadas = await tx.ofertaVacante.findMany({
      where: { ...where, estado: 'pendiente', fechaLimite: { lte: new Date() } },
      select: { id: true, convocatoriaId: true, postulacionId: true, postulacion: { select: { convocatoria: { select: { programaId: true } } } } },
      orderBy: [{ convocatoriaId: 'asc' }, { id: 'asc' }],
    });
    let vencidas = 0;
    let bloqueada: string | null = null;
    for (const { id, convocatoriaId, postulacionId, postulacion } of caducadas) {
      // Mismo orden de bloqueo que las demás operaciones (primero la convocatoria): sin interbloqueos.
      if (convocatoriaId !== bloqueada) {
        await bloquearConvocatoria(tx, convocatoriaId);
        bloqueada = convocatoriaId;
      }
      const { count } = await tx.ofertaVacante.updateMany({ where: { id, estado: 'pendiente' }, data: { estado: 'vencida' } });
      if (count !== 1) continue;
      vencidas += 1;
      await this.auditoria.registrar(
        {
          actorId: null,
          accion: 'oferta.vencida',
          recurso: 'oferta_vacante',
          recursoId: id,
          programaId: postulacion.convocatoria.programaId,
          valorAnterior: { estado: 'pendiente' },
          valorNuevo: { estado: 'vencida' },
          motivo: 'Venció el plazo de respuesta.',
        },
        tx,
      );
      // D-296: se avisa al vencer, sin antelación. Sin la fecha ni el motivo (D-297).
      await this.notificaciones.emitir({ tipo: 'oferta_vacante_vencida', claveEvento: `oferta.vencida:${id}`, recurso: 'oferta_vacante', recursoId: id, datos: { postulacionId } }, tx);
    }
    return vencidas;
  }

  // =============================================================================== auxiliares

  /** Anula las ofertas pendientes de una postulación que deja la lista de espera. */
  private async anularPendientesDe(tx: Cliente, postulacionId: string, actor: Actor, motivo: string): Promise<void> {
    const pendientes = await tx.ofertaVacante.findMany({ where: { postulacionId, estado: 'pendiente' }, select: { id: true } });
    for (const { id } of pendientes) {
      const { count } = await tx.ofertaVacante.updateMany({
        where: { id, estado: 'pendiente' },
        data: { estado: 'anulada', motivoAnulacion: motivo, anuladaPorId: actor.id },
      });
      if (count !== 1) continue;
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'oferta.anulada',
          recurso: 'oferta_vacante',
          recursoId: id,
          valorAnterior: { estado: 'pendiente' },
          valorNuevo: { estado: 'anulada' },
          motivo,
          direccionIp: actor.direccionIp,
        },
        tx,
      );
    }
  }

  /** D-052: Abierta, Preparación y, mientras dure el período adicional de revisión (D-028), Cerrada. */
  private admiteGestion(c: { estado: EstadoConvocatoria; cierrePostulaciones: Date | null; diasRevision: number }): boolean {
    if (c.estado === 'abierta' || c.estado === 'preparacion') return true;
    if (c.estado === 'cerrada' && c.cierrePostulaciones) {
      // Misma cuenta que D-034: la revisión adicional corre desde el día siguiente al cierre.
      const limite = new Date(c.cierrePostulaciones.getTime() + (c.diasRevision + 1) * 86_400_000);
      return hoyEnZona(this.zona) < limite;
    }
    return false;
  }

  private async comprobarEstadoConvocatoria(tx: Cliente, id: string): Promise<void> {
    const c = await tx.convocatoria.findUnique({ where: { id }, select: { estado: true, cierrePostulaciones: true, diasRevision: true } });
    if (!c) throw noEncontrado('La convocatoria no existe.');
    if (!this.admiteGestion(c)) {
      throw conflicto(
        'convocatoria-no-admite',
        `Con la convocatoria en ${ETIQUETA_ESTADO[c.estado]} no se pueden registrar decisiones ni ofertas.`,
      );
    }
  }

  private async buscarConvocatoria(id: string, programasCoordinador?: string[]) {
    const c = await this.prisma.convocatoria.findUnique({
      where: { id },
      select: {
        id: true,
        nombre: true,
        estado: true,
        cupos: true,
        fechaInicio: true,
        cierrePostulaciones: true,
        diasRevision: true,
        programa: { select: { id: true, codigo: true, nombre: true } },
      },
    });
    // Para el coordinador, una convocatoria de otro programa es igual que una inexistente.
    if (!c || (programasCoordinador && !programasCoordinador.includes(c.programa.id))) throw noEncontrado('La convocatoria no existe.');
    return c;
  }

  private async buscarPostulacion(id: string, programasCoordinador?: string[]) {
    const p = await this.prisma.postulacion.findUnique({
      where: { id },
      select: {
        id: true,
        estado: true,
        convocatoriaId: true,
        validadaEn: true,
        postulante: { select: { nombres: true, apellidos: true, correo: true } },
        convocatoria: { select: { nombre: true, programaId: true, fechaInicio: true } },
      },
    });
    if (!p || p.estado === 'borrador' || (programasCoordinador && !programasCoordinador.includes(p.convocatoria.programaId))) {
      throw noEncontrado('La postulación no existe.');
    }
    return p;
  }

  private async buscarOferta(id: string): Promise<OfertaVista> {
    return this.aOferta(await this.prisma.ofertaVacante.findUniqueOrThrow({ where: { id }, select: { ...seleccionOferta } }));
  }

  private aOferta(o: FilaOferta): OfertaVista {
    return {
      id: o.id,
      postulacionId: o.postulacionId,
      estado: o.estado,
      enviadaEn: o.enviadaEn.toISOString(),
      fechaLimite: diaDelLimite(o.fechaLimite, this.zona),
      respondidaEn: o.respondidaEn?.toISOString() ?? null,
      motivoAnulacion: o.motivoAnulacion,
      motivoSalto: o.motivoSalto,
      postulante: aPersona(o.postulacion.postulante),
      creadaPor: `${o.creadaPor.nombres} ${o.creadaPor.apellidos}`,
    };
  }
}

const seleccionOferta = {
  id: true,
  postulacionId: true,
  estado: true,
  enviadaEn: true,
  fechaLimite: true,
  respondidaEn: true,
  motivoAnulacion: true,
  motivoSalto: true,
  creadaPor: { select: { nombres: true, apellidos: true } },
  postulacion: { select: { postulante: persona } },
} as const satisfies Prisma.OfertaVacanteSelect;

type FilaOferta = Prisma.OfertaVacanteGetPayload<{ select: typeof seleccionOferta }>;

import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ArchivosService, type ArchivoRecibido } from '../archivos/archivos.service.js';
import { FORMATOS_ENTREGA } from '../archivos/validacion.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { cursosDeTutor, tutorAlcanzaAsignatura } from '../cursos/alcance-tutor.js';
import { ETIQUETA_ESTADO_CURSO, estadoDeCurso } from '../cursos/estado.js';
import { leerEstadoBloqueando } from '../cursos/estructura.js';
import { asignaturaCongelada } from '../calificaciones/congelada.js';
import { bloquearMatriculasDeRiesgo, recalcularRiesgo } from '../riesgo/recalcular.js';
import { matriculasVisibles } from '../cursos/tutores.service.js';
import { Prisma, type EstadoConvocatoria, type TipoCambioCalificacion } from '../generated/prisma/client.js';
import { conflicto, noEncontrado, solicitudIncorrecta, textoOpcional } from '../institucional/comun.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Actor } from '../usuarios/usuarios.service.js';
import { OPCIONES_TX } from './actividades.service.js';
import { MAX_ARCHIVOS_RETROALIMENTACION, type AjusteDto, type CalificarDto, type PenalizacionDto, type SinEntregaDto } from './dto.js';
import { concesionesDeActividades, concesionesDelSujeto } from './plazos.js';
import {
  calificacionQueCuenta,
  disponibilidad,
  gestionCalificaciones,
  notaDeIntegrante,
  notaResultante,
  notaValida,
  plazoEfectivo,
  type ModalidadActividad,
} from './reglas.js';
import { fechaHoraVista, porNombre, resumenDeCurso, type AdjuntoVista, type CursoResumenActividades, type FechaHoraVista, type PersonaVista } from './vistas.js';

type Tx = Prisma.TransactionClient;

// ------------------------------------------------------------------------------- vistas

/** Lo que muestra la lista de entregas de una actividad. */
export interface CalificacionResumenVista {
  id: string;
  /** Nota resultante (§10.6). */
  nota: number;
  notaOriginal: number;
  penalizacion: number;
  sinEntrega: boolean;
  /** Número del intento que cuenta (nulo en «Sin entrega»). */
  intentoNumero: number | null;
  /** Integrantes con nota ajustada (D-167). */
  ajustes: number;
  /** Llegó un intento después del que cuenta: conviene revisarlo. */
  hayIntentoPosterior: boolean;
}

export interface IntegranteCalificacionVista extends PersonaVista {
  matriculaId: string;
  notaAjustada: number | null;
  justificacion: string | null;
  /** La que se le aplica: su ajuste o la del grupo. */
  nota: number;
  /** Ya no está en el curso (matrícula retirada). */
  retirado: boolean;
}

export interface CambioCalificacionVista {
  version: number;
  tipo: TipoCambioCalificacion;
  etiqueta: string;
  cambiadoPor: PersonaVista;
  cambiadoEn: FechaHoraVista;
  motivo: string | null;
  /** Resumen legible del cambio (nota antes → después, etc.). */
  detalle: string | null;
}

export interface CalificacionDetalleVista extends CalificacionResumenVista {
  intentoId: string | null;
  motivoPenalizacion: string | null;
  retroalimentacion: string | null;
  calificadoPor: PersonaVista;
  actualizadaEn: FechaHoraVista;
  integrantes: IntegranteCalificacionVista[];
  /** Vigentes y retirados (el tutor y la administración ven el historial). */
  archivos: AdjuntoVista[];
  historial: CambioCalificacionVista[];
}

/** Lo que ve el estudiante: solo con las calificaciones publicadas (D-161). */
export interface CalificacionEstudianteVista {
  calificacionId: string;
  /** La nota que le corresponde: su ajuste o la resultante (D-167). */
  nota: number;
  notaOriginal: number;
  penalizacion: number;
  motivoPenalizacion: string | null;
  ajustada: boolean;
  justificacionAjuste: string | null;
  sinEntrega: boolean;
  intentoNumero: number | null;
  /** En una actividad grupal: el grupo de esta calificación (D-160 puede ser el anterior). */
  grupoNombre: string | null;
  retroalimentacion: string | null;
  archivos: AdjuntoVista[];
  publicadaEn: FechaHoraVista;
}

/** Permisos y estado de la publicación para la lista de entregas. */
export interface CalificacionesDeActividadVista {
  publicadasEn: FechaHoraVista | null;
  calificadas: number;
  /** El tutor puede calificar (D-166: curso En curso o Finalizado y actividad publicada). */
  puedeCalificar: boolean;
  puedePublicar: boolean;
  /** D-162: tras el vencimiento. */
  puedeRegistrarSinEntrega: boolean;
  /** Motivo por el que no se puede calificar, para mostrarlo. */
  avisoSoloLectura: string | null;
}

export interface EntregaPorRevisarVista {
  entregaId: string;
  actividad: { id: string; titulo: string; modalidad: ModalidadActividad; fechaVencimiento: FechaHoraVista };
  asignatura: { id: string; nombre: string };
  curso: CursoResumenActividades;
  sujeto: string;
  intentos: number;
  ultimoEnvio: FechaHoraVista;
  /** Sin calificar, o calificada pero con un intento posterior al que cuenta. */
  motivo: 'sin-calificar' | 'intento-posterior';
}

export interface EntregasPorRevisarVista {
  entregas: EntregaPorRevisarVista[];
}

const ETIQUETAS: Record<TipoCambioCalificacion, string> = {
  calificada: 'Calificada',
  nota_modificada: 'Nota modificada',
  intento_cambiado: 'Intento que cuenta cambiado',
  retroalimentacion: 'Retroalimentación editada',
  penalizacion: 'Penalización',
  ajuste_individual: 'Ajuste individual',
  sin_entrega: 'Registrada «Sin entrega»',
  archivo_agregado: 'Archivo de retroalimentación agregado',
  archivo_retirado: 'Archivo de retroalimentación retirado',
};

const num = (d: Prisma.Decimal | number | null): number | null => (d === null ? null : Number(d));
const persona = (p: { nombres: string; apellidos: string; correo: string }): PersonaVista => ({ nombres: p.nombres, apellidos: p.apellidos, correo: p.correo });
const fmt = (n: unknown) => (typeof n === 'number' ? n.toLocaleString('es-EC', { maximumFractionDigits: 2 }) : '—');

function motivoDe(motivo: string | null | undefined, obligatorio: boolean, mensaje = 'Escribe el motivo del cambio.'): string | null {
  const limpio = textoOpcional(motivo) ?? null;
  if (obligatorio && (!limpio || limpio.length < 3)) throw solicitudIncorrecta('motivo-obligatorio', mensaje);
  return limpio;
}

/** Fotografía de la calificación para el historial. */
interface Foto {
  intentoId: string | null;
  intentoNumero: number | null;
  sinEntrega: boolean;
  notaOriginal: number;
  penalizacion: number;
  motivoPenalizacion: string | null;
  nota: number;
  retroalimentacion: string | null;
  ajustes: { matriculaId: string; nota: number; justificacion: string }[];
  archivos: string[];
}

/** Resumen legible de un cambio a partir de las fotografías. */
function detalleDeCambio(tipo: TipoCambioCalificacion, antes: Partial<Foto> | null, despues: Partial<Foto>, nombres: Map<string, string>): string | null {
  switch (tipo) {
    case 'calificada':
      return `Nota ${fmt(despues.notaOriginal)} · intento ${despues.intentoNumero ?? '—'}`;
    case 'nota_modificada':
      return `Nota ${fmt(antes?.notaOriginal)} → ${fmt(despues.notaOriginal)}`;
    case 'intento_cambiado':
      return `Intento ${antes?.intentoNumero ?? '—'} → ${despues.intentoNumero ?? '—'}${antes?.notaOriginal !== despues.notaOriginal ? ` · nota ${fmt(antes?.notaOriginal)} → ${fmt(despues.notaOriginal)}` : ''}`;
    case 'penalizacion':
      return (despues.penalizacion ?? 0) > 0 ? `−${fmt(despues.penalizacion)} puntos · nota ${fmt(antes?.nota)} → ${fmt(despues.nota)}` : `Penalización retirada · nota ${fmt(antes?.nota)} → ${fmt(despues.nota)}`;
    case 'ajuste_individual': {
      const previos = new Map((antes?.ajustes ?? []).map((a) => [a.matriculaId, a.nota]));
      const nuevos = new Map((despues.ajustes ?? []).map((a) => [a.matriculaId, a.nota]));
      const ids = [...new Set([...previos.keys(), ...nuevos.keys()])].filter((id) => previos.get(id) !== nuevos.get(id));
      return ids.map((id) => `${nombres.get(id) ?? 'Integrante'}: ${nuevos.has(id) ? fmt(nuevos.get(id)) : 'sin ajuste'}`).join(' · ') || null;
    }
    case 'sin_entrega':
      return 'Nota 0';
    default:
      return null;
  }
}

/** Selección de la calificación con todo lo que muestran las vistas. */
const seleccionCalificacion = {
  id: true,
  entregaId: true,
  intentoId: true,
  sinEntrega: true,
  notaOriginal: true,
  penalizacion: true,
  motivoPenalizacion: true,
  nota: true,
  retroalimentacion: true,
  version: true,
  actualizadoEn: true,
  intento: { select: { numero: true, enviadoEn: true } },
  calificadoPor: { select: { nombres: true, apellidos: true, correo: true } },
  integrantes: { select: { matriculaId: true, notaAjustada: true, justificacion: true, matricula: { select: { estado: true, estudiante: { select: { nombres: true, apellidos: true, correo: true } } } } } },
  archivos: {
    orderBy: { creadoEn: 'asc' },
    select: { vigente: true, creadoEn: true, retiradoEn: true, archivo: { select: { id: true, nombreOriginal: true, formato: true, tipoMime: true, tamano: true } } },
  },
} as const;

type FilaCalificacion = Prisma.CalificacionGetPayload<{ select: typeof seleccionCalificacion }>;

const archivoVista = (x: FilaCalificacion['archivos'][number]): AdjuntoVista => ({
  archivoId: x.archivo.id,
  nombre: x.archivo.nombreOriginal,
  formato: x.archivo.formato,
  tipoMime: x.archivo.tipoMime,
  tamano: x.archivo.tamano,
  vigente: x.vigente,
  agregadoEn: x.creadoEn.toISOString(),
  retiradoEn: x.retiradoEn?.toISOString() ?? null,
});

/** Contexto de escritura sobre una entrega, con los bloqueos tomados. */
interface ContextoEntrega {
  estado: EstadoConvocatoria;
  actividad: { id: string; asignaturaId: string; modalidad: ModalidadActividad; estado: 'borrador' | 'publicada'; calificacionesPublicadasEn: Date | null };
  entrega: {
    id: string;
    modalidad: ModalidadActividad;
    matriculaId: string | null;
    grupoId: string | null;
    intentos: { id: string; numero: number; enviadoEn: Date; integrantes: { matriculaId: string }[] }[];
    calificacion: {
      id: string;
      intentoId: string | null;
      sinEntrega: boolean;
      notaOriginal: Prisma.Decimal;
      penalizacion: Prisma.Decimal;
      motivoPenalizacion: string | null;
      nota: Prisma.Decimal;
      retroalimentacion: string | null;
      version: number;
      integrantes: { id: string; matriculaId: string; notaAjustada: Prisma.Decimal | null; justificacion: string | null }[];
      archivos: { archivoId: string }[];
    } | null;
  };
}

/**
 * Calificación de entregas (§10.6, §10.7, §10.8; D-160…D-167). Califican los tutores que alcanzan la asignatura con el curso En curso
 * o Finalizado; la administración consulta. Toda escritura deja una versión en `versiones_calificacion` y su auditoría.
 *
 * ORDEN DE BLOQUEOS (el mismo que el envío de intentos, del que es un subconjunto): convocatoria FOR SHARE → actividad FOR SHARE
 * (publicar las calificaciones la toma FOR UPDATE) → [con las notas publicadas, que recalculan el riesgo: matrículas candidatas FOR NO
 * KEY UPDATE, por id; las de la entrega en calificar/ajustar/penalizar…, las integrantes de los grupos en «Sin entrega» grupal; así el
 * retiro (matrícula → grupos) y el envío (matrícula → conjunto → grupo → entrega) no se cruzan] → [grupal, «Sin entrega»: conjunto
 * FOR SHARE → grupo FOR SHARE] → entrega FOR UPDATE. Así un intento que llega mientras se califica o se registra «Sin entrega» se serializa en la entrega, y publicar espera a
 * las calificaciones en curso (y estas ven la publicación al seguir, para exigir el motivo).
 */
@Injectable()
export class CalificacionesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly archivos: ArchivosService,
    private readonly notificaciones: NotificacionesService = new NotificacionesService(prisma),
  ) {}

  // ================================================================================ escrituras del tutor

  /** Califica o modifica la calificación: intento que cuenta (D-164), nota original (D-163) y comentario (D-165). */
  async calificar(actor: Actor, entregaId: string, dto: CalificarDto): Promise<CalificacionDetalleVista> {
    if (!notaValida(dto.nota)) throw solicitudIncorrecta('nota-invalida', 'La nota va de 0 a 100, con hasta 2 decimales.');
    await this.prisma.$transaction(async (tx) => {
      const { actividad, entrega } = await this.contextoDeEntrega(tx, actor.id, entregaId);
      if (!entrega.intentos.length) throw conflicto('sin-intentos', 'Esta entrega no tiene intentos: registra «Sin entrega» en su lugar.');
      const intento = entrega.intentos.find((i) => i.id === dto.intentoId);
      if (!intento) throw solicitudIncorrecta('intento-invalido', 'El intento no es de esta entrega.');
      const retro = textoOpcional(dto.retroalimentacion) ?? null;
      const publicada = !!actividad.calificacionesPublicadasEn;
      const c = entrega.calificacion;
      const integrantesDelIntento = entrega.modalidad === 'individual' ? [entrega.matriculaId!] : intento.integrantes.map((x) => x.matriculaId);

      if (!c) {
        const motivo = motivoDe(dto.motivo, false);
        const nueva = await tx.calificacion.create({
          data: { entregaId, intentoId: intento.id, notaOriginal: dto.nota, nota: dto.nota, retroalimentacion: retro, calificadoPorId: actor.id },
          select: { id: true },
        });
        await tx.integranteCalificacion.createMany({ data: integrantesDelIntento.map((matriculaId) => ({ calificacionId: nueva.id, matriculaId })) });
        const despues: Foto = { intentoId: intento.id, intentoNumero: intento.numero, sinEntrega: false, notaOriginal: dto.nota, penalizacion: 0, motivoPenalizacion: null, nota: dto.nota, retroalimentacion: retro, ajustes: [], archivos: [] };
        await this.guardarVersion(tx, actor, nueva.id, 1, 'calificada', null, despues, motivo);
        await this.riesgoTrasCambio(tx, actividad, integrantesDelIntento);
        return;
      }

      const intentoCambia = c.intentoId !== intento.id;
      const notaCambia = Number(c.notaOriginal) !== dto.nota;
      const retroCambia = c.retroalimentacion !== retro;
      if (!intentoCambia && !notaCambia && !retroCambia) return;
      // D-161: tras publicar, todo cambio lleva motivo; D-164: cambiar de intento, siempre; reemplazar un «Sin entrega», también.
      const motivo = motivoDe(dto.motivo, publicada || (intentoCambia && !c.sinEntrega) || c.sinEntrega);
      const tipo: TipoCambioCalificacion = c.sinEntrega ? 'calificada' : intentoCambia ? 'intento_cambiado' : notaCambia ? 'nota_modificada' : 'retroalimentacion';
      const antes = this.foto(c, entrega.intentos);
      const penal = c.sinEntrega ? 0 : Number(c.penalizacion);
      await tx.calificacion.update({
        where: { id: c.id },
        data: {
          intentoId: intento.id,
          sinEntrega: false,
          notaOriginal: dto.nota,
          penalizacion: penal,
          motivoPenalizacion: penal > 0 ? c.motivoPenalizacion : null,
          nota: notaResultante(dto.nota, penal),
          retroalimentacion: retro,
          version: { increment: 1 },
          calificadoPorId: actor.id,
        },
      });
      let integrantes = c.integrantes;
      if (intentoCambia && entrega.modalidad === 'grupal') {
        // La calificación se aplica a la fotografía del nuevo intento: se conservan los ajustes de quienes siguen (D-167).
        const ajustes = new Map(c.integrantes.filter((x) => x.notaAjustada !== null).map((x) => [x.matriculaId, x]));
        await tx.integranteCalificacion.deleteMany({ where: { calificacionId: c.id } });
        await tx.integranteCalificacion.createMany({
          data: integrantesDelIntento.map((matriculaId) => ({ calificacionId: c.id, matriculaId, notaAjustada: ajustes.get(matriculaId)?.notaAjustada ?? null, justificacion: ajustes.get(matriculaId)?.justificacion ?? null })),
        });
        integrantes = integrantesDelIntento.map((matriculaId) => ({ id: '', matriculaId, notaAjustada: ajustes.get(matriculaId)?.notaAjustada ?? null, justificacion: ajustes.get(matriculaId)?.justificacion ?? null }));
      }
      const despues = this.foto(
        { ...c, intentoId: intento.id, sinEntrega: false, notaOriginal: new Prisma.Decimal(dto.nota), penalizacion: new Prisma.Decimal(penal), nota: new Prisma.Decimal(notaResultante(dto.nota, penal)), retroalimentacion: retro, integrantes },
        entrega.intentos,
      );
      await this.guardarVersion(tx, actor, c.id, c.version + 1, tipo, antes, despues, motivo);
      await this.riesgoTrasCambio(tx, actividad, [...new Set([...integrantesDelIntento, ...c.integrantes.map((x) => x.matriculaId)])]);
    }, OPCIONES_TX);
    return this.detalleDeEntregaEscrita(entregaId);
  }

  /** §10.6: penalización manual en puntos, con motivo; 0 la quita. */
  async penalizar(actor: Actor, entregaId: string, dto: PenalizacionDto): Promise<CalificacionDetalleVista> {
    if (!notaValida(dto.puntos)) throw solicitudIncorrecta('penalizacion-invalida', 'La penalización va de 0 a 100 puntos, con hasta 2 decimales.');
    await this.prisma.$transaction(async (tx) => {
      const { actividad, entrega } = await this.contextoDeEntrega(tx, actor.id, entregaId);
      const c = entrega.calificacion;
      if (!c || c.sinEntrega) throw conflicto('sin-calificacion', 'Primero califica la entrega.');
      if (Number(c.penalizacion) === dto.puntos) return;
      const motivo = motivoDe(dto.motivo, true);
      const nota = notaResultante(Number(c.notaOriginal), dto.puntos);
      const antes = this.foto(c, entrega.intentos);
      await tx.calificacion.update({
        where: { id: c.id },
        data: { penalizacion: dto.puntos, motivoPenalizacion: dto.puntos > 0 ? motivo : null, nota, version: { increment: 1 }, calificadoPorId: actor.id },
      });
      const despues = this.foto({ ...c, penalizacion: new Prisma.Decimal(dto.puntos), motivoPenalizacion: dto.puntos > 0 ? motivo : null, nota: new Prisma.Decimal(nota) }, entrega.intentos);
      await this.guardarVersion(tx, actor, c.id, c.version + 1, 'penalizacion', antes, despues, motivo);
      await this.riesgoTrasCambio(tx, actividad, c.integrantes.map((x) => x.matriculaId));
    }, OPCIONES_TX);
    return this.detalleDeEntregaEscrita(entregaId);
  }

  /** D-167: nota individual de un integrante en una actividad grupal, con justificación; `nota: null` quita el ajuste. */
  async ajustar(actor: Actor, entregaId: string, matriculaId: string, dto: AjusteDto): Promise<CalificacionDetalleVista> {
    const nota = dto.nota ?? null;
    if (nota !== null && !notaValida(nota)) throw solicitudIncorrecta('nota-invalida', 'La nota va de 0 a 100, con hasta 2 decimales.');
    await this.prisma.$transaction(async (tx) => {
      const { actividad, entrega } = await this.contextoDeEntrega(tx, actor.id, entregaId);
      if (entrega.modalidad !== 'grupal') throw conflicto('ajuste-solo-grupal', 'Los ajustes individuales son para actividades grupales.');
      const c = entrega.calificacion;
      if (!c) throw conflicto('sin-calificacion', 'Primero califica la entrega.');
      const integrante = c.integrantes.find((x) => x.matriculaId === matriculaId);
      if (!integrante) throw noEncontrado('El integrante no existe.');
      const previa = num(integrante.notaAjustada);
      if (previa === nota) return;
      const justificacion = motivoDe(dto.justificacion, true, 'Escribe la justificación.')!;
      const antes = this.foto(c, entrega.intentos);
      await tx.integranteCalificacion.update({ where: { id: integrante.id }, data: { notaAjustada: nota, justificacion: nota === null ? null : justificacion } });
      await tx.calificacion.update({ where: { id: c.id }, data: { version: { increment: 1 }, calificadoPorId: actor.id } });
      const integrantes = c.integrantes.map((x) => (x.id === integrante.id ? { ...x, notaAjustada: nota === null ? null : new Prisma.Decimal(nota), justificacion: nota === null ? null : justificacion } : x));
      await this.guardarVersion(tx, actor, c.id, c.version + 1, 'ajuste_individual', antes, this.foto({ ...c, integrantes }, entrega.intentos), justificacion, matriculaId);
      await this.riesgoTrasCambio(tx, actividad, [matriculaId]);
    }, OPCIONES_TX);
    return this.detalleDeEntregaEscrita(entregaId);
  }

  /**
   * D-162: tras el vencimiento, 0 «Sin entrega» a quien no entregó: a un sujeto (matrícula en la individual, grupo en la grupal) o
   * a todos los que faltan. Los estudiantes sin grupo de una actividad grupal no tienen entrega posible y quedan fuera.
   */
  async registrarSinEntrega(actor: Actor, actividadId: string, dto: SinEntregaDto, ahora: Date = new Date()): Promise<{ registradas: number; omitidas: number }> {
    const unico = dto.matriculaId ?? dto.grupoId;
    if (!!dto.todos === !!unico || (dto.matriculaId && dto.grupoId)) throw solicitudIncorrecta('sujeto-invalido', 'Indica a quién registrar o elige «todos los que faltan».');
    return this.prisma.$transaction(async (tx) => {
      const { actividad } = await this.contextoDeActividad(tx, actor.id, actividadId, 'share');
      if (actividad.estado !== 'publicada' || disponibilidad(actividad, ahora) !== 'cerrada') {
        throw conflicto('actividad-abierta', '«Sin entrega» se registra cuando la actividad ya venció.');
      }
      // Con las notas publicadas el riesgo se recalcula: las matrículas candidatas se bloquean (por id) ANTES de conjunto, grupo y entrega
      // (orden del envío y del retiro: matrícula → conjunto → grupo → entrega); los integrantes se vuelven a leer ya con el bloqueo.
      if (actividad.calificacionesPublicadasEn) await bloquearMatriculasDeRiesgo(tx, await this.candidatasDeSinEntrega(tx, actividad, dto));
      // Fase C: quien tiene una concesión todavía abierta conserva su plazo (se omite; con un solo sujeto pedido es un conflicto).
      // Las concesiones solo cambian con la actividad FOR UPDATE: con ella FOR SHARE esta lectura es estable.
      const concesiones = (await concesionesDeActividades(tx, [actividadId])).get(actividadId);
      const plazoAbierto = (sujeto: { matriculaId?: string; grupoId?: string }) => plazoEfectivo(actividad, concesionesDelSujeto(concesiones, sujeto)).getTime() > ahora.getTime();
      let registradas = 0;
      let omitidas = 0;
      const afectadas: string[] = [];
      const omitir = (codigo: string, mensaje: string) => {
        if (unico) throw conflicto(codigo, mensaje);
        omitidas += 1;
      };

      if (actividad.modalidad === 'individual') {
        if (dto.grupoId) throw solicitudIncorrecta('sujeto-invalido', 'En una actividad individual se registra por estudiante.');
        const matriculas = await tx.matricula.findMany({
          where: { convocatoriaId: actividad.convocatoriaId, estado: matriculasVisibles(estadoDeCurso(actividad.estadoConvocatoria)), ...(dto.matriculaId ? { id: dto.matriculaId } : {}) },
          select: { id: true },
          orderBy: { id: 'asc' },
        });
        if (dto.matriculaId && !matriculas.length) throw noEncontrado('El estudiante no existe.');
        for (const m of matriculas) {
          if (plazoAbierto({ matriculaId: m.id })) {
            omitir('plazo-vigente', 'Este estudiante todavía tiene plazo para entregar.');
            continue;
          }
          await tx.$executeRaw`INSERT INTO entregas (id, actividad_id, modalidad, matricula_id) VALUES (${randomUUID()}, ${actividadId}, 'individual'::modalidad_actividad, ${m.id}) ON CONFLICT DO NOTHING`;
          const fila = (await tx.$queryRaw<{ id: string }[]>`SELECT id FROM entregas WHERE actividad_id = ${actividadId} AND matricula_id = ${m.id} FOR UPDATE`)[0]!;
          const estado = await this.estadoDeEntrega(tx, fila.id);
          if (estado.intentos) omitir('ya-entrego', 'Este estudiante ya entregó.');
          else if (estado.calificada) omitir('ya-calificada', 'Esta entrega ya tiene calificación.');
          else {
            await this.crearSinEntrega(tx, actor, fila.id, [m.id]);
            afectadas.push(m.id);
            registradas += 1;
          }
        }
      } else {
        if (dto.matriculaId) throw solicitudIncorrecta('sujeto-invalido', 'En una actividad grupal se registra por grupo.');
        const conjuntoId = actividad.conjuntoId!;
        await tx.$queryRaw`SELECT id FROM conjuntos_grupos WHERE id = ${conjuntoId} FOR SHARE`;
        const grupos = await tx.grupo.findMany({ where: { conjuntoId, archivadoEn: null, ...(dto.grupoId ? { id: dto.grupoId } : {}) }, select: { id: true }, orderBy: [{ orden: 'asc' }, { id: 'asc' }] });
        if (dto.grupoId && !grupos.length) throw noEncontrado('El grupo no existe.');
        for (const g of grupos) {
          if (plazoAbierto({ grupoId: g.id })) {
            omitir('plazo-vigente', 'Este grupo todavía tiene plazo para entregar.');
            continue;
          }
          await tx.$queryRaw`SELECT id FROM grupos WHERE id = ${g.id} FOR SHARE`;
          await tx.$executeRaw`INSERT INTO entregas (id, actividad_id, modalidad, grupo_id, conjunto_id) VALUES (${randomUUID()}, ${actividadId}, 'grupal'::modalidad_actividad, ${g.id}, ${conjuntoId}) ON CONFLICT DO NOTHING`;
          const fila = (await tx.$queryRaw<{ id: string }[]>`SELECT id FROM entregas WHERE actividad_id = ${actividadId} AND grupo_id = ${g.id} FOR UPDATE`)[0]!;
          const estado = await this.estadoDeEntrega(tx, fila.id);
          const integrantes = (await tx.pertenenciaGrupo.findMany({ where: { grupoId: g.id, fechaFin: null }, select: { matriculaId: true } })).map((p) => p.matriculaId);
          if (estado.intentos) omitir('ya-entrego', 'Este grupo ya entregó.');
          else if (estado.calificada) omitir('ya-calificada', 'Esta entrega ya tiene calificación.');
          else if (!integrantes.length) omitir('grupo-vacio', 'El grupo no tiene integrantes.');
          else {
            await this.crearSinEntrega(tx, actor, fila.id, integrantes);
            afectadas.push(...integrantes);
            registradas += 1;
          }
        }
      }
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'calificacion.sin_entrega', recurso: 'actividad', recursoId: actividadId, valorNuevo: { registradas, omitidas, todos: !!dto.todos, matriculaId: dto.matriculaId ?? null, grupoId: dto.grupoId ?? null }, direccionIp: actor.direccionIp },
        tx,
      );
      // D-398: «Sin entrega» sobre una actividad ya publicada cambia las notas: el riesgo se recalcula una vez para todos los registrados.
      await this.riesgoTrasCambio(tx, actividad, afectadas);
      return { registradas, omitidas };
    }, OPCIONES_TX);
  }

  /** D-161: publica las calificaciones de la actividad. No se retira. */
  async publicar(actor: Actor, actividadId: string, ahora: Date = new Date()): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const { actividad } = await this.contextoDeActividad(tx, actor.id, actividadId, 'update');
      if (actividad.estado !== 'publicada') throw conflicto('actividad-no-publicada', 'La actividad no está publicada.');
      if (actividad.calificacionesPublicadasEn) throw conflicto('calificaciones-ya-publicadas', 'Las calificaciones de esta actividad ya están publicadas.');
      // D-176: con el curso En curso, ni solicitudes de plazo pendientes ni plazos individuales todavía abiertos por encima del plazo
      // general (solo cuentan matrículas vigentes y grupos sin archivar). Finalizado o cancelado: D-179 ya canceló las pendientes y
      // nadie puede entregar, así que un plazo individual aún «abierto» no bloquea.
      if (actividad.estadoConvocatoria === 'en_curso') {
        const pendientes = await tx.solicitudPlazo.count({ where: { actividadId, estado: 'pendiente' } });
        const individualesAbiertos = await tx.destinatarioPlazo.count({
          where: {
            actividadId,
            solicitud: { estado: 'aprobada', alcance: 'seleccionados', nuevaFecha: { gt: new Date(Math.max(ahora.getTime(), actividad.vencimientoVigente.getTime())) } },
            OR: [{ matriculaId: { not: null }, matricula: { estado: 'vigente' } }, { grupoId: { not: null }, grupo: { archivadoEn: null } }],
          },
        });
        if (pendientes > 0 || individualesAbiertos > 0) {
          throw conflicto('plazos-abiertos', 'La actividad tiene solicitudes de plazo pendientes o plazos individuales todavía abiertos: resuélvelos o espera a que venzan antes de publicar las calificaciones.');
        }
      }
      const total = await tx.calificacion.count({ where: { entrega: { actividadId } } });
      if (!total) throw conflicto('sin-calificaciones', 'Todavía no hay calificaciones que publicar.');
      await tx.actividad.update({ where: { id: actividadId }, data: { calificacionesPublicadasEn: ahora, calificacionesPublicadasPorId: actor.id } });
      await this.auditoria.registrar({ actorId: actor.id, accion: 'calificacion.publicadas', recurso: 'actividad', recursoId: actividadId, valorNuevo: { calificaciones: total }, direccionIp: actor.direccionIp }, tx);
      // Módulo 14 (D-299): un aviso por estudiante con nota publicada, sin la nota (D-297). La publicación no se retira: una sola clave.
      await this.notificaciones.emitir({ tipo: 'calificacion_publicada', claveEvento: `calificaciones.actividad_publicadas:${actividadId}`, recurso: 'actividad', recursoId: actividadId, datos: { actividadId } }, tx);
      // D-391, D-398: publicar cambia el riesgo de todo el curso; se recalcula en esta transacción, con la actividad ya FOR UPDATE.
      await recalcularRiesgo(tx, { asignaturaId: actividad.asignaturaId });
    }, OPCIONES_TX);
  }

  /** D-165: un archivo de retroalimentación por petición; se valida y guarda fuera de la transacción y se descarta si esta falla. */
  async agregarArchivo(actor: Actor, entregaId: string, archivo: ArchivoRecibido | undefined, motivoEntrada: string | null | undefined): Promise<CalificacionDetalleVista> {
    await this.comprobarCalificacionPrevia(actor.id, entregaId);
    const preparado = await this.archivos.preparar(archivo, actor.id, actor.direccionIp, FORMATOS_ENTREGA);
    try {
      await this.prisma.$transaction(async (tx) => {
        const { actividad, entrega } = await this.contextoDeEntrega(tx, actor.id, entregaId);
        const c = entrega.calificacion;
        if (!c) throw conflicto('sin-calificacion', 'Primero califica la entrega.');
        const motivo = motivoDe(motivoEntrada, !!actividad.calificacionesPublicadasEn);
        if (c.archivos.length >= MAX_ARCHIVOS_RETROALIMENTACION) throw conflicto('demasiados-archivos', `La retroalimentación admite como mucho ${MAX_ARCHIVOS_RETROALIMENTACION} archivos.`);
        const nuevo = await tx.archivo.create({ data: { ...preparado, subidoPorId: actor.id }, select: { id: true } });
        await tx.archivoRetroalimentacion.create({ data: { calificacionId: c.id, archivoId: nuevo.id, agregadoPorId: actor.id } });
        await tx.calificacion.update({ where: { id: c.id }, data: { version: { increment: 1 } } });
        const antes = this.foto(c, entrega.intentos);
        await this.guardarVersion(tx, actor, c.id, c.version + 1, 'archivo_agregado', antes, { ...antes, archivos: [...antes.archivos, nuevo.id] }, motivo);
      }, OPCIONES_TX);
    } catch (error) {
      await this.archivos.descartar(preparado.claveAlmacenamiento);
      throw error;
    }
    return this.detalleDeEntregaEscrita(entregaId);
  }

  async quitarArchivo(actor: Actor, entregaId: string, archivoId: string, motivoEntrada: string | null | undefined): Promise<CalificacionDetalleVista> {
    await this.prisma.$transaction(async (tx) => {
      const { actividad, entrega } = await this.contextoDeEntrega(tx, actor.id, entregaId);
      const c = entrega.calificacion;
      if (!c || !c.archivos.some((a) => a.archivoId === archivoId)) throw noEncontrado('El archivo no existe.');
      const motivo = motivoDe(motivoEntrada, !!actividad.calificacionesPublicadasEn);
      const { count } = await tx.archivoRetroalimentacion.updateMany({ where: { calificacionId: c.id, archivoId, vigente: true }, data: { vigente: false, retiradoEn: new Date() } });
      if (count !== 1) throw noEncontrado('El archivo no existe.');
      await tx.calificacion.update({ where: { id: c.id }, data: { version: { increment: 1 } } });
      const antes = this.foto(c, entrega.intentos);
      await this.guardarVersion(tx, actor, c.id, c.version + 1, 'archivo_retirado', antes, { ...antes, archivos: antes.archivos.filter((x) => x !== archivoId) }, motivo);
    }, OPCIONES_TX);
    return this.detalleDeEntregaEscrita(entregaId);
  }

  /** Alcance y estado del curso sin bloqueos ni cuerpo: la usa la guardia que va antes de multer. */
  async comprobarCalificacionPrevia(usuarioId: string, entregaId: string): Promise<void> {
    const e = await this.prisma.entrega.findUnique({
      where: { id: entregaId },
      select: { actividad: { select: { asignaturaId: true, asignatura: { select: { curso: { select: { convocatoria: { select: { estado: true } } } } } } } } },
    });
    if (!e) throw noEncontrado('La entrega no existe.');
    const estado = e.actividad.asignatura.curso.convocatoria.estado;
    if (gestionCalificaciones(estado) === 'sin_acceso' || !(await tutorAlcanzaAsignatura(this.prisma, usuarioId, e.actividad.asignaturaId))) throw noEncontrado('La entrega no existe.');
    this.exigirGestion(estado);
  }

  // ================================================================================ vistas

  /** Calificaciones de una actividad, por entrega (para la lista del tutor y la administración). */
  async resumenesDeActividad(actividadId: string): Promise<Map<string, CalificacionResumenVista>> {
    const filas = await this.prisma.calificacion.findMany({ where: { entrega: { actividadId } }, select: { ...seleccionResumen, entrega: { select: { intentos: { select: { numero: true }, orderBy: { numero: 'desc' }, take: 1 } } } } });
    return new Map(filas.map((f) => [f.entregaId, resumenDe(f, f.entrega.intentos[0]?.numero ?? 0)]));
  }

  /** Estado de la publicación y permisos para la lista de entregas. `tutor`: quien consulta puede escribir si el curso lo admite. */
  async deActividad(
    a: { id: string; estado: 'borrador' | 'publicada'; fechaPublicacion: Date; vencimientoVigente: Date; calificacionesPublicadasEn: Date | null },
    estado: EstadoConvocatoria,
    tutor: boolean,
    ahora: Date = new Date(),
  ): Promise<CalificacionesDeActividadVista> {
    const calificadas = await this.prisma.calificacion.count({ where: { entrega: { actividadId: a.id } } });
    const gestion = gestionCalificaciones(estado);
    const puedeCalificar = tutor && gestion === 'gestion' && a.estado === 'publicada';
    let aviso: string | null = null;
    if (gestion !== 'gestion') aviso = `Con el curso en estado «${ETIQUETA_ESTADO_CURSO[estadoDeCurso(estado)]}» las calificaciones son de solo consulta.`;
    return {
      publicadasEn: a.calificacionesPublicadasEn ? fechaHoraVista(a.calificacionesPublicadasEn) : null,
      calificadas,
      puedeCalificar,
      puedePublicar: puedeCalificar && !a.calificacionesPublicadasEn && calificadas > 0,
      puedeRegistrarSinEntrega: puedeCalificar && disponibilidad(a, ahora) === 'cerrada',
      avisoSoloLectura: tutor ? aviso : null,
    };
  }

  /** Detalle de la calificación de una entrega (tutor y administración), con integrantes, archivos e historial. */
  async detalleDeEntrega(entregaId: string): Promise<CalificacionDetalleVista | null> {
    const c = await this.prisma.calificacion.findUnique({ where: { entregaId }, select: seleccionCalificacion });
    if (!c) return null;
    const [ultimo, versiones] = await Promise.all([
      this.prisma.intentoEntrega.findFirst({ where: { entregaId }, orderBy: { numero: 'desc' }, select: { numero: true } }),
      this.prisma.versionCalificacion.findMany({
        where: { calificacionId: c.id },
        orderBy: { version: 'desc' },
        select: { version: true, tipo: true, cambiadoEn: true, motivo: true, antes: true, despues: true, cambiadoPor: { select: { nombres: true, apellidos: true, correo: true } } },
      }),
    ]);
    const integrantes = c.integrantes
      .map((x) => ({
        matriculaId: x.matriculaId,
        ...persona(x.matricula.estudiante),
        notaAjustada: num(x.notaAjustada),
        justificacion: x.justificacion,
        nota: notaDeIntegrante(Number(c.nota), num(x.notaAjustada)),
        retirado: x.matricula.estado === 'retirada',
      }))
      .sort(porNombre);
    const nombres = new Map(integrantes.map((x) => [x.matriculaId, `${x.nombres} ${x.apellidos}`]));
    return {
      ...resumenDe(c, ultimo?.numero ?? 0),
      intentoId: c.intentoId,
      motivoPenalizacion: c.motivoPenalizacion,
      retroalimentacion: c.retroalimentacion,
      calificadoPor: persona(c.calificadoPor),
      actualizadaEn: fechaHoraVista(c.actualizadoEn),
      integrantes,
      archivos: c.archivos.map(archivoVista),
      historial: versiones.map((v) => ({
        version: v.version,
        tipo: v.tipo,
        etiqueta: ETIQUETAS[v.tipo],
        cambiadoPor: persona(v.cambiadoPor),
        cambiadoEn: fechaHoraVista(v.cambiadoEn),
        motivo: v.motivo,
        detalle: detalleDeCambio(v.tipo, v.antes as Partial<Foto> | null, v.despues as Partial<Foto>, nombres),
      })),
    };
  }

  /**
   * Lo que ve el estudiante de cada actividad: solo con las calificaciones publicadas (D-161), la calificación que le cuenta (D-160)
   * con su nota individual (D-167). Devuelve un mapa por actividad.
   */
  async paraEstudiante(matriculaId: string, actividadIds: string[]): Promise<Map<string, CalificacionEstudianteVista>> {
    if (!actividadIds.length) return new Map();
    const filas = await this.prisma.integranteCalificacion.findMany({
      where: { matriculaId, calificacion: { entrega: { actividadId: { in: actividadIds }, actividad: { calificacionesPublicadasEn: { not: null } } } } },
      select: {
        notaAjustada: true,
        justificacion: true,
        calificacion: {
          select: {
            ...seleccionCalificacion,
            entrega: { select: { actividadId: true, grupo: { select: { nombre: true } }, actividad: { select: { calificacionesPublicadasEn: true } } } },
          },
        },
      },
    });
    const porActividad = new Map<string, typeof filas>();
    for (const f of filas) porActividad.set(f.calificacion.entrega.actividadId, [...(porActividad.get(f.calificacion.entrega.actividadId) ?? []), f]);
    const resultado = new Map<string, CalificacionEstudianteVista>();
    for (const [actividadId, lista] of porActividad) {
      const elegida = calificacionQueCuenta(lista.map((f) => ({ calificacionId: f.calificacion.id, sinEntrega: f.calificacion.sinEntrega, enviadoEn: f.calificacion.intento?.enviadoEn ?? null, fila: f })));
      if (!elegida) continue;
      const { fila } = elegida;
      const c = fila.calificacion;
      const ajuste = num(fila.notaAjustada);
      resultado.set(actividadId, {
        calificacionId: c.id,
        nota: notaDeIntegrante(Number(c.nota), ajuste),
        notaOriginal: Number(c.notaOriginal),
        penalizacion: Number(c.penalizacion),
        motivoPenalizacion: c.motivoPenalizacion,
        ajustada: ajuste !== null,
        justificacionAjuste: fila.justificacion,
        sinEntrega: c.sinEntrega,
        intentoNumero: c.intento?.numero ?? null,
        grupoNombre: c.entrega.grupo?.nombre ?? null,
        retroalimentacion: c.retroalimentacion,
        archivos: c.archivos.filter((a) => a.vigente).map(archivoVista),
        publicadaEn: fechaHoraVista(c.entrega.actividad.calificacionesPublicadasEn!),
      });
    }
    return resultado;
  }

  /** «Entregas por revisar» (D-141): entregas con intentos sin calificar o con un intento posterior al que cuenta. */
  async porRevisar(usuarioId: string): Promise<EntregasPorRevisarVista> {
    const alcance = await cursosDeTutor(this.prisma, usuarioId);
    if (!alcance.size) return { entregas: [] };
    const asignaturas = await this.prisma.asignatura.findMany({ where: { cursoId: { in: [...alcance.keys()] } }, select: { id: true, cursoId: true } });
    const ids = asignaturas.filter((a) => {
      const x = alcance.get(a.cursoId)!;
      return x.completo || x.asignaturaIds.includes(a.id);
    }).map((a) => a.id);
    if (!ids.length) return { entregas: [] };
    const filas = await this.prisma.entrega.findMany({
      where: { intentos: { some: {} }, actividad: { asignaturaId: { in: ids }, estado: 'publicada', asignatura: { curso: { convocatoria: { estado: { not: 'cancelada' } } } } } },
      select: {
        id: true,
        matricula: { select: { estudiante: { select: { nombres: true, apellidos: true } } } },
        grupo: { select: { nombre: true } },
        intentos: { select: { id: true, numero: true, enviadoEn: true }, orderBy: { numero: 'desc' } },
        calificacion: { select: { intento: { select: { numero: true } } } },
        actividad: {
          select: {
            id: true,
            titulo: true,
            modalidad: true,
            vencimientoVigente: true,
            asignatura: { select: { id: true, nombre: true, curso: { select: { id: true, nombre: true, convocatoria: { select: { estado: true } } } } } },
          },
        },
        matriculaId: true,
        grupoId: true,
      },
    });
    const concesiones = await concesionesDeActividades(this.prisma, [...new Set(filas.map((f) => f.actividad.id))]);
    const entregas: EntregaPorRevisarVista[] = [];
    for (const f of filas) {
      const ultimo = f.intentos[0]!;
      const numeroQueCuenta = f.calificacion?.intento?.numero ?? null;
      let motivo: EntregaPorRevisarVista['motivo'] | null = null;
      if (!f.calificacion) motivo = 'sin-calificar';
      else if (numeroQueCuenta !== null && ultimo.numero > numeroQueCuenta) motivo = 'intento-posterior';
      if (!motivo) continue;
      const a = f.actividad;
      entregas.push({
        entregaId: f.id,
        actividad: { id: a.id, titulo: a.titulo, modalidad: a.modalidad, fechaVencimiento: fechaHoraVista(plazoEfectivo(a, concesionesDelSujeto(concesiones.get(a.id), { matriculaId: f.matriculaId, grupoId: f.grupoId }))) },
        asignatura: { id: a.asignatura.id, nombre: a.asignatura.nombre },
        curso: resumenDeCurso(a.asignatura.curso.id, a.asignatura.curso.nombre, a.asignatura.curso.convocatoria.estado),
        sujeto: f.grupo?.nombre ?? (f.matricula ? `${f.matricula.estudiante.apellidos} ${f.matricula.estudiante.nombres}` : '—'),
        intentos: f.intentos.length,
        ultimoEnvio: fechaHoraVista(ultimo.enviadoEn),
        motivo,
      });
    }
    // Lo más antiguo primero: es lo que lleva más tiempo esperando.
    entregas.sort((x, y) => x.ultimoEnvio.iso.localeCompare(y.ultimoEnvio.iso));
    return { entregas };
  }

  // ================================================================================ descarga

  /**
   * Archivo de retroalimentación. Tutor con alcance, administración (sus programas) o el estudiante al que se aplica la calificación,
   * solo publicada y vigente. Con el curso Cancelado solo la administración (D-159). Todo lo demás es un 404 uniforme.
   */
  async archivoParaDescargar(
    usuarioId: string,
    calificacionId: string,
    archivoId: string,
    quien: { tipo: 'tutor' } | { tipo: 'estudiante' } | { tipo: 'gestion'; programas?: string[] },
  ) {
    const fila = await this.prisma.archivoRetroalimentacion.findFirst({
      where: { calificacionId, archivoId },
      select: {
        vigente: true,
        archivo: { select: { id: true, claveAlmacenamiento: true, nombreOriginal: true, tipoMime: true, tamano: true, estado: true, subidoPorId: true } },
        calificacion: {
          select: {
            integrantes: { where: { matricula: { estudianteId: usuarioId } }, select: { matricula: { select: { estado: true } } } },
            entrega: {
              select: {
                actividadId: true,
                actividad: { select: { asignaturaId: true, calificacionesPublicadasEn: true, asignatura: { select: { curso: { select: { convocatoria: { select: { estado: true, programaId: true } } } } } } } },
              },
            },
          },
        },
      },
    });
    const noExiste = () => noEncontrado('El archivo no existe.');
    if (!fila) throw noExiste();
    const a = fila.calificacion.entrega.actividad;
    const conv = a.asignatura.curso.convocatoria;
    if (conv.estado === 'cancelada' && quien.tipo !== 'gestion') throw noExiste();
    if (quien.tipo === 'tutor') {
      if (!(await tutorAlcanzaAsignatura(this.prisma, usuarioId, a.asignaturaId))) throw noExiste();
    } else if (quien.tipo === 'gestion') {
      if (quien.programas && !quien.programas.includes(conv.programaId)) throw noExiste();
    } else {
      const visible = matriculasVisibles(estadoDeCurso(conv.estado));
      const propio = fila.calificacion.integrantes.some((x) => x.matricula.estado === visible);
      if (!propio || !fila.vigente || !a.calificacionesPublicadasEn) throw noExiste();
    }
    const contenido = await this.archivos.abrir(fila.archivo, {
      actorId: usuarioId,
      auditar: ArchivosService.auditarDescarga(fila.archivo.subidoPorId, usuarioId, quien.tipo === 'estudiante'),
      contexto: { calificacionId, actividadId: fila.calificacion.entrega.actividadId, origen: 'retroalimentacion' },
      programaId: conv.programaId,
    });
    return { ...fila.archivo, contenido };
  }

  // ================================================================================ auxiliares

  private exigirGestion(estado: EstadoConvocatoria): void {
    if (gestionCalificaciones(estado) === 'gestion') return;
    throw conflicto('calificaciones-solo-lectura', `Con el curso en estado «${ETIQUETA_ESTADO_CURSO[estadoDeCurso(estado)]}» las calificaciones son de solo consulta.`);
  }

  /** Convocatoria FOR SHARE → alcance → estado del curso → actividad FOR SHARE/UPDATE. */
  private async contextoDeActividad(tx: Tx, usuarioId: string, actividadId: string, bloqueo: 'share' | 'update') {
    const previo = await tx.actividad.findUnique({ where: { id: actividadId }, select: { asignaturaId: true, asignatura: { select: { curso: { select: { convocatoriaId: true } } } } } });
    if (!previo) throw noEncontrado('La actividad no existe.');
    const convocatoriaId = previo.asignatura.curso.convocatoriaId;
    const estado = await leerEstadoBloqueando(tx, convocatoriaId);
    if (gestionCalificaciones(estado) === 'sin_acceso' || !(await tutorAlcanzaAsignatura(tx, usuarioId, previo.asignaturaId))) throw noEncontrado('La actividad no existe.');
    this.exigirGestion(estado);
    if (bloqueo === 'update') await tx.$queryRaw`SELECT id FROM actividades WHERE id = ${actividadId} FOR UPDATE`;
    else await tx.$queryRaw`SELECT id FROM actividades WHERE id = ${actividadId} FOR SHARE`;
    await asignaturaCongelada(tx, previo.asignaturaId);
    const a = await tx.actividad.findUniqueOrThrow({
      where: { id: actividadId },
      select: { id: true, asignaturaId: true, estado: true, modalidad: true, conjuntoId: true, fechaPublicacion: true, fechaVencimiento: true, vencimientoVigente: true, calificacionesPublicadasEn: true },
    });
    return { actividad: { ...a, convocatoriaId, estadoConvocatoria: estado } };
  }

  /** Convocatoria FOR SHARE → alcance → estado → actividad FOR SHARE → entrega FOR UPDATE; devuelve todo releído con los bloqueos. */
  private async contextoDeEntrega(tx: Tx, usuarioId: string, entregaId: string): Promise<ContextoEntrega> {
    const previo = await tx.entrega.findUnique({ where: { id: entregaId }, select: { actividadId: true } });
    if (!previo) throw noEncontrado('La entrega no existe.');
    let actividad;
    try {
      ({ actividad } = await this.contextoDeActividad(tx, usuarioId, previo.actividadId, 'share'));
    } catch (error) {
      if (error instanceof Error && error.message === 'La actividad no existe.') throw noEncontrado('La entrega no existe.');
      throw error;
    }
    if (actividad.estado !== 'publicada') throw conflicto('actividad-no-publicada', 'La actividad no está publicada.');
    // Con las notas publicadas, esta escritura recalcula el riesgo: sus matrículas se bloquean ANTES que la entrega (orden del envío: matrícula → entrega).
    if (actividad.calificacionesPublicadasEn) await bloquearMatriculasDeRiesgo(tx, await this.matriculasDeLaEntrega(tx, entregaId));
    await tx.$queryRaw`SELECT id FROM entregas WHERE id = ${entregaId} FOR UPDATE`;
    const entrega = await tx.entrega.findUniqueOrThrow({
      where: { id: entregaId },
      select: {
        id: true,
        modalidad: true,
        matriculaId: true,
        grupoId: true,
        intentos: { orderBy: { numero: 'asc' }, select: { id: true, numero: true, enviadoEn: true, integrantes: { select: { matriculaId: true } } } },
        calificacion: {
          select: {
            id: true,
            intentoId: true,
            sinEntrega: true,
            notaOriginal: true,
            penalizacion: true,
            motivoPenalizacion: true,
            nota: true,
            retroalimentacion: true,
            version: true,
            integrantes: { select: { id: true, matriculaId: true, notaAjustada: true, justificacion: true }, orderBy: { matriculaId: 'asc' } },
            archivos: { where: { vigente: true }, select: { archivoId: true }, orderBy: [{ creadoEn: 'asc' }, { id: 'asc' }] },
          },
        },
      },
    });
    return { estado: actividad.estadoConvocatoria, actividad, entrega };
  }

  /**
   * Matrículas a las que alcanza una nota de la entrega: la propia (individual) o, en la grupal, la unión de los integrantes actuales del
   * grupo, los de la calificación (`integranteCalificacion`) y los de todos sus intentos. Se bloquean todas juntas, por id, antes de la entrega.
   */
  private async matriculasDeLaEntrega(tx: Tx, entregaId: string): Promise<string[]> {
    const e = await tx.entrega.findUnique({
      where: { id: entregaId },
      select: {
        matriculaId: true,
        grupoId: true,
        calificacion: { select: { integrantes: { select: { matriculaId: true } } } },
        intentos: { select: { integrantes: { select: { matriculaId: true } } } },
      },
    });
    if (e?.matriculaId) return [e.matriculaId];
    if (!e?.grupoId) return [];
    const actuales = await tx.pertenenciaGrupo.findMany({ where: { grupoId: e.grupoId, fechaFin: null }, select: { matriculaId: true } });
    return [...new Set([...actuales.map((p) => p.matriculaId), ...(e.calificacion?.integrantes ?? []).map((i) => i.matriculaId), ...e.intentos.flatMap((i) => i.integrantes.map((x) => x.matriculaId))])];
  }

  /** D-398: con las notas de la actividad publicadas, el riesgo de las matrículas afectadas se recalcula en la misma transacción. */
  private async riesgoTrasCambio(tx: Tx, actividad: { asignaturaId: string; calificacionesPublicadasEn: Date | null }, matriculaIds: string[]): Promise<void> {
    if (actividad.calificacionesPublicadasEn) await recalcularRiesgo(tx, { asignaturaId: actividad.asignaturaId, matriculaIds });
  }

  /** Matrículas que «Sin entrega» podría tocar: las del curso (individual) o los integrantes actuales de los grupos pedidos (grupal). */
  private async candidatasDeSinEntrega(
    tx: Tx,
    actividad: { modalidad: string; convocatoriaId: string; conjuntoId: string | null; estadoConvocatoria: Parameters<typeof estadoDeCurso>[0] },
    dto: SinEntregaDto,
  ): Promise<string[]> {
    if (actividad.modalidad === 'individual') {
      const ms = await tx.matricula.findMany({
        where: { convocatoriaId: actividad.convocatoriaId, estado: matriculasVisibles(estadoDeCurso(actividad.estadoConvocatoria)), ...(dto.matriculaId ? { id: dto.matriculaId } : {}) },
        select: { id: true },
      });
      return ms.map((m) => m.id);
    }
    const ps = await tx.pertenenciaGrupo.findMany({ where: { conjuntoId: actividad.conjuntoId!, fechaFin: null, grupo: { archivadoEn: null, ...(dto.grupoId ? { id: dto.grupoId } : {}) } }, select: { matriculaId: true } });
    return ps.map((p) => p.matriculaId);
  }

  private async estadoDeEntrega(tx: Tx, entregaId: string): Promise<{ intentos: number; calificada: boolean }> {
    const [intentos, calificada] = await Promise.all([tx.intentoEntrega.count({ where: { entregaId } }), tx.calificacion.count({ where: { entregaId } })]);
    return { intentos, calificada: calificada > 0 };
  }

  private async crearSinEntrega(tx: Tx, actor: Actor, entregaId: string, integrantes: string[]): Promise<void> {
    const c = await tx.calificacion.create({ data: { entregaId, sinEntrega: true, notaOriginal: 0, nota: 0, calificadoPorId: actor.id }, select: { id: true } });
    await tx.integranteCalificacion.createMany({ data: integrantes.map((matriculaId) => ({ calificacionId: c.id, matriculaId })) });
    const despues: Foto = { intentoId: null, intentoNumero: null, sinEntrega: true, notaOriginal: 0, penalizacion: 0, motivoPenalizacion: null, nota: 0, retroalimentacion: null, ajustes: [], archivos: [] };
    await this.guardarVersion(tx, actor, c.id, 1, 'sin_entrega', null, despues, null);
  }

  private foto(c: NonNullable<ContextoEntrega['entrega']['calificacion']>, intentos: ContextoEntrega['entrega']['intentos']): Foto {
    return {
      intentoId: c.intentoId,
      intentoNumero: intentos.find((i) => i.id === c.intentoId)?.numero ?? null,
      sinEntrega: c.sinEntrega,
      notaOriginal: Number(c.notaOriginal),
      penalizacion: Number(c.penalizacion),
      motivoPenalizacion: c.motivoPenalizacion,
      nota: Number(c.nota),
      retroalimentacion: c.retroalimentacion,
      ajustes: c.integrantes.filter((x) => x.notaAjustada !== null).map((x) => ({ matriculaId: x.matriculaId, nota: Number(x.notaAjustada), justificacion: x.justificacion ?? '' })),
      archivos: c.archivos.map((a) => a.archivoId),
    };
  }

  private async guardarVersion(tx: Tx, actor: Actor, calificacionId: string, version: number, tipo: TipoCambioCalificacion, antes: Foto | null, despues: Foto, motivo: string | null, matriculaAfectada?: string): Promise<void> {
    await tx.versionCalificacion.create({
      data: { calificacionId, version, tipo, cambiadoPorId: actor.id, motivo, antes: antes ? (antes as unknown as Prisma.InputJsonValue) : Prisma.DbNull, despues: despues as unknown as Prisma.InputJsonValue },
    });
    await this.auditoria.registrar(
      { actorId: actor.id, accion: `calificacion.${tipo}`, recurso: 'calificacion', recursoId: calificacionId, valorAnterior: (antes ?? undefined) as Prisma.InputJsonValue | undefined, valorNuevo: despues as unknown as Prisma.InputJsonValue, motivo, direccionIp: actor.direccionIp },
      tx,
    );
    // Módulo 14 (D-299): una nota puesta o cambiada DESPUÉS de publicar avisa solo a quien la recibe. Antes de publicar no avisa; la
    // retroalimentación y los archivos no cambian la nota. Sin la nota ni el motivo (D-297).
    if (TIPOS_QUE_CAMBIAN_LA_NOTA.includes(tipo)) {
      const publicada = await tx.calificacion.findUnique({ where: { id: calificacionId }, select: { entrega: { select: { actividad: { select: { calificacionesPublicadasEn: true } } } } } });
      if (publicada?.entrega.actividad.calificacionesPublicadasEn) {
        await this.notificaciones.emitir(
          { tipo: 'calificacion_actualizada', claveEvento: `calificacion.actualizada:${calificacionId}:${version}`, recurso: 'calificacion', recursoId: calificacionId, datos: { calificacionId, ...(matriculaAfectada ? { matriculaId: matriculaAfectada } : {}) } },
          tx,
        );
      }
    }
  }

  /** Tras escribir: el detalle se arma fuera de la transacción (ya confirmada). */
  private async detalleDeEntregaEscrita(entregaId: string): Promise<CalificacionDetalleVista> {
    const d = await this.detalleDeEntrega(entregaId);
    if (!d) throw noEncontrado('La calificación no existe.');
    return d;
  }
}

const TIPOS_QUE_CAMBIAN_LA_NOTA: readonly TipoCambioCalificacion[] = ['calificada', 'nota_modificada', 'intento_cambiado', 'penalizacion', 'ajuste_individual', 'sin_entrega'];

const seleccionResumen = {
  id: true,
  entregaId: true,
  sinEntrega: true,
  notaOriginal: true,
  penalizacion: true,
  nota: true,
  intento: { select: { numero: true } },
  integrantes: { select: { notaAjustada: true } },
} as const;

function resumenDe(
  c: { id: string; sinEntrega: boolean; notaOriginal: Prisma.Decimal; penalizacion: Prisma.Decimal; nota: Prisma.Decimal; intento: { numero: number } | null; integrantes: { notaAjustada: Prisma.Decimal | null }[] },
  ultimoNumero: number,
): CalificacionResumenVista {
  const numero = c.intento?.numero ?? null;
  return {
    id: c.id,
    nota: Number(c.nota),
    notaOriginal: Number(c.notaOriginal),
    penalizacion: Number(c.penalizacion),
    sinEntrega: c.sinEntrega,
    intentoNumero: numero,
    ajustes: c.integrantes.filter((x) => x.notaAjustada !== null).length,
    hayIntentoPosterior: numero !== null && ultimoNumero > numero,
  };
}

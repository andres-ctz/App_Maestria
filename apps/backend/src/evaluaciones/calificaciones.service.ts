import { ConflictException, Injectable } from '@nestjs/common';
import { concesionesDeEvaluaciones, concesionesDelSujeto } from '../actividades/plazos.js';
import { gestionCalificaciones } from '../actividades/reglas.js';
import { resumenDeCurso, type AdjuntoVista, type CursoResumenActividades, type PersonaVista } from '../actividades/vistas.js';
import { MAX_ARCHIVOS_RETROALIMENTACION } from '../actividades/dto.js';
import { ArchivosService, type ArchivoRecibido } from '../archivos/archivos.service.js';
import { FORMATOS_ENTREGA } from '../archivos/validacion.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { fechaHoraVista, type FechaHoraVista } from '../comun/zona-horaria.js';
import { cursosDeTutor, tutorAlcanzaAsignatura } from '../cursos/alcance-tutor.js';
import { ETIQUETA_ESTADO_CURSO, estadoDeCurso } from '../cursos/estado.js';
import { leerEstadoBloqueando } from '../cursos/estructura.js';
import { asignaturaCongelada } from '../calificaciones/congelada.js';
import { matriculasVisibles } from '../cursos/tutores.service.js';
import { Prisma, type EstadoConvocatoria, type TipoCambioCalificacionEvaluacion } from '../generated/prisma/client.js';
import { conflicto, noEncontrado, solicitudIncorrecta, textoOpcional } from '../institucional/comun.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { bloquearMatriculasDeRiesgo, recalcularRiesgo } from '../riesgo/recalcular.js';
import type { Actor } from '../usuarios/usuarios.service.js';
import { fechasConcedidasVisibles, OPCIONES_TX, type Tx } from './comun.js';
import type { CalificarEvaluacionDto, NoRendidaDto, PuntuacionDto } from './dto.js';
import { EvaluacionesService, type IntentoDetalleTutorVista, type QuienConsulta } from './evaluaciones.service.js';
import {
  bloqueoDePublicacion,
  cierreEfectivo,
  cierresFuturos,
  disponibilidadEvaluacion,
  disponibilidadParaEstudiante,
  esAbierta,
  estadoDeEstudiante,
  puntosManualValidos,
  respondidaDe,
  revisionVisible,
  type BloqueoPublicacion,
  type DisponibilidadEvaluacion,
  type EstadoCalificacionEstudiante,
} from './reglas.js';
import { resumenDeIntento, seleccionPuntos, type FilaPuntos } from './revision.js';

/**
 * Revisión, calificación y publicación de las evaluaciones (§11, fase B; D-194…D-199, D-209…D-218). El intento finalizado y sus
 * respuestas NO cambian: la revisión (`puntuaciones_pregunta`) y la nota final (`calificaciones_evaluacion`) viven en tablas propias,
 * cada cambio con su versión y su auditoría. Califican los tutores que alcanzan la asignatura con el curso En curso o Finalizado; la
 * administración consulta (D-204).
 *
 * ORDEN DE BLOQUEOS (subconjunto del de la rendición): convocatoria FOR SHARE → evaluación FOR SHARE (publicar la toma FOR UPDATE, así
 * espera a las revisiones en curso y estas ven la publicación) → cerrojo de asesoría por (evaluación, matrícula) → [con las notas
 * publicadas, el riesgo se recalcula: matrícula FOR NO KEY UPDATE] → intento FOR UPDATE (el recálculo del riesgo toma sus matrículas
 * ANTES del intento, igual que la rendición: matrícula → intento).
 * Todo lo que escribe sobre un mismo estudiante se serializa en el cerrojo; el intento finalizado ya no lo toca la rendición.
 */

const num = (d: Prisma.Decimal | number | null | undefined): number | null => (d === null || d === undefined ? null : Number(d));
const personaVista = (p: { nombres: string; apellidos: string; correo: string }): PersonaVista => ({ nombres: p.nombres, apellidos: p.apellidos, correo: p.correo });
const nombreDe = (p: { nombres: string; apellidos: string }) => `${p.nombres} ${p.apellidos}`;
const porApellidos = (a: PersonaVista, b: PersonaVista) => a.apellidos.localeCompare(b.apellidos, 'es') || a.nombres.localeCompare(b.nombres, 'es');

function motivoDe(motivo: string | null | undefined, obligatorio: boolean, mensaje = 'Escribe el motivo del cambio.'): string | null {
  const limpio = textoOpcional(motivo) ?? null;
  if (obligatorio && (!limpio || limpio.length < 3)) throw solicitudIncorrecta('motivo-obligatorio', mensaje);
  return limpio;
}

// ------------------------------------------------------------------------------- vistas

export interface IntentoDeCalificacionVista {
  id: string;
  numero: number;
  estado: 'en_curso' | 'finalizado';
  finalizadoEn: FechaHoraVista | null;
  /** Nota automática del cierre (parcial si había abiertas por revisar). */
  notaAutomatica: number | null;
  puntosEfectivos: number | null;
  pendientes: number | null;
  /** Nulo con abiertas por revisar o con el intento en curso. */
  notaFinal: number | null;
  cuenta: boolean;
}

export interface CalificacionEvaluacionVista {
  id: string;
  matriculaId: string;
  nota: number;
  noRendida: boolean;
  intentoId: string | null;
  intentoNumero: number | null;
  retroalimentacion: string | null;
  version: number;
  calificadoPor: string;
  actualizadaEn: FechaHoraVista;
  /** Vigentes y retirados (el tutor y la administración ven el historial). */
  archivos: AdjuntoVista[];
}

export interface CambioCalificacionEvaluacionVista {
  version: number;
  tipo: TipoCambioCalificacionEvaluacion;
  etiqueta: string;
  cambiadoPor: string;
  cambiadoEn: FechaHoraVista;
  motivo: string | null;
  detalle: string | null;
}

export interface CalificacionEvaluacionDetalleVista extends CalificacionEvaluacionVista {
  historial: CambioCalificacionEvaluacionVista[];
}

export interface EstudianteCalificacionVista {
  matriculaId: string;
  estudiante: PersonaVista;
  estado: EstadoCalificacionEstudiante;
  intentos: IntentoDeCalificacionVista[];
  /** D-198: el último intento finalizado, que el tutor confirma (o cambia con motivo). */
  intentoPreseleccionadoId: string | null;
  /** Llegó un intento finalizado después del que cuenta: conviene revisarlo. */
  hayIntentoPosterior: boolean;
  /** Fase D: cierre que rige para este estudiante (el general o el que se le concedió) y si aún puede rendir por él. */
  cierreEfectivo: FechaHoraVista;
  plazoAbierto: boolean;
  calificacion: CalificacionEvaluacionVista | null;
}

export interface CalificacionesDeEvaluacionVista {
  evaluacion: { id: string; titulo: string; disponibilidad: DisponibilidadEvaluacion; cierreVigente: FechaHoraVista; /** D-250: invalidada = solo lectura (no se califica ni se publica). */ invalidada: { en: FechaHoraVista; motivo: string } | null; asignatura: { id: string; nombre: string }; curso: CursoResumenActividades };
  publicadasEn: FechaHoraVista | null;
  permisos: {
    /** El tutor puede revisar y calificar (curso En curso o Finalizado). */
    calificar: boolean;
    /** D-216: tras el cierre de la evaluación. */
    registrarNoRendida: boolean;
    publicar: boolean;
    /** Por qué no se puede publicar hoy (nulo si se puede), para mostrarlo en el diálogo. */
    bloqueoPublicacion: BloqueoPublicacion | null;
    avisoSoloLectura: string | null;
  };
  resumen: Record<EstadoCalificacionEstudiante, number> & { total: number };
  /** Conteos del diálogo de publicación. */
  publicacion: { calificaciones: number; sinCalificar: number; intentosEnCurso: number };
  estudiantes: EstudianteCalificacionVista[];
}

export interface EvaluacionPorRevisarVista {
  evaluacionId: string;
  matriculaId: string;
  evaluacion: { id: string; titulo: string; cierre: FechaHoraVista };
  asignatura: { id: string; nombre: string };
  curso: CursoResumenActividades;
  sujeto: string;
  intentos: number;
  ultimoEnvio: FechaHoraVista | null;
  /** Último intento finalizado (para abrir su revisión); nulo si no rindió. */
  intentoId: string | null;
  /** Abiertas respondidas del último intento sin revisar. */
  pendientes: number;
  /** D-216: abiertas sin revisar, estudiante sin calificación que ya no puede rendir, estudiante que no rindió, o intento posterior al que cuenta. */
  motivo: 'abiertas-sin-revisar' | 'sin-calificar' | 'sin-rendir' | 'intento-posterior';
}

const ETIQUETAS: Record<TipoCambioCalificacionEvaluacion, string> = {
  calificada: 'Calificada',
  intento_cambiado: 'Intento que cuenta cambiado',
  nota_recalculada: 'Nota recalculada por una revisión',
  retroalimentacion: 'Retroalimentación editada',
  no_rendida: 'Registrada «No rendida»',
  archivo_agregado: 'Archivo de retroalimentación agregado',
  archivo_retirado: 'Archivo de retroalimentación retirado',
};

const fmt = (n: unknown) => (typeof n === 'number' ? n.toLocaleString('es-EC', { maximumFractionDigits: 2 }) : '—');

/** Fotografía de la calificación para el historial. */
interface Foto {
  intentoId: string | null;
  intentoNumero: number | null;
  noRendida: boolean;
  nota: number;
  retroalimentacion: string | null;
  archivos: string[];
}

function detalleDeCambio(tipo: TipoCambioCalificacionEvaluacion, antes: Partial<Foto> | null, despues: Partial<Foto>): string | null {
  // Un cambio de intento o de nota puede traer a la vez la retroalimentación editada: el detalle refleja ambos.
  const conRetro = (texto: string) => (antes && antes.retroalimentacion !== despues.retroalimentacion ? `${texto} · retroalimentación editada` : texto);
  switch (tipo) {
    case 'calificada':
      return `Intento ${despues.intentoNumero ?? '—'} · nota ${fmt(despues.nota)}`;
    case 'intento_cambiado':
      return conRetro(`Intento ${antes?.intentoNumero ?? '—'} → ${despues.intentoNumero ?? '—'} · nota ${fmt(antes?.nota)} → ${fmt(despues.nota)}`);
    case 'nota_recalculada':
      return conRetro(`Nota ${fmt(antes?.nota)} → ${fmt(despues.nota)}`);
    case 'no_rendida':
      return 'Nota 0';
    default:
      return null;
  }
}

const seleccionCalificacion = {
  id: true,
  evaluacionId: true,
  matriculaId: true,
  intentoId: true,
  noRendida: true,
  nota: true,
  retroalimentacion: true,
  version: true,
  actualizadoEn: true,
  intento: { select: { numero: true } },
  calificadoPor: { select: { nombres: true, apellidos: true } },
  archivos: {
    orderBy: { creadoEn: 'asc' as const },
    select: { vigente: true, creadoEn: true, retiradoEn: true, archivo: { select: { id: true, nombreOriginal: true, formato: true, tipoMime: true, tamano: true } } },
  },
} as const satisfies Prisma.CalificacionEvaluacionSelect;

type FilaCalificacion = Prisma.CalificacionEvaluacionGetPayload<{ select: typeof seleccionCalificacion }>;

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

function calificacionVista(c: FilaCalificacion): CalificacionEvaluacionVista {
  return {
    id: c.id,
    matriculaId: c.matriculaId,
    nota: Number(c.nota),
    noRendida: c.noRendida,
    intentoId: c.intentoId,
    intentoNumero: c.intento?.numero ?? null,
    retroalimentacion: c.retroalimentacion,
    version: c.version,
    calificadoPor: nombreDe(c.calificadoPor),
    actualizadaEn: fechaHoraVista(c.actualizadoEn),
    archivos: c.archivos.map(archivoVista),
  };
}

/** Contexto de escritura sobre una evaluación, con los bloqueos tomados. */
interface ContextoEvaluacion {
  estado: EstadoConvocatoria;
  convocatoriaId: string;
  evaluacion: { id: string; asignaturaId: string; titulo: string; estado: 'borrador' | 'publicada'; fechaApertura: Date; cierreVigente: Date; fechaPublicacion: Date; intentosMaximos: number; calificacionesPublicadasEn: Date | null };
}

@Injectable()
export class CalificacionesEvaluacionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly archivos: ArchivosService,
    private readonly evaluaciones: EvaluacionesService,
    private readonly notificaciones: NotificacionesService = new NotificacionesService(prisma),
  ) {}

  // ================================================================================ revisión (D-194, D-199, D-215)

  /**
   * Puntos manuales de una pregunta de un intento FINALIZADO. Abierta respondida: libre antes de publicar, con motivo después; sin responder,
   * con motivo siempre (D-223). Cerrada: solo como ajuste, con motivo siempre (D-199). Si el intento es el que cuenta, la nota de la calificación se recalcula en la misma transacción.
   */
  async puntuar(actor: Actor, intentoId: string, preguntaIntentoId: string, dto: PuntuacionDto): Promise<IntentoDetalleTutorVista> {
    const previo = await this.prisma.intentoEvaluacion.findUnique({ where: { id: intentoId }, select: { evaluacionId: true, matriculaId: true } });
    if (!previo) throw noEncontrado('El intento no existe.');
    await this.prisma.$transaction(async (tx) => {
      const { evaluacion, convocatoriaId, estado } = await this.contextoDeEvaluacion(tx, actor.id, previo.evaluacionId, 'share', 'El intento no existe.');
      await this.matriculaDelCurso(tx, convocatoriaId, previo.matriculaId, estado, 'El intento no existe.');
      await this.cerrojoDeEstudiante(tx, previo.evaluacionId, previo.matriculaId);
      // Con las notas publicadas se recalcula el riesgo: la matrícula se bloquea ANTES que el intento (orden de la rendición: matrícula → intento).
      if (evaluacion.calificacionesPublicadasEn) await bloquearMatriculasDeRiesgo(tx, [previo.matriculaId]);
      await tx.$queryRaw`SELECT id FROM intentos_evaluacion WHERE id = ${intentoId} FOR UPDATE`;
      const intento = await tx.intentoEvaluacion.findUniqueOrThrow({ where: { id: intentoId }, select: { estado: true } });
      if (intento.estado !== 'finalizado') throw conflicto('intento-en-curso', 'El intento todavía está en curso: se revisa cuando termina.');
      const p = await tx.preguntaIntento.findFirst({
        where: { id: preguntaIntentoId, intentoId },
        select: {
          id: true,
          puntos: true,
          versionPregunta: { select: { tipo: true } },
          respuesta: { select: { texto: true, archivos: { where: { vigente: true }, select: { id: true } } } },
          puntuacion: { select: { id: true, puntos: true, comentario: true, version: true } },
        },
      });
      if (!p) throw noEncontrado('La pregunta no existe.');
      const maximo = Number(p.puntos);
      if (!puntosManualValidos(dto.puntos, maximo)) throw solicitudIncorrecta('puntos-invalidos', `Los puntos van de 0 a ${maximo.toLocaleString('es-EC')}, con hasta 2 decimales.`);
      const comentario = textoOpcional(dto.comentario) ?? null;
      const previa = p.puntuacion;
      if (previa && Number(previa.puntos) === dto.puntos && previa.comentario === comentario) return;
      const tipo = esAbierta(p.versionPregunta.tipo) ? ('revision' as const) : ('ajuste' as const);
      // Una abierta sin responder vale 0 de forma automática: puntuarla se trata como un ajuste, con motivo siempre (D-223).
      const sinResponder = tipo === 'revision' && !respondidaDe(p.versionPregunta.tipo, p.respuesta ? { texto: p.respuesta.texto, adjuntosVigentes: p.respuesta.archivos.length } : null);
      const motivo = motivoDe(
        dto.motivo,
        tipo === 'ajuste' || sinResponder || !!evaluacion.calificacionesPublicadasEn,
        tipo === 'ajuste' ? 'Escribe el motivo del ajuste.' : sinResponder ? 'La pregunta quedó sin responder: escribe el motivo de los puntos.' : 'Las calificaciones ya están publicadas: escribe el motivo del cambio.',
      );
      const antes = previa ? { puntos: Number(previa.puntos), comentario: previa.comentario } : null;
      const despues = { puntos: dto.puntos, comentario };
      let puntuacionId: string;
      let version: number;
      if (previa) {
        version = previa.version + 1;
        puntuacionId = previa.id;
        await tx.puntuacionPregunta.update({ where: { id: previa.id }, data: { puntos: dto.puntos, comentario, version, revisadoPorId: actor.id } });
      } else {
        version = 1;
        puntuacionId = (await tx.puntuacionPregunta.create({ data: { preguntaIntentoId, puntos: dto.puntos, tipo, comentario, version, revisadoPorId: actor.id }, select: { id: true } })).id;
      }
      await tx.versionPuntuacionPregunta.create({
        data: { puntuacionId, version, tipo, cambiadoPorId: actor.id, motivo, antes: antes ? (antes as Prisma.InputJsonValue) : Prisma.DbNull, despues: despues as Prisma.InputJsonValue },
      });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: tipo === 'revision' ? 'evaluacion.pregunta_revisada' : 'evaluacion.pregunta_ajustada',
          recurso: 'pregunta_intento',
          recursoId: preguntaIntentoId,
          valorAnterior: (antes ?? undefined) as Prisma.InputJsonValue | undefined,
          valorNuevo: { intentoId, ...despues, version },
          motivo,
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      await this.recalcularNota(tx, actor, previo.evaluacionId, previo.matriculaId, intentoId, motivo);
    }, OPCIONES_TX);
    return this.evaluaciones.detalleDeIntento({ tipo: 'tutor', usuarioId: actor.id }, intentoId);
  }

  /** Si el intento revisado es el que cuenta, deja la nota de la calificación al día (misma transacción, con su versión). */
  private async recalcularNota(tx: Tx, actor: Actor, evaluacionId: string, matriculaId: string, intentoId: string, motivo: string | null): Promise<void> {
    const c = await tx.calificacionEvaluacion.findUnique({ where: { evaluacionId_matriculaId: { evaluacionId, matriculaId } }, select: { ...seleccionCalificacion } });
    if (!c || c.intentoId !== intentoId) return;
    const preguntas = await tx.preguntaIntento.findMany({ where: { intentoId }, select: seleccionPuntos });
    const { notaFinal } = resumenDeIntento(preguntas);
    // Un intento confirmado no tiene pendientes y la revisión nunca los reabre; si faltara algo, la calificación no se toca.
    if (notaFinal === null || notaFinal === Number(c.nota)) return;
    const antes = this.foto(c);
    await tx.calificacionEvaluacion.update({ where: { id: c.id }, data: { nota: notaFinal, version: { increment: 1 }, calificadoPorId: actor.id } });
    await this.guardarVersion(tx, actor, c.id, c.version + 1, 'nota_recalculada', antes, { ...antes, nota: notaFinal }, motivo);
  }

  // ================================================================================ calificación del estudiante (D-198, D-211, D-215)

  /**
   * Confirma el intento que cuenta de un estudiante (por defecto el último; cambiarlo exige motivo, D-198) con su retroalimentación
   * general. Solo con las abiertas de ese intento revisadas (D-211). La nota es la final del intento (D-195).
   */
  async calificar(actor: Actor, evaluacionId: string, matriculaId: string, dto: CalificarEvaluacionDto): Promise<CalificacionEvaluacionDetalleVista> {
    await this.prisma.$transaction(async (tx) => {
      const { evaluacion, convocatoriaId, estado } = await this.contextoDeEvaluacion(tx, actor.id, evaluacionId, 'share');
      await this.matriculaDelCurso(tx, convocatoriaId, matriculaId, estado);
      await this.cerrojoDeEstudiante(tx, evaluacionId, matriculaId);
      if (evaluacion.calificacionesPublicadasEn) await bloquearMatriculasDeRiesgo(tx, [matriculaId]);
      const intento = await tx.intentoEvaluacion.findFirst({ where: { id: dto.intentoId, evaluacionId, matriculaId }, select: { id: true, numero: true } });
      if (!intento) throw solicitudIncorrecta('intento-invalido', 'El intento no es de este estudiante en esta evaluación.');
      await tx.$queryRaw`SELECT id FROM intentos_evaluacion WHERE id = ${intento.id} FOR UPDATE`;
      const actual = await tx.intentoEvaluacion.findUniqueOrThrow({ where: { id: intento.id }, select: { estado: true } });
      if (actual.estado !== 'finalizado') throw conflicto('intento-en-curso', 'El intento todavía está en curso: no puede ser el que cuenta.');
      const { notaFinal, pendientes } = resumenDeIntento(await tx.preguntaIntento.findMany({ where: { intentoId: intento.id }, select: seleccionPuntos }));
      if (notaFinal === null) throw conflicto('abiertas-sin-revisar', `El intento tiene ${pendientes} pregunta(s) abierta(s) sin revisar: revísalas antes de confirmarlo.`);
      const publicada = !!evaluacion.calificacionesPublicadasEn;
      const c = await tx.calificacionEvaluacion.findUnique({ where: { evaluacionId_matriculaId: { evaluacionId, matriculaId } }, select: { ...seleccionCalificacion } });

      if (!c) {
        const retro = textoOpcional(dto.retroalimentacion) ?? null;
        const motivo = motivoDe(dto.motivo, publicada);
        const nueva = await tx.calificacionEvaluacion.create({
          data: { evaluacionId, matriculaId, intentoId: intento.id, nota: notaFinal, retroalimentacion: retro, calificadoPorId: actor.id },
          select: { id: true },
        });
        await this.guardarVersion(tx, actor, nueva.id, 1, 'calificada', null, { intentoId: intento.id, intentoNumero: intento.numero, noRendida: false, nota: notaFinal, retroalimentacion: retro, archivos: [] }, motivo);
        return;
      }
      if (c.noRendida) throw conflicto('no-rendida', 'El estudiante está registrado como «No rendida».');
      const intentoCambia = c.intentoId !== intento.id;
      const notaCambia = Number(c.nota) !== notaFinal;
      // `undefined` es «sin cambio»; solo `null` o texto vacío la borran.
      const retro = dto.retroalimentacion === undefined ? c.retroalimentacion : (textoOpcional(dto.retroalimentacion) ?? null);
      const retroCambia = c.retroalimentacion !== retro;
      if (!intentoCambia && !notaCambia && !retroCambia) return;
      // D-198: cambiar el intento que cuenta lleva motivo; D-197: tras publicar, todo cambio también.
      const motivo = motivoDe(dto.motivo, publicada || intentoCambia);
      const tipo: TipoCambioCalificacionEvaluacion = intentoCambia ? 'intento_cambiado' : notaCambia ? 'nota_recalculada' : 'retroalimentacion';
      const antes = this.foto(c);
      await tx.calificacionEvaluacion.update({ where: { id: c.id }, data: { intentoId: intento.id, nota: notaFinal, retroalimentacion: retro, version: { increment: 1 }, calificadoPorId: actor.id } });
      await this.guardarVersion(tx, actor, c.id, c.version + 1, tipo, antes, { ...antes, intentoId: intento.id, intentoNumero: intento.numero, nota: notaFinal, retroalimentacion: retro }, motivo);
    }, OPCIONES_TX);
    return this.detalleDeCalificacion({ tipo: 'tutor', usuarioId: actor.id }, evaluacionId, matriculaId);
  }

  /**
   * D-216: tras el cierre de la evaluación, 0 «No rendida» a quien no tiene intentos: a un estudiante o a todos los que faltan. El
   * sistema no la pone solo. Quien tiene intentos o ya tiene calificación se omite (con un solo estudiante pedido, es un 409).
   */
  async registrarNoRendida(actor: Actor, evaluacionId: string, dto: NoRendidaDto, ahora: Date = new Date()): Promise<{ registradas: number; omitidas: number }> {
    if (!!dto.todos === !!dto.matriculaId) throw solicitudIncorrecta('sujeto-invalido', 'Indica a quién registrar o elige «todos los que faltan».');
    return this.prisma.$transaction(async (tx) => {
      const { evaluacion, convocatoriaId, estado } = await this.contextoDeEvaluacion(tx, actor.id, evaluacionId, 'share');
      if (evaluacion.estado !== 'publicada' || disponibilidadEvaluacion(evaluacion, ahora) !== 'cerrada') {
        throw conflicto('evaluacion-no-cerrada', '«No rendida» se registra cuando la evaluación ya cerró.');
      }
      const motivo = motivoDe(dto.motivo, !!evaluacion.calificacionesPublicadasEn, 'Las calificaciones ya están publicadas: escribe el motivo.');
      const matriculas = await tx.matricula.findMany({
        where: { convocatoriaId, estado: matriculasVisibles(estadoDeCurso(estado)), ...(dto.matriculaId ? { id: dto.matriculaId } : {}) },
        select: { id: true },
        orderBy: { id: 'asc' },
      });
      if (dto.matriculaId && !matriculas.length) throw noEncontrado('El estudiante no existe.');
      // Fase D: a quien aún puede rendir por un plazo individual (cierre efectivo futuro) no se le registra «No rendida».
      const concesiones = (await concesionesDeEvaluaciones(tx, [evaluacionId])).get(evaluacionId);
      let registradas = 0;
      let omitidas = 0;
      const afectadas: string[] = [];
      const omitir = (codigo: string, mensaje: string) => {
        if (dto.matriculaId) throw conflicto(codigo, mensaje);
        omitidas += 1;
      };
      for (const m of matriculas) {
        await this.cerrojoDeEstudiante(tx, evaluacionId, m.id);
        if (disponibilidadParaEstudiante(evaluacion, concesionesDelSujeto(concesiones, { matriculaId: m.id }), ahora) !== 'cerrada') omitir('plazo-abierto', 'Este estudiante todavía tiene un plazo abierto para rendir.');
        else if ((await tx.intentoEvaluacion.count({ where: { evaluacionId, matriculaId: m.id } })) > 0) omitir('ya-rindio', 'Este estudiante ya rindió la evaluación.');
        else if ((await tx.calificacionEvaluacion.count({ where: { evaluacionId, matriculaId: m.id } })) > 0) omitir('ya-calificada', 'Este estudiante ya tiene calificación.');
        else {
          const c = await tx.calificacionEvaluacion.create({ data: { evaluacionId, matriculaId: m.id, noRendida: true, nota: 0, calificadoPorId: actor.id }, select: { id: true } });
          await this.guardarVersion(tx, actor, c.id, 1, 'no_rendida', null, { intentoId: null, intentoNumero: null, noRendida: true, nota: 0, retroalimentacion: null, archivos: [] }, motivo, false);
          afectadas.push(m.id);
          registradas += 1;
        }
      }
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'evaluacion.no_rendida_registrada', recurso: 'evaluacion', recursoId: evaluacionId, valorNuevo: { registradas, omitidas, todos: !!dto.todos, matriculaId: dto.matriculaId ?? null }, motivo, direccionIp: actor.direccionIp },
        tx,
      );
      // D-398: «No rendida» sobre una evaluación ya publicada cambia las notas: el riesgo se recalcula una vez para todos los registrados.
      if (evaluacion.calificacionesPublicadasEn) await recalcularRiesgo(tx, { asignaturaId: evaluacion.asignaturaId, matriculaIds: afectadas });
      return { registradas, omitidas };
    }, OPCIONES_TX);
  }

  // ================================================================================ publicación (D-197, D-211, D-212)

  /**
   * Publica las calificaciones de la evaluación: una vez, todas a la vez y sin retirar. Requiere la evaluación publicada y cerrada, sin
   * intentos en curso, con al menos una calificación y con todos los estudiantes con intentos finalizados calificados.
   */
  async publicar(actor: Actor, evaluacionId: string, ahora: Date = new Date()): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const { evaluacion, convocatoriaId, estado } = await this.contextoDeEvaluacion(tx, actor.id, evaluacionId, 'update');
      const conteos = await this.conteosDePublicacion(tx, evaluacionId, convocatoriaId, estado);
      const plazos = await this.conteosDePlazos(tx, evaluacionId, estado, ahora);
      const bloqueo = bloqueoDePublicacion({
        estado: evaluacion.estado,
        publicadasEn: evaluacion.calificacionesPublicadasEn,
        disponibilidad: disponibilidadEvaluacion(evaluacion, ahora),
        enCurso: conteos.intentosEnCurso,
        sinCalificar: conteos.sinCalificar,
        calificaciones: conteos.calificaciones,
        solicitudesPendientes: plazos.solicitudesPendientes,
        cierresEfectivosFuturos: plazos.cierresEfectivosFuturos,
      });
      if (bloqueo) throw this.errorDePublicacion(bloqueo, { ...conteos, ...plazos });
      // Instante tomado ya con la evaluación bloqueada: toda revisión que haya terminado antes quedó antes de la publicación (`ahora` solo
      // decide la disponibilidad).
      const publicadasEn = new Date();
      await tx.evaluacion.update({ where: { id: evaluacionId }, data: { calificacionesPublicadasEn: publicadasEn, calificacionesPublicadasPorId: actor.id } });
      await this.auditoria.registrar({ actorId: actor.id, accion: 'evaluacion.calificaciones_publicadas', recurso: 'evaluacion', recursoId: evaluacionId, valorNuevo: { calificaciones: conteos.calificaciones }, direccionIp: actor.direccionIp }, tx);
      // Módulo 14 (D-299): un aviso por estudiante con nota publicada, sin la nota (D-297). La publicación no se retira: una sola clave.
      await this.notificaciones.emitir({ tipo: 'calificacion_publicada', claveEvento: `calificaciones.evaluacion_publicadas:${evaluacionId}`, recurso: 'evaluacion', recursoId: evaluacionId, datos: { evaluacionId } }, tx);
      // D-391, D-398: publicar cambia el riesgo de todo el curso; se recalcula en esta transacción, con la evaluación ya FOR UPDATE.
      await recalcularRiesgo(tx, { asignaturaId: evaluacion.asignaturaId });
    }, OPCIONES_TX);
  }

  private errorDePublicacion(bloqueo: BloqueoPublicacion, c: { intentosEnCurso: number; sinCalificar: number; solicitudesPendientes: number; cierresEfectivosFuturos: number }) {
    switch (bloqueo) {
      case 'no-publicada':
        return conflicto('evaluacion-no-publicada', 'La evaluación no está publicada.');
      case 'ya-publicadas':
        return conflicto('calificaciones-ya-publicadas', 'Las calificaciones de esta evaluación ya están publicadas.');
      case 'evaluacion-no-cerrada':
        return conflicto('evaluacion-no-cerrada', 'Las calificaciones se publican cuando la evaluación ya cerró.');
      case 'solicitudes-plazo-pendientes':
        return new ConflictException({ error: 'solicitudes-plazo-pendientes', mensaje: `Hay ${c.solicitudesPendientes} solicitud(es) de plazo pendiente(s): resuélvelas antes de publicar.`, solicitudesPendientes: c.solicitudesPendientes });
      case 'plazos-individuales-abiertos':
        return new ConflictException({ error: 'plazos-individuales-abiertos', mensaje: `${c.cierresEfectivosFuturos} estudiante(s) tienen todavía un plazo abierto: espera a que cierre.`, plazosAbiertos: c.cierresEfectivosFuturos });
      case 'intentos-en-curso':
        return new ConflictException({ error: 'intentos-en-curso', mensaje: `Hay ${c.intentosEnCurso} intento(s) en curso: espera a que terminen o se cierren solos.`, intentosEnCurso: c.intentosEnCurso });
      case 'estudiantes-sin-calificar':
        return new ConflictException({ error: 'estudiantes-sin-calificar', mensaje: `Faltan por calificar ${c.sinCalificar} estudiante(s) con intentos: confirma su intento que cuenta antes de publicar.`, sinCalificar: c.sinCalificar });
      default:
        return conflicto('sin-calificaciones', 'Todavía no hay calificaciones que publicar.');
    }
  }

  private async conteosDePublicacion(tx: Tx, evaluacionId: string, convocatoriaId: string, estado: EstadoConvocatoria) {
    const [intentosEnCurso, sinCalificar, calificaciones] = await Promise.all([
      tx.intentoEvaluacion.count({ where: { evaluacionId, estado: 'en_curso' } }),
      tx.matricula.count({
        where: {
          convocatoriaId,
          estado: matriculasVisibles(estadoDeCurso(estado)),
          intentosEvaluacion: { some: { evaluacionId, estado: 'finalizado' } },
          calificacionesEvaluacion: { none: { evaluacionId } },
        },
      }),
      tx.calificacionEvaluacion.count({ where: { evaluacionId } }),
    ]);
    return { intentosEnCurso, sinCalificar, calificaciones };
  }

  /**
   * D-254: solicitudes de plazo pendientes y estudiantes (matrícula visible) cuyo cierre efectivo es todavía futuro. Con el cierre general ya
   * pasado (la publicación lo exige antes), solo una fecha concedida a un estudiante puede dejarlo en el futuro.
   */
  private async conteosDePlazos(cliente: Pick<Tx, 'solicitudPlazo' | 'destinatarioPlazo'>, evaluacionId: string, estado: EstadoConvocatoria, ahora: Date) {
    const [solicitudesPendientes, concedidos] = await Promise.all([
      cliente.solicitudPlazo.count({ where: { evaluacionId, estado: 'pendiente' } }),
      cliente.destinatarioPlazo.findMany({
        where: { evaluacionId, matricula: { estado: matriculasVisibles(estadoDeCurso(estado)) }, solicitud: { estado: 'aprobada', alcance: 'seleccionados', nuevaFecha: { gt: ahora } } },
        select: { matriculaId: true, solicitud: { select: { nuevaFecha: true } } },
      }),
    ]);
    const mayorPorMatricula = new Map<string, Date>();
    for (const c of concedidos) {
      const fecha = c.solicitud.nuevaFecha!;
      const previa = mayorPorMatricula.get(c.matriculaId!);
      if (!previa || fecha.getTime() > previa.getTime()) mayorPorMatricula.set(c.matriculaId!, fecha);
    }
    return { solicitudesPendientes, cierresEfectivosFuturos: cierresFuturos([...mayorPorMatricula.values()], ahora) };
  }

  // ================================================================================ archivos de la retroalimentación (D-215)

  /** Alcance y estado del curso sin bloqueos ni cuerpo: la usa la guardia que va antes de multer. */
  async comprobarCalificacionPrevia(usuarioId: string, calificacionId: string): Promise<void> {
    const c = await this.prisma.calificacionEvaluacion.findUnique({
      where: { id: calificacionId },
      select: { evaluacion: { select: { asignaturaId: true, asignatura: { select: { curso: { select: { convocatoria: { select: { estado: true } } } } } } } } },
    });
    if (!c) throw noEncontrado('La calificación no existe.');
    const estado = c.evaluacion.asignatura.curso.convocatoria.estado;
    if (gestionCalificaciones(estado) === 'sin_acceso' || !(await tutorAlcanzaAsignatura(this.prisma, usuarioId, c.evaluacion.asignaturaId))) throw noEncontrado('La calificación no existe.');
    this.exigirCalificar(estado);
  }

  /** Un archivo por petición; se valida y guarda fuera de la transacción y se descarta si esta falla (como D-165). */
  async agregarArchivo(actor: Actor, calificacionId: string, archivo: ArchivoRecibido | undefined, motivoEntrada: string | null | undefined): Promise<CalificacionEvaluacionDetalleVista> {
    await this.comprobarCalificacionPrevia(actor.id, calificacionId);
    const preparado = await this.archivos.preparar(archivo, actor.id, actor.direccionIp, FORMATOS_ENTREGA);
    let ubicacion: { evaluacionId: string; matriculaId: string };
    try {
      ubicacion = await this.prisma.$transaction(async (tx) => {
        const { c, evaluacion } = await this.contextoDeCalificacion(tx, actor.id, calificacionId);
        if (c.noRendida) throw conflicto('no-rendida', 'Una calificación «No rendida» no lleva retroalimentación.');
        const motivo = motivoDe(motivoEntrada, !!evaluacion.calificacionesPublicadasEn);
        const vigentes = c.archivos.filter((a) => a.vigente);
        if (vigentes.length >= MAX_ARCHIVOS_RETROALIMENTACION) throw conflicto('demasiados-archivos', `La retroalimentación admite como mucho ${MAX_ARCHIVOS_RETROALIMENTACION} archivos.`);
        const nuevo = await tx.archivo.create({ data: { ...preparado, subidoPorId: actor.id }, select: { id: true } });
        await tx.archivoRetroalimentacionEvaluacion.create({ data: { calificacionId: c.id, archivoId: nuevo.id, agregadoPorId: actor.id } });
        await tx.calificacionEvaluacion.update({ where: { id: c.id }, data: { version: { increment: 1 } } });
        const antes = this.foto(c);
        await this.guardarVersion(tx, actor, c.id, c.version + 1, 'archivo_agregado', antes, { ...antes, archivos: [...antes.archivos, nuevo.id] }, motivo);
        return { evaluacionId: c.evaluacionId, matriculaId: c.matriculaId };
      }, OPCIONES_TX);
    } catch (error) {
      await this.archivos.descartar(preparado.claveAlmacenamiento);
      throw error;
    }
    return this.detalleDeCalificacion({ tipo: 'tutor', usuarioId: actor.id }, ubicacion.evaluacionId, ubicacion.matriculaId);
  }

  async quitarArchivo(actor: Actor, calificacionId: string, archivoId: string, motivoEntrada: string | null | undefined): Promise<CalificacionEvaluacionDetalleVista> {
    const ubicacion = await this.prisma.$transaction(async (tx) => {
      const { c, evaluacion } = await this.contextoDeCalificacion(tx, actor.id, calificacionId);
      if (!c.archivos.some((a) => a.vigente && a.archivo.id === archivoId)) throw noEncontrado('El archivo no existe.');
      const motivo = motivoDe(motivoEntrada, !!evaluacion.calificacionesPublicadasEn);
      const { count } = await tx.archivoRetroalimentacionEvaluacion.updateMany({ where: { calificacionId: c.id, archivoId, vigente: true }, data: { vigente: false, retiradoEn: new Date() } });
      if (count !== 1) throw noEncontrado('El archivo no existe.');
      await tx.calificacionEvaluacion.update({ where: { id: c.id }, data: { version: { increment: 1 } } });
      const antes = this.foto(c);
      await this.guardarVersion(tx, actor, c.id, c.version + 1, 'archivo_retirado', antes, { ...antes, archivos: antes.archivos.filter((x) => x !== archivoId) }, motivo);
      return { evaluacionId: c.evaluacionId, matriculaId: c.matriculaId };
    }, OPCIONES_TX);
    return this.detalleDeCalificacion({ tipo: 'tutor', usuarioId: actor.id }, ubicacion.evaluacionId, ubicacion.matriculaId);
  }

  // ================================================================================ vistas

  /** Calificaciones de una evaluación, por estudiante. Tutor con alcance y administración (solo lectura). */
  async deEvaluacion(quien: QuienConsulta, evaluacionId: string, ahora: Date = new Date()): Promise<CalificacionesDeEvaluacionVista> {
    await this.evaluaciones.exigirAcceso(quien, evaluacionId);
    const e = await this.prisma.evaluacion.findUniqueOrThrow({
      where: { id: evaluacionId },
      select: {
        id: true,
        titulo: true,
        estado: true,
        fechaPublicacion: true,
        fechaApertura: true,
        cierreVigente: true,
        intentosMaximos: true,
        calificacionesPublicadasEn: true,
        invalidadaEn: true,
        motivoInvalidacion: true,
        asignatura: { select: { id: true, nombre: true, curso: { select: { id: true, nombre: true, convocatoriaId: true, convocatoria: { select: { estado: true } } } } } },
        intentos: this.seleccionDeIntentos,
        calificaciones: { select: seleccionCalificacion },
      },
    });
    const estado = e.asignatura.curso.convocatoria.estado;
    const matriculas = await this.prisma.matricula.findMany({
      where: { convocatoriaId: e.asignatura.curso.convocatoriaId, estado: matriculasVisibles(estadoDeCurso(estado)) },
      select: { id: true, estudiante: { select: { nombres: true, apellidos: true, correo: true } } },
    });
    const disponibilidad = disponibilidadEvaluacion(e, ahora);
    const concesiones = (await concesionesDeEvaluaciones(this.prisma, [evaluacionId])).get(evaluacionId);
    const estudiantes = this.estudiantes(matriculas, e.intentos, e.calificaciones, ahora)
      .map((x) => {
        const cierre = cierreEfectivo(e, concesionesDelSujeto(concesiones, { matriculaId: x.matriculaId }));
        return { ...x, cierreEfectivo: fechaHoraVista(cierre), plazoAbierto: e.estado === 'publicada' && !e.invalidadaEn && cierre.getTime() > ahora.getTime() };
      })
      .sort((a, b) => porApellidos(a.estudiante, b.estudiante));
    const resumen = { total: estudiantes.length, sin_rendir: 0, en_curso: 0, por_revisar: 0, sin_calificar: 0, calificada: 0, no_rendida: 0 };
    for (const x of estudiantes) resumen[x.estado] += 1;
    const gestion = gestionCalificaciones(estado) === 'gestion';
    const calificar = quien.tipo === 'tutor' && gestion && e.estado === 'publicada' && !e.invalidadaEn;
    const plazos = await this.conteosDePlazos(this.prisma, evaluacionId, estado, ahora);
    const publicacion = {
      calificaciones: e.calificaciones.length,
      sinCalificar: estudiantes.filter((x) => x.intentos.some((i) => i.estado === 'finalizado') && !x.calificacion).length,
      intentosEnCurso: e.intentos.filter((i) => i.estado === 'en_curso').length,
    };
    const bloqueo = bloqueoDePublicacion({
      estado: e.estado,
      publicadasEn: e.calificacionesPublicadasEn,
      disponibilidad,
      enCurso: publicacion.intentosEnCurso,
      sinCalificar: publicacion.sinCalificar,
      calificaciones: publicacion.calificaciones,
      solicitudesPendientes: plazos.solicitudesPendientes,
      cierresEfectivosFuturos: plazos.cierresEfectivosFuturos,
    });
    return {
      evaluacion: {
        id: e.id,
        titulo: e.titulo,
        disponibilidad,
        cierreVigente: fechaHoraVista(e.cierreVigente),
        invalidada: e.invalidadaEn ? { en: fechaHoraVista(e.invalidadaEn), motivo: e.motivoInvalidacion! } : null,
        asignatura: { id: e.asignatura.id, nombre: e.asignatura.nombre },
        curso: resumenDeCurso(e.asignatura.curso.id, e.asignatura.curso.nombre, estado),
      },
      publicadasEn: e.calificacionesPublicadasEn ? fechaHoraVista(e.calificacionesPublicadasEn) : null,
      permisos: {
        calificar,
        registrarNoRendida: calificar && disponibilidad === 'cerrada',
        publicar: calificar && bloqueo === null,
        bloqueoPublicacion: bloqueo,
        avisoSoloLectura: e.invalidadaEn ? 'La evaluación está invalidada: es de solo lectura.' : quien.tipo === 'tutor' && !gestion ? `Con el curso en estado «${ETIQUETA_ESTADO_CURSO[estadoDeCurso(estado)]}» las calificaciones son de solo consulta.` : null,
      },
      resumen,
      publicacion,
      estudiantes,
    };
  }

  /** Calificación de un estudiante con su historial. Nula si aún no la tiene. */
  async detalleDeCalificacion(quien: QuienConsulta, evaluacionId: string, matriculaId: string): Promise<CalificacionEvaluacionDetalleVista> {
    await this.evaluaciones.exigirAcceso(quien, evaluacionId);
    const c = await this.prisma.calificacionEvaluacion.findUnique({
      where: { evaluacionId_matriculaId: { evaluacionId, matriculaId } },
      select: {
        ...seleccionCalificacion,
        versiones: { orderBy: { version: 'desc' }, select: { version: true, tipo: true, cambiadoEn: true, motivo: true, antes: true, despues: true, cambiadoPor: { select: { nombres: true, apellidos: true } } } },
      },
    });
    if (!c) throw noEncontrado('La calificación no existe.');
    return {
      ...calificacionVista(c),
      historial: c.versiones.map((v) => ({
        version: v.version,
        tipo: v.tipo,
        etiqueta: ETIQUETAS[v.tipo],
        cambiadoPor: nombreDe(v.cambiadoPor),
        cambiadoEn: fechaHoraVista(v.cambiadoEn),
        motivo: v.motivo,
        detalle: detalleDeCambio(v.tipo, v.antes as Partial<Foto> | null, v.despues as Partial<Foto>),
      })),
    };
  }

  /** D-216: lo que de las evaluaciones espera al tutor, un renglón por estudiante. */
  async porRevisar(usuarioId: string, ahora: Date = new Date()): Promise<EvaluacionPorRevisarVista[]> {
    const alcance = await cursosDeTutor(this.prisma, usuarioId);
    if (!alcance.size) return [];
    const asignaturas = await this.prisma.asignatura.findMany({ where: { cursoId: { in: [...alcance.keys()] } }, select: { id: true, cursoId: true } });
    const ids = asignaturas
      .filter((a) => {
        const x = alcance.get(a.cursoId)!;
        return x.completo || x.asignaturaIds.includes(a.id);
      })
      .map((a) => a.id);
    if (!ids.length) return [];
    const evaluaciones = await this.prisma.evaluacion.findMany({
      where: { asignaturaId: { in: ids }, estado: 'publicada', invalidadaEn: null, asignatura: { curso: { convocatoria: { estado: { notIn: ['cancelada', 'suspendida'] } } } } },
      select: {
        id: true,
        titulo: true,
        estado: true,
        fechaPublicacion: true,
        fechaApertura: true,
        cierreVigente: true,
        intentosMaximos: true,
        asignatura: { select: { id: true, nombre: true, curso: { select: { id: true, nombre: true, convocatoriaId: true, convocatoria: { select: { estado: true } } } } } },
        intentos: this.seleccionDeIntentos,
        calificaciones: { select: seleccionCalificacion },
      },
    });
    // Una sola lectura de matrículas para todas las convocatorias (el estado visible depende del curso).
    const convocatoriaIds = [...new Set(evaluaciones.map((e) => e.asignatura.curso.convocatoriaId))];
    const todas = convocatoriaIds.length
      ? await this.prisma.matricula.findMany({
          where: { convocatoriaId: { in: convocatoriaIds }, estado: { in: ['vigente', 'finalizada'] } },
          select: { id: true, convocatoriaId: true, estado: true, estudiante: { select: { nombres: true, apellidos: true, correo: true } } },
        })
      : [];
    // Fase D: «cerrada» es por estudiante, con su cierre efectivo (un plazo individual lo mantiene abierto).
    const concesiones = await concesionesDeEvaluaciones(this.prisma, evaluaciones.map((e) => e.id));
    const salida: EvaluacionPorRevisarVista[] = [];
    for (const e of evaluaciones) {
      const estado = e.asignatura.curso.convocatoria.estado;
      const visible = matriculasVisibles(estadoDeCurso(estado));
      const matriculas = todas.filter((m) => m.convocatoriaId === e.asignatura.curso.convocatoriaId && m.estado === visible);
      for (const x of this.estudiantes(matriculas, e.intentos, e.calificaciones, ahora)) {
        const cerrada = disponibilidadParaEstudiante(e, concesionesDelSujeto(concesiones.get(e.id), { matriculaId: x.matriculaId }), ahora) === 'cerrada';
        const finalizados = x.intentos.filter((i) => i.estado === 'finalizado');
        const ultimo = finalizados.at(-1) ?? null;
        let motivo: EvaluacionPorRevisarVista['motivo'] | null = null;
        if (!x.calificacion) {
          if (ultimo && (ultimo.pendientes ?? 0) > 0) motivo = 'abiertas-sin-revisar';
          else if (ultimo && !x.intentos.some((i) => i.estado === 'en_curso') && (cerrada || x.intentos.length >= e.intentosMaximos)) motivo = 'sin-calificar';
          else if (!x.intentos.length && cerrada) motivo = 'sin-rendir';
        } else if (x.hayIntentoPosterior) motivo = 'intento-posterior';
        if (!motivo) continue;
        salida.push({
          evaluacionId: e.id,
          matriculaId: x.matriculaId,
          evaluacion: { id: e.id, titulo: e.titulo, cierre: fechaHoraVista(e.cierreVigente) },
          asignatura: { id: e.asignatura.id, nombre: e.asignatura.nombre },
          curso: resumenDeCurso(e.asignatura.curso.id, e.asignatura.curso.nombre, estado),
          sujeto: `${x.estudiante.apellidos} ${x.estudiante.nombres}`,
          intentos: x.intentos.length,
          ultimoEnvio: ultimo?.finalizadoEn ?? null,
          intentoId: ultimo?.id ?? null,
          pendientes: ultimo?.pendientes ?? 0,
          motivo,
        });
      }
    }
    // Lo más antiguo primero (lo que lleva más tiempo esperando); los que no rindieron, al final.
    salida.sort((a, b) => (a.ultimoEnvio?.iso ?? '9999').localeCompare(b.ultimoEnvio?.iso ?? '9999'));
    return salida;
  }

  // ================================================================================ descargas (D-204, D-218)

  /**
   * Adjunto de una respuesta. Tutor con alcance y administración (sus programas): vigentes y retirados. El estudiante, solo el suyo y
   * vigente: durante el intento siempre, y después solo si D-196 le deja ver sus respuestas (D-218). Lo demás es un 404 uniforme.
   */
  async adjuntoParaDescargar(
    usuarioId: string,
    intentoId: string,
    archivoId: string,
    quien: { tipo: 'tutor' } | { tipo: 'estudiante' } | { tipo: 'gestion'; programas?: string[] },
    ahora: Date = new Date(),
  ) {
    const fila = await this.prisma.archivoRespuesta.findFirst({
      where: { archivoId, respuesta: { preguntaIntento: { intentoId } } },
      select: {
        vigente: true,
        archivo: { select: { id: true, claveAlmacenamiento: true, nombreOriginal: true, tipoMime: true, tamano: true, estado: true, subidoPorId: true } },
        respuesta: {
          select: {
            preguntaIntento: {
              select: {
                intento: {
                  select: {
                    estado: true,
                    evaluacionId: true,
                    estudianteId: true,
                    matricula: { select: { estado: true } },
                    evaluacion: {
                      select: {
                        asignaturaId: true,
                        verRespuestas: true,
                        cierreVigente: true,
                        estado: true,
                        fechaApertura: true,
                        calificacionesPublicadasEn: true,
                        asignatura: { select: { curso: { select: { convocatoria: { select: { estado: true, programaId: true } } } } } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });
    const noExiste = () => noEncontrado('El archivo no existe.');
    if (!fila) throw noExiste();
    const i = fila.respuesta.preguntaIntento.intento;
    const ev = i.evaluacion;
    const conv = ev.asignatura.curso.convocatoria;
    if (conv.estado === 'cancelada' && quien.tipo !== 'gestion') throw noExiste();
    if (quien.tipo === 'tutor') {
      if (!(await tutorAlcanzaAsignatura(this.prisma, usuarioId, ev.asignaturaId))) throw noExiste();
    } else if (quien.tipo === 'gestion') {
      if (quien.programas && !quien.programas.includes(conv.programaId)) throw noExiste();
    } else {
      const propio = i.estudianteId === usuarioId && i.matricula.estado === matriculasVisibles(estadoDeCurso(conv.estado));
      if (!propio || !fila.vigente) throw noExiste();
      // D-260: «al cierre» espera al mayor cierre efectivo de todas las matrículas visibles (como la vista del intento).
      const fechas = i.estado === 'en_curso' ? [] : await fechasConcedidasVisibles(this.prisma, i.evaluacionId, matriculasVisibles(estadoDeCurso(conv.estado)));
      const visible = i.estado === 'en_curso' || revisionVisible(ev.verRespuestas, true, disponibilidadParaEstudiante(ev, fechas, ahora), ev.calificacionesPublicadasEn !== null);
      if (!visible) throw noExiste();
    }
    const contenido = await this.archivos.abrir(fila.archivo, {
      actorId: usuarioId,
      auditar: ArchivosService.auditarDescarga(fila.archivo.subidoPorId, usuarioId, quien.tipo === 'estudiante'),
      contexto: { intentoId, origen: 'respuesta_evaluacion' },
      programaId: conv.programaId,
    });
    return { ...fila.archivo, contenido };
  }

  /**
   * Archivo de la retroalimentación de la evaluación. Tutor con alcance, administración (sus programas) o el estudiante al que
   * corresponde, solo con las calificaciones publicadas y vigente (D-213, D-215). Todo lo demás es un 404 uniforme.
   */
  async archivoDeRetroalimentacion(
    usuarioId: string,
    calificacionId: string,
    archivoId: string,
    quien: { tipo: 'tutor' } | { tipo: 'estudiante' } | { tipo: 'gestion'; programas?: string[] },
  ) {
    const fila = await this.prisma.archivoRetroalimentacionEvaluacion.findFirst({
      where: { calificacionId, archivoId },
      select: {
        vigente: true,
        archivo: { select: { id: true, claveAlmacenamiento: true, nombreOriginal: true, tipoMime: true, tamano: true, estado: true, subidoPorId: true } },
        calificacion: {
          select: {
            evaluacionId: true,
            matricula: { select: { estudianteId: true, estado: true } },
            evaluacion: { select: { asignaturaId: true, calificacionesPublicadasEn: true, asignatura: { select: { curso: { select: { convocatoria: { select: { estado: true, programaId: true } } } } } } } },
          },
        },
      },
    });
    const noExiste = () => noEncontrado('El archivo no existe.');
    if (!fila) throw noExiste();
    const ev = fila.calificacion.evaluacion;
    const conv = ev.asignatura.curso.convocatoria;
    if (conv.estado === 'cancelada' && quien.tipo !== 'gestion') throw noExiste();
    if (quien.tipo === 'tutor') {
      if (!(await tutorAlcanzaAsignatura(this.prisma, usuarioId, ev.asignaturaId))) throw noExiste();
    } else if (quien.tipo === 'gestion') {
      if (quien.programas && !quien.programas.includes(conv.programaId)) throw noExiste();
    } else {
      const m = fila.calificacion.matricula;
      const propio = m.estudianteId === usuarioId && m.estado === matriculasVisibles(estadoDeCurso(conv.estado));
      if (!propio || !fila.vigente || !ev.calificacionesPublicadasEn) throw noExiste();
    }
    const contenido = await this.archivos.abrir(fila.archivo, {
      actorId: usuarioId,
      auditar: ArchivosService.auditarDescarga(fila.archivo.subidoPorId, usuarioId, quien.tipo === 'estudiante'),
      contexto: { calificacionId, evaluacionId: fila.calificacion.evaluacionId, origen: 'retroalimentacion_evaluacion' },
      programaId: conv.programaId,
    });
    return { ...fila.archivo, contenido };
  }

  // ================================================================================ auxiliares

  private readonly seleccionDeIntentos = {
    orderBy: { numero: 'asc' as const },
    select: {
      id: true,
      matriculaId: true,
      numero: true,
      estado: true,
      finalizadoEn: true,
      notaAutomatica: true,
      preguntas: { select: seleccionPuntos },
    },
  } as const;

  /** Arma la fila de cada estudiante a partir de las filas que ya trae la consulta (sin más lecturas). */
  private estudiantes(
    matriculas: { id: string; estudiante: { nombres: string; apellidos: string; correo: string } }[],
    intentos: { id: string; matriculaId: string; numero: number; estado: 'en_curso' | 'finalizado'; finalizadoEn: Date | null; notaAutomatica: Prisma.Decimal | null; preguntas: FilaPuntos[] }[],
    calificaciones: FilaCalificacion[],
    _ahora: Date,
  ): Omit<EstudianteCalificacionVista, 'cierreEfectivo' | 'plazoAbierto'>[] {
    return matriculas.map((m) => {
      const propios = intentos.filter((i) => i.matriculaId === m.id);
      const c = calificaciones.find((x) => x.matriculaId === m.id) ?? null;
      const lista: IntentoDeCalificacionVista[] = propios.map((i) => {
        const r = i.estado === 'finalizado' ? resumenDeIntento(i.preguntas) : null;
        return {
          id: i.id,
          numero: i.numero,
          estado: i.estado,
          finalizadoEn: i.finalizadoEn ? fechaHoraVista(i.finalizadoEn) : null,
          notaAutomatica: num(i.notaAutomatica),
          puntosEfectivos: r ? r.obtenidos : null,
          pendientes: r ? r.pendientes : null,
          notaFinal: r ? r.notaFinal : null,
          cuenta: c?.intentoId === i.id,
        };
      });
      const finalizados = lista.filter((i) => i.estado === 'finalizado');
      const ultimo = finalizados.at(-1) ?? null;
      const contado = c?.intento?.numero ?? null;
      return {
        matriculaId: m.id,
        estudiante: personaVista(m.estudiante),
        estado: estadoDeEstudiante({ calificacion: c, enCurso: lista.some((i) => i.estado === 'en_curso'), finalizados: finalizados.length, pendientesDelUltimo: ultimo?.pendientes ?? 0 }),
        intentos: lista,
        intentoPreseleccionadoId: ultimo?.id ?? null,
        hayIntentoPosterior: contado !== null && finalizados.some((i) => i.numero > contado),
        calificacion: c ? calificacionVista(c) : null,
      };
    });
  }

  private exigirCalificar(estado: EstadoConvocatoria): void {
    if (gestionCalificaciones(estado) === 'gestion') return;
    throw conflicto('calificaciones-solo-lectura', `Con el curso en estado «${ETIQUETA_ESTADO_CURSO[estadoDeCurso(estado)]}» las calificaciones son de solo consulta.`);
  }

  /** Convocatoria FOR SHARE → alcance → estado del curso → evaluación FOR SHARE/UPDATE. */
  private async contextoDeEvaluacion(tx: Tx, usuarioId: string, evaluacionId: string, bloqueo: 'share' | 'update', mensaje = 'La evaluación no existe.'): Promise<ContextoEvaluacion> {
    const previo = await tx.evaluacion.findUnique({ where: { id: evaluacionId }, select: { asignaturaId: true, asignatura: { select: { curso: { select: { convocatoriaId: true } } } } } });
    if (!previo) throw noEncontrado(mensaje);
    const convocatoriaId = previo.asignatura.curso.convocatoriaId;
    const estado = await leerEstadoBloqueando(tx, convocatoriaId);
    if (gestionCalificaciones(estado) === 'sin_acceso' || !(await tutorAlcanzaAsignatura(tx, usuarioId, previo.asignaturaId))) throw noEncontrado(mensaje);
    this.exigirCalificar(estado);
    if (bloqueo === 'update') await tx.$queryRaw`SELECT id FROM evaluaciones WHERE id = ${evaluacionId} FOR UPDATE`;
    else await tx.$queryRaw`SELECT id FROM evaluaciones WHERE id = ${evaluacionId} FOR SHARE`;
    await asignaturaCongelada(tx, previo.asignaturaId);
    const evaluacion = await tx.evaluacion.findUniqueOrThrow({
      where: { id: evaluacionId },
      select: { id: true, asignaturaId: true, titulo: true, estado: true, fechaPublicacion: true, fechaApertura: true, cierreVigente: true, intentosMaximos: true, calificacionesPublicadasEn: true, invalidadaEn: true },
    });
    // D-250: una evaluación invalidada es de solo lectura (no se puntúa, califica, registra ni publica).
    if (evaluacion.invalidadaEn) throw conflicto('evaluacion-invalidada', 'La evaluación está invalidada: es de solo lectura.');
    return { estado, convocatoriaId, evaluacion };
  }

  /** Contexto de una calificación existente (archivos de la retroalimentación): el de su evaluación y el cerrojo de su estudiante. */
  private async contextoDeCalificacion(tx: Tx, usuarioId: string, calificacionId: string) {
    const previa = await tx.calificacionEvaluacion.findUnique({ where: { id: calificacionId }, select: { evaluacionId: true, matriculaId: true } });
    if (!previa) throw noEncontrado('La calificación no existe.');
    const { evaluacion } = await this.contextoDeEvaluacion(tx, usuarioId, previa.evaluacionId, 'share', 'La calificación no existe.');
    await this.cerrojoDeEstudiante(tx, previa.evaluacionId, previa.matriculaId);
    const c = await tx.calificacionEvaluacion.findUnique({ where: { id: calificacionId }, select: seleccionCalificacion });
    if (!c) throw noEncontrado('La calificación no existe.');
    return { c, evaluacion };
  }

  /** Todo lo que escribe sobre un estudiante en una evaluación se serializa aquí (la rendición usa otro cerrojo para iniciar). */
  private async cerrojoDeEstudiante(tx: Tx, evaluacionId: string, matriculaId: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`calificacion-evaluacion:${evaluacionId}:${matriculaId}`}, 0))`;
  }

  /** D-219: solo se califica a quien aparece (matrícula visible para el estado del curso); una retirada es un 404. */
  private async matriculaDelCurso(tx: Tx, convocatoriaId: string, matriculaId: string, estado: EstadoConvocatoria, mensaje = 'El estudiante no existe.'): Promise<void> {
    const m = await tx.matricula.findFirst({ where: { id: matriculaId, convocatoriaId, estado: matriculasVisibles(estadoDeCurso(estado)) }, select: { id: true } });
    if (!m) throw noEncontrado(mensaje);
  }

  private foto(c: { intentoId: string | null; noRendida: boolean; nota: Prisma.Decimal; retroalimentacion: string | null; intento?: { numero: number } | null; archivos: { vigente: boolean; archivo: { id: string } }[] }): Foto {
    return {
      intentoId: c.intentoId,
      intentoNumero: c.intento?.numero ?? null,
      noRendida: c.noRendida,
      nota: Number(c.nota),
      retroalimentacion: c.retroalimentacion,
      archivos: c.archivos.filter((a) => a.vigente).map((a) => a.archivo.id),
    };
  }

  private async guardarVersion(tx: Tx, actor: Actor, calificacionId: string, version: number, tipo: TipoCambioCalificacionEvaluacion, antes: Foto | null, despues: Foto, motivo: string | null, recalcularElRiesgo = true): Promise<void> {
    await tx.versionCalificacionEvaluacion.create({
      data: { calificacionId, version, tipo, cambiadoPorId: actor.id, motivo, antes: antes ? (antes as unknown as Prisma.InputJsonValue) : Prisma.DbNull, despues: despues as unknown as Prisma.InputJsonValue },
    });
    await this.auditoria.registrar(
      {
        actorId: actor.id,
        accion: `evaluacion_calificacion.${tipo}`,
        recurso: 'calificacion_evaluacion',
        recursoId: calificacionId,
        valorAnterior: (antes ?? undefined) as Prisma.InputJsonValue | undefined,
        valorNuevo: despues as unknown as Prisma.InputJsonValue,
        motivo,
        direccionIp: actor.direccionIp,
      },
      tx,
    );
    // Módulo 14 (D-299): una nota puesta o cambiada DESPUÉS de publicar avisa a ese estudiante; sin la nota ni el motivo (D-297).
    if (tipo === 'calificada' || tipo === 'intento_cambiado' || tipo === 'nota_recalculada' || tipo === 'no_rendida') {
      const publicada = await tx.calificacionEvaluacion.findUnique({ where: { id: calificacionId }, select: { matriculaId: true, evaluacion: { select: { calificacionesPublicadasEn: true, asignaturaId: true } } } });
      if (publicada?.evaluacion.calificacionesPublicadasEn) {
        await this.notificaciones.emitir(
          { tipo: 'calificacion_actualizada', claveEvento: `calificacion_evaluacion.actualizada:${calificacionId}:${version}`, recurso: 'calificacion_evaluacion', recursoId: calificacionId, datos: { calificacionEvaluacionId: calificacionId } },
          tx,
        );
        // D-398: cambiar una nota ya publicada recalcula el riesgo de esa matrícula en la misma transacción.
        if (recalcularElRiesgo) await recalcularRiesgo(tx, { asignaturaId: publicada.evaluacion.asignaturaId, matriculaIds: [publicada.matriculaId] });
      }
    }
  }
}

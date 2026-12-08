import { randomInt } from 'node:crypto';
import { ConflictException, Injectable, Logger, PayloadTooLargeException, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ArchivosService, type ArchivoRecibido } from '../archivos/archivos.service.js';
import { FORMATOS_ENTREGA, type Formato } from '../archivos/validacion.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { concesionesDeEvaluaciones, concesionesDelSujeto, minutosDelSujeto, type ConcesionPlazo } from '../actividades/plazos.js';
import { resumenDeCurso, type CursoResumenActividades } from '../actividades/vistas.js';
import { fechaHoraVista, type FechaHoraVista } from '../comun/zona-horaria.js';
import { estadoDeCurso } from '../cursos/estado.js';
import { leerEstadoBloqueando } from '../cursos/estructura.js';
import { matriculasVisibles } from '../cursos/tutores.service.js';
import { Prisma, type EstadoConvocatoria } from '../generated/prisma/client.js';
import { conflicto, noEncontrado, solicitudIncorrecta } from '../institucional/comun.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Actor } from '../usuarios/usuarios.service.js';
import { admiteEntregas } from '../actividades/reglas.js';
import { finalizarIntento } from './cierre.js';
import { fechasConcedidasVisibles, OPCIONES_TX, type Tx } from './comun.js';
import type { RespuestaDto } from './dto.js';
import {
  cierreEfectivo,
  configAdjuntos,
  correctasVisibles,
  disponibilidadParaEstudiante,
  duracionEfectiva,
  esAbierta,
  intentoVencido,
  limiteDelIntento,
  MARGEN_BARRIDO_MS,
  maximoDeTexto,
  motivoSinAvance,
  motivoSinInicio,
  obligatoriasSinResponder,
  origenDeCierreAutomatico,
  puedeResponder,
  respondidaDe,
  resumirPuntos,
  revisionVisible,
  sortear,
  sumarPuntos,
  totalesDeEvaluacion,
  visibleParaEstudiante,
  type ConfigAdjuntos,
  type DisponibilidadEvaluacion,
  type MotivoSinInicio,
  type Navegacion,
  type OrigenFin,
  type TipoPregunta,
} from './reglas.js';

// ------------------------------------------------------------------------------- vistas del estudiante
// NINGUNA vista del estudiante lleva `correcta` salvo la revisión permitida por D-196 (ver `revisionVisible`): las opciones se
// construyen campo por campo, nunca se devuelven las filas de la base.

export interface EvaluacionEstudianteResumen {
  id: string;
  titulo: string;
  asignatura: { id: string; nombre: string };
  /** Con el cierre efectivo del estudiante (fase D, D-245). */
  disponibilidad: DisponibilidadEvaluacion;
  fechaApertura: FechaHoraVista;
  /** Cierre que rige para el estudiante: el general vigente o el que se le concedió, el mayor. */
  fechaCierre: FechaHoraVista;
  /** El cierre efectivo supera el original (reapertura o extensión). Sin motivo: el estudiante no lo ve (D-178). */
  plazoExtendido: boolean;
  /** Cierre original; solo si `plazoExtendido`. */
  cierreOriginal: FechaHoraVista | null;
  /** Duración que rige para el estudiante (la de la evaluación más sus minutos adicionales). */
  duracionMinutos: number;
  /** Minutos adicionales concedidos al estudiante (0 si no tiene, D-246). */
  tiempoAdicional: number;
  intentosMaximos: number;
  intentosUsados: number;
  navegacion: Navegacion;
  totalPreguntas: number;
  /** Intento en curso (para «Continuar»), si lo hay y aún no venció. */
  intentoEnCursoId: string | null;
  puedeIniciar: boolean;
  motivoSinInicio: MotivoSinInicio | null;
  /** D-213: la nota solo existe tras la publicación de las calificaciones; antes, siempre nulo. */
  nota: number | null;
  /** D-250, D-252: evaluación invalidada (solo lectura). El estudiante ve cuándo y el motivo; no quién. */
  invalidada: { en: FechaHoraVista; motivo: string } | null;
}

export interface MisEvaluacionesVista {
  cursos: (CursoResumenActividades & { soloLectura: boolean; evaluaciones: EvaluacionEstudianteResumen[] })[];
}

export interface IntentoListadoEstudiante {
  id: string;
  numero: number;
  estado: 'en_curso' | 'finalizado';
  iniciadoEn: FechaHoraVista;
  limiteEn: FechaHoraVista;
  finalizadoEn: FechaHoraVista | null;
  origenFin: OrigenFin | null;
}

/** Calificación publicada del estudiante (D-197, D-213, D-215). Solo existe después de publicar. */
export interface CalificacionEstudianteEvaluacionVista {
  calificacionId: string;
  nota: number;
  noRendida: boolean;
  intentoNumero: number | null;
  retroalimentacion: string | null;
  archivos: { archivoId: string; nombre: string; formato: string; tipoMime: string; tamano: number }[];
  publicadaEn: FechaHoraVista;
}

export interface EvaluacionEstudianteDetalle extends EvaluacionEstudianteResumen {
  instrucciones: string | null;
  curso: CursoResumenActividades;
  intentos: IntentoListadoEstudiante[];
  /** Nula hasta que el tutor publique las calificaciones. */
  calificacion: CalificacionEstudianteEvaluacionVista | null;
}

export interface OpcionEstudianteVista {
  id: string;
  texto: string;
  /** Solo si D-196 ya permite ver las respuestas correctas. */
  correcta?: boolean;
}

export interface AdjuntoEstudianteVista {
  archivoId: string;
  nombre: string;
  formato: string;
  tamano: number;
  subidoEn: string;
}

export interface PreguntaIntentoVista {
  id: string;
  orden: number;
  tipo: TipoPregunta;
  enunciado: string;
  puntos: number;
  obligatoria: boolean;
  opciones: OpcionEstudianteVista[];
  /** Solo las abiertas: lo que admite adjuntar (D-209); nulo = no admite. */
  adjuntosPermitidos?: ConfigAdjuntos | null;
  /** Lo que el estudiante marcó o escribió: en el intento en curso, o en la revisión si D-196 lo permite. */
  respuesta?: { opcionIds: string[]; texto: string | null; adjuntos: AdjuntoEstudianteVista[]; guardadoEn: FechaHoraVista } | null;
  respondida?: boolean;
  /** Solo si D-196 ya permite ver los aciertos (las abiertas, solo con las calificaciones publicadas). */
  acerto?: boolean;
  /** D-214: solo si D-196 ya permite ver las respuestas correctas. */
  respuestaModelo?: string | null;
  /** D-215: solo con las calificaciones publicadas, y dentro de lo que D-196 deja ver de la pregunta. */
  puntosObtenidos?: number | null;
  comentario?: string | null;
}

export interface IntentoEstudianteVista {
  /** Reloj del servidor, para sincronizar el temporizador del navegador. */
  ahora: string;
  intento: {
    id: string;
    evaluacionId: string;
    titulo: string;
    numero: number;
    estado: 'en_curso' | 'finalizado';
    iniciadoEn: FechaHoraVista;
    limiteEn: FechaHoraVista;
    finalizadoEn: FechaHoraVista | null;
    origenFin: OrigenFin | null;
    navegacion: Navegacion;
    totalPreguntas: number;
    respondidas: number;
    /** Secuencial: posición de la pregunta que toca (solo ella viaja en `preguntas`). */
    preguntaActual: number | null;
    /** Cuándo verá el estudiante lo que configuró el tutor (D-196). */
    revision: { respuestas: boolean; aciertos: boolean; correctas: boolean };
    /** Solo con las calificaciones publicadas (D-213): puntos y nota de este intento. */
    resultado: { puntosObtenidos: number; puntosPosibles: number; pendientes: number; nota: number | null } | null;
    preguntas: PreguntaIntentoVista[];
  };
}

/** Respuesta de subir o quitar un adjunto: la pregunta con sus adjuntos vigentes. */
export interface AdjuntosRespuestaResultado {
  ahora: string;
  preguntaId: string;
  respondida: boolean;
  guardadoEn: FechaHoraVista;
  adjuntos: AdjuntoEstudianteVista[];
}

export interface ResultadoEnvio {
  resumen: { total: number; respondidas: number; sinResponder: number };
  intento: IntentoEstudianteVista['intento'];
  ahora: string;
}

function barajar<T>(origen: T[]): T[] {
  const a = [...origen];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

const num = (d: Prisma.Decimal | number): number => Number(d);

/** Lo mínimo de la respuesta para saber si una pregunta está respondida (texto y adjuntos vigentes incluidos). */
const seleccionRespuestaEstado = { opcionesElegidas: true, texto: true, archivos: { where: { vigente: true }, select: { id: true } } } as const satisfies Prisma.RespuestaIntentoSelect;

function respondidaPregunta(p: { versionPregunta: { tipo: TipoPregunta }; respuesta: { opcionesElegidas: string[]; texto: string | null; archivos: unknown[] } | null }): boolean {
  return respondidaDe(p.versionPregunta.tipo, p.respuesta ? { opcionesElegidas: p.respuesta.opcionesElegidas, texto: p.respuesta.texto, adjuntosVigentes: p.respuesta.archivos.length } : null);
}

/** Cuenta caracteres como PostgreSQL (puntos de código), no unidades UTF-16. */
const largoDeTexto = (t: string): number => Array.from(t).length;

const seleccionResumen = (matriculaIds: string[]) =>
  ({
    id: true,
    titulo: true,
    estado: true,
    calificacionesPublicadasEn: true,
    invalidadaEn: true,
    motivoInvalidacion: true,
    calificaciones: { where: { matriculaId: { in: matriculaIds } }, select: { matriculaId: true, nota: true } },
    fechaApertura: true,
    fechaCierre: true,
    cierreVigente: true,
    duracionMinutos: true,
    intentosMaximos: true,
    navegacion: true,
    asignatura: { select: { id: true, nombre: true } },
    preguntas: { where: { grupoId: null }, select: { puntos: true } },
    grupos: { select: { cantidad: true, puntos: true } },
    intentos: { where: { matriculaId: { in: matriculaIds } }, select: { id: true, matriculaId: true, estado: true, limiteEn: true } },
  }) as const satisfies Prisma.EvaluacionSelect;

type FilaResumenEstudiante = Prisma.EvaluacionGetPayload<{ select: ReturnType<typeof seleccionResumen> }>;

/**
 * Rendición de evaluaciones (§11.5–§11.8): inicio, respuestas, avance, envío y cierre automático. La persona y la matrícula salen
 * SIEMPRE de la sesión: el intento se busca por el estudiante de la sesión y uno ajeno es un 404.
 *
 * ORDEN DE BLOQUEOS: convocatoria FOR SHARE → evaluación FOR SHARE → matrícula FOR SHARE → (cerrojo de asesoría por evaluación y
 * matrícula al iniciar) → intento FOR UPDATE. El instante que cuenta es el de recepción en el servidor (D-192), sin margen.
 */
@Injectable()
export class RendicionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RendicionService.name);
  private temporizador?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly archivos: ArchivosService,
  ) {}

  // ================================================================================ cierre automático

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    const ejecutar = () => this.cerrarVencidos().catch((error: unknown) => this.logger.error('No se pudieron cerrar los intentos vencidos', error));
    void ejecutar();
    this.temporizador = setInterval(ejecutar, 60_000);
    this.temporizador.unref();
  }

  onModuleDestroy(): void {
    if (this.temporizador) clearInterval(this.temporizador);
  }

  /**
   * Cierra los intentos en curso cuyo límite ya pasó (tiempo agotado o cierre general), con `finalizadoEn = limiteEn` y las respuestas
   * guardadas hasta entonces. Idempotente; un intento ya enviado a mano no se toca. Devuelve cuántos cerró.
   */
  async cerrarVencidos(ahora: Date = new Date()): Promise<number> {
    const corte = new Date(ahora.getTime() - MARGEN_BARRIDO_MS);
    const vencidos = await this.prisma.intentoEvaluacion.findMany({ where: { estado: 'en_curso', limiteEn: { lte: corte } }, select: { id: true }, orderBy: { limiteEn: 'asc' }, take: 500 });
    let cerrados = 0;
    for (const v of vencidos) {
      try {
        if (await this.cerrarSiVencido(v.id, ahora, MARGEN_BARRIDO_MS)) cerrados += 1;
      } catch (error) {
        this.logger.error(`No se pudo cerrar el intento ${v.id}`, error);
      }
    }
    return cerrados;
  }

  /**
   * Cierra un intento vencido en su propia transacción (convocatoria → evaluación → intento FOR UPDATE). El barrido pasa un margen: solo
   * cierra lo vencido hace `margenMs` o más, para no adelantarse a una escritura recibida antes del límite que aún se está confirmando.
   */
  async cerrarSiVencido(intentoId: string, ahora: Date, margenMs = 0): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const previo = await tx.intentoEvaluacion.findUnique({ where: { id: intentoId }, select: { evaluacionId: true, evaluacion: { select: { asignatura: { select: { curso: { select: { convocatoriaId: true } } } } } } } });
      if (!previo) return false;
      await leerEstadoBloqueando(tx, previo.evaluacion.asignatura.curso.convocatoriaId);
      await tx.$queryRaw`SELECT id FROM evaluaciones WHERE id = ${previo.evaluacionId} FOR SHARE`;
      await tx.$queryRaw`SELECT id FROM intentos_evaluacion WHERE id = ${intentoId} FOR UPDATE`;
      const i = await tx.intentoEvaluacion.findUnique({ where: { id: intentoId }, select: { id: true, evaluacionId: true, matriculaId: true, estado: true, limiteEn: true, evaluacion: { select: { cierreVigente: true } } } });
      if (!i || i.estado !== 'en_curso' || !intentoVencido(i.limiteEn, new Date(ahora.getTime() - margenMs))) return false;
      await this.finalizar(tx, i.id, i.limiteEn, await this.origenAutomatico(tx, i), null);
      return true;
    }, OPCIONES_TX);
  }

  // ================================================================================ consulta

  /** Evaluaciones visibles de todos los cursos del estudiante (matrícula visible; el curso Cancelado no aparece, D-159). */
  async mias(usuarioId: string, ahora: Date = new Date()): Promise<MisEvaluacionesVista> {
    const matriculas = await this.prisma.matricula.findMany({
      where: { estudianteId: usuarioId, estado: { in: ['vigente', 'finalizada'] } },
      select: {
        id: true,
        estado: true,
        convocatoria: {
          select: {
            estado: true,
            curso: {
              select: {
                id: true,
                nombre: true,
                asignaturas: {
                  orderBy: [{ orden: 'asc' }, { nombre: 'asc' }, { id: 'asc' }],
                  select: { id: true, nombre: true, evaluaciones: { where: { estado: 'publicada', fechaPublicacion: { lte: ahora } }, orderBy: [{ fechaApertura: 'asc' }, { id: 'asc' }], select: { id: true } } },
                },
              },
            },
          },
        },
      },
      orderBy: [{ matriculadaEn: 'desc' }, { id: 'asc' }],
    });
    const validas = matriculas.filter((m) => m.convocatoria.curso && m.convocatoria.estado !== 'cancelada' && m.estado === matriculasVisibles(estadoDeCurso(m.convocatoria.estado)));
    // Una sola carga para todas las evaluaciones de todos los cursos (sin una consulta por evaluación).
    const evaluacionIds = validas.flatMap((m) => m.convocatoria.curso!.asignaturas.flatMap((a) => a.evaluaciones.map((e) => e.id)));
    const filas = evaluacionIds.length ? await this.prisma.evaluacion.findMany({ where: { id: { in: evaluacionIds } }, select: seleccionResumen(validas.map((m) => m.id)) }) : [];
    const porId = new Map(filas.map((f) => [f.id, f]));
    const concesiones = await concesionesDeEvaluaciones(this.prisma, evaluacionIds, validas.map((m) => m.id));
    const cursos: MisEvaluacionesVista['cursos'] = [];
    for (const m of validas) {
      const curso = m.convocatoria.curso!;
      const evaluaciones: EvaluacionEstudianteResumen[] = [];
      for (const a of curso.asignaturas) {
        for (const e of a.evaluaciones) evaluaciones.push(this.resumenDe(porId.get(e.id)!, m.id, m.convocatoria.estado, ahora, concesiones.get(e.id)));
      }
      cursos.push({ ...resumenDeCurso(curso.id, curso.nombre, m.convocatoria.estado), soloLectura: !admiteEntregas(m.convocatoria.estado), evaluaciones });
    }
    return { cursos };
  }

  async detalle(usuarioId: string, evaluacionId: string, ahora: Date = new Date()): Promise<EvaluacionEstudianteDetalle> {
    const { matriculaId, estadoConv } = await this.accesoDeEstudiante(usuarioId, evaluacionId, ahora);
    const resumen = await this.resumen(evaluacionId, matriculaId, estadoConv, ahora);
    const e = await this.prisma.evaluacion.findUniqueOrThrow({
      where: { id: evaluacionId },
      select: {
        instrucciones: true,
        calificacionesPublicadasEn: true,
        asignatura: { select: { curso: { select: { id: true, nombre: true } } } },
        intentos: { where: { matriculaId }, orderBy: { numero: 'asc' }, select: { id: true, numero: true, estado: true, iniciadoEn: true, limiteEn: true, finalizadoEn: true, origenFin: true } },
        calificaciones: {
          where: { matriculaId },
          select: {
            id: true,
            nota: true,
            noRendida: true,
            retroalimentacion: true,
            intento: { select: { numero: true } },
            archivos: { where: { vigente: true }, orderBy: { creadoEn: 'asc' }, select: { archivo: { select: { id: true, nombreOriginal: true, formato: true, tipoMime: true, tamano: true } } } },
          },
        },
      },
    });
    // D-213: nada de la calificación sale antes de la publicación.
    const c = e.calificacionesPublicadasEn ? e.calificaciones[0] : undefined;
    return {
      ...resumen,
      instrucciones: e.instrucciones,
      calificacion: c
        ? {
            calificacionId: c.id,
            nota: num(c.nota),
            noRendida: c.noRendida,
            intentoNumero: c.intento?.numero ?? null,
            retroalimentacion: c.retroalimentacion,
            archivos: c.archivos.map((a) => ({ archivoId: a.archivo.id, nombre: a.archivo.nombreOriginal, formato: a.archivo.formato, tipoMime: a.archivo.tipoMime, tamano: a.archivo.tamano })),
            publicadaEn: fechaHoraVista(e.calificacionesPublicadasEn!),
          }
        : null,
      curso: resumenDeCurso(e.asignatura.curso.id, e.asignatura.curso.nombre, estadoConv),
      intentos: e.intentos.map((i) => ({
        id: i.id,
        numero: i.numero,
        estado: i.estado,
        iniciadoEn: fechaHoraVista(i.iniciadoEn),
        limiteEn: fechaHoraVista(i.limiteEn),
        finalizadoEn: i.finalizadoEn ? fechaHoraVista(i.finalizadoEn) : null,
        origenFin: i.origenFin,
      })),
    };
  }

  /** El intento del estudiante de la sesión. Si ya venció, se cierra antes de mostrarlo. */
  async intento(usuarioId: string, intentoId: string, ahora: Date = new Date()): Promise<IntentoEstudianteVista> {
    const propio = await this.intentoPropio(usuarioId, intentoId);
    if (propio.estado === 'en_curso' && intentoVencido(propio.limiteEn, ahora)) await this.cerrarSiVencido(intentoId, ahora);
    return { ahora: ahora.toISOString(), intento: await this.vistaIntento(intentoId, ahora) };
  }

  // ================================================================================ escritura

  /** Inicia el intento o retoma el que está en curso (D-192: el tiempo no se detiene). `ahora` es el instante de recepción. */
  async iniciar(actor: Actor, evaluacionId: string, ahora: Date): Promise<IntentoEstudianteVista & { retomado: boolean }> {
    const { matriculaId, convocatoriaId } = await this.accesoDeEstudiante(actor.id, evaluacionId, ahora);
    // Un intento en curso que ya venció se cierra en su propia transacción (no se pierde si luego esta se rechaza).
    const vencido = await this.prisma.intentoEvaluacion.findFirst({ where: { evaluacionId, matriculaId, estado: 'en_curso', limiteEn: { lte: ahora } }, select: { id: true } });
    if (vencido) await this.cerrarSiVencido(vencido.id, ahora);

    const { intentoId, retomado } = await this.prisma.$transaction(async (tx) => {
      const estadoConv = await leerEstadoBloqueando(tx, convocatoriaId);
      if (estadoConv === 'cancelada') throw this.noExiste();
      await tx.$queryRaw`SELECT id FROM evaluaciones WHERE id = ${evaluacionId} FOR SHARE`;
      const e = await tx.evaluacion.findUnique({
        where: { id: evaluacionId },
        select: { id: true, estado: true, fechaPublicacion: true, fechaApertura: true, cierreVigente: true, duracionMinutos: true, intentosMaximos: true, ordenAleatorioPreguntas: true, ordenAleatorioOpciones: true, invalidadaEn: true },
      });
      if (!e || !visibleParaEstudiante(e, ahora)) throw this.noExiste();
      if (e.invalidadaEn) throw this.sinInicio('invalidada');
      const vigente = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM matriculas WHERE id = ${matriculaId} AND estado::text = ${matriculasVisibles(estadoDeCurso(estadoConv))} FOR SHARE`;
      if (!vigente[0]) throw this.noExiste();
      // Dos inicios simultáneos de la misma matrícula se ponen en fila: el segundo ve el intento del primero.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`intento-evaluacion:${evaluacionId}:${matriculaId}`}, 0))`;
      const enCurso = await tx.intentoEvaluacion.findFirst({ where: { evaluacionId, matriculaId, estado: 'en_curso' }, select: { id: true } });
      if (enCurso) {
        this.exigirCurso(estadoConv);
        return { intentoId: enCurso.id, retomado: true };
      }
      const usados = await tx.intentoEvaluacion.count({ where: { evaluacionId, matriculaId } });
      // Fase D: el cierre y la duración que rigen son los del estudiante (concesiones aprobadas a su matrícula).
      const concesiones = (await concesionesDeEvaluaciones(tx, [evaluacionId], [matriculaId])).get(evaluacionId);
      const sujeto = { matriculaId };
      const fechas = concesionesDelSujeto(concesiones, sujeto);
      const motivo = motivoSinInicio(disponibilidadParaEstudiante(e, fechas, ahora), estadoConv, usados, e.intentosMaximos);
      if (motivo) throw this.sinInicio(motivo);

      const filas = await tx.preguntaEvaluacion.findMany({
        where: { evaluacionId },
        orderBy: [{ orden: 'asc' }, { id: 'asc' }],
        select: { preguntaId: true, grupoId: true, orden: true, versionPreguntaId: true, puntos: true, obligatoria: true, versionPregunta: { select: { tipo: true, opciones: { orderBy: { orden: 'asc' }, select: { id: true } } } } },
      });
      const grupos = await tx.grupoAzarEvaluacion.findMany({ where: { evaluacionId }, select: { id: true, orden: true, cantidad: true, puntos: true, obligatoria: true } });
      if (!filas.length) throw conflicto('evaluacion-sin-preguntas', 'La evaluación no tiene preguntas.');
      // Elementos por posición (fijas y grupos comparten la numeración, §11.13): un grupo sortea `cantidad` de sus preguntas para ESTE
      // intento (D-235) y ocupa su posición; cada pregunta copia los puntos y la obligatoriedad del grupo (D-238).
      const seleccion: Record<string, string[]> = {};
      const elementos = [
        ...filas.filter((f) => f.grupoId === null).map((f) => ({ orden: f.orden!, items: [{ ...f, puntos: f.puntos!, grupoAzarId: null as string | null }] })),
        ...grupos.map((g) => {
          const sorteadas = sortear(filas.filter((f) => f.grupoId === g.id), g.cantidad);
          seleccion[g.id] = sorteadas.map((f) => f.preguntaId);
          return { orden: g.orden, items: sorteadas.map((f) => ({ ...f, puntos: g.puntos, obligatoria: g.obligatoria, grupoAzarId: g.id as string | null })) };
        }),
      ].sort((a, b) => a.orden - b.orden);
      const elegidas = elementos.flatMap((x) => x.items);
      const ordenadas = e.ordenAleatorioPreguntas ? barajar(elegidas) : elegidas;
      const intento = await tx.intentoEvaluacion.create({
        data: {
          evaluacionId,
          matriculaId,
          estudianteId: actor.id,
          numero: usados + 1,
          iniciadoEn: ahora,
          limiteEn: limiteDelIntento(ahora, duracionEfectiva(e.duracionMinutos, minutosDelSujeto(concesiones, sujeto)), cierreEfectivo(e, fechas)),
          puntosPosibles: sumarPuntos(elegidas.map((f) => num(f.puntos))),
        },
        select: { id: true, limiteEn: true },
      });
      // La fotografía: versión exacta, orden mostrado, puntos, obligatoriedad y orden de las opciones de ESTE intento.
      await tx.preguntaIntento.createMany({
        data: ordenadas.map((f, i) => ({
          intentoId: intento.id,
          versionPreguntaId: f.versionPreguntaId,
          ordenMostrado: i + 1,
          puntos: f.puntos,
          obligatoria: f.obligatoria,
          grupoAzarId: f.grupoAzarId,
          ordenOpciones: (e.ordenAleatorioOpciones && f.versionPregunta.tipo !== 'verdadero_falso' ? barajar(f.versionPregunta.opciones) : f.versionPregunta.opciones).map((o) => o.id),
        })),
      });
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'evaluacion.intento_iniciado', recurso: 'intento_evaluacion', recursoId: intento.id, valorNuevo: { evaluacionId, numero: usados + 1, limiteEn: intento.limiteEn.toISOString(), preguntas: elegidas.length, ...(grupos.length ? { seleccion } : {}) }, direccionIp: actor.direccionIp },
        tx,
      );
      return { intentoId: intento.id, retomado: false };
    }, OPCIONES_TX);
    return { ...(await this.intento(actor.id, intentoId, ahora)), retomado };
  }

  /** D-192: se acepta lo recibido antes del límite del intento; si no, se cierra el intento y la respuesta es un 409. */
  async responder(actor: Actor, intentoId: string, preguntaIntentoId: string, dto: RespuestaDto, recibidoEn: Date): Promise<{ ahora: string; preguntaId: string; respondida: boolean; guardadoEn: FechaHoraVista }> {
    const resultado = await this.prisma.$transaction(async (tx) => {
      const { estadoConv, intento } = await this.contexto(tx, actor.id, intentoId);
      if (intento.estado !== 'en_curso') throw this.finalizado();
      if (intentoVencido(intento.limiteEn, recibidoEn)) {
        await this.finalizar(tx, intentoId, intento.limiteEn, await this.origenAutomatico(tx, intento), null);
        return { cerrado: true as const };
      }
      this.exigirCurso(estadoConv);
      const p = await tx.preguntaIntento.findFirst({ where: { id: preguntaIntentoId, intentoId }, select: { id: true, ordenMostrado: true, ordenOpciones: true, versionPregunta: { select: { tipo: true } } } });
      if (!p) throw noEncontrado('La pregunta no existe.');
      if (!puedeResponder(intento.evaluacion.navegacion, intento.preguntaActual, p.ordenMostrado)) {
        throw conflicto('pregunta-no-disponible', 'La navegación es secuencial: solo se responde la pregunta actual.');
      }
      const tipo = p.versionPregunta.tipo;
      if (esAbierta(tipo)) {
        // D-210: una abierta se responde con texto (no con opciones); vacío la deja sin texto. Los adjuntos no se tocan aquí.
        if (dto.opcionIds?.length) throw solicitudIncorrecta('opciones-no-admitidas', 'Esta pregunta se responde con texto, no con opciones.');
        if (typeof dto.texto !== 'string') throw solicitudIncorrecta('texto-requerido', 'Escribe la respuesta (puede ir vacía para borrarla).');
        const texto = dto.texto.trim() || null;
        if (texto && largoDeTexto(texto) > maximoDeTexto(tipo)) throw solicitudIncorrecta('texto-demasiado-largo', `La respuesta admite hasta ${maximoDeTexto(tipo)} caracteres.`);
        const guardada = await tx.respuestaIntento.upsert({
          where: { preguntaIntentoId },
          create: { preguntaIntentoId, opcionesElegidas: [], texto, guardadoEn: recibidoEn },
          update: { opcionesElegidas: [], texto, guardadoEn: recibidoEn },
          select: { archivos: { where: { vigente: true }, select: { id: true } } },
        });
        return { cerrado: false as const, respondida: respondidaDe(tipo, { texto, adjuntosVigentes: guardada.archivos.length }) };
      }
      if (dto.texto !== undefined) throw solicitudIncorrecta('texto-no-admitido', 'Esta pregunta se responde con opciones, no con texto.');
      if (!Array.isArray(dto.opcionIds)) throw solicitudIncorrecta('opciones-requeridas', 'Indica las opciones elegidas (puede ir vacío para borrar la respuesta).');
      const elegidas = [...new Set(dto.opcionIds)];
      if (elegidas.some((id) => !p.ordenOpciones.includes(id))) throw solicitudIncorrecta('opciones-invalidas', 'Alguna opción no pertenece a la pregunta.');
      if (tipo !== 'seleccion_multiple' && elegidas.length > 1) throw solicitudIncorrecta('opciones-invalidas', 'Esta pregunta admite una sola opción.');
      await tx.respuestaIntento.upsert({
        where: { preguntaIntentoId },
        create: { preguntaIntentoId, opcionesElegidas: elegidas, guardadoEn: recibidoEn },
        update: { opcionesElegidas: elegidas, guardadoEn: recibidoEn },
      });
      return { cerrado: false as const, respondida: respondidaDe(tipo, { opcionesElegidas: elegidas }) };
    }, OPCIONES_TX);
    // El cierre ya está confirmado; el rechazo va después de la transacción para no deshacerlo.
    if (resultado.cerrado) throw this.tiempoAgotado();
    return { ahora: recibidoEn.toISOString(), preguntaId: preguntaIntentoId, respondida: resultado.respondida, guardadoEn: fechaHoraVista(recibidoEn) };
  }

  /** Navegación secuencial (D-191): pasa a la pregunta siguiente; una obligatoria sin responder lo impide. */
  async avanzar(actor: Actor, intentoId: string, recibidoEn: Date): Promise<IntentoEstudianteVista> {
    const cerrado = await this.prisma.$transaction(async (tx) => {
      const { estadoConv, intento } = await this.contexto(tx, actor.id, intentoId);
      if (intento.estado !== 'en_curso') throw this.finalizado();
      if (intentoVencido(intento.limiteEn, recibidoEn)) {
        await this.finalizar(tx, intentoId, intento.limiteEn, await this.origenAutomatico(tx, intento), null);
        return true;
      }
      this.exigirCurso(estadoConv);
      const preguntas = await tx.preguntaIntento.findMany({ where: { intentoId }, orderBy: { ordenMostrado: 'asc' }, select: { ordenMostrado: true, obligatoria: true, versionPregunta: { select: { tipo: true } }, respuesta: { select: seleccionRespuestaEstado } } });
      const actual = preguntas.find((p) => p.ordenMostrado === intento.preguntaActual);
      if (!actual) throw conflicto('ultima-pregunta', 'No hay una pregunta siguiente.');
      const motivo = motivoSinAvance(intento.evaluacion.navegacion, { ordenMostrado: actual.ordenMostrado, obligatoria: actual.obligatoria, respondida: respondidaPregunta(actual) }, preguntas.length);
      if (motivo === 'navegacion-libre') throw conflicto('navegacion-libre', 'La navegación es libre: no hay que avanzar.');
      if (motivo === 'ultima-pregunta') throw conflicto('ultima-pregunta', 'Es la última pregunta: envía la evaluación.');
      if (motivo === 'obligatoria-sin-responder') throw conflicto('obligatoria-sin-responder', 'Responde esta pregunta obligatoria para avanzar.');
      await tx.intentoEvaluacion.update({ where: { id: intentoId }, data: { preguntaActual: { increment: 1 } } });
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'evaluacion.intento_avanzado', recurso: 'intento_evaluacion', recursoId: intentoId, valorAnterior: { preguntaActual: actual.ordenMostrado }, valorNuevo: { preguntaActual: actual.ordenMostrado + 1 }, direccionIp: actor.direccionIp },
        tx,
      );
      return false;
    }, OPCIONES_TX);
    if (cerrado) throw this.tiempoAgotado();
    return this.intento(actor.id, intentoId, recibidoEn);
  }

  /** §11.8: el envío manual exige las obligatorias respondidas (en secuencial, las ya vistas, D-208); lo no respondido vale 0 y queda marcado como no respondido. */
  async enviar(actor: Actor, intentoId: string, recibidoEn: Date): Promise<ResultadoEnvio> {
    const resultado = await this.prisma.$transaction(async (tx) => {
      const { estadoConv, intento } = await this.contexto(tx, actor.id, intentoId);
      if (intento.estado !== 'en_curso') throw this.finalizado();
      if (intentoVencido(intento.limiteEn, recibidoEn)) {
        await this.finalizar(tx, intentoId, intento.limiteEn, await this.origenAutomatico(tx, intento), null);
        return { cerrado: true as const };
      }
      this.exigirCurso(estadoConv);
      const preguntas = await tx.preguntaIntento.findMany({ where: { intentoId }, orderBy: { ordenMostrado: 'asc' }, select: { ordenMostrado: true, obligatoria: true, versionPregunta: { select: { tipo: true } }, respuesta: { select: seleccionRespuestaEstado } } });
      const mapa = preguntas.map((p) => ({ ordenMostrado: p.ordenMostrado, obligatoria: p.obligatoria, respondida: respondidaPregunta(p) }));
      // D-208: en secuencial solo bloquean las obligatorias ya vistas (hasta la actual); las no vistas valen 0.
      const secuencial = intento.evaluacion.navegacion === 'secuencial';
      const faltantes = obligatoriasSinResponder(mapa.filter((p) => !secuencial || p.ordenMostrado <= (intento.preguntaActual ?? 0)));
      if (faltantes.length) {
        throw new ConflictException({ error: 'obligatorias-sin-responder', mensaje: 'Responde las preguntas obligatorias antes de enviar.', faltantes });
      }
      await this.finalizar(tx, intentoId, recibidoEn, 'estudiante', actor);
      const respondidas = mapa.filter((p) => p.respondida).length;
      return { cerrado: false as const, resumen: { total: mapa.length, respondidas, sinResponder: mapa.length - respondidas } };
    }, OPCIONES_TX);
    if (resultado.cerrado) throw this.tiempoAgotado();
    return { resumen: resultado.resumen, ahora: recibidoEn.toISOString(), intento: await this.vistaIntento(intentoId, recibidoEn) };
  }

  // ================================================================================ adjuntos de las respuestas (D-200, D-209, D-217)

  /**
   * Comprobación SIN bloqueos ni cuerpo, antes de recibir el archivo (la guardia de la subida y el primer paso del servicio): intento
   * propio, en curso y sin vencer, curso En curso, pregunta que admite adjuntos y navegación. Devuelve lo que admite la pregunta.
   * Un intento ya vencido se cierra aquí y responde 409 (D-192).
   */
  async comprobarSubidaPrevia(estudianteId: string, intentoId: string, preguntaIntentoId: string, ahora: Date): Promise<ConfigAdjuntos> {
    const i = await this.prisma.intentoEvaluacion.findFirst({
      where: { id: intentoId, estudianteId },
      select: {
        estado: true,
        limiteEn: true,
        preguntaActual: true,
        matricula: { select: { estado: true } },
        evaluacion: { select: { navegacion: true, invalidadaEn: true, asignatura: { select: { curso: { select: { convocatoria: { select: { estado: true } } } } } } } },
        preguntas: {
          where: { id: preguntaIntentoId },
          select: { ordenMostrado: true, versionPregunta: { select: { permiteAdjuntos: true, formatosAdjuntos: true, tamanoMaximoMb: true, maxAdjuntos: true } } },
        },
      },
    });
    const estado = i?.evaluacion.asignatura.curso.convocatoria.estado;
    if (!i || !estado || estado === 'cancelada' || i.matricula.estado !== matriculasVisibles(estadoDeCurso(estado))) throw this.noExisteIntento();
    if (i.evaluacion.invalidadaEn) throw this.sinInicio('invalidada');
    const p = i.preguntas[0];
    if (!p) throw noEncontrado('La pregunta no existe.');
    if (i.estado !== 'en_curso') throw this.finalizado();
    if (intentoVencido(i.limiteEn, ahora)) {
      await this.cerrarSiVencido(intentoId, ahora);
      throw this.tiempoAgotado();
    }
    this.exigirCurso(estado);
    const config = configAdjuntos(p.versionPregunta);
    if (!config) throw conflicto('adjuntos-no-permitidos', 'Esta pregunta no admite archivos adjuntos.');
    if (!puedeResponder(i.evaluacion.navegacion, i.preguntaActual, p.ordenMostrado)) throw conflicto('pregunta-no-disponible', 'La navegación es secuencial: solo se responde la pregunta actual.');
    return config;
  }

  /**
   * Adjunta UN archivo a la respuesta de una abierta. El archivo se valida (formato de la pregunta, tamaño, firma y ClamAV) y se guarda
   * FUERA de la transacción; dentro se vuelve a comprobar con el intento bloqueado: en curso, recibido antes del límite (D-192), la
   * pregunta actual si es secuencial y el tope de archivos vigentes. Si algo falla, el archivo guardado se descarta.
   */
  async agregarAdjunto(actor: Actor, intentoId: string, preguntaIntentoId: string, archivo: ArchivoRecibido | undefined, recibidoEn: Date): Promise<AdjuntosRespuestaResultado> {
    const config = await this.comprobarSubidaPrevia(actor.id, intentoId, preguntaIntentoId, recibidoEn);
    if (archivo && archivo.size > config.tamanoMaximoMb * 1024 * 1024) {
      throw new PayloadTooLargeException({ error: 'archivo-grande', mensaje: `El archivo supera el tamaño máximo de esta pregunta (${config.tamanoMaximoMb} MB).` });
    }
    const permitidos: readonly Formato[] = FORMATOS_ENTREGA.filter((f) => config.formatos.includes(f));
    const preparado = await this.archivos.preparar(archivo, actor.id, actor.direccionIp, permitidos);
    let cerrado = false;
    try {
      cerrado = await this.prisma.$transaction(async (tx) => {
        const { estadoConv, intento } = await this.contexto(tx, actor.id, intentoId);
        if (intento.estado !== 'en_curso') throw this.finalizado();
        if (intentoVencido(intento.limiteEn, recibidoEn)) {
          await this.finalizar(tx, intentoId, intento.limiteEn, await this.origenAutomatico(tx, intento), null);
          return true;
        }
        this.exigirCurso(estadoConv);
        const p = await tx.preguntaIntento.findFirst({
          where: { id: preguntaIntentoId, intentoId },
          select: { id: true, ordenMostrado: true, versionPregunta: { select: { permiteAdjuntos: true, formatosAdjuntos: true, tamanoMaximoMb: true, maxAdjuntos: true } } },
        });
        if (!p) throw noEncontrado('La pregunta no existe.');
        const cfg = configAdjuntos(p.versionPregunta);
        if (!cfg) throw conflicto('adjuntos-no-permitidos', 'Esta pregunta no admite archivos adjuntos.');
        if (!puedeResponder(intento.evaluacion.navegacion, intento.preguntaActual, p.ordenMostrado)) {
          throw conflicto('pregunta-no-disponible', 'La navegación es secuencial: solo se responde la pregunta actual.');
        }
        const respuesta = await tx.respuestaIntento.upsert({
          where: { preguntaIntentoId },
          create: { preguntaIntentoId, opcionesElegidas: [], guardadoEn: recibidoEn },
          update: { guardadoEn: recibidoEn },
          select: { id: true },
        });
        const vigentes = await tx.archivoRespuesta.count({ where: { respuestaIntentoId: respuesta.id, vigente: true } });
        if (vigentes >= cfg.maxArchivos) throw conflicto('demasiados-adjuntos', `Esta pregunta admite como mucho ${cfg.maxArchivos} archivos: quita alguno antes de subir otro.`);
        const nuevo = await tx.archivo.create({ data: { ...preparado, subidoPorId: actor.id }, select: { id: true } });
        await tx.archivoRespuesta.create({ data: { respuestaIntentoId: respuesta.id, archivoId: nuevo.id, subidoEn: recibidoEn } });
        await this.auditoria.registrar(
          { actorId: actor.id, accion: 'evaluacion.adjunto_agregado', recurso: 'intento_evaluacion', recursoId: intentoId, valorNuevo: { preguntaIntentoId, archivoId: nuevo.id, nombre: preparado.nombreOriginal, tamano: preparado.tamano }, direccionIp: actor.direccionIp },
          tx,
        );
        return false;
      }, OPCIONES_TX);
    } catch (error) {
      await this.archivos.descartar(preparado.claveAlmacenamiento);
      throw error;
    }
    if (cerrado) {
      // El cierre ya está confirmado; el archivo no llegó a tiempo y no se conserva.
      await this.archivos.descartar(preparado.claveAlmacenamiento);
      throw this.tiempoAgotado();
    }
    return this.resultadoDeAdjuntos(preguntaIntentoId, recibidoEn);
  }

  /** D-217: el estudiante quita un adjunto mientras el intento está en curso; queda marcado como retirado y se conserva. */
  async quitarAdjunto(actor: Actor, intentoId: string, preguntaIntentoId: string, archivoId: string, recibidoEn: Date): Promise<AdjuntosRespuestaResultado> {
    const cerrado = await this.prisma.$transaction(async (tx) => {
      const { estadoConv, intento } = await this.contexto(tx, actor.id, intentoId);
      if (intento.estado !== 'en_curso') throw this.finalizado();
      if (intentoVencido(intento.limiteEn, recibidoEn)) {
        await this.finalizar(tx, intentoId, intento.limiteEn, await this.origenAutomatico(tx, intento), null);
        return true;
      }
      this.exigirCurso(estadoConv);
      const p = await tx.preguntaIntento.findFirst({ where: { id: preguntaIntentoId, intentoId }, select: { ordenMostrado: true } });
      if (!p) throw noEncontrado('La pregunta no existe.');
      if (!puedeResponder(intento.evaluacion.navegacion, intento.preguntaActual, p.ordenMostrado)) {
        throw conflicto('pregunta-no-disponible', 'La navegación es secuencial: solo se responde la pregunta actual.');
      }
      const { count } = await tx.archivoRespuesta.updateMany({ where: { archivoId, vigente: true, respuesta: { preguntaIntentoId } }, data: { vigente: false, retiradoEn: recibidoEn } });
      if (count !== 1) throw noEncontrado('El archivo no existe.');
      await tx.respuestaIntento.update({ where: { preguntaIntentoId }, data: { guardadoEn: recibidoEn } });
      await this.auditoria.registrar({ actorId: actor.id, accion: 'evaluacion.adjunto_retirado', recurso: 'intento_evaluacion', recursoId: intentoId, valorNuevo: { preguntaIntentoId, archivoId }, direccionIp: actor.direccionIp }, tx);
      return false;
    }, OPCIONES_TX);
    if (cerrado) throw this.tiempoAgotado();
    return this.resultadoDeAdjuntos(preguntaIntentoId, recibidoEn);
  }

  private async resultadoDeAdjuntos(preguntaIntentoId: string, recibidoEn: Date): Promise<AdjuntosRespuestaResultado> {
    const p = await this.prisma.preguntaIntento.findUniqueOrThrow({
      where: { id: preguntaIntentoId },
      select: {
        versionPregunta: { select: { tipo: true } },
        respuesta: { select: { opcionesElegidas: true, texto: true, guardadoEn: true, archivos: { where: { vigente: true }, orderBy: { subidoEn: 'asc' }, select: { subidoEn: true, archivo: { select: { id: true, nombreOriginal: true, formato: true, tamano: true } } } } } },
      },
    });
    const adjuntos: AdjuntoEstudianteVista[] = (p.respuesta?.archivos ?? []).map((a) => ({ archivoId: a.archivo.id, nombre: a.archivo.nombreOriginal, formato: a.archivo.formato, tamano: a.archivo.tamano, subidoEn: a.subidoEn.toISOString() }));
    return {
      ahora: recibidoEn.toISOString(),
      preguntaId: preguntaIntentoId,
      respondida: respondidaDe(p.versionPregunta.tipo, p.respuesta ? { opcionesElegidas: p.respuesta.opcionesElegidas, texto: p.respuesta.texto, adjuntosVigentes: adjuntos.length } : null),
      guardadoEn: fechaHoraVista(p.respuesta?.guardadoEn ?? recibidoEn),
      adjuntos,
    };
  }

  // ================================================================================ cierre del intento

  /** Califica y finaliza el intento en la transacción de quien llama (ya bloqueado FOR UPDATE). `actor` nulo = el sistema. */
  private finalizar(tx: Tx, intentoId: string, finalizadoEn: Date, origen: OrigenFin, actor: Actor | null): Promise<void> {
    return finalizarIntento(tx, this.auditoria, intentoId, finalizadoEn, origen, actor);
  }

  // ================================================================================ contexto y auxiliares

  /** Por qué se cierra un intento vencido, con el cierre EFECTIVO de su estudiante (fase D): el cierre que le toca, o se agotó su duración. */
  private async origenAutomatico(tx: Tx, i: { id: string; evaluacionId: string; matriculaId: string; limiteEn: Date; evaluacion: { cierreVigente: Date } }): Promise<OrigenFin> {
    const concesiones = (await concesionesDeEvaluaciones(tx, [i.evaluacionId], [i.matriculaId])).get(i.evaluacionId);
    const sujeto = concesionesDelSujeto(concesiones, { matriculaId: i.matriculaId });
    const base = await tx.intentoEvaluacion.findUniqueOrThrow({ where: { id: i.id }, select: { iniciadoEn: true, evaluacion: { select: { duracionMinutos: true } } } });
    const finDeDuracion = new Date(base.iniciadoEn.getTime() + duracionEfectiva(base.evaluacion.duracionMinutos, minutosDelSujeto(concesiones, { matriculaId: i.matriculaId })) * 60_000);
    return origenDeCierreAutomatico(i.limiteEn, cierreEfectivo(i.evaluacion, sujeto), finDeDuracion);
  }

  /** Convocatoria FOR SHARE → evaluación FOR SHARE → intento FOR UPDATE, SOLO del estudiante de la sesión (si no, 404). */
  private async contexto(tx: Tx, estudianteId: string, intentoId: string) {
    const previo = await tx.intentoEvaluacion.findFirst({
      where: { id: intentoId, estudianteId },
      select: { evaluacionId: true, matriculaId: true, evaluacion: { select: { asignatura: { select: { curso: { select: { convocatoriaId: true } } } } } } },
    });
    if (!previo) throw this.noExisteIntento();
    const estadoConv = await leerEstadoBloqueando(tx, previo.evaluacion.asignatura.curso.convocatoriaId);
    if (estadoConv === 'cancelada') throw this.noExisteIntento();
    await tx.$queryRaw`SELECT id FROM evaluaciones WHERE id = ${previo.evaluacionId} FOR SHARE`;
    const matricula = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM matriculas WHERE id = ${previo.matriculaId} AND estado::text = ${matriculasVisibles(estadoDeCurso(estadoConv))} FOR SHARE`;
    if (!matricula[0]) throw this.noExisteIntento();
    await tx.$queryRaw`SELECT id FROM intentos_evaluacion WHERE id = ${intentoId} AND estudiante_id = ${estudianteId} FOR UPDATE`;
    const intento = await tx.intentoEvaluacion.findFirst({
      where: { id: intentoId, estudianteId },
      select: { id: true, evaluacionId: true, matriculaId: true, estado: true, limiteEn: true, preguntaActual: true, evaluacion: { select: { navegacion: true, cierreVigente: true, invalidadaEn: true } } },
    });
    if (!intento) throw this.noExisteIntento();
    // D-250: una evaluación invalidada es de solo lectura (sus intentos en curso se cerraron al invalidarla).
    if (intento.evaluacion.invalidadaEn) throw this.sinInicio('invalidada');
    return { estadoConv, intento };
  }

  /** Lectura sin bloqueos del intento propio: del estudiante de la sesión, con matrícula visible y curso no Cancelado. */
  private async intentoPropio(estudianteId: string, intentoId: string) {
    const i = await this.prisma.intentoEvaluacion.findFirst({
      where: { id: intentoId, estudianteId },
      select: { id: true, estado: true, limiteEn: true, matricula: { select: { estado: true } }, evaluacion: { select: { asignatura: { select: { curso: { select: { convocatoria: { select: { estado: true } } } } } } } } },
    });
    const estado = i?.evaluacion.asignatura.curso.convocatoria.estado;
    if (!i || !estado || estado === 'cancelada' || i.matricula.estado !== matriculasVisibles(estadoDeCurso(estado))) throw this.noExisteIntento();
    return i;
  }

  /** La evaluación es visible para el estudiante (publicada, desde su fecha de publicación) y tiene matrícula visible; si no, 404. */
  private async accesoDeEstudiante(estudianteId: string, evaluacionId: string, ahora: Date): Promise<{ matriculaId: string; estadoConv: EstadoConvocatoria; convocatoriaId: string }> {
    const e = await this.prisma.evaluacion.findUnique({
      where: { id: evaluacionId },
      select: { estado: true, fechaPublicacion: true, asignatura: { select: { curso: { select: { convocatoriaId: true, convocatoria: { select: { estado: true } } } } } } },
    });
    if (!e || !visibleParaEstudiante(e, ahora)) throw this.noExiste();
    const convocatoriaId = e.asignatura.curso.convocatoriaId;
    const estadoConv = e.asignatura.curso.convocatoria.estado;
    if (estadoConv === 'cancelada') throw this.noExiste();
    const m = await this.prisma.matricula.findFirst({ where: { estudianteId, convocatoriaId, estado: matriculasVisibles(estadoDeCurso(estadoConv)) }, select: { id: true } });
    if (!m) throw this.noExiste();
    return { matriculaId: m.id, estadoConv, convocatoriaId };
  }

  private async resumen(evaluacionId: string, matriculaId: string, estadoConv: EstadoConvocatoria, ahora: Date): Promise<EvaluacionEstudianteResumen> {
    const e = await this.prisma.evaluacion.findUniqueOrThrow({ where: { id: evaluacionId }, select: seleccionResumen([matriculaId]) });
    const concesiones = (await concesionesDeEvaluaciones(this.prisma, [evaluacionId], [matriculaId])).get(evaluacionId);
    return this.resumenDe(e, matriculaId, estadoConv, ahora, concesiones);
  }

  private resumenDe(e: FilaResumenEstudiante, matriculaId: string, estadoConv: EstadoConvocatoria, ahora: Date, concesiones: ConcesionPlazo[] | undefined): EvaluacionEstudianteResumen {
    const intentosPropios = e.intentos.filter((i) => i.matriculaId === matriculaId);
    const sujeto = { matriculaId };
    const fechas = concesionesDelSujeto(concesiones, sujeto);
    const cierre = cierreEfectivo(e, fechas);
    const minutos = minutosDelSujeto(concesiones, sujeto);
    const plazoExtendido = cierre.getTime() > e.fechaCierre.getTime();
    const disponibilidad = disponibilidadParaEstudiante(e, fechas, ahora);
    const enCurso = intentosPropios.find((i) => i.estado === 'en_curso' && !intentoVencido(i.limiteEn, ahora)) ?? null;
    // Un intento vencido todavía sin cerrar cuenta como usado: lo cierra el temporizador o la siguiente lectura.
    // D-213: la nota solo se conoce con las calificaciones publicadas.
    const calificada = e.calificacionesPublicadasEn ? e.calificaciones.find((c) => c.matriculaId === matriculaId) : undefined;
    const invalidada = e.invalidadaEn !== null;
    const motivo = enCurso ? (admiteEntregas(estadoConv) ? null : motivoSinInicio(disponibilidad, estadoConv, intentosPropios.length, e.intentosMaximos, invalidada)) : motivoSinInicio(disponibilidad, estadoConv, intentosPropios.length, e.intentosMaximos, invalidada);
    return {
      id: e.id,
      titulo: e.titulo,
      asignatura: e.asignatura,
      disponibilidad,
      fechaApertura: fechaHoraVista(e.fechaApertura),
      fechaCierre: fechaHoraVista(cierre),
      plazoExtendido,
      cierreOriginal: plazoExtendido ? fechaHoraVista(e.fechaCierre) : null,
      duracionMinutos: duracionEfectiva(e.duracionMinutos, minutos),
      tiempoAdicional: duracionEfectiva(0, minutos),
      intentosMaximos: e.intentosMaximos,
      intentosUsados: intentosPropios.length,
      navegacion: e.navegacion,
      totalPreguntas: totalesDeEvaluacion({ fijas: e.preguntas.map((p) => ({ puntos: num(p.puntos!) })), grupos: e.grupos.map((g) => ({ cantidad: g.cantidad, puntos: num(g.puntos) })) }).totalPreguntas,
      intentoEnCursoId: enCurso?.id ?? null,
      puedeIniciar: motivo === null,
      motivoSinInicio: motivo,
      nota: calificada ? num(calificada.nota) : null,
      invalidada: e.invalidadaEn ? { en: fechaHoraVista(e.invalidadaEn), motivo: e.motivoInvalidacion! } : null,
    };
  }

  /**
   * Construye la vista campo por campo: lo que D-196 no permite ver nunca sale de aquí. Antes de que el tutor publique las
   * calificaciones el estudiante no recibe ni nota, ni puntos, ni comentarios, ni lo configurado como «al publicar» (D-213).
   */
  private async vistaIntento(intentoId: string, ahora: Date): Promise<IntentoEstudianteVista['intento']> {
    const i = await this.prisma.intentoEvaluacion.findUniqueOrThrow({
      where: { id: intentoId },
      select: {
        id: true,
        evaluacionId: true,
        numero: true,
        estado: true,
        iniciadoEn: true,
        limiteEn: true,
        finalizadoEn: true,
        origenFin: true,
        preguntaActual: true,
        matriculaId: true,
        evaluacion: { select: { titulo: true, estado: true, fechaApertura: true, cierreVigente: true, intentosMaximos: true, navegacion: true, verRespuestas: true, verAciertos: true, verCorrectas: true, calificacionesPublicadasEn: true, asignatura: { select: { curso: { select: { convocatoria: { select: { estado: true } } } } } } } },
        preguntas: {
          orderBy: { ordenMostrado: 'asc' },
          select: {
            id: true,
            ordenMostrado: true,
            puntos: true,
            obligatoria: true,
            ordenOpciones: true,
            respuesta: {
              select: {
                opcionesElegidas: true,
                texto: true,
                guardadoEn: true,
                correcta: true,
                puntosObtenidos: true,
                archivos: { where: { vigente: true }, orderBy: { subidoEn: 'asc' }, select: { subidoEn: true, archivo: { select: { id: true, nombreOriginal: true, formato: true, tamano: true } } } },
              },
            },
            puntuacion: { select: { puntos: true, comentario: true } },
            versionPregunta: {
              select: {
                enunciado: true,
                tipo: true,
                respuestaModelo: true,
                permiteAdjuntos: true,
                formatosAdjuntos: true,
                tamanoMaximoMb: true,
                maxAdjuntos: true,
                opciones: { select: { id: true, texto: true, correcta: true } },
              },
            },
          },
        },
      },
    });
    const finalizado = i.estado === 'finalizado';
    // D-248: lo que el estudiante puede ver se recalcula con SU cierre efectivo.
    const concesiones = finalizado ? (await concesionesDeEvaluaciones(this.prisma, [i.evaluacionId], [i.matriculaId])).get(i.evaluacionId) : undefined;
    const d = disponibilidadParaEstudiante(i.evaluacion, concesionesDelSujeto(concesiones, { matriculaId: i.matriculaId }), ahora);
    const publicadas = finalizado && i.evaluacion.calificacionesPublicadasEn !== null;
    // D-260: «al cierre» espera al MAYOR cierre efectivo de todas las matrículas visibles (nadie ve nada mientras otro puede rendir).
    const dGlobal = finalizado
      ? disponibilidadParaEstudiante(i.evaluacion, await fechasConcedidasVisibles(this.prisma, i.evaluacionId, matriculasVisibles(estadoDeCurso(i.evaluacion.asignatura.curso.convocatoria.estado))), ahora)
      : d;
    // D-205: con «al enviar» las correctas esperan a que ya no queden intentos posibles (se consulta solo si hace falta).
    let intentos = { usados: 0, maximos: i.evaluacion.intentosMaximos, enCurso: false };
    if (finalizado && i.evaluacion.verCorrectas === 'al_enviar' && d !== 'cerrada') {
      const todos = await this.prisma.intentoEvaluacion.findMany({ where: { evaluacionId: i.evaluacionId, matriculaId: i.matriculaId }, select: { estado: true } });
      intentos = { usados: todos.length, maximos: i.evaluacion.intentosMaximos, enCurso: todos.some((x) => x.estado === 'en_curso') };
    }
    const revision = {
      respuestas: revisionVisible(i.evaluacion.verRespuestas, finalizado, dGlobal, publicadas),
      aciertos: revisionVisible(i.evaluacion.verAciertos, finalizado, dGlobal, publicadas),
      correctas: correctasVisibles(i.evaluacion.verCorrectas, finalizado, d, intentos, publicadas, dGlobal),
    };
    const secuencial = i.evaluacion.navegacion === 'secuencial';
    const conPreguntas = !finalizado || revision.respuestas || revision.aciertos || revision.correctas;
    // Sin nada que revisar, al publicar quedan solo las preguntas con comentario del tutor, que se ve siempre (D-221).
    const visibles = !conPreguntas
      ? publicadas
        ? i.preguntas.filter((p) => !!p.puntuacion?.comentario)
        : []
      : !finalizado && secuencial
        ? i.preguntas.filter((p) => p.ordenMostrado === i.preguntaActual)
        : i.preguntas;
    const respondidas = i.preguntas.filter(respondidaPregunta).length;
    const resultado = publicadas
      ? (() => {
          const r = resumirPuntos(i.preguntas.map((p) => ({ puntos: num(p.puntos), manual: p.puntuacion ? num(p.puntuacion.puntos) : null, automatico: p.respuesta?.puntosObtenidos == null ? null : num(p.respuesta.puntosObtenidos) })));
          return { puntosObtenidos: r.obtenidos, puntosPosibles: r.posibles, pendientes: r.pendientes, nota: r.notaFinal };
        })()
      : null;
    return {
      id: i.id,
      evaluacionId: i.evaluacionId,
      titulo: i.evaluacion.titulo,
      numero: i.numero,
      estado: i.estado,
      iniciadoEn: fechaHoraVista(i.iniciadoEn),
      limiteEn: fechaHoraVista(i.limiteEn),
      finalizadoEn: i.finalizadoEn ? fechaHoraVista(i.finalizadoEn) : null,
      origenFin: i.origenFin,
      navegacion: i.evaluacion.navegacion,
      totalPreguntas: i.preguntas.length,
      respondidas,
      preguntaActual: !finalizado && secuencial ? i.preguntaActual : null,
      revision,
      resultado,
      preguntas: visibles.map((p) => {
        const porId = new Map(p.versionPregunta.opciones.map((o) => [o.id, o]));
        const verCorrectas = revision.correctas;
        const tipo = p.versionPregunta.tipo;
        const abierta = esAbierta(tipo);
        const opciones: OpcionEstudianteVista[] = p.ordenOpciones.flatMap((id) => {
          const o = porId.get(id);
          if (!o) return [];
          return [verCorrectas ? { id: o.id, texto: o.texto, correcta: o.correcta } : { id: o.id, texto: o.texto }];
        });
        const vista: PreguntaIntentoVista = { id: p.id, orden: p.ordenMostrado, tipo, enunciado: p.versionPregunta.enunciado, puntos: num(p.puntos), obligatoria: p.obligatoria, opciones };
        if (abierta) vista.adjuntosPermitidos = configAdjuntos(p.versionPregunta);
        if (!finalizado || revision.respuestas) {
          const r = p.respuesta;
          const adjuntos: AdjuntoEstudianteVista[] = (r?.archivos ?? []).map((a) => ({ archivoId: a.archivo.id, nombre: a.archivo.nombreOriginal, formato: a.archivo.formato, tamano: a.archivo.tamano, subidoEn: a.subidoEn.toISOString() }));
          vista.respuesta = r && (r.opcionesElegidas.length || r.texto || adjuntos.length) ? { opcionIds: r.opcionesElegidas, texto: r.texto, adjuntos, guardadoEn: fechaHoraVista(r.guardadoEn) } : null;
          vista.respondida = respondidaPregunta(p);
        }
        if (finalizado && revision.aciertos) {
          // Una abierta solo muestra su acierto con las calificaciones publicadas; una cerrada ajustada a mano, también (D-199).
          if (publicadas && (abierta || p.puntuacion)) vista.acerto = (p.puntuacion ? num(p.puntuacion.puntos) : num(p.respuesta?.puntosObtenidos ?? 0)) >= num(p.puntos);
          else if (!abierta) vista.acerto = p.respuesta?.correcta ?? false;
        }
        if (finalizado && abierta && verCorrectas) vista.respuestaModelo = p.versionPregunta.respuestaModelo;
        if (publicadas) {
          // Los puntos por pregunta revelan el acierto: siguen la configuración de aciertos (D-222). El comentario se ve siempre (D-221).
          if (revision.aciertos) vista.puntosObtenidos = p.puntuacion ? num(p.puntuacion.puntos) : p.respuesta?.puntosObtenidos == null ? null : num(p.respuesta.puntosObtenidos);
          vista.comentario = p.puntuacion?.comentario ?? null;
        }
        return vista;
      }),
    };
  }

  private exigirCurso(estado: EstadoConvocatoria): void {
    if (admiteEntregas(estado)) return;
    if (estadoDeCurso(estado) === 'en_preparacion') throw conflicto('curso-no-iniciado', 'El curso aún no ha comenzado: todavía no se puede rendir.');
    throw conflicto('evaluaciones-solo-lectura', 'Con el curso en este estado las evaluaciones son de solo consulta.');
  }

  private sinInicio(motivo: MotivoSinInicio) {
    switch (motivo) {
      case 'invalidada':
        return conflicto('evaluacion-invalidada', 'La evaluación fue invalidada: ya no se puede rendir.');
      case 'programada':
        return conflicto('evaluacion-no-abierta', 'La evaluación aún no abre.');
      case 'cerrada':
        return conflicto('evaluacion-cerrada', 'La evaluación ya cerró.');
      case 'intentos-agotados':
        return conflicto('intentos-agotados', 'Ya usaste todos los intentos permitidos.');
      case 'curso-no-iniciado':
        return conflicto('curso-no-iniciado', 'El curso aún no ha comenzado: todavía no se puede rendir.');
      case 'curso-solo-lectura':
        return conflicto('evaluaciones-solo-lectura', 'Con el curso en este estado las evaluaciones son de solo consulta.');
      default:
        return this.noExiste();
    }
  }

  private tiempoAgotado() {
    return conflicto('tiempo-agotado', 'El tiempo del intento terminó: se cerró con las respuestas guardadas.');
  }

  private finalizado() {
    return conflicto('intento-finalizado', 'El intento ya finalizó.');
  }

  private noExiste() {
    return noEncontrado('La evaluación no existe.');
  }

  private noExisteIntento() {
    return noEncontrado('El intento no existe.');
  }
}

import { randomInt } from 'node:crypto';
import { ConflictException, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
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
import { OPCIONES_TX, type Tx } from './comun.js';
import type { RespuestaDto } from './dto.js';
import {
  correctasVisibles,
  disponibilidadEvaluacion,
  esRespondida,
  intentoVencido,
  limiteDelIntento,
  MARGEN_BARRIDO_MS,
  motivoSinAvance,
  motivoSinInicio,
  obligatoriasSinResponder,
  origenDeCierreAutomatico,
  puedeResponder,
  revisionVisible,
  sumarPuntos,
  visibleParaEstudiante,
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
  disponibilidad: DisponibilidadEvaluacion;
  fechaApertura: FechaHoraVista;
  fechaCierre: FechaHoraVista;
  duracionMinutos: number;
  intentosMaximos: number;
  intentosUsados: number;
  navegacion: Navegacion;
  totalPreguntas: number;
  /** Intento en curso (para «Continuar»), si lo hay y aún no venció. */
  intentoEnCursoId: string | null;
  puedeIniciar: boolean;
  motivoSinInicio: MotivoSinInicio | null;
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

export interface EvaluacionEstudianteDetalle extends EvaluacionEstudianteResumen {
  instrucciones: string | null;
  curso: CursoResumenActividades;
  intentos: IntentoListadoEstudiante[];
}

export interface OpcionEstudianteVista {
  id: string;
  texto: string;
  /** Solo si D-196 ya permite ver las respuestas correctas. */
  correcta?: boolean;
}

export interface PreguntaIntentoVista {
  id: string;
  orden: number;
  tipo: TipoPregunta;
  enunciado: string;
  puntos: number;
  obligatoria: boolean;
  opciones: OpcionEstudianteVista[];
  /** Lo que el estudiante marcó: en el intento en curso, o en la revisión si D-196 lo permite. */
  respuesta?: { opcionIds: string[]; guardadoEn: FechaHoraVista } | null;
  respondida?: boolean;
  /** Solo si D-196 ya permite ver los aciertos. */
  acerto?: boolean;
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
    preguntas: PreguntaIntentoVista[];
  };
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

const seleccionResumen = (matriculaIds: string[]) =>
  ({
    id: true,
    titulo: true,
    estado: true,
    fechaApertura: true,
    fechaCierre: true,
    cierreVigente: true,
    duracionMinutos: true,
    intentosMaximos: true,
    navegacion: true,
    asignatura: { select: { id: true, nombre: true } },
    _count: { select: { preguntas: true } },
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
      const i = await tx.intentoEvaluacion.findUnique({ where: { id: intentoId }, select: { id: true, estado: true, limiteEn: true, evaluacion: { select: { cierreVigente: true } } } });
      if (!i || i.estado !== 'en_curso' || !intentoVencido(i.limiteEn, new Date(ahora.getTime() - margenMs))) return false;
      await this.finalizar(tx, i.id, i.limiteEn, origenDeCierreAutomatico(i.limiteEn, i.evaluacion.cierreVigente), null);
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
    const cursos: MisEvaluacionesVista['cursos'] = [];
    for (const m of validas) {
      const curso = m.convocatoria.curso!;
      const evaluaciones: EvaluacionEstudianteResumen[] = [];
      for (const a of curso.asignaturas) {
        for (const e of a.evaluaciones) evaluaciones.push(this.resumenDe(porId.get(e.id)!, m.id, m.convocatoria.estado, ahora));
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
        asignatura: { select: { curso: { select: { id: true, nombre: true } } } },
        intentos: { where: { matriculaId }, orderBy: { numero: 'asc' }, select: { id: true, numero: true, estado: true, iniciadoEn: true, limiteEn: true, finalizadoEn: true, origenFin: true } },
      },
    });
    return {
      ...resumen,
      instrucciones: e.instrucciones,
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
        select: { id: true, estado: true, fechaPublicacion: true, fechaApertura: true, cierreVigente: true, duracionMinutos: true, intentosMaximos: true, ordenAleatorioPreguntas: true, ordenAleatorioOpciones: true },
      });
      if (!e || !visibleParaEstudiante(e, ahora)) throw this.noExiste();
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
      const motivo = motivoSinInicio(disponibilidadEvaluacion(e, ahora), estadoConv, usados, e.intentosMaximos);
      if (motivo) throw this.sinInicio(motivo);

      const filas = await tx.preguntaEvaluacion.findMany({
        where: { evaluacionId },
        orderBy: { orden: 'asc' },
        select: { versionPreguntaId: true, puntos: true, obligatoria: true, versionPregunta: { select: { tipo: true, opciones: { orderBy: { orden: 'asc' }, select: { id: true } } } } },
      });
      if (!filas.length) throw conflicto('evaluacion-sin-preguntas', 'La evaluación no tiene preguntas.');
      const ordenadas = e.ordenAleatorioPreguntas ? barajar(filas) : filas;
      const intento = await tx.intentoEvaluacion.create({
        data: {
          evaluacionId,
          matriculaId,
          estudianteId: actor.id,
          numero: usados + 1,
          iniciadoEn: ahora,
          limiteEn: limiteDelIntento(ahora, e.duracionMinutos, e.cierreVigente),
          puntosPosibles: sumarPuntos(filas.map((f) => num(f.puntos))),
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
          ordenOpciones: (e.ordenAleatorioOpciones && f.versionPregunta.tipo !== 'verdadero_falso' ? barajar(f.versionPregunta.opciones) : f.versionPregunta.opciones).map((o) => o.id),
        })),
      });
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'evaluacion.intento_iniciado', recurso: 'intento_evaluacion', recursoId: intento.id, valorNuevo: { evaluacionId, numero: usados + 1, limiteEn: intento.limiteEn.toISOString(), preguntas: filas.length }, direccionIp: actor.direccionIp },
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
        await this.finalizar(tx, intentoId, intento.limiteEn, origenDeCierreAutomatico(intento.limiteEn, intento.evaluacion.cierreVigente), null);
        return { cerrado: true as const };
      }
      this.exigirCurso(estadoConv);
      const p = await tx.preguntaIntento.findFirst({ where: { id: preguntaIntentoId, intentoId }, select: { id: true, ordenMostrado: true, ordenOpciones: true, versionPregunta: { select: { tipo: true } } } });
      if (!p) throw noEncontrado('La pregunta no existe.');
      if (!puedeResponder(intento.evaluacion.navegacion, intento.preguntaActual, p.ordenMostrado)) {
        throw conflicto('pregunta-no-disponible', 'La navegación es secuencial: solo se responde la pregunta actual.');
      }
      const elegidas = [...new Set(dto.opcionIds)];
      if (elegidas.some((id) => !p.ordenOpciones.includes(id))) throw solicitudIncorrecta('opciones-invalidas', 'Alguna opción no pertenece a la pregunta.');
      if (p.versionPregunta.tipo !== 'seleccion_multiple' && elegidas.length > 1) throw solicitudIncorrecta('opciones-invalidas', 'Esta pregunta admite una sola opción.');
      await tx.respuestaIntento.upsert({
        where: { preguntaIntentoId },
        create: { preguntaIntentoId, opcionesElegidas: elegidas, guardadoEn: recibidoEn },
        update: { opcionesElegidas: elegidas, guardadoEn: recibidoEn },
      });
      return { cerrado: false as const, respondida: esRespondida(elegidas) };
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
        await this.finalizar(tx, intentoId, intento.limiteEn, origenDeCierreAutomatico(intento.limiteEn, intento.evaluacion.cierreVigente), null);
        return true;
      }
      this.exigirCurso(estadoConv);
      const preguntas = await tx.preguntaIntento.findMany({ where: { intentoId }, orderBy: { ordenMostrado: 'asc' }, select: { ordenMostrado: true, obligatoria: true, respuesta: { select: { opcionesElegidas: true } } } });
      const actual = preguntas.find((p) => p.ordenMostrado === intento.preguntaActual);
      if (!actual) throw conflicto('ultima-pregunta', 'No hay una pregunta siguiente.');
      const motivo = motivoSinAvance(intento.evaluacion.navegacion, { ordenMostrado: actual.ordenMostrado, obligatoria: actual.obligatoria, respondida: esRespondida(actual.respuesta?.opcionesElegidas) }, preguntas.length);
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
        await this.finalizar(tx, intentoId, intento.limiteEn, origenDeCierreAutomatico(intento.limiteEn, intento.evaluacion.cierreVigente), null);
        return { cerrado: true as const };
      }
      this.exigirCurso(estadoConv);
      const preguntas = await tx.preguntaIntento.findMany({ where: { intentoId }, orderBy: { ordenMostrado: 'asc' }, select: { ordenMostrado: true, obligatoria: true, respuesta: { select: { opcionesElegidas: true } } } });
      const mapa = preguntas.map((p) => ({ ordenMostrado: p.ordenMostrado, obligatoria: p.obligatoria, respondida: esRespondida(p.respuesta?.opcionesElegidas) }));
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

  // ================================================================================ cierre del intento

  /** Califica y finaliza el intento en la transacción de quien llama (ya bloqueado FOR UPDATE). `actor` nulo = el sistema. */
  private finalizar(tx: Tx, intentoId: string, finalizadoEn: Date, origen: OrigenFin, actor: Actor | null): Promise<void> {
    return finalizarIntento(tx, this.auditoria, intentoId, finalizadoEn, origen, actor);
  }

  // ================================================================================ contexto y auxiliares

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
      select: { id: true, estado: true, limiteEn: true, preguntaActual: true, evaluacion: { select: { navegacion: true, cierreVigente: true } } },
    });
    if (!intento) throw this.noExisteIntento();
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
    return this.resumenDe(e, matriculaId, estadoConv, ahora);
  }

  private resumenDe(e: FilaResumenEstudiante, matriculaId: string, estadoConv: EstadoConvocatoria, ahora: Date): EvaluacionEstudianteResumen {
    const intentosPropios = e.intentos.filter((i) => i.matriculaId === matriculaId);
    const disponibilidad = disponibilidadEvaluacion(e, ahora);
    const enCurso = intentosPropios.find((i) => i.estado === 'en_curso' && !intentoVencido(i.limiteEn, ahora)) ?? null;
    // Un intento vencido todavía sin cerrar cuenta como usado: lo cierra el temporizador o la siguiente lectura.
    const motivo = enCurso ? (admiteEntregas(estadoConv) ? null : motivoSinInicio(disponibilidad, estadoConv, intentosPropios.length, e.intentosMaximos)) : motivoSinInicio(disponibilidad, estadoConv, intentosPropios.length, e.intentosMaximos);
    return {
      id: e.id,
      titulo: e.titulo,
      asignatura: e.asignatura,
      disponibilidad,
      fechaApertura: fechaHoraVista(e.fechaApertura),
      fechaCierre: fechaHoraVista(e.cierreVigente),
      duracionMinutos: e.duracionMinutos,
      intentosMaximos: e.intentosMaximos,
      intentosUsados: intentosPropios.length,
      navegacion: e.navegacion,
      totalPreguntas: e._count.preguntas,
      intentoEnCursoId: enCurso?.id ?? null,
      puedeIniciar: motivo === null,
      motivoSinInicio: motivo,
    };
  }

  /** Construye la vista campo por campo: lo que D-196 no permite ver nunca sale de aquí. */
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
        evaluacion: { select: { titulo: true, estado: true, fechaApertura: true, cierreVigente: true, intentosMaximos: true, navegacion: true, verRespuestas: true, verAciertos: true, verCorrectas: true } },
        preguntas: {
          orderBy: { ordenMostrado: 'asc' },
          select: {
            id: true,
            ordenMostrado: true,
            puntos: true,
            obligatoria: true,
            ordenOpciones: true,
            respuesta: { select: { opcionesElegidas: true, guardadoEn: true, correcta: true } },
            versionPregunta: { select: { enunciado: true, tipo: true, opciones: { select: { id: true, texto: true, correcta: true } } } },
          },
        },
      },
    });
    const finalizado = i.estado === 'finalizado';
    const d = disponibilidadEvaluacion(i.evaluacion, ahora);
    // D-205: con «al enviar» las correctas esperan a que ya no queden intentos posibles (se consulta solo si hace falta).
    let intentos = { usados: 0, maximos: i.evaluacion.intentosMaximos, enCurso: false };
    if (finalizado && i.evaluacion.verCorrectas === 'al_enviar' && d !== 'cerrada') {
      const todos = await this.prisma.intentoEvaluacion.findMany({ where: { evaluacionId: i.evaluacionId, matriculaId: i.matriculaId }, select: { estado: true } });
      intentos = { usados: todos.length, maximos: i.evaluacion.intentosMaximos, enCurso: todos.some((x) => x.estado === 'en_curso') };
    }
    const revision = {
      respuestas: revisionVisible(i.evaluacion.verRespuestas, finalizado, d),
      aciertos: revisionVisible(i.evaluacion.verAciertos, finalizado, d),
      correctas: correctasVisibles(i.evaluacion.verCorrectas, finalizado, d, intentos),
    };
    const secuencial = i.evaluacion.navegacion === 'secuencial';
    const conPreguntas = !finalizado || revision.respuestas || revision.aciertos || revision.correctas;
    const visibles = !conPreguntas ? [] : !finalizado && secuencial ? i.preguntas.filter((p) => p.ordenMostrado === i.preguntaActual) : i.preguntas;
    const respondidas = i.preguntas.filter((p) => esRespondida(p.respuesta?.opcionesElegidas)).length;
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
      preguntas: visibles.map((p) => {
        const porId = new Map(p.versionPregunta.opciones.map((o) => [o.id, o]));
        const verCorrectas = revision.correctas;
        const opciones: OpcionEstudianteVista[] = p.ordenOpciones.flatMap((id) => {
          const o = porId.get(id);
          if (!o) return [];
          return [verCorrectas ? { id: o.id, texto: o.texto, correcta: o.correcta } : { id: o.id, texto: o.texto }];
        });
        const vista: PreguntaIntentoVista = { id: p.id, orden: p.ordenMostrado, tipo: p.versionPregunta.tipo, enunciado: p.versionPregunta.enunciado, puntos: num(p.puntos), obligatoria: p.obligatoria, opciones };
        if (!finalizado || revision.respuestas) {
          vista.respuesta = p.respuesta && p.respuesta.opcionesElegidas.length ? { opcionIds: p.respuesta.opcionesElegidas, guardadoEn: fechaHoraVista(p.respuesta.guardadoEn) } : null;
          vista.respondida = esRespondida(p.respuesta?.opcionesElegidas);
        }
        if (finalizado && revision.aciertos) vista.acerto = p.respuesta?.correcta ?? false;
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

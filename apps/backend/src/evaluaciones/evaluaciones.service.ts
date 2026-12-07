import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { persona, resumenDeCurso, type CursoResumenActividades } from '../actividades/vistas.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { etiquetaZona, fechaHoraVista, instanteEnZona, type FechaHoraVista } from '../comun/zona-horaria.js';
import { tutorAlcanzaAsignatura, cursosDeTutor } from '../cursos/alcance-tutor.js';
import { gestionCalificaciones } from '../actividades/reglas.js';
import { cancelarPendientesPorSistema } from '../actividades/plazos.js';
import { estadoDeCurso } from '../cursos/estado.js';
import { leerEstadoBloqueando } from '../cursos/estructura.js';
import { asignaturaCongelada } from '../calificaciones/congelada.js';
import { matriculasVisibles } from '../cursos/tutores.service.js';
import { Prisma, type EstadoConvocatoria } from '../generated/prisma/client.js';
import { conflicto, noEncontrado, solicitudIncorrecta, textoObligatorio, textoOpcional } from '../institucional/comun.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { recalcularRiesgo } from '../riesgo/recalcular.js';
import type { Actor } from '../usuarios/usuarios.service.js';
import type { OpcionTutorVista } from './banco.service.js';
import { finalizarIntento } from './cierre.js';
import { exigirGestion, MARGEN_RETIRO_MS, OPCIONES_TX, soloLectura as errorSoloLectura, type Tx } from './comun.js';
import { preguntaRevisionVista, resumenDeIntento, respondidasDe, seleccionPreguntaLista, seleccionPreguntaRevision, type FilaPuntos, type PreguntaRevisionVista } from './revision.js';
import { MAX_PREGUNTAS_EVALUACION, type ElementoEvaluacionDto, type EvaluacionDto, type PreguntasEvaluacionDto } from './dto.js';
import {
  configAdjuntos,
  disponibilidadEvaluacion,
  edicionPermitida,
  errorDeEstructura,
  gestionEvaluaciones,
  intentoVencido,
  totalesDeEvaluacion,
  type ConfigAdjuntos,
  type ErrorDeEstructura,
  type DisponibilidadEvaluacion,
  type EstadoEvaluacion,
  type MomentoRevision,
  type Navegacion,
  type OrigenFin,
  type TipoPregunta,
  visibleParaEstudiante,
} from './reglas.js';

// ------------------------------------------------------------------------------- vistas

export interface EvaluacionResumenVista {
  id: string;
  titulo: string;
  estado: EstadoEvaluacion;
  disponibilidad: DisponibilidadEvaluacion;
  fechaPublicacion: FechaHoraVista;
  fechaApertura: FechaHoraVista;
  fechaCierre: FechaHoraVista;
  /** Cierre general vigente (hoy igual al cierre original). */
  cierreVigente: FechaHoraVista;
  duracionMinutos: number;
  intentosMaximos: number;
  navegacion: Navegacion;
  version: number;
  totalPreguntas: number;
  puntosTotales: number;
  /** Estudiantes (matrículas) con al menos un intento. */
  rindieron: number;
  /** Matrículas del curso. */
  esperados: number;
}

export interface PreguntaDeEvaluacionVista {
  /** Id de la fila de la evaluación (para «actualizar a la última versión»). */
  id: string;
  orden: number;
  preguntaId: string;
  tipo: TipoPregunta;
  puntos: number;
  obligatoria: boolean;
  /** Versión fijada (D-187) y la última del banco. */
  version: number;
  versionActualDelBanco: number;
  desactualizada: boolean;
  archivada: boolean;
  enunciado: string;
  opciones: OpcionTutorVista[];
  /** Solo en las abiertas (D-209, D-214). */
  adjuntos: ConfigAdjuntos | null;
  respuestaModelo: string | null;
}

/** Pregunta de un grupo al azar: sin posición, puntos ni obligatoriedad propios (son los del grupo, D-238). */
export type PreguntaDeGrupoVista = Omit<PreguntaDeEvaluacionVista, 'orden' | 'puntos' | 'obligatoria'>;

/** Grupo de preguntas al azar (§11.13): cada intento sortea `cantidad` de sus `preguntas`. Comparte la numeración de `orden` con las fijas. */
export interface GrupoDeEvaluacionVista {
  id: string;
  orden: number;
  nombre: string | null;
  /** Tema de donde salió la lista (informativo, D-234). */
  tema: { id: string; nombre: string } | null;
  cantidad: number;
  /** Puntos de CADA pregunta que salga. */
  puntos: number;
  obligatoria: boolean;
  preguntas: PreguntaDeGrupoVista[];
}

export interface PermisosEvaluacionVista {
  gestion: boolean;
  libre: boolean;
  motivoObligatorio: boolean;
  fechas: boolean;
  estructura: boolean;
  bajarIntentos: boolean;
  publicar: boolean;
  retirarPublicacion: boolean;
  borrar: boolean;
  actualizarVersiones: boolean;
  /** D-250: el tutor puede invalidar (curso En curso o Finalizado, visible, sin calificaciones publicadas, no invalidada). */
  invalidar: boolean;
  /** D-253: crear la evaluación sustituta (invalidada, sin sustituta, curso que admite crear evaluaciones). */
  sustituir: boolean;
}

export interface EvaluacionTutorVista extends EvaluacionResumenVista {
  asignatura: { id: string; nombre: string };
  curso: CursoResumenActividades;
  soloLectura: boolean;
  instrucciones: string | null;
  ordenAleatorioPreguntas: boolean;
  ordenAleatorioOpciones: boolean;
  verRespuestas: MomentoRevision;
  verAciertos: MomentoRevision;
  verCorrectas: MomentoRevision;
  /** Preguntas fijas, por posición. Los grupos al azar van en `grupos`; las posiciones (`orden`) de ambos se intercalan. */
  preguntas: PreguntaDeEvaluacionVista[];
  grupos: GrupoDeEvaluacionVista[];
  creadoPor: string;
  creadoEn: string;
  actualizadaEn: FechaHoraVista;
  /** D-197: cuándo se publicaron las calificaciones (no se retiran). */
  calificacionesPublicadasEn: FechaHoraVista | null;
  /** D-250…D-252: invalidada = solo lectura e irreversible. `por` es quien la invalidó. */
  invalidada: { en: FechaHoraVista; motivo: string; por: string } | null;
  /** D-253: la evaluación invalidada a la que esta sustituye, y la que sustituye a esta. */
  sustituyeA: { id: string; titulo: string } | null;
  sustituidaPor: { id: string; titulo: string } | null;
  permisos: PermisosEvaluacionVista;
  avisos: string[];
  totalIntentos: number;
  historial: { version: number; cambiadoEn: FechaHoraVista; cambiadoPor: string; motivo: string | null; campos: string[] }[];
  registroDisponibilidad: { tipo: string; ciclo: number; efectivoEn: FechaHoraVista; registradoEn: string; origen: 'sistema' | 'usuario'; actor: string | null; motivo: string | null }[];
}

export interface EvaluacionesDeAsignaturaVista {
  asignatura: { id: string; nombre: string };
  curso: CursoResumenActividades;
  soloLectura: boolean;
  evaluaciones: EvaluacionResumenVista[];
}

export interface EvaluacionesDeCursoVista {
  curso: CursoResumenActividades;
  asignaturas: { id: string; nombre: string; evaluaciones: EvaluacionResumenVista[] }[];
}

export interface TutorEvaluacionesIndice {
  cursos: (CursoResumenActividades & {
    soloLectura: boolean;
    asignaturas: { id: string; nombre: string; totalEvaluaciones: number; totalPublicadas: number; totalPreguntasBanco: number }[];
  })[];
}

export interface IntentoResumenTutorVista {
  id: string;
  matriculaId: string;
  estudiante: string;
  numero: number;
  estado: 'en_curso' | 'finalizado';
  iniciadoEn: FechaHoraVista;
  limiteEn: FechaHoraVista;
  finalizadoEn: FechaHoraVista | null;
  origenFin: OrigenFin | null;
  puntosObtenidos: number | null;
  puntosPosibles: number;
  /** Nota automática del cierre: PARCIAL si había abiertas por revisar (valen 0). La nota final sale de la calificación (D-195). */
  notaAutomatica: number | null;
  /** Dato del cierre: tenía abiertas respondidas por revisar. El estado actual es `pendientes`. */
  pendienteRevision: boolean;
  /** Fase B: puntos con la revisión y los ajustes manuales (nulo mientras el intento está en curso). */
  puntosEfectivos: number | null;
  /** Abiertas respondidas todavía sin revisar (nulo mientras el intento está en curso). */
  pendientes: number | null;
  /** Nota sobre 100 con los puntos efectivos; nulo con pendientes («Pendiente de revisión») o en curso. */
  notaFinal: number | null;
  /** Es el intento que cuenta para la calificación del estudiante (D-198). */
  cuenta: boolean;
  /** En curso con el límite ya pasado: aún sin cerrar (lo cierra el barrido en el minuto siguiente). No es un intento activo. */
  vencido: boolean;
  respondidas: number;
  totalPreguntas: number;
}

export interface IntentosDeEvaluacionVista {
  evaluacion: { id: string; titulo: string; asignatura: { id: string; nombre: string }; curso: CursoResumenActividades };
  intentos: IntentoResumenTutorVista[];
}

export interface IntentoDetalleTutorVista extends IntentoResumenTutorVista {
  evaluacionId: string;
  evaluacionTitulo: string;
  /** D-197: tras publicar, todo cambio de la revisión lleva motivo. */
  calificacionesPublicadas: boolean;
  /** `revisar`: el tutor con alcance puede puntuar (curso En curso o Finalizado e intento finalizado). */
  permisos: { revisar: boolean };
  /** Calificación del estudiante en la evaluación (del intento que cuenta, que puede ser otro). */
  calificacion: { id: string; intentoNumero: number | null; nota: number; noRendida: boolean } | null;
  preguntas: PreguntaRevisionVista[];
}

/** Quién consulta: un tutor (con su alcance) o administración (administrador global o coordinador de sus programas). */
export type QuienConsulta = { tipo: 'tutor'; usuarioId: string } | { tipo: 'gestion'; programas?: string[] };

// ------------------------------------------------------------------------------- selección y utilidades

const seleccionResumen = {
  id: true,
  titulo: true,
  estado: true,
  asignaturaId: true,
  fechaPublicacion: true,
  fechaApertura: true,
  fechaCierre: true,
  cierreVigente: true,
  duracionMinutos: true,
  intentosMaximos: true,
  navegacion: true,
  version: true,
  preguntas: { where: { grupoId: null }, select: { puntos: true } },
  grupos: { select: { cantidad: true, puntos: true } },
  intentos: { select: { matriculaId: true } },
} as const satisfies Prisma.EvaluacionSelect;

/** Una pregunta de la evaluación (fija o de grupo) con su versión fijada y la última del banco. */
const seleccionPreguntaDeEvaluacion = {
  id: true,
  preguntaId: true,
  versionPregunta: {
    select: {
      numero: true,
      enunciado: true,
      tipo: true,
      pregunta: { select: { versionActual: true, archivadaEn: true } },
      permiteAdjuntos: true,
      formatosAdjuntos: true,
      tamanoMaximoMb: true,
      maxAdjuntos: true,
      respuestaModelo: true,
      opciones: { orderBy: { orden: 'asc' as const }, select: { id: true, orden: true, texto: true, correcta: true } },
    },
  },
} as const satisfies Prisma.PreguntaEvaluacionSelect;

const seleccionDetalle = {
  ...seleccionResumen,
  instrucciones: true,
  ordenAleatorioPreguntas: true,
  ordenAleatorioOpciones: true,
  verRespuestas: true,
  verAciertos: true,
  verCorrectas: true,
  creadoEn: true,
  actualizadoEn: true,
  calificacionesPublicadasEn: true,
  invalidadaEn: true,
  motivoInvalidacion: true,
  invalidadaPor: { select: { nombres: true, apellidos: true, correo: true } },
  sustituyeA: { select: { id: true, titulo: true } },
  sustituidaPor: { select: { id: true, titulo: true } },
  creadoPor: { select: { nombres: true, apellidos: true, correo: true } },
  asignatura: {
    select: { id: true, nombre: true, curso: { select: { id: true, nombre: true, convocatoria: { select: { id: true, estado: true, programaId: true } } } } },
  },
  preguntas: {
    where: { grupoId: null },
    orderBy: { orden: 'asc' as const },
    select: { ...seleccionPreguntaDeEvaluacion, orden: true, puntos: true, obligatoria: true },
  },
  grupos: {
    orderBy: { orden: 'asc' as const },
    select: {
      id: true,
      orden: true,
      nombre: true,
      cantidad: true,
      puntos: true,
      obligatoria: true,
      tema: { select: { id: true, nombre: true } },
      preguntas: { orderBy: { id: 'asc' as const }, select: seleccionPreguntaDeEvaluacion },
    },
  },
  versiones: {
    orderBy: { version: 'desc' as const },
    select: { version: true, cambiadoEn: true, motivo: true, antes: true, despues: true, cambiadoPor: { select: { nombres: true, apellidos: true, correo: true } } },
  },
  cambios: {
    orderBy: [{ efectivoEn: 'asc' as const }, { id: 'asc' as const }],
    select: { tipo: true, ciclo: true, efectivoEn: true, registradoEn: true, origen: true, motivo: true, actor: { select: { nombres: true, apellidos: true, correo: true } } },
  },
} as const satisfies Prisma.EvaluacionSelect;

type FilaResumen = Prisma.EvaluacionGetPayload<{ select: typeof seleccionResumen }>;

interface DatosEvaluacion {
  titulo: string;
  instrucciones: string | null;
  fechaPublicacion: Date;
  fechaApertura: Date;
  fechaCierre: Date;
  duracionMinutos: number;
  intentosMaximos: number;
  navegacion: Navegacion;
  ordenAleatorioPreguntas: boolean;
  ordenAleatorioOpciones: boolean;
  verRespuestas: MomentoRevision;
  verAciertos: MomentoRevision;
  verCorrectas: MomentoRevision;
}

/** Estructura de la evaluación para el historial: fijas y grupos con la versión fijada de cada pregunta (D-187, D-234). */
export interface FotoEstructura {
  preguntas: { orden: number; preguntaId: string; version: number; puntos: number; obligatoria: boolean }[];
  grupos: { orden: number; nombre: string | null; temaId: string | null; cantidad: number; puntos: number; obligatoria: boolean; preguntas: { preguntaId: string; version: number }[] }[];
}

const SIN_ESTRUCTURA: FotoEstructura = { preguntas: [], grupos: [] };

/** Foto de una evaluación para el historial de versiones. */
export function foto(e: DatosEvaluacion & { estado: string }, estructura: FotoEstructura): Prisma.InputJsonObject {
  return {
    titulo: e.titulo,
    instrucciones: e.instrucciones,
    fechaPublicacion: e.fechaPublicacion.toISOString(),
    fechaApertura: e.fechaApertura.toISOString(),
    fechaCierre: e.fechaCierre.toISOString(),
    duracionMinutos: e.duracionMinutos,
    intentosMaximos: e.intentosMaximos,
    navegacion: e.navegacion,
    ordenAleatorioPreguntas: e.ordenAleatorioPreguntas,
    ordenAleatorioOpciones: e.ordenAleatorioOpciones,
    verRespuestas: e.verRespuestas,
    verAciertos: e.verAciertos,
    verCorrectas: e.verCorrectas,
    estado: e.estado,
    preguntas: estructura.preguntas.map((p) => ({ orden: p.orden, preguntaId: p.preguntaId, version: p.version, puntos: p.puntos, obligatoria: p.obligatoria })),
    grupos: estructura.grupos.map((g) => ({ orden: g.orden, nombre: g.nombre, temaId: g.temaId, cantidad: g.cantidad, puntos: g.puntos, obligatoria: g.obligatoria, preguntas: g.preguntas.map((p) => ({ preguntaId: p.preguntaId, version: p.version })) })),
  };
}

function camposCambiados(antes: unknown, despues: unknown): string[] {
  const d = (despues ?? {}) as Record<string, unknown>;
  const a = (antes ?? null) as Record<string, unknown> | null;
  if (!a) return Object.keys(d);
  return Object.keys(d).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(d[k]));
}

function motivoDe(motivo: string | null | undefined, obligatorio: boolean): string | null {
  const limpio = textoOpcional(motivo) ?? null;
  if (obligatorio && (!limpio || limpio.length < 3)) throw solicitudIncorrecta('motivo-obligatorio', 'Escribe el motivo del cambio.');
  return limpio;
}

export function datosDe(dto: EvaluacionDto): DatosEvaluacion {
  const titulo = textoObligatorio(dto.titulo);
  if (!titulo) throw solicitudIncorrecta('titulo-vacio', 'Escribe el título.');
  const fechaPublicacion = instanteEnZona(dto.fechaPublicacion);
  const fechaApertura = instanteEnZona(dto.fechaApertura);
  const fechaCierre = instanteEnZona(dto.fechaCierre);
  if (!fechaPublicacion || !fechaApertura || !fechaCierre) throw solicitudIncorrecta('fecha-invalida', `La fecha y hora no es válida (AAAA-MM-DDTHH:mm, ${etiquetaZona()}).`);
  if (fechaApertura.getTime() < fechaPublicacion.getTime()) throw solicitudIncorrecta('fechas-incoherentes', 'La apertura no puede ser anterior a la publicación.');
  if (fechaCierre.getTime() <= fechaApertura.getTime()) throw solicitudIncorrecta('fechas-incoherentes', 'El cierre debe ser posterior a la apertura.');
  return {
    titulo,
    instrucciones: textoOpcional(dto.instrucciones) ?? null,
    fechaPublicacion,
    fechaApertura,
    fechaCierre,
    duracionMinutos: dto.duracionMinutos,
    intentosMaximos: dto.intentosMaximos,
    navegacion: dto.navegacion,
    ordenAleatorioPreguntas: dto.ordenAleatorioPreguntas ?? false,
    ordenAleatorioOpciones: dto.ordenAleatorioOpciones ?? false,
    // D-196: por defecto, al publicar las calificaciones.
    verRespuestas: dto.verRespuestas ?? 'al_publicar',
    verAciertos: dto.verAciertos ?? 'al_publicar',
    verCorrectas: dto.verCorrectas ?? 'al_publicar',
  };
}

const num = (d: Prisma.Decimal | number | null): number => (d === null ? 0 : Number(d));

const MENSAJES_ESTRUCTURA: Record<ErrorDeEstructura, string> = {
  'grupo-cantidad-invalida': 'Un grupo sortea de 1 a 100 preguntas.',
  'grupo-insuficiente': 'Un grupo necesita al menos tantas preguntas como las que sortea.',
  'demasiadas-preguntas': `Lo que ve el estudiante (fijas más las que sortean los grupos) admite como mucho ${MAX_PREGUNTAS_EVALUACION} preguntas.`,
  'demasiadas-en-grupos': 'Entre todos los grupos puede haber como mucho 300 preguntas.',
};

/** Cuerpo del PUT: `elementos`. */
function elementosDe(dto: PreguntasEvaluacionDto): ElementoEvaluacionDto[] {
  if (dto.elementos) return dto.elementos;
  throw solicitudIncorrecta('elementos-requeridos', 'Envía la lista de elementos de la evaluación.');
}

/** Cada tipo de elemento lleva solo sus campos: lo que sobra o falta es un 400. */
function validarElemento(el: ElementoEvaluacionDto): void {
  if (el.tipo === 'pregunta') {
    if (!el.preguntaId) throw solicitudIncorrecta('elemento-invalido', 'Una pregunta fija necesita su preguntaId.');
    if (el.nombre != null || el.temaId != null || el.preguntaIds !== undefined || el.cantidad !== undefined) throw solicitudIncorrecta('elemento-invalido', 'Una pregunta fija no lleva nombre, tema, lista ni cantidad.');
    return;
  }
  if (el.preguntaId !== undefined) throw solicitudIncorrecta('elemento-invalido', 'Un grupo no lleva preguntaId: usa preguntaIds o temaId.');
  if (el.cantidad === undefined) throw solicitudIncorrecta('grupo-cantidad-invalida', 'Indica cuántas preguntas sortea el grupo.');
  if (el.preguntaIds === undefined && !el.temaId) throw solicitudIncorrecta('grupo-sin-origen', 'El grupo necesita su lista de preguntas (preguntaIds) o un tema (temaId).');
  if (el.preguntaIds && el.preguntaIds.length === 0) throw solicitudIncorrecta('grupo-insuficiente', 'Un grupo necesita al menos tantas preguntas como las que sortea.');
}

/** Estructura en forma comparable: las preguntas de un grupo no tienen orden propio, así que se ordenan por id. */
function canonica(e: FotoEstructura) {
  return { preguntas: e.preguntas, grupos: e.grupos.map((g) => ({ ...g, preguntas: [...g.preguntas].sort((a, b) => a.preguntaId.localeCompare(b.preguntaId)) })) };
}

/**
 * Evaluaciones de una asignatura (§11.1, D-181…D-191): creación y gestión por el tutor y consulta del tutor, el administrador y el
 * coordinador. Todo alcance sale de la sesión y se comprueba dentro de la transacción; lo que la sesión no alcanza es un 404.
 *
 * ORDEN DE BLOQUEOS en las escrituras del tutor: convocatoria FOR SHARE → alcance → evaluación FOR UPDATE. La rendición
 * (`RendicionService`) usa: convocatoria FOR SHARE → evaluación FOR SHARE → (matrícula FOR SHARE) → intento FOR UPDATE; así una
 * edición espera a los inicios de intento en curso y viceversa.
 */
@Injectable()
export class EvaluacionesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EvaluacionesService.name);
  private temporizador?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly notificaciones: NotificacionesService = new NotificacionesService(prisma),
  ) {}

  // ================================================================================ registro de disponibilidad

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    const ejecutar = () => this.registrarDisponibilidad().catch((error: unknown) => this.logger.error('No se pudo registrar la disponibilidad de las evaluaciones', error));
    void ejecutar();
    this.temporizador = setInterval(ejecutar, 60_000);
    this.temporizador.unref();
  }

  onModuleDestroy(): void {
    if (this.temporizador) clearInterval(this.temporizador);
  }

  /** Registra, de forma idempotente, cuándo cada evaluación publicada quedó abierta y cerrada (origen «sistema»). Solo informativo. */
  async registrarDisponibilidad(ahora: Date = new Date()): Promise<{ abiertas: number; cerradas: number }> {
    const abiertas = await this.prisma.$executeRaw`
      INSERT INTO cambios_disponibilidad_evaluacion (id, evaluacion_id, tipo, ciclo, efectivo_en, registrado_en, origen)
      SELECT gen_random_uuid()::text, e.id, 'abierta', c.ciclo,
             GREATEST(e.fecha_apertura, COALESCE((SELECT p.efectivo_en FROM cambios_disponibilidad_evaluacion p WHERE p.evaluacion_id = e.id AND p.ciclo = c.ciclo AND p.tipo = 'publicada'), e.fecha_apertura)),
             ${ahora}::timestamptz, 'sistema'
      FROM evaluaciones e
      JOIN LATERAL (SELECT max(ciclo) AS ciclo FROM cambios_disponibilidad_evaluacion WHERE evaluacion_id = e.id) c ON c.ciclo IS NOT NULL
      WHERE e.estado = 'publicada' AND e.fecha_apertura <= ${ahora}::timestamptz
        AND NOT EXISTS (SELECT 1 FROM cambios_disponibilidad_evaluacion x WHERE x.evaluacion_id = e.id AND x.ciclo = c.ciclo AND x.tipo IN ('abierta', 'reabierta', 'extendida', 'publicacion_retirada'))
      FOR SHARE OF e
      ON CONFLICT (evaluacion_id, ciclo, tipo) WHERE tipo <> 'extendida' DO NOTHING`;
    const cerradas = await this.prisma.$executeRaw`
      INSERT INTO cambios_disponibilidad_evaluacion (id, evaluacion_id, tipo, ciclo, efectivo_en, registrado_en, origen)
      SELECT gen_random_uuid()::text, e.id, 'cerrada', c.ciclo, e.cierre_vigente, ${ahora}::timestamptz, 'sistema'
      FROM evaluaciones e
      JOIN LATERAL (SELECT max(ciclo) AS ciclo FROM cambios_disponibilidad_evaluacion WHERE evaluacion_id = e.id) c ON c.ciclo IS NOT NULL
      WHERE e.estado = 'publicada' AND e.cierre_vigente <= ${ahora}::timestamptz
        AND NOT EXISTS (SELECT 1 FROM cambios_disponibilidad_evaluacion x WHERE x.evaluacion_id = e.id AND x.ciclo = c.ciclo AND x.tipo IN ('cerrada', 'publicacion_retirada'))
      FOR SHARE OF e
      ON CONFLICT (evaluacion_id, ciclo, tipo) WHERE tipo <> 'extendida' DO NOTHING`;
    return { abiertas, cerradas };
  }

  // ================================================================================ consulta

  async indiceDeTutor(usuarioId: string): Promise<TutorEvaluacionesIndice> {
    const alcance = await cursosDeTutor(this.prisma, usuarioId);
    if (!alcance.size) return { cursos: [] };
    const cursos = await this.prisma.curso.findMany({
      where: { id: { in: [...alcance.keys()] } },
      select: {
        id: true,
        nombre: true,
        convocatoria: { select: { estado: true } },
        asignaturas: {
          select: { id: true, nombre: true, evaluaciones: { select: { estado: true } }, _count: { select: { preguntas: { where: { archivadaEn: null } } } } },
          orderBy: [{ orden: 'asc' }, { nombre: 'asc' }, { id: 'asc' }],
        },
      },
      orderBy: [{ creadoEn: 'desc' }, { id: 'asc' }],
    });
    return {
      cursos: cursos.map((c) => {
        const a = alcance.get(c.id)!;
        return {
          ...resumenDeCurso(c.id, c.nombre, c.convocatoria.estado),
          soloLectura: gestionEvaluaciones(c.convocatoria.estado) !== 'gestion',
          asignaturas: c.asignaturas
            .filter((x) => a.completo || a.asignaturaIds.includes(x.id))
            .map((x) => ({
              id: x.id,
              nombre: x.nombre,
              totalEvaluaciones: x.evaluaciones.length,
              totalPublicadas: x.evaluaciones.filter((y) => y.estado === 'publicada').length,
              totalPreguntasBanco: x._count.preguntas,
            })),
        };
      }),
    };
  }

  async deAsignaturaParaTutor(usuarioId: string, asignaturaId: string, ahora: Date = new Date()): Promise<EvaluacionesDeAsignaturaVista> {
    const a = await this.prisma.asignatura.findUnique({
      where: { id: asignaturaId },
      select: { id: true, nombre: true, curso: { select: { id: true, nombre: true, convocatoria: { select: { id: true, estado: true } } } } },
    });
    if (!a || a.curso.convocatoria.estado === 'cancelada' || !(await tutorAlcanzaAsignatura(this.prisma, usuarioId, asignaturaId))) throw noEncontrado('La asignatura no existe.');
    const estado = a.curso.convocatoria.estado;
    return {
      asignatura: { id: a.id, nombre: a.nombre },
      curso: resumenDeCurso(a.curso.id, a.curso.nombre, estado),
      soloLectura: gestionEvaluaciones(estado) !== 'gestion',
      evaluaciones: await this.resumenes({ asignaturaId }, a.curso.convocatoria.id, estado, ahora),
    };
  }

  /** Administrador (global) y coordinador (sus programas): consulta, también con el curso Cancelado (D-159). */
  async deCursoParaGestion(cursoId: string, programasCoordinador: string[] | undefined, ahora: Date = new Date()): Promise<EvaluacionesDeCursoVista> {
    const c = await this.prisma.curso.findUnique({
      where: { id: cursoId },
      select: {
        id: true,
        nombre: true,
        convocatoria: { select: { id: true, estado: true, programaId: true } },
        asignaturas: { select: { id: true, nombre: true }, orderBy: [{ orden: 'asc' }, { nombre: 'asc' }, { id: 'asc' }] },
      },
    });
    if (!c || (programasCoordinador && !programasCoordinador.includes(c.convocatoria.programaId))) throw noEncontrado('El curso no existe.');
    const todas = await this.resumenes({ asignatura: { cursoId } }, c.convocatoria.id, c.convocatoria.estado, ahora);
    const porAsignatura = await this.prisma.evaluacion.findMany({ where: { asignatura: { cursoId } }, select: { id: true, asignaturaId: true } });
    const asignaturaDe = new Map(porAsignatura.map((x) => [x.id, x.asignaturaId]));
    return {
      curso: resumenDeCurso(c.id, c.nombre, c.convocatoria.estado),
      asignaturas: c.asignaturas.map((a) => ({ id: a.id, nombre: a.nombre, evaluaciones: todas.filter((x) => asignaturaDe.get(x.id) === a.id) })),
    };
  }

  async detalle(quien: QuienConsulta, evaluacionId: string, ahora: Date = new Date()): Promise<EvaluacionTutorVista> {
    await this.exigirAcceso(quien, evaluacionId);
    return this.vistaDetalle(evaluacionId, ahora, quien.tipo === 'gestion');
  }

  /** Intentos de una evaluación con su nota automática y, en la fase B, sus puntos efectivos y pendientes. Solo lectura. */
  async intentos(quien: QuienConsulta, evaluacionId: string, ahora: Date = new Date()): Promise<IntentosDeEvaluacionVista> {
    await this.exigirAcceso(quien, evaluacionId);
    const e = await this.prisma.evaluacion.findUniqueOrThrow({
      where: { id: evaluacionId },
      select: {
        id: true,
        titulo: true,
        asignatura: { select: { id: true, nombre: true, curso: { select: { id: true, nombre: true, convocatoria: { select: { estado: true } } } } } },
        preguntas: { select: { id: true } },
        calificaciones: { select: { matriculaId: true, intentoId: true } },
        intentos: {
          orderBy: [{ iniciadoEn: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            matriculaId: true,
            numero: true,
            estado: true,
            iniciadoEn: true,
            limiteEn: true,
            finalizadoEn: true,
            origenFin: true,
            puntosObtenidos: true,
            puntosPosibles: true,
            notaAutomatica: true,
            pendienteRevision: true,
            estudiante: { select: { nombres: true, apellidos: true, correo: true } },
            preguntas: { select: seleccionPreguntaLista },
          },
        },
      },
    });
    const cuentan = new Set(e.calificaciones.flatMap((c) => (c.intentoId ? [c.intentoId] : [])));
    return {
      evaluacion: { id: e.id, titulo: e.titulo, asignatura: { id: e.asignatura.id, nombre: e.asignatura.nombre }, curso: resumenDeCurso(e.asignatura.curso.id, e.asignatura.curso.nombre, e.asignatura.curso.convocatoria.estado) },
      intentos: e.intentos.map((i) => this.intentoResumen(i, ahora, cuentan.has(i.id), respondidasDe(i.preguntas))),
    };
  }

  async detalleDeIntento(quien: QuienConsulta, intentoId: string, ahora: Date = new Date()): Promise<IntentoDetalleTutorVista> {
    const previo = await this.prisma.intentoEvaluacion.findUnique({ where: { id: intentoId }, select: { evaluacionId: true } });
    if (!previo) throw noEncontrado('El intento no existe.');
    try {
      await this.exigirAcceso(quien, previo.evaluacionId);
    } catch {
      throw noEncontrado('El intento no existe.');
    }
    const i = await this.prisma.intentoEvaluacion.findUniqueOrThrow({
      where: { id: intentoId },
      select: {
        id: true,
        evaluacionId: true,
        matriculaId: true,
        numero: true,
        estado: true,
        iniciadoEn: true,
        limiteEn: true,
        finalizadoEn: true,
        origenFin: true,
        puntosObtenidos: true,
        puntosPosibles: true,
        notaAutomatica: true,
        pendienteRevision: true,
        estudiante: { select: { nombres: true, apellidos: true, correo: true } },
        evaluacion: { select: { titulo: true, calificacionesPublicadasEn: true, invalidadaEn: true, asignatura: { select: { curso: { select: { convocatoria: { select: { estado: true } } } } } } } },
        preguntas: { orderBy: { ordenMostrado: 'asc' }, select: seleccionPreguntaRevision },
      },
    });
    const calificacion = await this.prisma.calificacionEvaluacion.findUnique({
      where: { evaluacionId_matriculaId: { evaluacionId: i.evaluacionId, matriculaId: i.matriculaId } },
      select: { id: true, intentoId: true, nota: true, noRendida: true, intento: { select: { numero: true } } },
    });
    const gestion = gestionCalificaciones(i.evaluacion.asignatura.curso.convocatoria.estado) === 'gestion';
    const preguntas = i.preguntas.map((p) => preguntaRevisionVista(p));
    return {
      ...this.intentoResumen(i, ahora, calificacion?.intentoId === i.id, preguntas.filter((p) => p.respondida).length),
      evaluacionId: i.evaluacionId,
      evaluacionTitulo: i.evaluacion.titulo,
      calificacionesPublicadas: i.evaluacion.calificacionesPublicadasEn !== null,
      permisos: { revisar: quien.tipo === 'tutor' && gestion && i.estado === 'finalizado' && !i.evaluacion.invalidadaEn },
      calificacion: calificacion ? { id: calificacion.id, intentoNumero: calificacion.intento?.numero ?? null, nota: num(calificacion.nota), noRendida: calificacion.noRendida } : null,
      preguntas,
    };
  }

  // ================================================================================ escritura: tutor

  async crear(actor: Actor, asignaturaId: string, dto: EvaluacionDto): Promise<EvaluacionTutorVista> {
    const datos = datosDe(dto);
    const sustituyeAId = textoOpcional(dto.sustituyeAId) ?? null;
    const id = await this.prisma.$transaction(async (tx) => {
      await exigirGestion(tx, actor.id, asignaturaId);
      if (sustituyeAId) {
        // D-253: solo reemplaza a una evaluación invalidada de ESTA asignatura (una de otra no se revela) y que aún no tenga sustituta.
        await tx.$queryRaw`SELECT id FROM evaluaciones WHERE id = ${sustituyeAId} FOR UPDATE`;
        await asignaturaCongelada(tx, asignaturaId);
        const previa = await tx.evaluacion.findFirst({ where: { id: sustituyeAId, asignaturaId }, select: { invalidadaEn: true, sustituidaPor: { select: { id: true } } } });
        if (!previa) throw solicitudIncorrecta('sustituta-invalida', 'La evaluación que se sustituye no existe en esta asignatura.');
        if (!previa.invalidadaEn) throw conflicto('evaluacion-no-invalidada', 'Solo se sustituye una evaluación invalidada.');
        if (previa.sustituidaPor) throw conflicto('ya-tiene-sustituta', 'La evaluación invalidada ya tiene una sustituta.');
      } else {
        // D-274: con la asignatura congelada tampoco se crean evaluaciones.
        await asignaturaCongelada(tx, asignaturaId);
      }
      const creada = await tx.evaluacion.create({ data: { asignaturaId, ...datos, cierreVigente: datos.fechaCierre, creadoPorId: actor.id, sustituyeAId }, select: { id: true } });
      const despues = foto({ ...datos, estado: 'borrador' }, SIN_ESTRUCTURA);
      await tx.versionEvaluacion.create({ data: { evaluacionId: creada.id, version: 1, cambiadoPorId: actor.id, motivo: textoOpcional(dto.motivo) ?? null, antes: Prisma.JsonNull, despues } });
      await this.auditoria.registrar({ actorId: actor.id, accion: 'evaluacion.creada', recurso: 'evaluacion', recursoId: creada.id, valorNuevo: { asignaturaId, ...despues, ...(sustituyeAId ? { sustituyeAId } : {}) }, direccionIp: actor.direccionIp }, tx);
      return creada.id;
    }, OPCIONES_TX);
    return this.vistaDetalle(id);
  }

  /** PUT: reemplaza todos los datos. Lo que las reglas no permiten cambiar según el momento es un 409 con su propio código. */
  async editar(actor: Actor, evaluacionId: string, dto: EvaluacionDto): Promise<EvaluacionTutorVista> {
    const datos = datosDe(dto);
    await this.prisma.$transaction(async (tx) => {
      const { evaluacion, preguntas } = await this.contexto(tx, actor.id, evaluacionId);
      const ahora = new Date();
      const tieneIntentos = (await tx.intentoEvaluacion.count({ where: { evaluacionId } })) > 0;
      const permisos = edicionPermitida(evaluacion, ahora, tieneIntentos);
      const motivo = motivoDe(dto.motivo, permisos.motivoObligatorio);
      const cambiaFechas =
        datos.fechaPublicacion.getTime() !== evaluacion.fechaPublicacion.getTime() ||
        datos.fechaApertura.getTime() !== evaluacion.fechaApertura.getTime() ||
        datos.fechaCierre.getTime() !== evaluacion.fechaCierre.getTime();
      if (cambiaFechas && !permisos.fechas) {
        throw conflicto('fechas-no-editables', 'Las fechas de una evaluación ya visible no se cambian aquí: es una reapertura o una extensión.');
      }
      if (cambiaFechas && evaluacion.estado === 'publicada' && datos.fechaCierre.getTime() <= ahora.getTime()) {
        throw solicitudIncorrecta('cierre-pasado', 'El cierre de una evaluación publicada debe ser posterior a este momento.');
      }
      const cambiaEstructura =
        datos.duracionMinutos !== evaluacion.duracionMinutos ||
        datos.navegacion !== evaluacion.navegacion ||
        datos.ordenAleatorioPreguntas !== evaluacion.ordenAleatorioPreguntas ||
        datos.ordenAleatorioOpciones !== evaluacion.ordenAleatorioOpciones;
      if (cambiaEstructura && !permisos.estructura) throw conflicto('estructura-no-editable', 'La evaluación ya tiene intentos: no se cambian la duración, la navegación ni el orden aleatorio.');
      if (datos.intentosMaximos < evaluacion.intentosMaximos && !permisos.bajarIntentos) throw conflicto('intentos-no-reducibles', 'La evaluación ya tiene intentos: no se pueden bajar los intentos permitidos.');
      // D-256: con las calificaciones publicadas no se dan intentos adicionales (cambiaría lo ya publicado).
      if (datos.intentosMaximos > evaluacion.intentosMaximos && evaluacion.calificacionesPublicadasEn) throw conflicto('calificaciones-publicadas', 'Las calificaciones ya están publicadas: no se pueden dar más intentos.');
      const antes = foto(evaluacion, preguntas);
      const despues = foto({ ...datos, estado: evaluacion.estado }, preguntas);
      if (camposCambiados(antes, despues).length === 0) return;
      await tx.evaluacion.update({ where: { id: evaluacionId }, data: { ...datos, ...(permisos.fechas ? { cierreVigente: datos.fechaCierre } : {}), version: { increment: 1 } } });
      await tx.versionEvaluacion.create({ data: { evaluacionId, version: evaluacion.version + 1, cambiadoPorId: actor.id, motivo, antes, despues } });
      await this.auditoria.registrar({ actorId: actor.id, accion: 'evaluacion.editada', recurso: 'evaluacion', recursoId: evaluacionId, valorAnterior: antes, valorNuevo: despues, motivo, direccionIp: actor.direccionIp }, tx);
    }, OPCIONES_TX);
    return this.vistaDetalle(evaluacionId);
  }

  /**
   * PUT de la lista ordenada de elementos: preguntas fijas y grupos al azar (la posición es el orden y se comparte, §11.13). Una
   * pregunta que ya estaba (fija o en un grupo) conserva su versión fijada (D-187); una nueva queda fijada a la versión actual del
   * banco. Un grupo con solo `temaId` se fija como lista con las preguntas no archivadas del tema (D-234). Con intentos no se cambia
   * nada (D-187, §11.3).
   */
  async definirPreguntas(actor: Actor, evaluacionId: string, dto: PreguntasEvaluacionDto): Promise<EvaluacionTutorVista> {
    const elementos = elementosDe(dto);
    for (const el of elementos) validarElemento(el);
    await this.prisma.$transaction(async (tx) => {
      const { evaluacion, preguntas: antesPreguntas } = await this.contexto(tx, actor.id, evaluacionId);
      if ((await tx.intentoEvaluacion.count({ where: { evaluacionId } })) > 0) throw conflicto('evaluacion-con-intentos', 'La evaluación ya tiene intentos: no se cambian sus preguntas ni sus puntos.');
      const motivo = motivoDe(dto.motivo, evaluacion.estado === 'publicada');
      if (evaluacion.estado === 'publicada' && elementos.length === 0) throw conflicto('sin-preguntas', 'Una evaluación publicada necesita al menos una pregunta.');
      const actuales = await tx.preguntaEvaluacion.findMany({ where: { evaluacionId }, select: { preguntaId: true, versionPreguntaId: true } });
      const fijada = new Map(actuales.map((a) => [a.preguntaId, a.versionPreguntaId]));

      // Lista de cada grupo: la que llega o, si solo llega el tema, las preguntas no archivadas del tema (D-234).
      const listas: string[][] = [];
      for (const el of elementos) {
        if (el.tipo === 'pregunta') {
          listas.push([]);
          continue;
        }
        if (el.temaId) {
          const tema = await tx.temaPregunta.findFirst({ where: { id: el.temaId, asignaturaId: evaluacion.asignaturaId }, select: { id: true } });
          if (!tema) throw solicitudIncorrecta('tema-invalido', 'El tema no existe o no es de esta asignatura.');
        }
        if (el.preguntaIds) {
          listas.push(el.preguntaIds);
        } else {
          const delTema = await tx.pregunta.findMany({ where: { temaId: el.temaId!, asignaturaId: evaluacion.asignaturaId, archivadaEn: null }, orderBy: [{ creadoEn: 'asc' }, { id: 'asc' }], select: { id: true } });
          listas.push(delTema.map((p) => p.id));
        }
      }
      const ids = elementos.flatMap((el, i) => (el.tipo === 'pregunta' ? [el.preguntaId!] : listas[i]!));
      if (new Set(ids).size !== ids.length) throw solicitudIncorrecta('pregunta-repetida', 'Una pregunta no puede aparecer dos veces en la evaluación.');
      const fallo = errorDeEstructura({
        fijas: elementos.filter((el) => el.tipo === 'pregunta').map((el) => ({ puntos: el.puntos })),
        grupos: elementos.flatMap((el, i) => (el.tipo === 'grupo' ? [{ cantidad: el.cantidad!, puntos: el.puntos, disponibles: listas[i]!.length }] : [])),
      });
      if (fallo) throw solicitudIncorrecta(fallo, MENSAJES_ESTRUCTURA[fallo]);

      const banco = await tx.pregunta.findMany({
        where: { id: { in: ids }, asignaturaId: evaluacion.asignaturaId },
        select: { id: true, archivadaEn: true, versionActual: true, versiones: { select: { id: true, numero: true } } },
      });
      const porId = new Map(banco.map((b) => [b.id, b]));
      const fijarVersion = (preguntaId: string) => {
        const b = porId.get(preguntaId);
        if (!b) throw solicitudIncorrecta('pregunta-invalida', 'Una de las preguntas no existe o no es de esta asignatura.');
        const yaEstaba = fijada.get(preguntaId);
        if (!yaEstaba && b.archivadaEn) throw conflicto('pregunta-archivada', 'Una pregunta archivada no se añade a una evaluación.');
        const versionPreguntaId = yaEstaba ?? b.versiones.find((v) => v.numero === b.versionActual)!.id;
        return { preguntaId, versionPreguntaId, version: b.versiones.find((v) => v.id === versionPreguntaId)!.numero };
      };
      const plan = elementos.map((el, i) =>
        el.tipo === 'pregunta'
          ? { tipo: 'pregunta' as const, orden: i + 1, ...fijarVersion(el.preguntaId!), puntos: el.puntos, obligatoria: el.obligatoria ?? false }
          : { tipo: 'grupo' as const, orden: i + 1, nombre: textoOpcional(el.nombre) ?? null, temaId: el.temaId ?? null, cantidad: el.cantidad!, puntos: el.puntos, obligatoria: el.obligatoria ?? false, preguntas: listas[i]!.map(fijarVersion) },
      );

      // Sin cambios no se reescriben filas (ni el orden, ni los puntos, ni la versión fijada, ni la lista de los grupos).
      const nueva: FotoEstructura = {
        preguntas: plan.flatMap((x) => (x.tipo === 'pregunta' ? [{ orden: x.orden, preguntaId: x.preguntaId, version: x.version, puntos: x.puntos, obligatoria: x.obligatoria }] : [])),
        grupos: plan.flatMap((x) => (x.tipo === 'grupo' ? [{ orden: x.orden, nombre: x.nombre, temaId: x.temaId, cantidad: x.cantidad, puntos: x.puntos, obligatoria: x.obligatoria, preguntas: x.preguntas.map((p) => ({ preguntaId: p.preguntaId, version: p.version })) }] : [])),
      };
      if (JSON.stringify(canonica(nueva)) === JSON.stringify(canonica(antesPreguntas))) return;

      await tx.preguntaEvaluacion.deleteMany({ where: { evaluacionId } });
      await tx.grupoAzarEvaluacion.deleteMany({ where: { evaluacionId } });
      const filas: Prisma.PreguntaEvaluacionCreateManyInput[] = [];
      for (const x of plan) {
        if (x.tipo === 'pregunta') {
          filas.push({ evaluacionId, preguntaId: x.preguntaId, versionPreguntaId: x.versionPreguntaId, orden: x.orden, puntos: x.puntos, obligatoria: x.obligatoria });
          continue;
        }
        const g = await tx.grupoAzarEvaluacion.create({
          data: { evaluacionId, orden: x.orden, nombre: x.nombre, temaId: x.temaId, cantidad: x.cantidad, puntos: x.puntos, obligatoria: x.obligatoria },
          select: { id: true },
        });
        for (const p of x.preguntas) filas.push({ evaluacionId, preguntaId: p.preguntaId, versionPreguntaId: p.versionPreguntaId, grupoId: g.id });
      }
      if (filas.length) await tx.preguntaEvaluacion.createMany({ data: filas });
      const nuevas = await this.fotoDePreguntas(tx, evaluacionId);
      const antes = foto(evaluacion, antesPreguntas);
      const despues = foto(evaluacion, nuevas);
      if (camposCambiados(antes, despues).length === 0) return;
      await tx.evaluacion.update({ where: { id: evaluacionId }, data: { version: { increment: 1 } } });
      await tx.versionEvaluacion.create({ data: { evaluacionId, version: evaluacion.version + 1, cambiadoPorId: actor.id, motivo, antes, despues } });
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'evaluacion.preguntas_actualizadas', recurso: 'evaluacion', recursoId: evaluacionId, valorAnterior: { preguntas: antes.preguntas, grupos: antes.grupos }, valorNuevo: { preguntas: despues.preguntas, grupos: despues.grupos }, motivo, direccionIp: actor.direccionIp },
        tx,
      );
    }, OPCIONES_TX);
    return this.vistaDetalle(evaluacionId);
  }

  /** D-187: «Actualizar a la última versión» de una pregunta, solo mientras la evaluación no tenga intentos. */
  async actualizarVersion(actor: Actor, evaluacionId: string, preguntaEvaluacionId: string, motivoEntrada?: string | null): Promise<EvaluacionTutorVista> {
    await this.prisma.$transaction(async (tx) => {
      const { evaluacion, preguntas: antesPreguntas } = await this.contexto(tx, actor.id, evaluacionId);
      if ((await tx.intentoEvaluacion.count({ where: { evaluacionId } })) > 0) throw conflicto('evaluacion-con-intentos', 'La evaluación ya tiene intentos: sus preguntas quedan fijadas a la versión usada.');
      const motivo = motivoDe(motivoEntrada, evaluacion.estado === 'publicada');
      const pe = await tx.preguntaEvaluacion.findFirst({ where: { id: preguntaEvaluacionId, evaluacionId }, select: { id: true, preguntaId: true, versionPregunta: { select: { numero: true } } } });
      if (!pe) throw noEncontrado('La pregunta de la evaluación no existe.');
      const ultima = await tx.pregunta.findUniqueOrThrow({ where: { id: pe.preguntaId }, select: { versionActual: true, versiones: { select: { id: true, numero: true } } } });
      if (pe.versionPregunta.numero === ultima.versionActual) throw conflicto('ya-actualizada', 'La pregunta ya usa la última versión.');
      await tx.preguntaEvaluacion.update({ where: { id: pe.id }, data: { versionPreguntaId: ultima.versiones.find((v) => v.numero === ultima.versionActual)!.id } });
      const antes = foto(evaluacion, antesPreguntas);
      const despues = foto(evaluacion, await this.fotoDePreguntas(tx, evaluacionId));
      await tx.evaluacion.update({ where: { id: evaluacionId }, data: { version: { increment: 1 } } });
      await tx.versionEvaluacion.create({ data: { evaluacionId, version: evaluacion.version + 1, cambiadoPorId: actor.id, motivo, antes, despues } });
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'evaluacion.pregunta_actualizada', recurso: 'evaluacion', recursoId: evaluacionId, valorAnterior: { preguntaId: pe.preguntaId, version: pe.versionPregunta.numero }, valorNuevo: { preguntaId: pe.preguntaId, version: ultima.versionActual }, motivo, direccionIp: actor.direccionIp },
        tx,
      );
    }, OPCIONES_TX);
    return this.vistaDetalle(evaluacionId);
  }

  /** D-189: borrador → publicada. Visible desde su fecha de publicación; no se publica sin preguntas ni con el cierre ya pasado (como D-157). */
  async publicar(actor: Actor, evaluacionId: string): Promise<EvaluacionTutorVista> {
    await this.prisma.$transaction(async (tx) => {
      const { evaluacion, preguntas } = await this.contexto(tx, actor.id, evaluacionId);
      const ahora = new Date();
      if (evaluacion.estado !== 'borrador') throw conflicto('ya-publicada', 'La evaluación ya está publicada.');
      if (preguntas.preguntas.length + preguntas.grupos.length === 0) throw conflicto('sin-preguntas', 'Añade al menos una pregunta antes de publicar.');
      if (evaluacion.fechaCierre.getTime() <= ahora.getTime()) throw conflicto('cierre-pasado', 'El cierre ya pasó: corrige las fechas antes de publicar.');
      const { count } = await tx.evaluacion.updateMany({ where: { id: evaluacionId, estado: 'borrador' }, data: { estado: 'publicada', version: { increment: 1 } } });
      if (count !== 1) throw conflicto('ya-publicada', 'La evaluación ya está publicada.');
      const ciclo = await this.cicloDePublicacion(tx, evaluacionId);
      await tx.cambioDisponibilidadEvaluacion.create({ data: { evaluacionId, tipo: 'publicada', ciclo, efectivoEn: ahora, origen: 'usuario', actorId: actor.id } });
      if (evaluacion.fechaApertura.getTime() <= ahora.getTime()) {
        await tx.cambioDisponibilidadEvaluacion.create({ data: { evaluacionId, tipo: 'abierta', ciclo, efectivoEn: ahora, origen: 'sistema' } });
      }
      await tx.versionEvaluacion.create({ data: { evaluacionId, version: evaluacion.version + 1, cambiadoPorId: actor.id, antes: foto(evaluacion, preguntas), despues: foto({ ...evaluacion, estado: 'publicada' }, preguntas) } });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'evaluacion.publicada',
          recurso: 'evaluacion',
          recursoId: evaluacionId,
          valorAnterior: { estado: 'borrador' },
          valorNuevo: { estado: 'publicada', fechaPublicacion: evaluacion.fechaPublicacion.toISOString(), fechaApertura: evaluacion.fechaApertura.toISOString(), fechaCierre: evaluacion.fechaCierre.toISOString() },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      // Módulo 14 (§14.2): aviso a los estudiantes del curso. Una clave por ciclo de publicación; sin fechas ni contenido (D-297).
      await this.notificaciones.emitir({ tipo: 'evaluacion_publicada', claveEvento: `evaluacion.publicada:${evaluacionId}:${ciclo}`, recurso: 'evaluacion', recursoId: evaluacionId, datos: { evaluacionId } }, tx);
    }, OPCIONES_TX);
    return this.vistaDetalle(evaluacionId);
  }

  /** Como D-142: la publicación solo se retira antes de que sea visible, sin intentos y con motivo. */
  async retirarPublicacion(actor: Actor, evaluacionId: string, motivoEntrada: string): Promise<EvaluacionTutorVista> {
    const motivo = motivoDe(motivoEntrada, true);
    await this.prisma.$transaction(async (tx) => {
      const { evaluacion, preguntas } = await this.contexto(tx, actor.id, evaluacionId);
      const ahora = new Date();
      if (evaluacion.estado !== 'publicada') throw conflicto('no-publicada', 'La evaluación no está publicada.');
      if ((await tx.intentoEvaluacion.count({ where: { evaluacionId } })) > 0) throw conflicto('evaluacion-con-intentos', 'La evaluación ya tiene intentos: la publicación no se retira.');
      if (evaluacion.fechaPublicacion.getTime() <= ahora.getTime() + MARGEN_RETIRO_MS) throw conflicto('ya-visible', 'La evaluación ya es visible o está por serlo: la publicación no se puede retirar.');
      const { count } = await tx.evaluacion.updateMany({ where: { id: evaluacionId, estado: 'publicada' }, data: { estado: 'borrador', version: { increment: 1 } } });
      if (count !== 1) throw conflicto('no-publicada', 'La evaluación no está publicada.');
      const ciclo = (await tx.cambioDisponibilidadEvaluacion.findFirst({ where: { evaluacionId }, orderBy: [{ ciclo: 'desc' }], select: { ciclo: true } }))?.ciclo ?? 1;
      await tx.cambioDisponibilidadEvaluacion.create({ data: { evaluacionId, tipo: 'publicacion_retirada', ciclo, efectivoEn: ahora, origen: 'usuario', actorId: actor.id, motivo } });
      await tx.versionEvaluacion.create({ data: { evaluacionId, version: evaluacion.version + 1, cambiadoPorId: actor.id, motivo, antes: foto(evaluacion, preguntas), despues: foto({ ...evaluacion, estado: 'borrador' }, preguntas) } });
      await this.auditoria.registrar({ actorId: actor.id, accion: 'evaluacion.publicacion_retirada', recurso: 'evaluacion', recursoId: evaluacionId, valorAnterior: { estado: 'publicada' }, valorNuevo: { estado: 'borrador' }, motivo, direccionIp: actor.direccionIp }, tx);
    }, OPCIONES_TX);
    return this.vistaDetalle(evaluacionId);
  }

  /**
   * D-250…D-252: invalida la evaluación (irreversible). Solo el tutor que alcanza la asignatura, con el curso En curso o Finalizado, la
   * evaluación visible y sin calificaciones publicadas. En una sola transacción (evaluación FOR UPDATE) cierra los intentos en curso con lo
   * guardado (origen `invalidacion`), cancela las solicitudes de plazo pendientes (origen sistema) y deja la versión y la auditoría. Después
   * la evaluación es de solo lectura; las calificaciones ya registradas no se tocan.
   */
  async invalidar(actor: Actor, evaluacionId: string, motivoEntrada: string, ahora: Date = new Date()): Promise<EvaluacionTutorVista> {
    const motivo = textoOpcional(motivoEntrada) ?? '';
    if (motivo.length < 3 || motivo.length > 2000) throw solicitudIncorrecta('motivo-obligatorio', 'Escribe el motivo de la invalidación (de 3 a 2000 caracteres).');
    await this.prisma.$transaction(async (tx) => {
      const { evaluacion, preguntas } = await this.contexto(tx, actor.id, evaluacionId, 'invalidacion');
      if (evaluacion.invalidadaEn) throw conflicto('evaluacion-invalidada', 'La evaluación ya está invalidada.');
      if (!visibleParaEstudiante(evaluacion, ahora)) throw conflicto('evaluacion-no-visible', 'La evaluación todavía no es visible: no hay nada que invalidar.');
      if (evaluacion.calificacionesPublicadasEn) throw conflicto('calificaciones-publicadas', 'Las calificaciones ya están publicadas: la evaluación no se puede invalidar.');
      const enCurso = await tx.intentoEvaluacion.findMany({ where: { evaluacionId, estado: 'en_curso' }, select: { id: true }, orderBy: { id: 'asc' } });
      let intentosCerrados = 0;
      for (const { id } of enCurso) {
        await tx.$queryRaw`SELECT id FROM intentos_evaluacion WHERE id = ${id} FOR UPDATE`;
        const i = await tx.intentoEvaluacion.findUnique({ where: { id }, select: { estado: true, limiteEn: true } });
        if (!i || i.estado !== 'en_curso') continue;
        await finalizarIntento(tx, this.auditoria, id, new Date(Math.min(ahora.getTime(), i.limiteEn.getTime())), 'invalidacion', { id: actor.id, direccionIp: actor.direccionIp }, motivo);
        intentosCerrados += 1;
      }
      const solicitudesCanceladas = await cancelarPendientesPorSistema(tx, this.auditoria, { evaluacionId }, ahora, { actorId: actor.id, direccionIp: actor.direccionIp, razon: 'La evaluación fue invalidada' });
      await tx.evaluacion.update({ where: { id: evaluacionId }, data: { invalidadaEn: ahora, invalidadaPorId: actor.id, motivoInvalidacion: motivo, version: { increment: 1 } } });
      const antes = foto(evaluacion, preguntas);
      const despues = { ...foto(evaluacion, preguntas), invalidadaEn: ahora.toISOString(), motivoInvalidacion: motivo };
      await tx.versionEvaluacion.create({ data: { evaluacionId, version: evaluacion.version + 1, cambiadoPorId: actor.id, motivo, antes, despues } });
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'evaluacion.invalidada', recurso: 'evaluacion', recursoId: evaluacionId, valorAnterior: { invalidada: false }, valorNuevo: { invalidada: true, invalidadaEn: ahora.toISOString(), intentosCerrados, solicitudesCanceladas }, motivo, direccionIp: actor.direccionIp },
        tx,
      );
      // Módulo 14 (D-202, D-252): aviso a los estudiantes del curso, en la misma transacción. Sin motivo ni datos sensibles (D-297).
      await this.notificaciones.emitir({ tipo: 'evaluacion_invalidada', claveEvento: `evaluacion.invalidada:${evaluacionId}`, recurso: 'evaluacion', recursoId: evaluacionId, datos: { evaluacionId } }, tx);
      // D-398: invalidar libera puntos del plan (queda «Sin calcular» hasta reasignarlos): el riesgo se recalcula en esta misma transacción.
      await recalcularRiesgo(tx, { asignaturaId: evaluacion.asignaturaId });
    }, OPCIONES_TX);
    return this.vistaDetalle(evaluacionId, ahora);
  }

  /** Solo un borrador que nunca se publicó y sin intentos (como D-157). Devuelve las evaluaciones que quedan en la asignatura. */
  async borrar(actor: Actor, evaluacionId: string): Promise<EvaluacionesDeAsignaturaVista> {
    const asignaturaId = await this.prisma.$transaction(async (tx) => {
      const { evaluacion, preguntas } = await this.contexto(tx, actor.id, evaluacionId);
      if (evaluacion.estado !== 'borrador') throw conflicto('solo-borrador', 'Solo se borra un borrador.');
      if ((await tx.cambioDisponibilidadEvaluacion.count({ where: { evaluacionId } })) > 0 || (await tx.intentoEvaluacion.count({ where: { evaluacionId } })) > 0) {
        throw conflicto('evaluacion-con-historial', 'La evaluación estuvo publicada: no se borra para conservar el historial.');
      }
      // D-277: una evaluación con ponderación (vigente o retirada) no se borra.
      if ((await tx.ponderacion.count({ where: { evaluacionId } })) > 0) throw conflicto('elemento-ponderado', 'La evaluación tiene ponderación en el plan de calificación: no se borra.');
      // Se borra el recurso: el programa se guarda antes para la auditoría (D-327).
      const programaId = await this.auditoria.resolverPrograma('evaluacion', evaluacionId, tx);
      try {
        await tx.preguntaEvaluacion.deleteMany({ where: { evaluacionId } });
        await tx.grupoAzarEvaluacion.deleteMany({ where: { evaluacionId } });
        await tx.versionEvaluacion.deleteMany({ where: { evaluacionId } });
        await tx.evaluacion.delete({ where: { id: evaluacionId } });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') throw conflicto('elemento-ponderado', 'La evaluación tiene ponderación en el plan de calificación: no se borra.');
        throw error;
      }
      await this.auditoria.registrar({ actorId: actor.id, accion: 'evaluacion.borrada', recurso: 'evaluacion', recursoId: evaluacionId, programaId, valorAnterior: foto(evaluacion, preguntas), direccionIp: actor.direccionIp }, tx);
      return evaluacion.asignaturaId;
    }, OPCIONES_TX);
    return this.deAsignaturaParaTutor(actor.id, asignaturaId);
  }

  // ================================================================================ contexto y auxiliares

  /** Convocatoria FOR SHARE → alcance → evaluación FOR UPDATE; devuelve la evaluación releída ya bloqueada y la foto de sus preguntas. */
  private async contexto(tx: Tx, usuarioId: string, evaluacionId: string, modo: 'edicion' | 'invalidacion' = 'edicion') {
    const previo = await tx.evaluacion.findUnique({ where: { id: evaluacionId }, select: { asignaturaId: true, asignatura: { select: { curso: { select: { convocatoriaId: true } } } } } });
    if (!previo) throw noEncontrado('La evaluación no existe.');
    if (modo === 'edicion') await exigirGestion(tx, usuarioId, previo.asignaturaId, 'La evaluación no existe.');
    else {
      // D-250: invalidar es de quien califica: tutor con alcance y curso En curso o Finalizado (404 si no alcanza o Cancelado; 409 si es de consulta).
      const estado = await leerEstadoBloqueando(tx, previo.asignatura.curso.convocatoriaId);
      if (gestionCalificaciones(estado) === 'sin_acceso' || !(await tutorAlcanzaAsignatura(tx, usuarioId, previo.asignaturaId))) throw noEncontrado('La evaluación no existe.');
      if (gestionCalificaciones(estado) !== 'gestion') throw errorSoloLectura(estado);
    }
    await tx.$queryRaw`SELECT id FROM evaluaciones WHERE id = ${evaluacionId} FOR UPDATE`;
    await asignaturaCongelada(tx, previo.asignaturaId);
    const evaluacion = await tx.evaluacion.findUnique({
      where: { id: evaluacionId },
      select: {
        id: true,
        asignaturaId: true,
        titulo: true,
        instrucciones: true,
        estado: true,
        fechaPublicacion: true,
        fechaApertura: true,
        fechaCierre: true,
        cierreVigente: true,
        duracionMinutos: true,
        intentosMaximos: true,
        navegacion: true,
        ordenAleatorioPreguntas: true,
        ordenAleatorioOpciones: true,
        verRespuestas: true,
        verAciertos: true,
        verCorrectas: true,
        version: true,
        calificacionesPublicadasEn: true,
        invalidadaEn: true,
      },
    });
    if (!evaluacion) throw noEncontrado('La evaluación no existe.');
    // D-250: una evaluación invalidada es de solo lectura.
    if (modo === 'edicion' && evaluacion.invalidadaEn) throw conflicto('evaluacion-invalidada', 'La evaluación está invalidada: es de solo lectura.');
    return { evaluacion, preguntas: await this.fotoDePreguntas(tx, evaluacionId) };
  }

  private async fotoDePreguntas(tx: Tx, evaluacionId: string): Promise<FotoEstructura> {
    const filas = await tx.preguntaEvaluacion.findMany({
      where: { evaluacionId },
      orderBy: [{ orden: 'asc' }, { id: 'asc' }],
      select: { preguntaId: true, orden: true, puntos: true, obligatoria: true, grupoId: true, versionPregunta: { select: { numero: true } } },
    });
    const grupos = await tx.grupoAzarEvaluacion.findMany({ where: { evaluacionId }, orderBy: { orden: 'asc' }, select: { id: true, orden: true, nombre: true, temaId: true, cantidad: true, puntos: true, obligatoria: true } });
    return {
      preguntas: filas.filter((f) => f.grupoId === null).map((f) => ({ orden: f.orden!, preguntaId: f.preguntaId, version: f.versionPregunta.numero, puntos: num(f.puntos), obligatoria: f.obligatoria })),
      grupos: grupos.map((g) => ({
        orden: g.orden,
        nombre: g.nombre,
        temaId: g.temaId,
        cantidad: g.cantidad,
        puntos: num(g.puntos),
        obligatoria: g.obligatoria,
        preguntas: filas.filter((f) => f.grupoId === g.id).map((f) => ({ preguntaId: f.preguntaId, version: f.versionPregunta.numero })),
      })),
    };
  }

  private async cicloDePublicacion(tx: Tx, evaluacionId: string): Promise<number> {
    const ultimo = await tx.cambioDisponibilidadEvaluacion.findFirst({ where: { evaluacionId }, orderBy: [{ ciclo: 'desc' }, { efectivoEn: 'desc' }], select: { ciclo: true, tipo: true } });
    if (!ultimo) return 1;
    return ultimo.tipo === 'publicacion_retirada' ? ultimo.ciclo + 1 : ultimo.ciclo;
  }

  /** Tutor con alcance, o administración (con su alcance de programas, también con el curso Cancelado). Si no, 404. */
  async exigirAcceso(quien: QuienConsulta, evaluacionId: string): Promise<void> {
    const e = await this.prisma.evaluacion.findUnique({
      where: { id: evaluacionId },
      select: { asignaturaId: true, asignatura: { select: { curso: { select: { convocatoria: { select: { estado: true, programaId: true } } } } } } },
    });
    const noExiste = () => noEncontrado('La evaluación no existe.');
    if (!e) throw noExiste();
    const conv = e.asignatura.curso.convocatoria;
    if (quien.tipo === 'tutor') {
      if (conv.estado === 'cancelada' || !(await tutorAlcanzaAsignatura(this.prisma, quien.usuarioId, e.asignaturaId))) throw noExiste();
    } else if (quien.programas && !quien.programas.includes(conv.programaId)) {
      throw noExiste();
    }
  }

  private intentoResumen(
    i: {
      id: string;
      matriculaId: string;
      numero: number;
      estado: 'en_curso' | 'finalizado';
      iniciadoEn: Date;
      limiteEn: Date;
      finalizadoEn: Date | null;
      origenFin: OrigenFin | null;
      puntosObtenidos: Prisma.Decimal | null;
      puntosPosibles: Prisma.Decimal;
      notaAutomatica: Prisma.Decimal | null;
      pendienteRevision: boolean;
      estudiante: { nombres: string; apellidos: string; correo: string };
      preguntas: FilaPuntos[];
    },
    ahora: Date,
    cuenta: boolean,
    respondidas: number,
  ): IntentoResumenTutorVista {
    // Solo un intento finalizado tiene puntos efectivos: uno en curso aún no tiene nada que revisar.
    const resumen = i.estado === 'finalizado' ? resumenDeIntento(i.preguntas) : null;
    return {
      id: i.id,
      matriculaId: i.matriculaId,
      estudiante: persona(i.estudiante),
      numero: i.numero,
      estado: i.estado,
      iniciadoEn: fechaHoraVista(i.iniciadoEn),
      limiteEn: fechaHoraVista(i.limiteEn),
      finalizadoEn: i.finalizadoEn ? fechaHoraVista(i.finalizadoEn) : null,
      origenFin: i.origenFin,
      puntosObtenidos: i.puntosObtenidos === null ? null : num(i.puntosObtenidos),
      puntosPosibles: num(i.puntosPosibles),
      notaAutomatica: i.notaAutomatica === null ? null : num(i.notaAutomatica),
      pendienteRevision: i.pendienteRevision,
      puntosEfectivos: resumen ? resumen.obtenidos : null,
      pendientes: resumen ? resumen.pendientes : null,
      notaFinal: resumen ? resumen.notaFinal : null,
      cuenta,
      vencido: i.estado === 'en_curso' && intentoVencido(i.limiteEn, ahora),
      respondidas,
      totalPreguntas: i.preguntas.length,
    };
  }

  // ================================================================================ vistas

  private async resumenes(donde: Prisma.EvaluacionWhereInput, convocatoriaId: string, estado: EstadoConvocatoria, ahora: Date): Promise<EvaluacionResumenVista[]> {
    const filas = await this.prisma.evaluacion.findMany({ where: donde, select: seleccionResumen, orderBy: [{ fechaApertura: 'asc' }, { id: 'asc' }] });
    const esperados = await this.prisma.matricula.count({ where: { convocatoriaId, estado: matriculasVisibles(estadoDeCurso(estado)) } });
    return filas.map((f) => this.resumen(f, esperados, ahora));
  }

  private resumen(f: FilaResumen, esperados: number, ahora: Date): EvaluacionResumenVista {
    return {
      id: f.id,
      titulo: f.titulo,
      estado: f.estado,
      disponibilidad: disponibilidadEvaluacion(f, ahora),
      fechaPublicacion: fechaHoraVista(f.fechaPublicacion),
      fechaApertura: fechaHoraVista(f.fechaApertura),
      fechaCierre: fechaHoraVista(f.fechaCierre),
      cierreVigente: fechaHoraVista(f.cierreVigente),
      duracionMinutos: f.duracionMinutos,
      intentosMaximos: f.intentosMaximos,
      navegacion: f.navegacion,
      version: f.version,
      ...totalesDeEvaluacion({ fijas: f.preguntas.map((p) => ({ puntos: num(p.puntos) })), grupos: f.grupos.map((g) => ({ cantidad: g.cantidad, puntos: num(g.puntos) })) }),
      rindieron: new Set(f.intentos.map((i) => i.matriculaId)).size,
      esperados,
    };
  }

  /** `consulta`: administrador y coordinador solo consultan (D-182, D-204): solo lectura y ningún permiso. */
  private async vistaDetalle(evaluacionId: string, ahora: Date = new Date(), consulta = false): Promise<EvaluacionTutorVista> {
    const f = await this.prisma.evaluacion.findUnique({ where: { id: evaluacionId }, select: seleccionDetalle });
    if (!f) throw noEncontrado('La evaluación no existe.');
    const conv = f.asignatura.curso.convocatoria;
    const [esperados, totalIntentos] = await Promise.all([
      this.prisma.matricula.count({ where: { convocatoriaId: conv.id, estado: matriculasVisibles(estadoDeCurso(conv.estado)) } }),
      this.prisma.intentoEvaluacion.count({ where: { evaluacionId } }),
    ]);
    const base = this.resumen(f, esperados, ahora);
    const invalidada = f.invalidadaEn !== null;
    const gestion = !consulta && !invalidada && gestionEvaluaciones(conv.estado) === 'gestion';
    const edicion = edicionPermitida(f, ahora, totalIntentos > 0);
    const avisos: string[] = [];
    if (estadoDeCurso(conv.estado) === 'en_preparacion' && f.estado === 'publicada') avisos.push('El curso aún no ha comenzado: la evaluación es visible, pero todavía no se puede rendir.');
    if ([...f.preguntas, ...f.grupos.flatMap((g) => g.preguntas)].some((p) => p.versionPregunta.pregunta.archivadaEn)) avisos.push('Alguna pregunta está archivada en el banco: la evaluación la conserva.');
    const preguntaDe = (p: (typeof f.grupos)[number]['preguntas'][number]): PreguntaDeGrupoVista => ({
      id: p.id,
      preguntaId: p.preguntaId,
      tipo: p.versionPregunta.tipo,
      version: p.versionPregunta.numero,
      versionActualDelBanco: p.versionPregunta.pregunta.versionActual,
      desactualizada: p.versionPregunta.numero !== p.versionPregunta.pregunta.versionActual,
      archivada: p.versionPregunta.pregunta.archivadaEn !== null,
      enunciado: p.versionPregunta.enunciado,
      opciones: p.versionPregunta.opciones,
      adjuntos: configAdjuntos(p.versionPregunta),
      respuestaModelo: p.versionPregunta.respuestaModelo,
    });
    const preguntas: PreguntaDeEvaluacionVista[] = f.preguntas.map((p) => ({ ...preguntaDe(p), orden: p.orden!, puntos: num(p.puntos), obligatoria: p.obligatoria }));
    const grupos: GrupoDeEvaluacionVista[] = f.grupos.map((g) => ({
      id: g.id,
      orden: g.orden,
      nombre: g.nombre,
      tema: g.tema,
      cantidad: g.cantidad,
      puntos: num(g.puntos),
      obligatoria: g.obligatoria,
      preguntas: g.preguntas.map(preguntaDe),
    }));
    return {
      ...base,
      asignatura: { id: f.asignatura.id, nombre: f.asignatura.nombre },
      curso: resumenDeCurso(f.asignatura.curso.id, f.asignatura.curso.nombre, conv.estado),
      soloLectura: !gestion,
      instrucciones: f.instrucciones,
      ordenAleatorioPreguntas: f.ordenAleatorioPreguntas,
      ordenAleatorioOpciones: f.ordenAleatorioOpciones,
      verRespuestas: f.verRespuestas,
      verAciertos: f.verAciertos,
      verCorrectas: f.verCorrectas,
      preguntas,
      grupos,
      creadoPor: persona(f.creadoPor),
      creadoEn: f.creadoEn.toISOString(),
      actualizadaEn: fechaHoraVista(f.actualizadoEn),
      calificacionesPublicadasEn: f.calificacionesPublicadasEn ? fechaHoraVista(f.calificacionesPublicadasEn) : null,
      invalidada: f.invalidadaEn ? { en: fechaHoraVista(f.invalidadaEn), motivo: f.motivoInvalidacion!, por: persona(f.invalidadaPor!) } : null,
      sustituyeA: f.sustituyeA,
      sustituidaPor: f.sustituidaPor,
      permisos: {
        gestion,
        libre: gestion && edicion.libre,
        motivoObligatorio: gestion && edicion.motivoObligatorio,
        fechas: gestion && edicion.fechas,
        estructura: gestion && edicion.estructura,
        bajarIntentos: gestion && edicion.bajarIntentos,
        publicar: gestion && f.estado === 'borrador',
        retirarPublicacion: gestion && f.estado === 'publicada' && totalIntentos === 0 && f.fechaPublicacion.getTime() > ahora.getTime() + MARGEN_RETIRO_MS,
        borrar: gestion && f.estado === 'borrador' && f.cambios.length === 0 && totalIntentos === 0,
        actualizarVersiones: gestion && totalIntentos === 0,
        invalidar: !consulta && !invalidada && gestionCalificaciones(conv.estado) === 'gestion' && visibleParaEstudiante(f, ahora) && f.calificacionesPublicadasEn === null,
        sustituir: !consulta && invalidada && f.sustituidaPor === null && gestionEvaluaciones(conv.estado) === 'gestion',
      },
      avisos,
      totalIntentos,
      historial: f.versiones.map((v) => ({ version: v.version, cambiadoEn: fechaHoraVista(v.cambiadoEn), cambiadoPor: persona(v.cambiadoPor), motivo: v.motivo, campos: camposCambiados(v.antes, v.despues) })),
      registroDisponibilidad: f.cambios.map((c) => ({
        tipo: c.tipo,
        ciclo: c.ciclo,
        efectivoEn: fechaHoraVista(c.efectivoEn),
        registradoEn: c.registradoEn.toISOString(),
        origen: c.origen,
        actor: c.actor ? persona(c.actor) : null,
        motivo: c.motivo,
      })),
    };
  }
}

import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ArchivosService, type ArchivoPreparado, type ArchivoRecibido } from '../archivos/archivos.service.js';
import { FORMATOS_ENTREGA } from '../archivos/validacion.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { asignaturaCongelada } from '../calificaciones/congelada.js';
import { etiquetaZona, instanteEnZona } from '../comun/zona-horaria.js';
import { cursosDeTutor, tutorAlcanzaAsignatura } from '../cursos/alcance-tutor.js';
import { ETIQUETA_ESTADO_CURSO, estadoDeCurso } from '../cursos/estado.js';
import { leerEstadoBloqueando } from '../cursos/estructura.js';
import { matriculasVisibles } from '../cursos/tutores.service.js';
import { Prisma, type EstadoConvocatoria } from '../generated/prisma/client.js';
import { conflicto, noEncontrado, solicitudIncorrecta, textoObligatorio, textoOpcional } from '../institucional/comun.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Actor } from '../usuarios/usuarios.service.js';
import { MAX_ADJUNTOS, type ActividadDto } from './dto.js';
import {
  disponibilidad,
  edicionPermitida,
  gestionActividades,
  type Disponibilidad,
  type EstadoActividad,
  type ModalidadActividad,
} from './reglas.js';
import { fechaHoraVista, persona, resumenDeCurso, type AdjuntoVista, type ConjuntoResumen, type CursoResumenActividades, type FechaHoraVista } from './vistas.js';

type Tx = Prisma.TransactionClient;

/** Tiempo máximo de las transacciones que bloquean (los bloqueos esperan en cola). */
export const OPCIONES_TX = { timeout: 15_000 };
/** La publicación solo se retira si falta más que esto para que sea visible. */
const MARGEN_RETIRO_MS = 60_000;

// ------------------------------------------------------------------------------- vistas

export interface ActividadResumenVista {
  id: string;
  titulo: string;
  estado: EstadoActividad;
  disponibilidad: Disponibilidad;
  fechaPublicacion: FechaHoraVista;
  /** Vencimiento original (D-135); no cambia tras publicar. */
  fechaVencimiento: FechaHoraVista;
  /** Plazo general vigente (fase C): el original o el que dejó la última extensión o reapertura «para todos». */
  vencimientoVigente: FechaHoraVista;
  intentosMaximos: number;
  modalidad: ModalidadActividad;
  conjunto: ConjuntoResumen | null;
  version: number;
  totalAdjuntos: number;
  /** Sujetos (estudiantes o grupos) con al menos un intento. */
  entregaron: number;
  /** Sujetos que deben entregar: matrículas del curso (individual) o grupos sin archivar del conjunto (grupal). */
  esperados: number;
}

export interface PermisosActividadVista {
  /** Hay gestión (curso En preparación o En curso, D-140). */
  gestion: boolean;
  /** Antes de ser visible todo se edita (D-143). */
  libre: boolean;
  motivoObligatorio: boolean;
  fechas: boolean;
  modalidadYConjunto: boolean;
  bajarIntentos: boolean;
  publicar: boolean;
  retirarPublicacion: boolean;
  borrar: boolean;
}

export interface VersionVista {
  version: number;
  cambiadoEn: FechaHoraVista;
  cambiadoPor: string;
  motivo: string | null;
  /** Nombres de los datos que cambiaron en esa versión. */
  campos: string[];
}

export interface CambioDisponibilidadVista {
  tipo: 'publicada' | 'abierta' | 'cerrada' | 'publicacion_retirada' | 'reabierta' | 'extendida';
  ciclo: number;
  efectivoEn: FechaHoraVista;
  registradoEn: string;
  origen: 'sistema' | 'usuario';
  actor: string | null;
  motivo: string | null;
}

export interface ActividadTutorVista extends ActividadResumenVista {
  asignatura: { id: string; nombre: string };
  curso: CursoResumenActividades;
  soloLectura: boolean;
  descripcion: string | null;
  instrucciones: string | null;
  creadoPor: string;
  creadoEn: string;
  actualizadaEn: FechaHoraVista;
  adjuntos: AdjuntoVista[];
  permisos: PermisosActividadVista;
  /** D-148, D-155 y fechas fuera del curso: solo avisos. */
  avisos: string[];
  totalIntentos: number;
  historial: VersionVista[];
  registroDisponibilidad: CambioDisponibilidadVista[];
}

export interface ActividadesDeAsignaturaVista {
  asignatura: { id: string; nombre: string };
  curso: CursoResumenActividades;
  soloLectura: boolean;
  actividades: ActividadResumenVista[];
  /** Conjuntos de grupos que se pueden elegir al crear o editar (sin archivados, D-155). */
  conjuntosDisponibles: { id: string; nombre: string }[];
}

export interface ActividadesDeCursoVista {
  curso: CursoResumenActividades;
  asignaturas: { id: string; nombre: string; actividades: ActividadResumenVista[] }[];
}

export interface TutorActividadesIndice {
  cursos: (CursoResumenActividades & {
    soloLectura: boolean;
    asignaturas: { id: string; nombre: string; totalActividades: number; totalPublicadas: number }[];
  })[];
}

// ------------------------------------------------------------------------------- selección y utilidades

const seleccionResumen = {
  id: true,
  titulo: true,
  estado: true,
  fechaPublicacion: true,
  fechaVencimiento: true,
  vencimientoVigente: true,
  intentosMaximos: true,
  modalidad: true,
  version: true,
  asignaturaId: true,
  conjunto: { select: { id: true, nombre: true, archivadoEn: true, grupos: { where: { archivadoEn: null }, select: { id: true } } } },
  adjuntos: { where: { vigente: true }, select: { id: true } },
  entregas: { where: { intentos: { some: {} } }, select: { matriculaId: true, grupoId: true } },
} as const satisfies Prisma.ActividadSelect;

const seleccionDetalle = {
  ...seleccionResumen,
  descripcion: true,
  instrucciones: true,
  creadoEn: true,
  actualizadoEn: true,
  creadoPor: { select: { nombres: true, apellidos: true } },
  asignatura: {
    select: {
      id: true,
      nombre: true,
      curso: { select: { id: true, nombre: true, convocatoria: { select: { id: true, estado: true, programaId: true, fechaInicio: true, fechaFin: true } } } },
    },
  },
  adjuntos: {
    orderBy: [{ creadoEn: 'asc' }, { id: 'asc' }],
    select: { vigente: true, creadoEn: true, retiradoEn: true, archivo: { select: { id: true, nombreOriginal: true, formato: true, tipoMime: true, tamano: true } } },
  },
  versiones: {
    orderBy: { version: 'desc' },
    select: { version: true, cambiadoEn: true, motivo: true, antes: true, despues: true, cambiadoPor: { select: { nombres: true, apellidos: true } } },
  },
  cambios: {
    orderBy: [{ efectivoEn: 'asc' }, { id: 'asc' }],
    select: { tipo: true, ciclo: true, efectivoEn: true, registradoEn: true, origen: true, motivo: true, actor: { select: { nombres: true, apellidos: true } } },
  },
} as const satisfies Prisma.ActividadSelect;

type FilaResumen = Prisma.ActividadGetPayload<{ select: typeof seleccionResumen }>;
type FilaDetalle = Prisma.ActividadGetPayload<{ select: typeof seleccionDetalle }>;

/** Foto de una actividad para el historial de versiones. */
export function foto(a: { titulo: string; descripcion: string | null; instrucciones: string | null; fechaPublicacion: Date; fechaVencimiento: Date; intentosMaximos: number; modalidad: string; conjuntoId: string | null; estado: string }, adjuntos: string[]): Prisma.InputJsonObject {
  return {
    titulo: a.titulo,
    descripcion: a.descripcion,
    instrucciones: a.instrucciones,
    fechaPublicacion: a.fechaPublicacion.toISOString(),
    fechaVencimiento: a.fechaVencimiento.toISOString(),
    intentosMaximos: a.intentosMaximos,
    modalidad: a.modalidad,
    conjuntoId: a.conjuntoId,
    estado: a.estado,
    adjuntos: [...adjuntos].sort(),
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

/** Datos de la actividad ya validados y listos para guardar. */
interface DatosActividad {
  titulo: string;
  descripcion: string | null;
  instrucciones: string | null;
  fechaPublicacion: Date;
  fechaVencimiento: Date;
  intentosMaximos: number;
  modalidad: ModalidadActividad;
  conjuntoId: string | null;
}

function datosDe(dto: ActividadDto): DatosActividad {
  const titulo = textoObligatorio(dto.titulo);
  if (!titulo) throw solicitudIncorrecta('titulo-vacio', 'Escribe el título.');
  const fechaPublicacion = instanteEnZona(dto.fechaPublicacion);
  const fechaVencimiento = instanteEnZona(dto.fechaVencimiento);
  if (!fechaPublicacion || !fechaVencimiento) throw solicitudIncorrecta('fecha-invalida', `La fecha y hora no es válida (AAAA-MM-DDTHH:mm, ${etiquetaZona()}).`);
  if (fechaVencimiento.getTime() <= fechaPublicacion.getTime()) throw solicitudIncorrecta('fechas-incoherentes', 'El vencimiento debe ser posterior a la publicación.');
  const conjuntoId = textoOpcional(dto.conjuntoId) ?? null;
  if (dto.modalidad === 'grupal' && !conjuntoId) throw solicitudIncorrecta('conjunto-requerido', 'Una actividad grupal necesita un conjunto de grupos.');
  if (dto.modalidad === 'individual' && conjuntoId) throw solicitudIncorrecta('conjunto-no-admitido', 'Una actividad individual no usa conjunto de grupos.');
  return {
    titulo,
    descripcion: textoOpcional(dto.descripcion) ?? null,
    instrucciones: textoOpcional(dto.instrucciones) ?? null,
    fechaPublicacion,
    fechaVencimiento,
    intentosMaximos: dto.intentosMaximos,
    modalidad: dto.modalidad,
    conjuntoId,
  };
}

/**
 * Actividades de una asignatura (§10.1, D-131…D-155): creación y gestión por el tutor y consulta del tutor, el administrador y el
 * coordinador. Todo alcance sale de la sesión y se comprueba dentro de la transacción; lo que la sesión no alcanza es un 404.
 *
 * ORDEN DE BLOQUEOS en las escrituras del tutor: convocatoria FOR SHARE → alcance → actividad FOR UPDATE → conjunto FOR SHARE.
 * El envío de un intento (`EntregasService`) usa: convocatoria FOR SHARE → actividad FOR SHARE → matrícula FOR SHARE →
 * conjunto FOR SHARE → grupo FOR SHARE → entrega FOR UPDATE; así una edición espera a los envíos en curso y viceversa.
 */
@Injectable()
export class ActividadesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ActividadesService.name);
  private temporizador?: NodeJS.Timeout;

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly archivos: ArchivosService,
    private readonly notificaciones: NotificacionesService = new NotificacionesService(prisma),
  ) {}

  // ================================================================================ registro de disponibilidad (§10.2)

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    const ejecutar = () => this.registrarDisponibilidad().catch((error: unknown) => this.logger.error('No se pudo registrar la disponibilidad de las actividades', error));
    void ejecutar();
    this.temporizador = setInterval(ejecutar, 60_000);
    this.temporizador.unref();
  }

  onModuleDestroy(): void {
    if (this.temporizador) clearInterval(this.temporizador);
  }

  /**
   * Registra, de forma idempotente, cuándo cada actividad publicada quedó abierta y cerrada (origen «sistema», con la fecha
   * programada como instante efectivo; el cierre es el del plazo general VIGENTE, fase C). Una reapertura o extensión «para todos»
   * cuenta como la apertura de su ciclo. El comportamiento NO depende de este registro: la disponibilidad se calcula con las fechas.
   */
  async registrarDisponibilidad(ahora: Date = new Date()): Promise<{ abiertas: number; cerradas: number }> {
    // `FOR SHARE OF a`: un retiro de la publicación que esté en curso (actividad FOR UPDATE) espera, y después la fila ya no cumple
    // `estado = 'publicada'`. Además no se registra si el ciclo ya tiene su retiro ni si ya existe el registro del mismo tipo y ciclo.
    const abiertas = await this.prisma.$executeRaw`
      INSERT INTO cambios_disponibilidad_actividad (id, actividad_id, tipo, ciclo, efectivo_en, registrado_en, origen)
      SELECT gen_random_uuid()::text, a.id, 'abierta', c.ciclo,
             GREATEST(a.fecha_publicacion, COALESCE((SELECT p.efectivo_en FROM cambios_disponibilidad_actividad p WHERE p.actividad_id = a.id AND p.ciclo = c.ciclo AND p.tipo = 'publicada'), a.fecha_publicacion)),
             ${ahora}::timestamptz, 'sistema'
      FROM actividades a
      JOIN LATERAL (SELECT max(ciclo) AS ciclo FROM cambios_disponibilidad_actividad WHERE actividad_id = a.id) c ON c.ciclo IS NOT NULL
      WHERE a.estado = 'publicada' AND a.fecha_publicacion <= ${ahora}::timestamptz
        AND NOT EXISTS (SELECT 1 FROM cambios_disponibilidad_actividad x WHERE x.actividad_id = a.id AND x.ciclo = c.ciclo AND x.tipo IN ('abierta', 'reabierta', 'extendida', 'publicacion_retirada'))
      FOR SHARE OF a
      ON CONFLICT (actividad_id, ciclo, tipo) WHERE tipo <> 'extendida' DO NOTHING`;
    const cerradas = await this.prisma.$executeRaw`
      INSERT INTO cambios_disponibilidad_actividad (id, actividad_id, tipo, ciclo, efectivo_en, registrado_en, origen)
      SELECT gen_random_uuid()::text, a.id, 'cerrada', c.ciclo, a.vencimiento_vigente, ${ahora}::timestamptz, 'sistema'
      FROM actividades a
      JOIN LATERAL (SELECT max(ciclo) AS ciclo FROM cambios_disponibilidad_actividad WHERE actividad_id = a.id) c ON c.ciclo IS NOT NULL
      WHERE a.estado = 'publicada' AND a.vencimiento_vigente <= ${ahora}::timestamptz
        AND NOT EXISTS (SELECT 1 FROM cambios_disponibilidad_actividad x WHERE x.actividad_id = a.id AND x.ciclo = c.ciclo AND x.tipo IN ('cerrada', 'publicacion_retirada'))
      FOR SHARE OF a
      ON CONFLICT (actividad_id, ciclo, tipo) WHERE tipo <> 'extendida' DO NOTHING`;
    return { abiertas, cerradas };
  }

  // ================================================================================ consulta

  /** Asignaturas que la sesión alcanza, por curso. Los cursos Cancelados no aparecen. */
  async indiceDeTutor(usuarioId: string): Promise<TutorActividadesIndice> {
    const alcance = await cursosDeTutor(this.prisma, usuarioId);
    if (!alcance.size) return { cursos: [] };
    const cursos = await this.prisma.curso.findMany({
      where: { id: { in: [...alcance.keys()] } },
      select: {
        id: true,
        nombre: true,
        convocatoria: { select: { estado: true } },
        asignaturas: {
          select: { id: true, nombre: true, actividades: { select: { estado: true } } },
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
          soloLectura: gestionActividades(c.convocatoria.estado) !== 'gestion',
          asignaturas: c.asignaturas
            .filter((x) => a.completo || a.asignaturaIds.includes(x.id))
            .map((x) => ({ id: x.id, nombre: x.nombre, totalActividades: x.actividades.length, totalPublicadas: x.actividades.filter((y) => y.estado === 'publicada').length })),
        };
      }),
    };
  }

  /** Actividades de una asignatura que la sesión alcanza; si no, 404. */
  async deAsignaturaParaTutor(usuarioId: string, asignaturaId: string, ahora: Date = new Date()): Promise<ActividadesDeAsignaturaVista> {
    const a = await this.prisma.asignatura.findUnique({
      where: { id: asignaturaId },
      select: { id: true, nombre: true, curso: { select: { id: true, nombre: true, convocatoria: { select: { id: true, estado: true } } } } },
    });
    if (!a || a.curso.convocatoria.estado === 'cancelada' || !(await tutorAlcanzaAsignatura(this.prisma, usuarioId, asignaturaId))) throw noEncontrado('La asignatura no existe.');
    const estado = a.curso.convocatoria.estado;
    const [actividades, conjuntos] = await Promise.all([
      this.resumenes({ asignaturaId }, a.curso.convocatoria.id, estado, ahora),
      this.prisma.conjuntoGrupos.findMany({ where: { asignaturaId, archivadoEn: null }, select: { id: true, nombre: true }, orderBy: [{ creadoEn: 'asc' }, { id: 'asc' }] }),
    ]);
    return {
      asignatura: { id: a.id, nombre: a.nombre },
      curso: resumenDeCurso(a.curso.id, a.curso.nombre, estado),
      soloLectura: gestionActividades(estado) !== 'gestion',
      actividades,
      conjuntosDisponibles: conjuntos,
    };
  }

  async detalleParaTutor(usuarioId: string, actividadId: string, ahora: Date = new Date()): Promise<ActividadTutorVista> {
    const previo = await this.prisma.actividad.findUnique({ where: { id: actividadId }, select: { asignaturaId: true } });
    if (!previo || !(await tutorAlcanzaAsignatura(this.prisma, usuarioId, previo.asignaturaId))) throw noEncontrado('La actividad no existe.');
    return this.vistaDetalle(actividadId, ahora);
  }

  /** Administrador (global) y coordinador (sus programas): consulta. 404 fuera del alcance. */
  async deCursoParaGestion(cursoId: string, programasCoordinador: string[] | undefined, ahora: Date = new Date()): Promise<ActividadesDeCursoVista> {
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
    const porAsignatura = await this.prisma.actividad.findMany({ where: { asignatura: { cursoId } }, select: { id: true, asignaturaId: true } });
    const asignaturaDe = new Map(porAsignatura.map((x) => [x.id, x.asignaturaId]));
    return {
      curso: resumenDeCurso(c.id, c.nombre, c.convocatoria.estado),
      asignaturas: c.asignaturas.map((a) => ({ id: a.id, nombre: a.nombre, actividades: todas.filter((x) => asignaturaDe.get(x.id) === a.id) })),
    };
  }

  async detalleParaGestion(actividadId: string, programasCoordinador: string[] | undefined, ahora: Date = new Date()): Promise<ActividadTutorVista> {
    const previo = await this.prisma.actividad.findUnique({ where: { id: actividadId }, select: { asignatura: { select: { curso: { select: { convocatoria: { select: { programaId: true } } } } } } } });
    if (!previo || (programasCoordinador && !programasCoordinador.includes(previo.asignatura.curso.convocatoria.programaId))) throw noEncontrado('La actividad no existe.');
    return this.vistaDetalle(actividadId, ahora, true);
  }

  // ================================================================================ escritura: tutor

  async crear(actor: Actor, asignaturaId: string, dto: ActividadDto): Promise<ActividadTutorVista> {
    const datos = datosDe(dto);
    const id = await this.prisma.$transaction(async (tx) => {
      const a = await tx.asignatura.findUnique({ where: { id: asignaturaId }, select: { curso: { select: { convocatoriaId: true } } } });
      if (!a) throw noEncontrado('La asignatura no existe.');
      await this.comprobarGestion(tx, actor.id, asignaturaId, a.curso.convocatoriaId);
      if (datos.conjuntoId) await this.exigirConjuntoUsable(tx, datos.conjuntoId, asignaturaId);
      // D-274: con la asignatura congelada tampoco se crean actividades.
      await asignaturaCongelada(tx, asignaturaId);
      const creada = await this.conConjuntoValido(() =>
        tx.actividad.create({ data: { asignaturaId, ...datos, vencimientoVigente: datos.fechaVencimiento, creadoPorId: actor.id }, select: { id: true } }),
      );
      const despues = foto({ ...datos, estado: 'borrador' }, []);
      await tx.versionActividad.create({ data: { actividadId: creada.id, version: 1, cambiadoPorId: actor.id, motivo: textoOpcional(dto.motivo) ?? null, antes: Prisma.JsonNull, despues } });
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'actividad.creada', recurso: 'actividad', recursoId: creada.id, valorNuevo: { asignaturaId, ...despues }, direccionIp: actor.direccionIp },
        tx,
      );
      return creada.id;
    }, OPCIONES_TX);
    return this.vistaDetalle(id);
  }

  /** PUT: reemplaza todos los datos. Lo que D-143 no permite cambiar según el momento es un 409 con su propio código. */
  async editar(actor: Actor, actividadId: string, dto: ActividadDto): Promise<ActividadTutorVista> {
    const datos = datosDe(dto);
    await this.prisma.$transaction(async (tx) => {
      const { actividad } = await this.contextoDeActividad(tx, actor.id, actividadId);
      const ahora = new Date();
      const tieneIntentos = (await tx.intentoEntrega.count({ where: { entrega: { actividadId } } })) > 0;
      const permisos = edicionPermitida(actividad, ahora, tieneIntentos);
      const motivo = motivoDe(dto.motivo, permisos.motivoObligatorio);
      const cambiaFechas = datos.fechaPublicacion.getTime() !== actividad.fechaPublicacion.getTime() || datos.fechaVencimiento.getTime() !== actividad.fechaVencimiento.getTime();
      if (cambiaFechas && !permisos.fechas) {
        throw conflicto('fechas-no-editables', 'Las fechas de una actividad ya visible no se cambian aquí: es una extensión o una reapertura (solicitud de plazo).');
      }
      if (cambiaFechas && actividad.estado === 'publicada' && datos.fechaVencimiento.getTime() <= ahora.getTime()) {
        throw solicitudIncorrecta('vencimiento-pasado', 'El vencimiento de una actividad publicada debe ser posterior a este momento.');
      }
      const cambiaModalidad = datos.modalidad !== actividad.modalidad || datos.conjuntoId !== actividad.conjuntoId;
      if (cambiaModalidad && !permisos.modalidadYConjunto) {
        throw conflicto('modalidad-no-editable', 'La actividad ya tiene entregas: no se cambian su modalidad ni su conjunto de grupos.');
      }
      // Fase C: los destinatarios de una concesión son matrículas o grupos de la modalidad y el conjunto actuales.
      if (cambiaModalidad && (await tx.destinatarioPlazo.count({ where: { actividadId } })) > 0) {
        throw conflicto('modalidad-no-editable', 'La actividad ya tiene plazos concedidos a estudiantes o grupos: no se cambian su modalidad ni su conjunto de grupos.');
      }
      if (datos.intentosMaximos < actividad.intentosMaximos && !permisos.bajarIntentos) {
        throw conflicto('intentos-no-reducibles', 'La actividad ya tiene entregas: no se pueden bajar los intentos.');
      }
      // D-155: un conjunto archivado no se puede elegir; el que ya tenía se conserva aunque se haya archivado.
      if (datos.conjuntoId && datos.conjuntoId !== actividad.conjuntoId) await this.exigirConjuntoUsable(tx, datos.conjuntoId, actividad.asignaturaId);
      const adjuntos = await this.adjuntosVigentes(tx, actividadId);
      const antes = foto(actividad, adjuntos);
      const despues = foto({ ...datos, estado: actividad.estado }, adjuntos);
      if (camposCambiados(antes, despues).length === 0) return;
      // Antes de ser visible no hay extensiones: el plazo vigente sigue al vencimiento. Después, las fechas no se tocan aquí.
      await this.conConjuntoValido(() => tx.actividad.update({ where: { id: actividadId }, data: { ...datos, ...(permisos.fechas ? { vencimientoVigente: datos.fechaVencimiento } : {}), version: { increment: 1 } } }));
      await tx.versionActividad.create({ data: { actividadId, version: actividad.version + 1, cambiadoPorId: actor.id, motivo, antes, despues } });
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'actividad.editada', recurso: 'actividad', recursoId: actividadId, valorAnterior: antes, valorNuevo: despues, motivo, direccionIp: actor.direccionIp },
        tx,
      );
    }, OPCIONES_TX);
    return this.vistaDetalle(actividadId);
  }

  /** D-142: borrador → publicada. Visible desde su fecha de publicación; con una fecha ya pasada queda abierta en el acto. */
  async publicar(actor: Actor, actividadId: string): Promise<ActividadTutorVista> {
    await this.prisma.$transaction(async (tx) => {
      const { actividad } = await this.contextoDeActividad(tx, actor.id, actividadId);
      const ahora = new Date();
      if (actividad.estado !== 'borrador') throw conflicto('ya-publicada', 'La actividad ya está publicada.');
      if (actividad.fechaVencimiento.getTime() <= ahora.getTime()) {
        throw conflicto('vencimiento-pasado', 'El vencimiento ya pasó: corrige las fechas antes de publicar.');
      }
      const adjuntos = await this.adjuntosVigentes(tx, actividadId);
      const { count } = await tx.actividad.updateMany({ where: { id: actividadId, estado: 'borrador' }, data: { estado: 'publicada', version: { increment: 1 } } });
      if (count !== 1) throw conflicto('ya-publicada', 'La actividad ya está publicada.');
      const ciclo = await this.cicloDePublicacion(tx, actividadId);
      await tx.cambioDisponibilidadActividad.create({ data: { actividadId, tipo: 'publicada', ciclo, efectivoEn: ahora, origen: 'usuario', actorId: actor.id } });
      if (actividad.fechaPublicacion.getTime() <= ahora.getTime()) {
        await tx.cambioDisponibilidadActividad.create({ data: { actividadId, tipo: 'abierta', ciclo, efectivoEn: ahora, origen: 'sistema' } });
      }
      await tx.versionActividad.create({
        data: { actividadId, version: actividad.version + 1, cambiadoPorId: actor.id, antes: foto(actividad, adjuntos), despues: foto({ ...actividad, estado: 'publicada' }, adjuntos) },
      });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'actividad.publicada',
          recurso: 'actividad',
          recursoId: actividadId,
          valorAnterior: { estado: 'borrador' },
          valorNuevo: { estado: 'publicada', fechaPublicacion: actividad.fechaPublicacion.toISOString(), fechaVencimiento: actividad.fechaVencimiento.toISOString() },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      // Módulo 14 (§14.2): aviso a los estudiantes del curso (o de los grupos, si es grupal). Una clave por ciclo de publicación; sin descripción ni fechas (D-297).
      await this.notificaciones.emitir({ tipo: 'actividad_publicada', claveEvento: `actividad.publicada:${actividadId}:${ciclo}`, recurso: 'actividad', recursoId: actividadId, datos: { actividadId } }, tx);
    }, OPCIONES_TX);
    return this.vistaDetalle(actividadId);
  }

  /** D-142: la publicación solo se retira antes de que sea visible, con motivo y registro. */
  async retirarPublicacion(actor: Actor, actividadId: string, motivoEntrada: string): Promise<ActividadTutorVista> {
    const motivo = motivoDe(motivoEntrada, true);
    await this.prisma.$transaction(async (tx) => {
      const { actividad } = await this.contextoDeActividad(tx, actor.id, actividadId);
      const ahora = new Date();
      if (actividad.estado !== 'publicada') throw conflicto('no-publicada', 'La actividad no está publicada.');
      // Con un minuto de margen: el temporizador y los estudiantes no deben ver una actividad que se está retirando.
      if (disponibilidad(actividad, ahora) !== 'programada' || actividad.fechaPublicacion.getTime() <= ahora.getTime() + MARGEN_RETIRO_MS) {
        throw conflicto('ya-visible', 'La actividad ya es visible o está por serlo: la publicación no se puede retirar.');
      }
      const adjuntos = await this.adjuntosVigentes(tx, actividadId);
      const { count } = await tx.actividad.updateMany({ where: { id: actividadId, estado: 'publicada' }, data: { estado: 'borrador', version: { increment: 1 } } });
      if (count !== 1) throw conflicto('no-publicada', 'La actividad no está publicada.');
      const ciclo = (await tx.cambioDisponibilidadActividad.findFirst({ where: { actividadId }, orderBy: [{ ciclo: 'desc' }], select: { ciclo: true } }))?.ciclo ?? 1;
      await tx.cambioDisponibilidadActividad.create({ data: { actividadId, tipo: 'publicacion_retirada', ciclo, efectivoEn: ahora, origen: 'usuario', actorId: actor.id, motivo } });
      await tx.versionActividad.create({
        data: { actividadId, version: actividad.version + 1, cambiadoPorId: actor.id, motivo, antes: foto(actividad, adjuntos), despues: foto({ ...actividad, estado: 'borrador' }, adjuntos) },
      });
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'actividad.publicacion_retirada', recurso: 'actividad', recursoId: actividadId, valorAnterior: { estado: 'publicada' }, valorNuevo: { estado: 'borrador' }, motivo, direccionIp: actor.direccionIp },
        tx,
      );
    }, OPCIONES_TX);
    return this.vistaDetalle(actividadId);
  }

  /** Solo un borrador que nunca se publicó. Devuelve las actividades que quedan en la asignatura. */
  async borrar(actor: Actor, actividadId: string): Promise<ActividadesDeAsignaturaVista> {
    const asignaturaId = await this.prisma.$transaction(async (tx) => {
      const { actividad } = await this.contextoDeActividad(tx, actor.id, actividadId);
      if (actividad.estado !== 'borrador') throw conflicto('solo-borrador', 'Solo se borra un borrador.');
      if ((await tx.cambioDisponibilidadActividad.count({ where: { actividadId } })) > 0) {
        throw conflicto('actividad-con-historial', 'La actividad estuvo publicada: no se borra para conservar el historial.');
      }
      // D-277: una actividad con ponderación (vigente o retirada) no se borra.
      if ((await tx.ponderacion.count({ where: { actividadId } })) > 0) throw conflicto('elemento-ponderado', 'La actividad tiene ponderación en el plan de calificación: no se borra.');
      const adjuntos = await tx.archivoActividad.findMany({ where: { actividadId }, select: { archivoId: true } });
      // Se borra el recurso: el programa se guarda antes para la auditoría (D-327).
      const programaId = await this.auditoria.resolverPrograma('actividad', actividadId, tx);
      try {
        await tx.archivoActividad.deleteMany({ where: { actividadId } });
        await tx.versionActividad.deleteMany({ where: { actividadId } });
        await tx.actividad.delete({ where: { id: actividadId } });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') throw conflicto('actividad-con-historial', 'La actividad ya tiene registros: no se borra.');
        throw error;
      }
      await tx.archivo.updateMany({ where: { id: { in: adjuntos.map((x) => x.archivoId) }, estado: 'activo' }, data: { estado: 'archivado' } });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'actividad.borrada',
          recurso: 'actividad',
          recursoId: actividadId,
          programaId,
          valorAnterior: foto(actividad, adjuntos.map((x) => x.archivoId)),
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      return actividad.asignaturaId;
    }, OPCIONES_TX);
    return this.deAsignaturaParaTutor(actor.id, asignaturaId);
  }

  /** Un archivo por petición. El archivo se valida y guarda fuera de la transacción y se descarta si esta falla. */
  async agregarAdjunto(actor: Actor, actividadId: string, archivo: ArchivoRecibido | undefined, motivoEntrada: string | null | undefined): Promise<ActividadTutorVista> {
    // Comprobación previa (sin bloqueos) para no analizar ni guardar archivos que se van a rechazar.
    await this.comprobarGestionPrevia(actor.id, actividadId);
    const preparado = await this.archivos.preparar(archivo, actor.id, actor.direccionIp, FORMATOS_ENTREGA);
    try {
      await this.prisma.$transaction(async (tx) => {
        const { actividad } = await this.contextoDeActividad(tx, actor.id, actividadId);
        const motivo = motivoDe(motivoEntrada, actividad.estado === 'publicada');
        const antesIds = await this.adjuntosVigentes(tx, actividadId);
        if (antesIds.length >= MAX_ADJUNTOS) throw conflicto('demasiados-adjuntos', `Una actividad admite como mucho ${MAX_ADJUNTOS} adjuntos.`);
        const nuevo = await tx.archivo.create({ data: { ...preparado, subidoPorId: actor.id }, select: { id: true } });
        await tx.archivoActividad.create({ data: { actividadId, archivoId: nuevo.id, agregadoPorId: actor.id } });
        await this.guardarVersionDeAdjuntos(tx, actor, actividad, antesIds, [...antesIds, nuevo.id], motivo);
        await this.auditoria.registrar(
          { actorId: actor.id, accion: 'actividad.adjunto_agregado', recurso: 'actividad', recursoId: actividadId, valorNuevo: { archivoId: nuevo.id, nombre: preparado.nombreOriginal, tamano: preparado.tamano }, motivo, direccionIp: actor.direccionIp },
          tx,
        );
      }, OPCIONES_TX);
    } catch (error) {
      await this.archivos.descartar(preparado.claveAlmacenamiento);
      throw error;
    }
    return this.vistaDetalle(actividadId);
  }

  /** Retirar no borra: el adjunto queda en el historial con su fecha de retiro. */
  async quitarAdjunto(actor: Actor, actividadId: string, archivoId: string, motivoEntrada: string | null | undefined): Promise<ActividadTutorVista> {
    await this.prisma.$transaction(async (tx) => {
      const { actividad } = await this.contextoDeActividad(tx, actor.id, actividadId);
      const motivo = motivoDe(motivoEntrada, actividad.estado === 'publicada');
      const antesIds = await this.adjuntosVigentes(tx, actividadId);
      if (!antesIds.includes(archivoId)) throw noEncontrado('El adjunto no existe.');
      const { count } = await tx.archivoActividad.updateMany({ where: { actividadId, archivoId, vigente: true }, data: { vigente: false, retiradoEn: new Date() } });
      if (count !== 1) throw noEncontrado('El adjunto no existe.');
      await tx.archivo.updateMany({ where: { id: archivoId, estado: 'activo' }, data: { estado: 'archivado' } });
      await this.guardarVersionDeAdjuntos(tx, actor, actividad, antesIds, antesIds.filter((x) => x !== archivoId), motivo);
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'actividad.adjunto_retirado', recurso: 'actividad', recursoId: actividadId, valorAnterior: { archivoId }, motivo, direccionIp: actor.direccionIp },
        tx,
      );
    }, OPCIONES_TX);
    return this.vistaDetalle(actividadId);
  }

  // ================================================================================ descarga de adjuntos

  /**
   * Un adjunto de la actividad. Quien la pide es un tutor con alcance, un estudiante del curso (solo si la actividad ya es visible y
   * el adjunto sigue vigente) o administración (administrador global o coordinador de sus programas). Todo lo demás es un 404 uniforme.
   */
  async adjuntoParaDescargar(
    usuarioId: string,
    actividadId: string,
    archivoId: string,
    quien: { tipo: 'tutor' } | { tipo: 'estudiante' } | { tipo: 'gestion'; programas?: string[] },
    ahora: Date = new Date(),
  ) {
    const fila = await this.prisma.archivoActividad.findFirst({
      where: { actividadId, archivoId },
      select: {
        vigente: true,
        archivo: { select: { id: true, claveAlmacenamiento: true, nombreOriginal: true, tipoMime: true, tamano: true, estado: true, subidoPorId: true } },
        actividad: {
          select: {
            estado: true,
            fechaPublicacion: true,
            fechaVencimiento: true,
            vencimientoVigente: true,
            asignaturaId: true,
            asignatura: { select: { curso: { select: { convocatoria: { select: { id: true, estado: true, programaId: true } } } } } },
          },
        },
      },
    });
    const noExiste = () => noEncontrado('El archivo no existe.');
    if (!fila) throw noExiste();
    const conv = fila.actividad.asignatura.curso.convocatoria;
    // Curso Cancelado: solo administración consulta y descarga (solo lectura); tutor y estudiante, 404.
    if (conv.estado === 'cancelada' && quien.tipo !== 'gestion') throw noExiste();
    if (quien.tipo === 'tutor') {
      if (!(await tutorAlcanzaAsignatura(this.prisma, usuarioId, fila.actividad.asignaturaId))) throw noExiste();
    } else if (quien.tipo === 'gestion') {
      if (quien.programas && !quien.programas.includes(conv.programaId)) throw noExiste();
    } else {
      const m = await this.prisma.matricula.findFirst({ where: { estudianteId: usuarioId, convocatoriaId: conv.id, estado: matriculasVisibles(estadoDeCurso(conv.estado)) }, select: { id: true } });
      const visible = disponibilidad(fila.actividad, ahora);
      if (!m || !fila.vigente || (visible !== 'abierta' && visible !== 'cerrada')) throw noExiste();
    }
    const contenido = await this.archivos.abrir(fila.archivo, {
      actorId: usuarioId,
      auditar: ArchivosService.auditarDescarga(fila.archivo.subidoPorId, usuarioId, false),
      contexto: { actividadId, origen: 'adjunto' },
      programaId: conv.programaId,
    });
    return { ...fila.archivo, contenido };
  }

  // ================================================================================ contexto y auxiliares

  /**
   * Alcance del tutor y estado de gestión, sin bloqueos y SIN leer el cuerpo de la petición: la usa la guardia que va antes de multer
   * (así no se recibe un archivo que se va a rechazar) y `agregarAdjunto`. La transacción vuelve a comprobarlo con bloqueos.
   */
  async comprobarGestionPrevia(usuarioId: string, actividadId: string): Promise<void> {
    const previo = await this.prisma.actividad.findUnique({ where: { id: actividadId }, select: { asignaturaId: true, asignatura: { select: { curso: { select: { convocatoria: { select: { estado: true } } } } } } } });
    if (!previo) throw noEncontrado('La actividad no existe.');
    const estado = previo.asignatura.curso.convocatoria.estado;
    if (gestionActividades(estado) === 'sin_acceso' || !(await tutorAlcanzaAsignatura(this.prisma, usuarioId, previo.asignaturaId))) throw noEncontrado('La actividad no existe.');
    if (gestionActividades(estado) !== 'gestion') {
      throw conflicto('actividades-solo-lectura', `Con el curso en estado «${ETIQUETA_ESTADO_CURSO[estadoDeCurso(estado)]}» las actividades son de solo lectura.`);
    }
  }

  /** Convocatoria FOR SHARE y alcance del tutor sobre la asignatura; 409 si el curso es de solo consulta. */
  private async comprobarGestion(tx: Tx, usuarioId: string, asignaturaId: string, convocatoriaId: string): Promise<EstadoConvocatoria> {
    const estado = await leerEstadoBloqueando(tx, convocatoriaId);
    if (gestionActividades(estado) === 'sin_acceso' || !(await tutorAlcanzaAsignatura(tx, usuarioId, asignaturaId))) throw noEncontrado('La asignatura no existe.');
    if (gestionActividades(estado) !== 'gestion') {
      throw conflicto('actividades-solo-lectura', `Con el curso en estado «${ETIQUETA_ESTADO_CURSO[estadoDeCurso(estado)]}» las actividades son de solo lectura.`);
    }
    return estado;
  }

  /** Convocatoria FOR SHARE → alcance → actividad FOR UPDATE; devuelve la actividad releída ya bloqueada. */
  private async contextoDeActividad(tx: Tx, usuarioId: string, actividadId: string) {
    const previo = await tx.actividad.findUnique({ where: { id: actividadId }, select: { asignaturaId: true, asignatura: { select: { curso: { select: { convocatoriaId: true } } } } } });
    if (!previo) throw noEncontrado('La actividad no existe.');
    try {
      await this.comprobarGestion(tx, usuarioId, previo.asignaturaId, previo.asignatura.curso.convocatoriaId);
    } catch (error) {
      // Sin alcance es la actividad la que «no existe».
      if (error instanceof Error && error.message === 'La asignatura no existe.') throw noEncontrado('La actividad no existe.');
      throw error;
    }
    await tx.$queryRaw`SELECT id FROM actividades WHERE id = ${actividadId} FOR UPDATE`;
    // D-274: con la asignatura congelada no se edita, publica, retira ni borra (después del bloqueo de la actividad, como en congelada.ts).
    await asignaturaCongelada(tx, previo.asignaturaId);
    const actividad = await tx.actividad.findUnique({
      where: { id: actividadId },
      select: { id: true, asignaturaId: true, titulo: true, descripcion: true, instrucciones: true, fechaPublicacion: true, fechaVencimiento: true, vencimientoVigente: true, intentosMaximos: true, modalidad: true, conjuntoId: true, estado: true, version: true },
    });
    if (!actividad) throw noEncontrado('La actividad no existe.');
    return { actividad };
  }

  /** El conjunto es de la asignatura y no está archivado (D-155); se bloquea FOR SHARE: archivarlo espera a esta transacción. */
  private async exigirConjuntoUsable(tx: Tx, conjuntoId: string, asignaturaId: string): Promise<void> {
    const filas = await tx.$queryRaw<{ archivado_en: Date | null }[]>`
      SELECT archivado_en FROM conjuntos_grupos WHERE id = ${conjuntoId} AND asignatura_id = ${asignaturaId} FOR SHARE`;
    if (!filas[0]) throw solicitudIncorrecta('conjunto-invalido', 'El conjunto de grupos no existe o no es de esta asignatura.');
    if (filas[0].archivado_en) throw conflicto('conjunto-archivado', 'El conjunto de grupos está archivado: elige otro o restáuralo.');
  }

  /** Respaldo de la base: la clave compuesta impide un conjunto de otra asignatura (P2003 → 400). */
  private async conConjuntoValido<T>(operacion: () => Promise<T>): Promise<T> {
    try {
      return await operacion();
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') throw solicitudIncorrecta('conjunto-invalido', 'El conjunto de grupos no existe o no es de esta asignatura.');
      throw error;
    }
  }

  private async adjuntosVigentes(tx: Tx, actividadId: string): Promise<string[]> {
    return (await tx.archivoActividad.findMany({ where: { actividadId, vigente: true }, select: { archivoId: true } })).map((x) => x.archivoId);
  }

  private async cicloDePublicacion(tx: Tx, actividadId: string): Promise<number> {
    const ultimo = await tx.cambioDisponibilidadActividad.findFirst({ where: { actividadId }, orderBy: [{ ciclo: 'desc' }, { efectivoEn: 'desc' }], select: { ciclo: true, tipo: true } });
    if (!ultimo) return 1;
    return ultimo.tipo === 'publicacion_retirada' ? ultimo.ciclo + 1 : ultimo.ciclo;
  }

  private async guardarVersionDeAdjuntos(
    tx: Tx,
    actor: Actor,
    actividad: { id: string; version: number; titulo: string; descripcion: string | null; instrucciones: string | null; fechaPublicacion: Date; fechaVencimiento: Date; intentosMaximos: number; modalidad: string; conjuntoId: string | null; estado: string },
    antes: string[],
    despues: string[],
    motivo: string | null,
  ): Promise<void> {
    await tx.actividad.update({ where: { id: actividad.id }, data: { version: { increment: 1 } } });
    await tx.versionActividad.create({
      data: { actividadId: actividad.id, version: actividad.version + 1, cambiadoPorId: actor.id, motivo, antes: foto(actividad, antes), despues: foto(actividad, despues) },
    });
  }

  // ================================================================================ vistas

  private async resumenes(donde: Prisma.ActividadWhereInput, convocatoriaId: string, estado: EstadoConvocatoria, ahora: Date): Promise<ActividadResumenVista[]> {
    const filas = await this.prisma.actividad.findMany({ where: donde, select: seleccionResumen, orderBy: [{ fechaPublicacion: 'asc' }, { id: 'asc' }] });
    const matriculas = filas.some((f) => f.modalidad === 'individual') ? await this.matriculasEsperadas(convocatoriaId, estado) : new Set<string>();
    return filas.map((f) => this.resumen(f, matriculas, ahora));
  }

  private async matriculasEsperadas(convocatoriaId: string, estado: EstadoConvocatoria): Promise<Set<string>> {
    const m = await this.prisma.matricula.findMany({ where: { convocatoriaId, estado: matriculasVisibles(estadoDeCurso(estado)) }, select: { id: true } });
    return new Set(m.map((x) => x.id));
  }

  /** `entregaron` y `esperados` se cuentan sobre los mismos sujetos: matrículas del curso (individual) o grupos sin archivar (grupal). */
  private resumen(f: FilaResumen, matriculas: Set<string>, ahora: Date): ActividadResumenVista {
    const grupal = f.modalidad === 'grupal';
    const grupos = new Set((f.conjunto?.grupos ?? []).map((g) => g.id));
    return {
      id: f.id,
      titulo: f.titulo,
      estado: f.estado,
      disponibilidad: disponibilidad(f, ahora),
      fechaPublicacion: fechaHoraVista(f.fechaPublicacion),
      fechaVencimiento: fechaHoraVista(f.fechaVencimiento),
      vencimientoVigente: fechaHoraVista(f.vencimientoVigente),
      intentosMaximos: f.intentosMaximos,
      modalidad: f.modalidad,
      conjunto: f.conjunto ? { id: f.conjunto.id, nombre: f.conjunto.nombre, archivado: !!f.conjunto.archivadoEn } : null,
      version: f.version,
      totalAdjuntos: f.adjuntos.length,
      entregaron: f.entregas.filter((e) => (grupal ? !!e.grupoId && grupos.has(e.grupoId) : !!e.matriculaId && matriculas.has(e.matriculaId))).length,
      esperados: grupal ? grupos.size : matriculas.size,
    };
  }

  /** `consulta`: administrador y coordinador solo consultan (D-133): solo lectura y ningún permiso. */
  private async vistaDetalle(actividadId: string, ahora: Date = new Date(), consulta = false): Promise<ActividadTutorVista> {
    const f: FilaDetalle | null = await this.prisma.actividad.findUnique({ where: { id: actividadId }, select: seleccionDetalle });
    if (!f) throw noEncontrado('La actividad no existe.');
    const conv = f.asignatura.curso.convocatoria;
    const [matriculas, totalIntentos] = await Promise.all([
      f.modalidad === 'individual' ? this.matriculasEsperadas(conv.id, conv.estado) : Promise.resolve(new Set<string>()),
      this.prisma.intentoEntrega.count({ where: { entrega: { actividadId } } }),
    ]);
    const base = this.resumen({ ...f, adjuntos: f.adjuntos.filter((x) => x.vigente).map(() => ({ id: '' })) } as unknown as FilaResumen, matriculas, ahora);
    const gestion = !consulta && gestionActividades(conv.estado) === 'gestion';
    const edicion = edicionPermitida(f, ahora, totalIntentos > 0);
    const d = base.disponibilidad;
    const avisos: string[] = [];
    if (estadoDeCurso(conv.estado) === 'en_preparacion' && f.estado === 'publicada') avisos.push('El curso aún no ha comenzado: la actividad es visible, pero todavía no admite entregas.');
    if (f.conjunto?.archivadoEn) avisos.push('El conjunto de grupos está archivado: la actividad lo conserva, pero nadie puede entregar mientras siga archivado.');
    const fuera = (fecha: Date, inicio: Date | null, fin: Date | null) => (inicio && fecha.getTime() < inicio.getTime()) || (fin && fecha.getTime() >= fin.getTime() + 86_400_000);
    if (fuera(f.fechaPublicacion, conv.fechaInicio, conv.fechaFin) || fuera(f.vencimientoVigente, conv.fechaInicio, conv.fechaFin)) {
      avisos.push('Las fechas de la actividad quedan fuera de las fechas del curso.');
    }
    return {
      ...base,
      asignatura: { id: f.asignatura.id, nombre: f.asignatura.nombre },
      curso: resumenDeCurso(f.asignatura.curso.id, f.asignatura.curso.nombre, conv.estado),
      soloLectura: !gestion,
      descripcion: f.descripcion,
      instrucciones: f.instrucciones,
      creadoPor: persona(f.creadoPor),
      creadoEn: f.creadoEn.toISOString(),
      actualizadaEn: fechaHoraVista(f.actualizadoEn),
      adjuntos: f.adjuntos.map((x) => ({
        archivoId: x.archivo.id,
        nombre: x.archivo.nombreOriginal,
        formato: x.archivo.formato,
        tipoMime: x.archivo.tipoMime,
        tamano: x.archivo.tamano,
        vigente: x.vigente,
        agregadoEn: x.creadoEn.toISOString(),
        retiradoEn: x.retiradoEn ? x.retiradoEn.toISOString() : null,
      })),
      permisos: {
        gestion,
        libre: gestion && edicion.libre,
        motivoObligatorio: gestion && edicion.motivoObligatorio,
        fechas: gestion && edicion.fechas,
        modalidadYConjunto: gestion && edicion.modalidadYConjunto,
        bajarIntentos: gestion && edicion.bajarIntentos,
        publicar: gestion && f.estado === 'borrador',
        retirarPublicacion: gestion && f.estado === 'publicada' && d === 'programada' && f.fechaPublicacion.getTime() > ahora.getTime() + MARGEN_RETIRO_MS,
        borrar: gestion && f.estado === 'borrador' && f.cambios.length === 0,
      },
      avisos,
      totalIntentos,
      historial: f.versiones.map((v) => ({
        version: v.version,
        cambiadoEn: fechaHoraVista(v.cambiadoEn),
        cambiadoPor: persona(v.cambiadoPor),
        motivo: v.motivo,
        campos: camposCambiados(v.antes, v.despues),
      })),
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

export type { ArchivoPreparado };

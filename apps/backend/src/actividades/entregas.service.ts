import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ArchivosService, type ArchivoPreparado, type ArchivoRecibido } from '../archivos/archivos.service.js';
import { FORMATOS_ENTREGA } from '../archivos/validacion.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { tutorAlcanzaAsignatura } from '../cursos/alcance-tutor.js';
import { estadoDeCurso } from '../cursos/estado.js';
import { leerEstadoBloqueando } from '../cursos/estructura.js';
import { matriculasVisibles } from '../cursos/tutores.service.js';
import { Prisma, type EstadoConvocatoria } from '../generated/prisma/client.js';
import { conflicto, noEncontrado, solicitudIncorrecta, textoOpcional } from '../institucional/comun.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Actor } from '../usuarios/usuarios.service.js';
import { OPCIONES_TX, type PermisosActividadVista } from './actividades.service.js';
import {
  CalificacionesService,
  type CalificacionDetalleVista,
  type CalificacionEstudianteVista,
  type CalificacionesDeActividadVista,
  type CalificacionResumenVista,
} from './calificaciones.service.js';
import { MAX_ARCHIVOS_INTENTO, type EnviarIntentoDto } from './dto.js';
import { concesionesDeActividades, concesionesDelSujeto } from './plazos.js';
import {
  admiteEntregas,
  disponibilidad,
  disponibilidadPara,
  estadoParaEstudiante,
  intentosPermitidos,
  motivoSinEntrega,
  plazoEfectivo,
  visibleParaEstudiante,
  type Disponibilidad,
  type EstadoParaEstudiante,
  type MotivoSinEntrega,
  type ModalidadActividad,
} from './reglas.js';
import {
  fechaHoraVista,
  intentoVista,
  porNombre,
  resumenDeCurso,
  seleccionIntento,
  type AdjuntoVista,
  type ConjuntoResumen,
  type CursoResumenActividades,
  type FechaHoraVista,
  type IntentoVista,
  type PersonaVista,
} from './vistas.js';

type Tx = Prisma.TransactionClient;

/** Quién consulta: un tutor con alcance sobre la asignatura, o administración (administrador global o coordinador de sus programas). */
export type Consulta = { tipo: 'tutor'; usuarioId: string } | { tipo: 'gestion'; programas?: string[] };

// ------------------------------------------------------------------------------- vistas

export type MotivoSinEntregaVista = MotivoSinEntrega | 'sin-grupo';

export interface ActividadEstudianteResumen {
  id: string;
  titulo: string;
  asignaturaId: string;
  modalidad: ModalidadActividad;
  /** Solo `abierta` o `cerrada`: lo programado no se ve (D-139). */
  disponibilidad: Disponibilidad;
  estado: EstadoParaEstudiante;
  fechaPublicacion: FechaHoraVista;
  /** Plazo que rige para este estudiante (o su grupo): el general vigente o el de una concesión (D-178). */
  fechaVencimiento: FechaHoraVista;
  /** Vencimiento original de la actividad. */
  vencimientoOriginal: FechaHoraVista;
  /** El plazo que rige es mayor que el original. El estudiante no ve el motivo (D-178). */
  plazoExtendido: boolean;
  intentosMaximos: number;
  /** En una actividad grupal cuentan los del grupo. */
  intentosUsados: number;
  intentosRestantes: number;
  ultimoEnvio: FechaHoraVista | null;
  puedeEntregar: boolean;
  motivoSinEntrega: MotivoSinEntregaVista | null;
  /** Actividad grupal y el estudiante no está en ningún grupo del conjunto (D-138). */
  sinGrupo: boolean;
  /** D-153: «Actualizada el DD/MM/AAAA HH:mm»; nulo si nunca se editó tras crearse. */
  actualizadaEn: FechaHoraVista | null;
  /** Nota que le corresponde, solo con las calificaciones publicadas (D-160, D-161, D-167). */
  nota: number | null;
}

export interface MisActividadesVista {
  cursos: (CursoResumenActividades & {
    matriculaId: string;
    soloLectura: boolean;
    asignaturas: { id: string; nombre: string; actividades: ActividadEstudianteResumen[] }[];
  })[];
}

export interface MiGrupoVista {
  id: string;
  nombre: string;
  totalIntegrantes: number;
  capacidadMinima: number | null;
  /** D-151: solo aviso. */
  porDebajoDelMinimo: boolean;
  integrantes: PersonaVista[];
}

export interface ActividadEstudianteDetalle extends ActividadEstudianteResumen {
  asignatura: { id: string; nombre: string };
  curso: CursoResumenActividades & { matriculaId: string; soloLectura: boolean };
  descripcion: string | null;
  instrucciones: string | null;
  adjuntos: AdjuntoVista[];
  conjunto: { id: string; nombre: string } | null;
  miGrupo: MiGrupoVista | null;
  avisos: string[];
  /** Del más antiguo al más reciente. En una actividad grupal: los del grupo y aquellos en cuya fotografía figura el estudiante (D-145). */
  intentos: IntentoVista[];
  /** Solo con las calificaciones publicadas (D-161). */
  calificacion: CalificacionEstudianteVista | null;
}

export interface ResultadoEnvio {
  intento: IntentoVista;
  actividad: ActividadEstudianteDetalle;
}

export interface UltimoEnvioVista {
  intentoId: string;
  numero: number;
  enviadoEn: FechaHoraVista;
  enviadoPor: PersonaVista;
}

export interface SujetoEntregaVista {
  tipo: 'estudiante' | 'grupo';
  matriculaId: string | null;
  grupoId: string | null;
  entregaId: string | null;
  /** Estudiante cuya matrícula ya no es visible en este curso (retirado). Solo aparece al abrir una entrega que ya tenía. */
  retirado: boolean;
  /** Grupo archivado después de entregar. */
  grupoArchivado: boolean;
  nombre: string;
  correo: string | null;
  /** Integrantes vigentes del grupo (vacío si es un estudiante). */
  integrantes: PersonaVista[];
  estado: EstadoParaEstudiante;
  intentosUsados: number;
  intentosPermitidos: number;
  ultimoEnvio: UltimoEnvioVista | null;
  calificacion: CalificacionResumenVista | null;
  /** Plazo que rige para este sujeto (fase C): el general vigente o el de una concesión. */
  plazo: FechaHoraVista;
  plazoExtendido: boolean;
}

export interface EntregasDeActividadVista {
  actividad: {
    id: string;
    titulo: string;
    asignaturaId: string;
    modalidad: ModalidadActividad;
    disponibilidad: Disponibilidad;
    /** Plazo general vigente. */
    fechaVencimiento: FechaHoraVista;
    /** Vencimiento original (D-135). */
    vencimientoOriginal: FechaHoraVista;
    intentosMaximos: number;
    conjunto: ConjuntoResumen | null;
  };
  curso: CursoResumenActividades;
  totales: { esperados: number; entregaron: number; faltan: number };
  /** Todos los sujetos, con los pendientes incluidos (quién falta). */
  sujetos: SujetoEntregaVista[];
  /** Solo en actividades grupales: estudiantes del curso sin grupo en el conjunto (no pueden entregar, D-138). */
  sinGrupo: (PersonaVista & { matriculaId: string })[];
  /** D-151: grupos por debajo de su capacidad mínima (solo aviso). */
  gruposPorDebajoDelMinimo: { grupoId: string; nombre: string; totalIntegrantes: number; capacidadMinima: number }[];
  /** Fase B: publicación y permisos de calificación. */
  calificaciones: CalificacionesDeActividadVista;
}

export interface EntregaDetalleVista {
  entrega: {
    id: string;
    actividad: { id: string; titulo: string; asignaturaId: string; modalidad: ModalidadActividad };
    sujeto: SujetoEntregaVista;
    intentos: IntentoVista[];
    calificacion: CalificacionDetalleVista | null;
    calificaciones: CalificacionesDeActividadVista;
  };
}

export type { PermisosActividadVista };

interface VersionParaEdicion {
  actividadId: string;
  cambiadoEn: Date;
  antes: Prisma.JsonValue;
  despues: Prisma.JsonValue;
}

const estadoDe = (foto: Prisma.JsonValue): unknown => (foto && typeof foto === 'object' && !Array.isArray(foto) ? (foto as Record<string, unknown>).estado : undefined);

/**
 * D-153: «Actualizada el …» es la última edición hecha con la actividad publicada y ya visible, posterior al momento en que se hizo
 * visible (la última publicación o cambio de la fecha de publicación, o la propia fecha de publicación si es posterior). Publicar,
 * retirar la publicación y lo hecho en borrador o antes de ser visible no cuentan. Sin ediciones así, nulo.
 */
export function ultimaEdicionVisible(versiones: VersionParaEdicion[], fechaPublicacion: Date): Date | null {
  const campo = (foto: Prisma.JsonValue, k: string): unknown => (foto && typeof foto === 'object' && !Array.isArray(foto) ? (foto as Record<string, unknown>)[k] : undefined);
  let desde = fechaPublicacion.getTime();
  for (const v of versiones) {
    const hizoVisible = campo(v.despues, 'estado') === 'publicada' && (campo(v.antes, 'estado') !== 'publicada' || campo(v.antes, 'fechaPublicacion') !== campo(v.despues, 'fechaPublicacion'));
    if (hizoVisible) desde = Math.max(desde, v.cambiadoEn.getTime());
  }
  let ultima: Date | null = null;
  for (const v of versiones) {
    if (estadoDe(v.antes) !== 'publicada' || estadoDe(v.despues) !== 'publicada') continue;
    if (v.cambiadoEn.getTime() <= desde) continue;
    // Una extensión o reapertura (fase C) solo cambia el plazo: no es una edición de la actividad.
    if (campo(v.antes, 'vencimientoVigente') !== campo(v.despues, 'vencimientoVigente')) continue;
    if (!ultima || v.cambiadoEn.getTime() > ultima.getTime()) ultima = v.cambiadoEn;
  }
  return ultima;
}

/**
 * Entregas (§10.3, §10.8, D-136…D-151). Un intento se envía en una sola petición con todos sus archivos (D-150). El plazo y los
 * intentos se comprueban SIEMPRE en el servidor con `reglas.ts` y con el instante en que el servidor terminó de recibir (D-149).
 *
 * ORDEN DE BLOQUEOS del envío: convocatoria FOR SHARE → actividad FOR SHARE → matrícula (vigente) FOR SHARE → [grupal: conjunto
 * FOR SHARE → grupo FOR SHARE, con la pertenencia releída] → entrega FOR UPDATE. Así editar la actividad, suspender o cancelar el
 * curso, retirar la matrícula, mover al integrante o archivar el conjunto esperan o hacen fallar limpio al envío, y dos envíos
 * del mismo sujeto se serializan en la entrega (los intentos que no coinciden con `intentosVistos` reciben 409, D-144).
 */
@Injectable()
export class EntregasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly archivos: ArchivosService,
    private readonly calificaciones: CalificacionesService,
    private readonly notificaciones: NotificacionesService = new NotificacionesService(prisma),
  ) {}

  // ================================================================================ estudiante

  /** D-139: actividades visibles (publicadas y ya en su fecha) de los cursos con matrícula Vigente o, en solo consulta, Finalizada (D-126). */
  async misActividades(usuarioId: string, ahora: Date = new Date()): Promise<MisActividadesVista> {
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
                  select: {
                    id: true,
                    nombre: true,
                    actividades: {
                      where: { estado: 'publicada', fechaPublicacion: { lte: ahora } },
                      orderBy: [{ fechaVencimiento: 'asc' }, { id: 'asc' }],
                      select: { id: true, titulo: true, asignaturaId: true, modalidad: true, estado: true, fechaPublicacion: true, fechaVencimiento: true, vencimientoVigente: true, intentosMaximos: true, conjuntoId: true },
                    },
                  },
                },
              },
            },
          },
        },
      },
      orderBy: [{ matriculadaEn: 'desc' }, { id: 'asc' }],
    });
    const validas = matriculas.filter((m) => m.convocatoria.curso && m.convocatoria.estado !== 'cancelada' && m.estado === matriculasVisibles(estadoDeCurso(m.convocatoria.estado)));
    const matriculaIds = validas.map((m) => m.id);
    const pertenencias = matriculaIds.length ? await this.prisma.pertenenciaGrupo.findMany({ where: { matriculaId: { in: matriculaIds }, fechaFin: null }, select: { matriculaId: true, conjuntoId: true, grupoId: true } }) : [];
    const actividadIds = validas.flatMap((m) => m.convocatoria.curso!.asignaturas.flatMap((a) => a.actividades.map((x) => x.id)));
    const grupoIds = [...new Set(pertenencias.map((p) => p.grupoId))];
    const entregas = actividadIds.length
      ? await this.prisma.entrega.findMany({
          where: { actividadId: { in: actividadIds }, OR: [{ matriculaId: { in: matriculaIds } }, { grupoId: { in: grupoIds } }] },
          select: { actividadId: true, matriculaId: true, grupoId: true, intentos: { select: { numero: true, enviadoEn: true }, orderBy: { numero: 'desc' } } },
        })
      : [];
    const versiones = actividadIds.length ? await this.prisma.versionActividad.findMany({ where: { actividadId: { in: actividadIds } }, select: { actividadId: true, cambiadoEn: true, antes: true, despues: true } }) : [];
    const concesiones = await concesionesDeActividades(this.prisma, actividadIds);
    const notas = new Map(
      await Promise.all(validas.map(async (m) => [m.id, await this.calificaciones.paraEstudiante(m.id, m.convocatoria.curso!.asignaturas.flatMap((a) => a.actividades.map((x) => x.id)))] as const)),
    );
    return {
      cursos: validas.map((m) => {
        const c = m.convocatoria.curso!;
        const estado = m.convocatoria.estado;
        return {
          ...resumenDeCurso(c.id, c.nombre, estado),
          matriculaId: m.id,
          soloLectura: m.estado === 'finalizada' || !admiteEntregas(estado),
          asignaturas: c.asignaturas
            .filter((a) => a.actividades.length > 0)
            .map((a) => ({
              id: a.id,
              nombre: a.nombre,
              actividades: a.actividades
                .map((x) => {
                  const miGrupo = x.conjuntoId ? pertenencias.find((p) => p.matriculaId === m.id && p.conjuntoId === x.conjuntoId) : undefined;
                  const plazo = plazoEfectivo(x, concesionesDelSujeto(concesiones.get(x.id), x.modalidad === 'individual' ? { matriculaId: m.id } : { grupoId: miGrupo?.grupoId }));
                  return { x, miGrupo, plazo };
                })
                // Se ordenan por el plazo efectivo que se muestra (el de quien consulta), no por el vencimiento general.
                .sort((p, q) => p.plazo.getTime() - q.plazo.getTime() || p.x.id.localeCompare(q.x.id))
                .map(({ x, miGrupo, plazo }) => {
                  const entrega = entregas.find((e) => e.actividadId === x.id && (x.modalidad === 'individual' ? e.matriculaId === m.id : !!miGrupo && e.grupoId === miGrupo.grupoId));
                  return this.resumenEstudiante(x, estado, m.estado, entrega?.intentos ?? [], x.modalidad === 'grupal' && !miGrupo, ahora, ultimaEdicionVisible(versiones.filter((v) => v.actividadId === x.id), x.fechaPublicacion), notas.get(m.id)?.get(x.id)?.nota ?? null, plazo);
                }),
            })),
        };
      }),
    };
  }

  async detalleParaEstudiante(usuarioId: string, actividadId: string, ahora: Date = new Date()): Promise<ActividadEstudianteDetalle> {
    const a = await this.prisma.actividad.findUnique({
      where: { id: actividadId },
      select: {
        id: true,
        titulo: true,
        descripcion: true,
        instrucciones: true,
        asignaturaId: true,
        modalidad: true,
        estado: true,
        fechaPublicacion: true,
        fechaVencimiento: true,
        vencimientoVigente: true,
        intentosMaximos: true,
        conjuntoId: true,
        conjunto: { select: { id: true, nombre: true, archivadoEn: true } },
        adjuntos: {
          where: { vigente: true },
          orderBy: [{ creadoEn: 'asc' }, { id: 'asc' }],
          select: { vigente: true, creadoEn: true, retiradoEn: true, archivo: { select: { id: true, nombreOriginal: true, formato: true, tipoMime: true, tamano: true } } },
        },
        asignatura: { select: { id: true, nombre: true, curso: { select: { id: true, nombre: true, convocatoria: { select: { id: true, estado: true } } } } } },
      },
    });
    const noExiste = () => noEncontrado('La actividad no existe.');
    if (!a) throw noExiste();
    const conv = a.asignatura.curso.convocatoria;
    const m = await this.matriculaVisible(usuarioId, conv.id, conv.estado);
    if (!m || !visibleParaEstudiante(disponibilidad(a, ahora))) throw noExiste();

    const pertenencia = a.conjuntoId ? await this.prisma.pertenenciaGrupo.findFirst({ where: { conjuntoId: a.conjuntoId, matriculaId: m.id, fechaFin: null }, select: { grupoId: true } }) : null;
    const concesiones = (await concesionesDeActividades(this.prisma, [actividadId])).get(actividadId);
    const plazo = plazoEfectivo(a, concesionesDelSujeto(concesiones, a.modalidad === 'individual' ? { matriculaId: m.id } : { grupoId: pertenencia?.grupoId }));
    const entrega = await this.prisma.entrega.findFirst({
      where: { actividadId, ...(a.modalidad === 'individual' ? { matriculaId: m.id } : { grupoId: pertenencia?.grupoId ?? '-' }) },
      select: { intentos: { select: { numero: true, enviadoEn: true }, orderBy: { numero: 'desc' } } },
    });
    const filas = await this.prisma.intentoEntrega.findMany({
      where: {
        entrega: { actividadId },
        OR:
          a.modalidad === 'individual'
            ? [{ entrega: { matriculaId: m.id } }]
            : [...(pertenencia ? [{ entrega: { grupoId: pertenencia.grupoId } }] : []), { integrantes: { some: { estudianteId: usuarioId } } }],
      },
      select: seleccionIntento,
      orderBy: [{ enviadoEn: 'asc' }, { id: 'asc' }],
    });
    let miGrupo: MiGrupoVista | null = null;
    if (pertenencia) {
      const g = await this.prisma.grupo.findUnique({
        where: { id: pertenencia.grupoId },
        select: {
          id: true,
          nombre: true,
          integrantes: true,
          capacidadMinima: true,
          pertenencias: { where: { fechaFin: null }, select: { estudiante: { select: { nombres: true, apellidos: true, correo: true } } } },
        },
      });
      if (g) {
        miGrupo = {
          id: g.id,
          nombre: g.nombre,
          totalIntegrantes: g.integrantes,
          capacidadMinima: g.capacidadMinima,
          porDebajoDelMinimo: g.capacidadMinima !== null && g.integrantes < g.capacidadMinima,
          integrantes: g.pertenencias.map((p) => p.estudiante).sort(porNombre),
        };
      }
    }
    const versiones = await this.prisma.versionActividad.findMany({ where: { actividadId }, select: { actividadId: true, cambiadoEn: true, antes: true, despues: true } });
    const calificacion = (await this.calificaciones.paraEstudiante(m.id, [actividadId])).get(actividadId) ?? null;
    const resumen = this.resumenEstudiante(a, conv.estado, m.estado, entrega?.intentos ?? [], a.modalidad === 'grupal' && !pertenencia, ahora, ultimaEdicionVisible(versiones, a.fechaPublicacion), calificacion?.nota ?? null, plazo);
    const avisos: string[] = [];
    if (estadoDeCurso(conv.estado) === 'en_preparacion') avisos.push('El curso aún no ha comenzado.');
    if (resumen.sinGrupo) avisos.push('Esta actividad es grupal y todavía no estás en ningún grupo: pídele a tu tutor que te ubique.');
    if (miGrupo?.porDebajoDelMinimo) avisos.push('Tu grupo tiene menos integrantes que el mínimo previsto.');
    return {
      ...resumen,
      asignatura: { id: a.asignatura.id, nombre: a.asignatura.nombre },
      curso: { ...resumenDeCurso(a.asignatura.curso.id, a.asignatura.curso.nombre, conv.estado), matriculaId: m.id, soloLectura: m.estado === 'finalizada' || !admiteEntregas(conv.estado) },
      descripcion: a.descripcion,
      instrucciones: a.instrucciones,
      adjuntos: a.adjuntos.map((x) => ({
        archivoId: x.archivo.id,
        nombre: x.archivo.nombreOriginal,
        formato: x.archivo.formato,
        tipoMime: x.archivo.tipoMime,
        tamano: x.archivo.tamano,
        vigente: true,
        agregadoEn: x.creadoEn.toISOString(),
        retiradoEn: null,
      })),
      conjunto: a.conjunto ? { id: a.conjunto.id, nombre: a.conjunto.nombre } : null,
      miGrupo,
      avisos,
      intentos: filas.map(intentoVista),
      calificacion,
    };
  }

  /**
   * D-136, D-137, D-144, D-149, D-150. `recibidoEn` es el instante en que el servidor terminó de recibir la petición (lo fija el
   * controlador): con él se comprueba el plazo, sin contar el análisis antivirus ni la hora del cliente.
   */
  async enviarIntento(actor: Actor, actividadId: string, archivos: ArchivoRecibido[], dto: EnviarIntentoDto, recibidoEn: Date): Promise<ResultadoEnvio> {
    // 1. Comprobación previa sin bloqueos: evita analizar y guardar archivos de quien no puede entregar.
    const { convocatoriaId, matriculaId } = await this.comprobarEnvioPrevio(actor.id, actividadId, recibidoEn);
    if (!archivos.length) throw solicitudIncorrecta('archivos-requeridos', 'Adjunta al menos un archivo.');
    if (archivos.length > MAX_ARCHIVOS_INTENTO) throw solicitudIncorrecta('demasiados-archivos', `Un intento admite como mucho ${MAX_ARCHIVOS_INTENTO} archivos.`);
    const comentario = textoOpcional(dto.comentario) ?? null;

    // 2. Los archivos se validan, analizan y guardan FUERA de la transacción; si algo falla se descartan.
    const preparados: ArchivoPreparado[] = [];
    try {
      for (const a of archivos) preparados.push(await this.archivos.preparar(a, actor.id, actor.direccionIp, FORMATOS_ENTREGA));
      const intentoId = await this.prisma.$transaction((tx) => this.insertarIntento(tx, actor, actividadId, convocatoriaId, matriculaId, preparados, comentario, dto.intentosVistos, recibidoEn), OPCIONES_TX);
      const detalle = await this.detalleParaEstudiante(actor.id, actividadId, recibidoEn);
      const intento = detalle.intentos.find((i) => i.id === intentoId);
      return { intento: intento ?? (await this.intentoPorId(intentoId)), actividad: detalle };
    } catch (error) {
      await Promise.all(preparados.map((p) => this.archivos.descartar(p.claveAlmacenamiento)));
      if (error instanceof Prisma.PrismaClientKnownRequestError && `${error.message} ${JSON.stringify(error.meta ?? {})}`.includes('matricula-no-vigente')) {
        throw conflicto('matricula-no-vigente', 'Tu matrícula ya no está vigente.');
      }
      throw error;
    }
  }

  /**
   * Quién puede entregar ahora, sin bloqueos y sin leer el cuerpo: matrícula vigente de la sesión, actividad visible y abierta y
   * estado del curso (reglas de `reglas.ts`). La usa la guardia que va ANTES de multer (no se recibe un envío que se va a rechazar) y
   * `enviarIntento`; la transacción del envío lo vuelve a comprobar con bloqueos.
   */
  async comprobarEnvioPrevio(usuarioId: string, actividadId: string, ahora: Date): Promise<{ convocatoriaId: string; matriculaId: string }> {
    const previo = await this.prisma.actividad.findUnique({
      where: { id: actividadId },
      select: { id: true, estado: true, modalidad: true, conjuntoId: true, fechaPublicacion: true, vencimientoVigente: true, asignatura: { select: { curso: { select: { convocatoriaId: true, convocatoria: { select: { estado: true } } } } } } },
    });
    if (!previo || previo.estado !== 'publicada') throw noEncontrado('La actividad no existe.');
    const convocatoriaId = previo.asignatura.curso.convocatoriaId;
    const estado = previo.asignatura.curso.convocatoria.estado;
    const propia = await this.matriculaVisible(usuarioId, convocatoriaId, estado);
    if (!propia || !visibleParaEstudiante(disponibilidad(previo, ahora))) throw noEncontrado('La actividad no existe.');
    this.exigirEstadoDeEntrega(estado);
    if (propia.estado !== 'vigente') throw noEncontrado('La actividad no existe.');
    // Fase C: rige el plazo del sujeto (su concesión o la de su grupo), no solo el general.
    const grupo = previo.modalidad === 'grupal' && previo.conjuntoId ? await this.prisma.pertenenciaGrupo.findFirst({ where: { conjuntoId: previo.conjuntoId, matriculaId: propia.id, fechaFin: null }, select: { grupoId: true } }) : null;
    const concesiones = (await concesionesDeActividades(this.prisma, [previo.id])).get(previo.id);
    const plazo = plazoEfectivo(previo, concesionesDelSujeto(concesiones, previo.modalidad === 'individual' ? { matriculaId: propia.id } : { grupoId: grupo?.grupoId }));
    if (disponibilidadPara(previo, plazo, ahora) === 'cerrada') throw this.cerrada();
    return { convocatoriaId, matriculaId: propia.id };
  }

  private async insertarIntento(
    tx: Tx,
    actor: Actor,
    actividadId: string,
    convocatoriaId: string,
    matriculaId: string,
    preparados: ArchivoPreparado[],
    comentario: string | null,
    intentosVistos: number,
    ahora: Date,
  ): Promise<string> {
    const noExiste = () => noEncontrado('La actividad no existe.');
    const estadoConv = await leerEstadoBloqueando(tx, convocatoriaId);
    if (estadoConv === 'cancelada') throw noExiste();
    this.exigirEstadoDeEntrega(estadoConv);
    await tx.$queryRaw`SELECT id FROM actividades WHERE id = ${actividadId} FOR SHARE`;
    const a = await tx.actividad.findUnique({ where: { id: actividadId }, select: { id: true, estado: true, modalidad: true, conjuntoId: true, fechaPublicacion: true, vencimientoVigente: true, intentosMaximos: true } });
    if (!a || a.estado !== 'publicada' || !visibleParaEstudiante(disponibilidad(a, ahora))) throw noExiste();
    // Las concesiones solo cambian con la actividad FOR UPDATE (aprobar): con la actividad FOR SHARE esta lectura es estable.
    const concesiones = (await concesionesDeActividades(tx, [actividadId])).get(actividadId);
    const cerradaParaElSujeto = (sujeto: { matriculaId?: string; grupoId?: string }) => {
      if (ahora.getTime() >= plazoEfectivo(a, concesionesDelSujeto(concesiones, sujeto)).getTime()) throw this.cerrada();
    };
    const vigente = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM matriculas WHERE id = ${matriculaId} AND estado = 'vigente' FOR SHARE`;
    if (!vigente[0]) throw noExiste();

    let entregaId: string;
    let plazo: Date;
    let integrantes: { id: string; matriculaId: string; estudianteId: string }[] = [];
    if (a.modalidad === 'individual') {
      cerradaParaElSujeto({ matriculaId });
      plazo = plazoEfectivo(a, concesionesDelSujeto(concesiones, { matriculaId }));
      await tx.$executeRaw`INSERT INTO entregas (id, actividad_id, modalidad, matricula_id) VALUES (${randomUUID()}, ${actividadId}, 'individual'::modalidad_actividad, ${matriculaId}) ON CONFLICT DO NOTHING`;
      const filas = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM entregas WHERE actividad_id = ${actividadId} AND matricula_id = ${matriculaId} FOR UPDATE`;
      entregaId = filas[0]!.id;
    } else {
      const conjuntoId = a.conjuntoId!;
      await tx.$queryRaw`SELECT id FROM conjuntos_grupos WHERE id = ${conjuntoId} FOR SHARE`;
      const previa = await tx.pertenenciaGrupo.findFirst({ where: { conjuntoId, matriculaId, fechaFin: null }, select: { grupoId: true } });
      if (!previa) throw this.sinGrupo();
      await tx.$queryRaw`SELECT id FROM grupos WHERE id = ${previa.grupoId} FOR SHARE`;
      // Con el grupo bloqueado, la pertenencia no puede cambiar hasta el final: se relee para ver un movimiento ya confirmado.
      const actual = await tx.pertenenciaGrupo.findFirst({ where: { conjuntoId, matriculaId, fechaFin: null }, select: { grupoId: true } });
      if (!actual || actual.grupoId !== previa.grupoId) throw this.sinGrupo();
      cerradaParaElSujeto({ grupoId: actual.grupoId });
      plazo = plazoEfectivo(a, concesionesDelSujeto(concesiones, { grupoId: actual.grupoId }));
      await tx.$executeRaw`INSERT INTO entregas (id, actividad_id, modalidad, grupo_id, conjunto_id) VALUES (${randomUUID()}, ${actividadId}, 'grupal'::modalidad_actividad, ${actual.grupoId}, ${conjuntoId}) ON CONFLICT DO NOTHING`;
      const filas = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM entregas WHERE actividad_id = ${actividadId} AND grupo_id = ${actual.grupoId} FOR UPDATE`;
      entregaId = filas[0]!.id;
      integrantes = await tx.pertenenciaGrupo.findMany({ where: { grupoId: actual.grupoId, fechaFin: null }, select: { id: true, matriculaId: true, estudianteId: true } });
    }

    // Con la entrega bloqueada la cuenta es exacta: dos envíos del mismo sujeto no pueden numerarse igual ni saltarse el máximo.
    const usados = await tx.intentoEntrega.count({ where: { entregaId } });
    if (usados !== intentosVistos) {
      throw conflicto('intentos-cambiaron', a.modalidad === 'grupal' ? 'Otro integrante acaba de entregar. Revisa los intentos y vuelve a intentarlo.' : 'Los intentos cambiaron mientras tanto. Revisa y vuelve a intentarlo.');
    }
    if (usados >= intentosPermitidos(a)) throw conflicto('intentos-agotados', 'Ya usaste todos los intentos permitidos.');

    const intento = await tx.intentoEntrega.create({
      data: { entregaId, numero: usados + 1, enviadoEn: ahora, enviadoPorId: actor.id, matriculaEnviaId: matriculaId, comentario, plazoAplicado: plazo },
      select: { id: true },
    });
    let orden = 0;
    for (const p of preparados) {
      orden += 1;
      const archivo = await tx.archivo.create({ data: { ...p, subidoPorId: actor.id }, select: { id: true } });
      await tx.archivoIntento.create({ data: { intentoId: intento.id, archivoId: archivo.id, orden } });
    }
    if (integrantes.length) {
      await tx.integranteIntento.createMany({ data: integrantes.map((i) => ({ intentoId: intento.id, pertenenciaId: i.id, matriculaId: i.matriculaId, estudianteId: i.estudianteId })) });
    }
    await this.auditoria.registrar(
      {
        actorId: actor.id,
        accion: 'entrega.intento_enviado',
        recurso: 'intento_entrega',
        recursoId: intento.id,
        valorNuevo: { actividadId, entregaId, numero: usados + 1, archivos: preparados.length, integrantes: integrantes.length, modalidad: a.modalidad },
        direccionIp: actor.direccionIp,
      },
      tx,
    );
    // Módulo 14 (D-295): cada intento nuevo queda por revisar; avisa a los tutores con alcance. Sin nombres ni comentario (D-297).
    await this.notificaciones.emitir({ tipo: 'entregas_por_revisar', claveEvento: `entrega.intento:${intento.id}`, recurso: 'intento_entrega', recursoId: intento.id, datos: { actividadId } }, tx);
    return intento.id;
  }

  // ================================================================================ tutor y gestión

  /** D-141: quién entregó, cuándo y cuántos intentos lleva, quién falta, sin grupo y aviso del mínimo (D-151). */
  async resumenDeActividad(actividadId: string, quien: Consulta, ahora: Date = new Date()): Promise<EntregasDeActividadVista> {
    const a = await this.actividadConsultable(actividadId, quien);
    const conv = a.asignatura.curso.convocatoria;
    const d = disponibilidad(a, ahora);
    const permitidos = intentosPermitidos(a);
    const concesiones = (await concesionesDeActividades(this.prisma, [actividadId])).get(actividadId);
    const entregas = await this.prisma.entrega.findMany({
      where: { actividadId },
      select: { id: true, matriculaId: true, grupoId: true, intentos: { orderBy: { numero: 'desc' }, select: { id: true, numero: true, enviadoEn: true, enviadoPor: { select: { nombres: true, apellidos: true, correo: true } } } } },
    });
    const notas = await this.calificaciones.resumenesDeActividad(actividadId);
    const sujetos: SujetoEntregaVista[] = [];
    const sinGrupo: EntregasDeActividadVista['sinGrupo'] = [];
    const porDebajo: EntregasDeActividadVista['gruposPorDebajoDelMinimo'] = [];
    const construir = (e: (typeof entregas)[number] | undefined, base: Pick<SujetoEntregaVista, 'tipo' | 'matriculaId' | 'grupoId' | 'nombre' | 'correo' | 'integrantes'> & { grupoArchivado?: boolean }): SujetoEntregaVista => {
      const ultimo = e?.intentos[0];
      // Plazo del sujeto (fase C): su concesión o la de su grupo; sin ella, el general vigente.
      const plazo = plazoEfectivo(a, concesionesDelSujeto(concesiones, { matriculaId: base.matriculaId, grupoId: base.grupoId }));
      return {
        ...base,
        entregaId: e?.id ?? null,
        retirado: false,
        grupoArchivado: base.grupoArchivado ?? false,
        plazo: fechaHoraVista(plazo),
        plazoExtendido: plazo.getTime() > a.fechaVencimiento.getTime(),
        estado: estadoParaEstudiante(disponibilidadPara(a, plazo, ahora), e?.intentos.length ?? 0),
        intentosUsados: e?.intentos.length ?? 0,
        intentosPermitidos: permitidos,
        ultimoEnvio: ultimo ? { intentoId: ultimo.id, numero: ultimo.numero, enviadoEn: fechaHoraVista(ultimo.enviadoEn), enviadoPor: ultimo.enviadoPor } : null,
        calificacion: e ? (notas.get(e.id) ?? null) : null,
      };
    };
    const matriculas = await this.prisma.matricula.findMany({
      where: { convocatoriaId: conv.id, estado: matriculasVisibles(estadoDeCurso(conv.estado)) },
      select: { id: true, estudiante: { select: { nombres: true, apellidos: true, correo: true } } },
    });
    if (a.modalidad === 'individual') {
      for (const m of matriculas) {
        sujetos.push(construir(entregas.find((e) => e.matriculaId === m.id), { tipo: 'estudiante', matriculaId: m.id, grupoId: null, nombre: `${m.estudiante.apellidos} ${m.estudiante.nombres}`, correo: m.estudiante.correo, integrantes: [] }));
      }
    } else if (a.conjuntoId) {
      const grupos = await this.prisma.grupo.findMany({
        where: { conjuntoId: a.conjuntoId },
        orderBy: [{ orden: 'asc' }, { id: 'asc' }],
        select: { id: true, nombre: true, capacidadMinima: true, integrantes: true, archivadoEn: true, pertenencias: { where: { fechaFin: null }, select: { estudiante: { select: { nombres: true, apellidos: true, correo: true } } } } },
      });
      for (const g of grupos) {
        const e = entregas.find((x) => x.grupoId === g.id);
        if (g.archivadoEn && !e) continue;
        sujetos.push(construir(e, { tipo: 'grupo', matriculaId: null, grupoId: g.id, nombre: g.nombre, correo: null, integrantes: g.pertenencias.map((p) => p.estudiante).sort(porNombre), grupoArchivado: !!g.archivadoEn }));
        if (!g.archivadoEn && g.capacidadMinima !== null && g.integrantes < g.capacidadMinima) {
          porDebajo.push({ grupoId: g.id, nombre: g.nombre, totalIntegrantes: g.integrantes, capacidadMinima: g.capacidadMinima });
        }
      }
      const ubicados = new Set((await this.prisma.pertenenciaGrupo.findMany({ where: { conjuntoId: a.conjuntoId, fechaFin: null }, select: { matriculaId: true } })).map((p) => p.matriculaId));
      for (const m of matriculas) if (!ubicados.has(m.id)) sinGrupo.push({ matriculaId: m.id, ...m.estudiante });
      sinGrupo.sort(porNombre);
    }
    sujetos.sort((x, y) => x.nombre.localeCompare(y.nombre, 'es'));
    const entregaron = sujetos.filter((s) => s.intentosUsados > 0).length;
    return {
      actividad: {
        id: a.id,
        titulo: a.titulo,
        asignaturaId: a.asignaturaId,
        modalidad: a.modalidad,
        disponibilidad: d,
        fechaVencimiento: fechaHoraVista(a.vencimientoVigente),
        vencimientoOriginal: fechaHoraVista(a.fechaVencimiento),
        intentosMaximos: a.intentosMaximos,
        conjunto: a.conjunto ? { id: a.conjunto.id, nombre: a.conjunto.nombre, archivado: !!a.conjunto.archivadoEn } : null,
      },
      curso: resumenDeCurso(a.asignatura.curso.id, a.asignatura.curso.nombre, conv.estado),
      totales: { esperados: sujetos.length, entregaron, faltan: sujetos.length - entregaron },
      sujetos,
      sinGrupo,
      gruposPorDebajoDelMinimo: porDebajo,
      calificaciones: await this.calificaciones.deActividad(a, conv.estado, quien.tipo === 'tutor', ahora),
    };
  }

  /** Una entrega con todos sus intentos. 404 si no es del alcance de quien consulta. */
  async detalleDeEntrega(entregaId: string, quien: Consulta, ahora: Date = new Date()): Promise<EntregaDetalleVista> {
    const e = await this.prisma.entrega.findUnique({ where: { id: entregaId }, select: { id: true, actividadId: true, matriculaId: true, grupoId: true } });
    if (!e) throw noEncontrado('La entrega no existe.');
    const resumen = await this.resumenDeActividad(e.actividadId, quien, ahora);
    const intentos = await this.prisma.intentoEntrega.findMany({ where: { entregaId }, select: seleccionIntento, orderBy: { numero: 'asc' } });
    let sujeto = resumen.sujetos.find((s) => s.entregaId === entregaId);
    if (!sujeto) {
      // Estudiante retirado o grupo archivado que ya no figura entre los sujetos esperados: se arma desde la propia entrega y se marca.
      const ultimo = intentos[intentos.length - 1];
      const general = resumen.actividad.disponibilidad;
      const concesiones = (await concesionesDeActividades(this.prisma, [e.actividadId])).get(e.actividadId);
      const plazo = plazoEfectivo({ vencimientoVigente: new Date(resumen.actividad.fechaVencimiento.iso) }, concesionesDelSujeto(concesiones, { matriculaId: e.matriculaId, grupoId: e.grupoId }));
      const comun = {
        entregaId,
        plazo: fechaHoraVista(plazo),
        plazoExtendido: plazo.getTime() > new Date(resumen.actividad.vencimientoOriginal.iso).getTime(),
        estado: estadoParaEstudiante(general === 'borrador' || general === 'programada' ? general : plazo.getTime() > ahora.getTime() ? 'abierta' : 'cerrada', intentos.length),
        intentosUsados: intentos.length,
        intentosPermitidos: resumen.actividad.intentosMaximos,
        ultimoEnvio: ultimo ? { intentoId: ultimo.id, numero: ultimo.numero, enviadoEn: fechaHoraVista(ultimo.enviadoEn), enviadoPor: { nombres: ultimo.enviadoPor.nombres, apellidos: ultimo.enviadoPor.apellidos, correo: ultimo.enviadoPor.correo } } : null,
        calificacion: (await this.calificaciones.resumenesDeActividad(e.actividadId)).get(entregaId) ?? null,
      };
      if (e.matriculaId) {
        const m = await this.prisma.matricula.findUniqueOrThrow({ where: { id: e.matriculaId }, select: { estudiante: { select: { nombres: true, apellidos: true, correo: true } } } });
        sujeto = { ...comun, tipo: 'estudiante', matriculaId: e.matriculaId, grupoId: null, nombre: `${m.estudiante.apellidos} ${m.estudiante.nombres}`, correo: m.estudiante.correo, integrantes: [], retirado: true, grupoArchivado: false };
      } else {
        const g = await this.prisma.grupo.findUniqueOrThrow({
          where: { id: e.grupoId! },
          select: { nombre: true, archivadoEn: true, pertenencias: { where: { fechaFin: null }, select: { estudiante: { select: { nombres: true, apellidos: true, correo: true } } } } },
        });
        sujeto = { ...comun, tipo: 'grupo', matriculaId: null, grupoId: e.grupoId, nombre: g.nombre, correo: null, integrantes: g.pertenencias.map((p) => p.estudiante).sort(porNombre), retirado: false, grupoArchivado: !!g.archivadoEn };
      }
    }
    return {
      entrega: {
        id: entregaId,
        actividad: { id: resumen.actividad.id, titulo: resumen.actividad.titulo, asignaturaId: resumen.actividad.asignaturaId, modalidad: resumen.actividad.modalidad },
        sujeto,
        intentos: intentos.map(intentoVista),
        calificacion: await this.calificaciones.detalleDeEntrega(entregaId),
        calificaciones: resumen.calificaciones,
      },
    };
  }

  // ================================================================================ descarga

  /**
   * Archivo de un intento, resuelto en una consulta que recorre archivo → intento → entrega → actividad → asignatura → curso.
   * Tutor con alcance, administración (con auditoría, D-147) o estudiante: el propio (individual) o, en una actividad grupal, un
   * integrante de la fotografía o del grupo vigente (D-145). Todo lo demás es un 404 uniforme.
   */
  async archivoDeIntento(
    usuarioId: string,
    intentoId: string,
    archivoId: string,
    quien: { tipo: 'tutor' } | { tipo: 'estudiante' } | { tipo: 'gestion'; programas?: string[] },
    ahora: Date = new Date(),
  ) {
    const fila = await this.prisma.archivoIntento.findFirst({
      where: { intentoId, archivoId },
      select: {
        archivo: { select: { id: true, claveAlmacenamiento: true, nombreOriginal: true, tipoMime: true, tamano: true, estado: true, subidoPorId: true } },
        intento: {
          select: {
            integrantes: { where: { estudianteId: usuarioId }, select: { id: true } },
            entrega: {
              select: {
                actividadId: true,
                matriculaId: true,
                grupoId: true,
                actividad: {
                  select: {
                    estado: true,
                    fechaPublicacion: true,
                    vencimientoVigente: true,
                    asignaturaId: true,
                    asignatura: { select: { curso: { select: { convocatoria: { select: { id: true, estado: true, programaId: true } } } } } },
                  },
                },
              },
            },
          },
        },
      },
    });
    const noExiste = () => noEncontrado('El archivo no existe.');
    if (!fila || fila.archivo.estado === 'en_cuarentena') throw noExiste();
    const e = fila.intento.entrega;
    const conv = e.actividad.asignatura.curso.convocatoria;
    // Curso Cancelado: solo administración consulta y descarga (solo lectura); tutor y estudiante, 404.
    if (conv.estado === 'cancelada' && quien.tipo !== 'gestion') throw noExiste();
    if (quien.tipo === 'tutor') {
      if (!(await tutorAlcanzaAsignatura(this.prisma, usuarioId, e.actividad.asignaturaId))) throw noExiste();
    } else if (quien.tipo === 'gestion') {
      if (quien.programas && !quien.programas.includes(conv.programaId)) throw noExiste();
    } else {
      const m = await this.matriculaVisible(usuarioId, conv.id, conv.estado);
      if (!m || !visibleParaEstudiante(disponibilidad(e.actividad, ahora)) || e.actividad.estado !== 'publicada') throw noExiste();
      const propio = e.matriculaId === m.id;
      const enFotografia = fila.intento.integrantes.length > 0;
      const enGrupoVigente = !!e.grupoId && !!(await this.prisma.pertenenciaGrupo.findFirst({ where: { grupoId: e.grupoId, matriculaId: m.id, fechaFin: null }, select: { id: true } }));
      if (!propio && !enFotografia && !enGrupoVigente) throw noExiste();
    }
    if (fila.archivo.subidoPorId !== usuarioId) {
      await this.auditoria.registrar({ actorId: usuarioId, accion: 'archivo.descargado', recurso: 'archivo', recursoId: archivoId, valorNuevo: { intentoId, actividadId: e.actividadId } });
    }
    return { ...fila.archivo, contenido: this.archivos.leer(fila.archivo.claveAlmacenamiento) };
  }

  // ================================================================================ auxiliares

  private async matriculaVisible(usuarioId: string, convocatoriaId: string, estado: EstadoConvocatoria) {
    if (estado === 'cancelada') return null;
    return this.prisma.matricula.findFirst({ where: { estudianteId: usuarioId, convocatoriaId, estado: matriculasVisibles(estadoDeCurso(estado)) }, select: { id: true, estado: true } });
  }

  private async intentoPorId(intentoId: string): Promise<IntentoVista> {
    const i = await this.prisma.intentoEntrega.findUniqueOrThrow({ where: { id: intentoId }, select: seleccionIntento });
    return intentoVista(i);
  }

  private async actividadConsultable(actividadId: string, quien: Consulta) {
    const a = await this.prisma.actividad.findUnique({
      where: { id: actividadId },
      select: {
        id: true,
        titulo: true,
        estado: true,
        modalidad: true,
        fechaPublicacion: true,
        fechaVencimiento: true,
        vencimientoVigente: true,
        intentosMaximos: true,
        asignaturaId: true,
        conjuntoId: true,
        calificacionesPublicadasEn: true,
        conjunto: { select: { id: true, nombre: true, archivadoEn: true } },
        asignatura: { select: { curso: { select: { id: true, nombre: true, convocatoria: { select: { id: true, estado: true, programaId: true } } } } } },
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
    return a;
  }

  private resumenEstudiante(
    x: { id: string; titulo: string; asignaturaId: string; modalidad: ModalidadActividad; estado: 'borrador' | 'publicada'; fechaPublicacion: Date; fechaVencimiento: Date; vencimientoVigente: Date; intentosMaximos: number },
    estadoConv: EstadoConvocatoria,
    estadoMatricula: string,
    intentos: { numero: number; enviadoEn: Date }[],
    sinGrupo: boolean,
    ahora: Date,
    actualizada: Date | null,
    nota: number | null,
    plazo: Date,
  ): ActividadEstudianteResumen {
    const d = disponibilidadPara(x, plazo, ahora);
    const usados = intentos.length;
    const permitidos = intentosPermitidos(x);
    let motivo: MotivoSinEntregaVista | null = estadoMatricula === 'vigente' ? motivoSinEntrega(d, estadoConv, usados, permitidos) : 'curso-solo-lectura';
    if (motivo === null && sinGrupo) motivo = 'sin-grupo';
    return {
      id: x.id,
      titulo: x.titulo,
      asignaturaId: x.asignaturaId,
      modalidad: x.modalidad,
      disponibilidad: d,
      estado: estadoParaEstudiante(d, usados),
      fechaPublicacion: fechaHoraVista(x.fechaPublicacion),
      fechaVencimiento: fechaHoraVista(plazo),
      vencimientoOriginal: fechaHoraVista(x.fechaVencimiento),
      plazoExtendido: plazo.getTime() > x.fechaVencimiento.getTime(),
      intentosMaximos: permitidos,
      intentosUsados: usados,
      intentosRestantes: Math.max(permitidos - usados, 0),
      ultimoEnvio: intentos[0] ? fechaHoraVista(intentos[0].enviadoEn) : null,
      puedeEntregar: motivo === null,
      motivoSinEntrega: motivo,
      sinGrupo,
      actualizadaEn: actualizada ? fechaHoraVista(actualizada) : null,
      nota,
    };
  }

  /** D-140: solo se entrega con el curso En curso. */
  private exigirEstadoDeEntrega(estado: EstadoConvocatoria): void {
    if (admiteEntregas(estado)) return;
    if (estadoDeCurso(estado) === 'en_preparacion') throw conflicto('curso-no-iniciado', 'El curso aún no ha comenzado: todavía no se puede entregar.');
    throw conflicto('entregas-solo-lectura', 'Con el curso en este estado las entregas son de solo consulta.');
  }

  private cerrada() {
    return conflicto('actividad-cerrada', 'La actividad ya cerró: no se aceptan más entregas.');
  }

  private sinGrupo() {
    return conflicto('sin-grupo', 'Esta actividad es grupal y no estás en ningún grupo del conjunto. Pídele a tu tutor que te ubique.');
  }
}

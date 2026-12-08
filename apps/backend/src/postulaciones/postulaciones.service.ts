import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, type EstadoConvocatoria, type EstadoDocumento, type EstadoPostulacion } from '../generated/prisma/client.js';
import { ArchivosService, type ArchivoRecibido } from '../archivos/archivos.service.js';
import { bloquearConvocatoria } from '../admisiones/cupos.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import type { AccionAuditoria } from '../auditoria/catalogo.js';
import { hoyEnZona } from '../convocatorias/convocatorias.service.js';
import { conflicto, deFecha, noEncontrado, solicitudIncorrecta } from '../institucional/comun.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Actor } from '../usuarios/usuarios.service.js';
import { transicionPostulacion } from './transicion.js';
import { zonaInstitucional } from '../comun/zona-horaria.js';

export interface ArchivoVista {
  id: string;
  nombre: string;
  tamano: number;
  formato: string;
  subidoEn: string;
  /** Fecha en que la política de retención borró el contenido (D-404); nulo mientras exista. */
  eliminadoEn: string | null;
}

export interface DocumentoVista {
  requisito: { id: string; nombre: string; descripcion: string | null; obligatorio: boolean; variosArchivos: boolean; indicaciones: string | null };
  /** Nulo mientras no se haya subido ningún archivo para el requisito. */
  documentoId: string | null;
  estado: EstadoDocumento | null;
  enCorreccion: boolean;
  archivos: ArchivoVista[];
  ultimaRevision: { resultado: EstadoDocumento; observacion: string | null; creadoEn: string; revisor: string } | null;
}

export interface PostulacionVista {
  id: string;
  estado: EstadoPostulacion;
  creadoEn: string;
  enviadaEn: string | null;
  motivoCorreccion: string | null;
  convocatoria: {
    id: string;
    nombre: string;
    estado: EstadoConvocatoria;
    aperturaPostulaciones: string | null;
    cierrePostulaciones: string | null;
    programa: { id: string; codigo: string; nombre: string };
  };
  postulante: { id: string; nombres: string; apellidos: string; correo: string; telefono: string; identificacion: string };
  datosEnviados: Prisma.JsonValue | null;
  documentos: DocumentoVista[];
  historial: { estadoAnterior: EstadoPostulacion | null; estadoNuevo: EstadoPostulacion; motivo: string | null; creadoEn: string; actor: string | null }[];
}

export interface PostulacionResumen {
  id: string;
  estado: EstadoPostulacion;
  enviadaEn: string | null;
  convocatoria: { id: string; nombre: string; estado: EstadoConvocatoria; cierrePostulaciones: string | null; programa: { codigo: string; nombre: string } };
  postulante: { nombres: string; apellidos: string; correo: string; identificacion: string };
  documentos: { obligatorios: number; aprobados: number; rechazados: number };
}

/** Estados con revisión pendiente: se rechazan solos al vencer la revisión adicional (D-034). */
export const ESTADOS_PENDIENTES: EstadoPostulacion[] = ['recibida', 'en_revision', 'pendiente_correccion'];
export const MOTIVO_CIERRE = 'Revisión no completada al cierre';
/** D-058: validadas sin decisión y en lista de espera al terminar el período adicional de revisión. */
export const ESTADOS_SIN_DECISION: EstadoPostulacion[] = ['validada', 'lista_espera'];
export const MOTIVO_SIN_DECISION = 'Sin decisión de admisión al terminar el período de revisión';

const nombre = (u: { nombres: string; apellidos: string }) => `${u.nombres} ${u.apellidos}`;

const seleccion = {
  id: true,
  estado: true,
  creadoEn: true,
  enviadaEn: true,
  motivoCorreccion: true,
  datosEnviados: true,
  convocatoria: {
    select: {
      id: true,
      nombre: true,
      estado: true,
      aperturaPostulaciones: true,
      cierrePostulaciones: true,
      diasRevision: true,
      programa: { select: { id: true, codigo: true, nombre: true } },
      requisitos: {
        select: {
          id: true,
          obligatorio: true,
          variosArchivos: true,
          indicaciones: true,
          tipoDocumento: { select: { nombre: true, descripcion: true } },
        },
        orderBy: [{ orden: 'asc' }, { id: 'asc' }],
      },
    },
  },
  postulante: {
    select: { id: true, nombres: true, apellidos: true, correo: true, telefono: true, tipoIdentificacion: true, numeroIdentificacion: true },
  },
  documentos: {
    select: {
      id: true,
      requisitoId: true,
      estado: true,
      enCorreccion: true,
      archivos: {
        where: { vigente: true },
        select: { archivo: { select: { id: true, nombreOriginal: true, tamano: true, formato: true, subidoEn: true, eliminadoEn: true } } },
        orderBy: { creadoEn: 'asc' },
      },
      revisiones: {
        select: { resultado: true, observacion: true, creadoEn: true, revisor: { select: { nombres: true, apellidos: true } } },
        orderBy: { creadoEn: 'desc' },
        take: 1,
      },
    },
  },
  historial: {
    select: { estadoAnterior: true, estadoNuevo: true, motivo: true, creadoEn: true, actor: { select: { nombres: true, apellidos: true } } },
    orderBy: { creadoEn: 'asc' },
  },
} as const satisfies Prisma.PostulacionSelect;

type Fila = Prisma.PostulacionGetPayload<{ select: typeof seleccion }>;

function aVista(p: Fila): PostulacionVista {
  return {
    id: p.id,
    estado: p.estado,
    creadoEn: p.creadoEn.toISOString(),
    enviadaEn: p.enviadaEn?.toISOString() ?? null,
    motivoCorreccion: p.motivoCorreccion,
    convocatoria: {
      id: p.convocatoria.id,
      nombre: p.convocatoria.nombre,
      estado: p.convocatoria.estado,
      aperturaPostulaciones: p.convocatoria.aperturaPostulaciones ? deFecha(p.convocatoria.aperturaPostulaciones) : null,
      cierrePostulaciones: p.convocatoria.cierrePostulaciones ? deFecha(p.convocatoria.cierrePostulaciones) : null,
      programa: p.convocatoria.programa,
    },
    postulante: {
      id: p.postulante.id,
      nombres: p.postulante.nombres,
      apellidos: p.postulante.apellidos,
      correo: p.postulante.correo,
      telefono: p.postulante.telefono,
      identificacion: p.postulante.numeroIdentificacion,
    },
    datosEnviados: p.datosEnviados,
    documentos: p.convocatoria.requisitos.map((r) => {
      const d = p.documentos.find((x) => x.requisitoId === r.id);
      const rev = d?.revisiones[0];
      return {
        requisito: {
          id: r.id,
          nombre: r.tipoDocumento.nombre,
          descripcion: r.tipoDocumento.descripcion,
          obligatorio: r.obligatorio,
          variosArchivos: r.variosArchivos,
          indicaciones: r.indicaciones,
        },
        documentoId: d?.id ?? null,
        estado: d?.estado ?? null,
        enCorreccion: d?.enCorreccion ?? false,
        archivos: (d?.archivos ?? []).map(({ archivo: a }) => ({
          id: a.id,
          nombre: a.nombreOriginal,
          tamano: a.tamano,
          formato: a.formato,
          subidoEn: a.subidoEn.toISOString(),
          eliminadoEn: a.eliminadoEn?.toISOString() ?? null,
        })),
        ultimaRevision: rev
          ? { resultado: rev.resultado, observacion: rev.observacion, creadoEn: rev.creadoEn.toISOString(), revisor: nombre(rev.revisor) }
          : null,
      };
    }),
    historial: p.historial.map((h) => ({
      estadoAnterior: h.estadoAnterior,
      estadoNuevo: h.estadoNuevo,
      motivo: h.motivo,
      creadoEn: h.creadoEn.toISOString(),
      actor: h.actor ? nombre(h.actor) : null,
    })),
  };
}

type Cliente = Prisma.TransactionClient;

/** Condición de la lista de revisión (§6.5): sin borradores, con el alcance del coordinador. La reutilizan los reportes (§17). */
export function dondePostulaciones(
  filtros: { convocatoriaId?: string; estado?: EstadoPostulacion; busqueda?: string },
  programasCoordinador?: string[],
): Prisma.PostulacionWhereInput {
  const texto = filtros.busqueda?.trim();
  return {
    AND: [
      { estado: filtros.estado ?? { not: 'borrador' } },
      filtros.convocatoriaId ? { convocatoriaId: filtros.convocatoriaId } : {},
      programasCoordinador ? { convocatoria: { programaId: { in: programasCoordinador } } } : {},
      texto
        ? {
            postulante: {
              OR: [
                { nombres: { contains: texto, mode: 'insensitive' } },
                { apellidos: { contains: texto, mode: 'insensitive' } },
                { correo: { contains: texto, mode: 'insensitive' } },
                { numeroIdentificacion: { contains: texto } },
              ],
            },
          }
        : {},
    ],
  };
}

/**
 * Postulaciones (§6). El postulante prepara su borrador, sube los documentos de cada requisito y la
 * envía (§6.4); el coordinador (sus programas) o el administrador la revisan (§6.5). El historial
 * de estados y las revisiones se conservan (§6.3).
 */
@Injectable()
export class PostulacionesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PostulacionesService.name);
  private temporizador?: NodeJS.Timeout;
  private readonly zona: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly archivos: ArchivosService,
    private readonly notificaciones: NotificacionesService,
    config: ConfigService,
  ) {
    this.zona = config.get<string>('TIME_ZONE') ?? zonaInstitucional();
  }

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    const ejecutar = () =>
      this.cerrarRevisionesVencidas().catch((e: unknown) => this.logger.error('No se pudieron cerrar las revisiones vencidas', e));
    void ejecutar();
    this.temporizador = setInterval(ejecutar, 60_000);
    this.temporizador.unref();
  }

  onModuleDestroy(): void {
    if (this.temporizador) clearInterval(this.temporizador);
  }

  // =============================================================================== postulante

  /**
   * Las del postulante. Las de convocatorias cerradas o canceladas no aparecen en la vista
   * ordinaria (§6.6), salvo que pida el historial.
   */
  async misPostulaciones(usuarioId: string, historicas = false): Promise<PostulacionVista[]> {
    const filas = await this.prisma.postulacion.findMany({
      where: { postulanteId: usuarioId, ...(historicas ? {} : { convocatoria: { estado: { notIn: ['cerrada', 'cancelada'] } } }) },
      select: seleccion,
      orderBy: { creadoEn: 'desc' },
    });
    return filas.map(aVista);
  }

  async miPostulacion(usuarioId: string, id: string): Promise<PostulacionVista> {
    const p = await this.prisma.postulacion.findUnique({ where: { id }, select: seleccion });
    // Una postulación ajena es igual que una inexistente.
    if (!p || p.postulante.id !== usuarioId) throw noEncontrado('La postulación no existe.');
    return aVista(p);
  }

  /** Una sola postulación por persona y convocatoria (§6.1): si ya existe, se devuelve la misma. */
  async crear(actor: Actor, convocatoriaId: string): Promise<PostulacionVista> {
    const existente = await this.prisma.postulacion.findUnique({
      where: { convocatoriaId_postulanteId: { convocatoriaId, postulanteId: actor.id } },
      select: { id: true },
    });
    if (existente) return this.miPostulacion(actor.id, existente.id);
    const convocatoria = await this.prisma.convocatoria.findUnique({ where: { id: convocatoriaId }, select: { estado: true, nombre: true } });
    if (!convocatoria) throw noEncontrado('La convocatoria no existe.');
    if (convocatoria.estado !== 'abierta') throw conflicto('convocatoria-no-abierta', 'Esta convocatoria no está recibiendo postulaciones.');
    let id: string;
    try {
      id = await this.prisma.$transaction(async (tx) => {
        // Una cuenta inactiva o anonimizada no crea postulaciones. FOR SHARE choca con el FOR UPDATE de la anonimización: o se anonimiza antes y esto falla, o se crea antes y la anonimización lo ve.
        const cuenta = await tx.$queryRaw<{ estado: string; anonimizado_en: Date | null }[]>`SELECT estado::text AS estado, anonimizado_en FROM usuarios WHERE id = ${actor.id} FOR SHARE`;
        if (cuenta[0]?.estado !== 'activo' || cuenta[0].anonimizado_en) throw conflicto('cuenta-no-disponible', 'Tu cuenta no puede crear postulaciones.');
        const p = await tx.postulacion.create({ data: { convocatoriaId, postulanteId: actor.id }, select: { id: true } });
        await tx.historialPostulacion.create({ data: { postulacionId: p.id, estadoNuevo: 'borrador', actorId: actor.id } });
        await this.auditoria.registrar(
          { actorId: actor.id, accion: 'postulacion.creada', recurso: 'postulacion', recursoId: p.id, valorNuevo: { convocatoriaId }, direccionIp: actor.direccionIp },
          tx,
        );
        return p.id;
      });
    } catch (e) {
      // Dos solicitudes a la vez: la segunda devuelve la que creó la primera.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const p = await this.prisma.postulacion.findUniqueOrThrow({
          where: { convocatoriaId_postulanteId: { convocatoriaId, postulanteId: actor.id } },
          select: { id: true },
        });
        id = p.id;
      } else throw e;
    }
    return this.miPostulacion(actor.id, id);
  }

  /**
   * Sube un archivo para un requisito. En Borrador, mientras la convocatoria está abierta; en
   * Pendiente de corrección, solo para los documentos habilitados (§6.4). Si el requisito admite un
   * solo archivo, el nuevo reemplaza al anterior, que se conserva como versión (§15.5).
   */
  async subirArchivo(actor: Actor, id: string, requisitoId: string, archivo: ArchivoRecibido | undefined): Promise<PostulacionVista> {
    const p = await this.miPostulacion(actor.id, id);
    const doc = p.documentos.find((d) => d.requisito.id === requisitoId);
    if (!doc) throw noEncontrado('El requisito no pertenece a esta convocatoria.');
    this.comprobarEditable(p, doc);

    const preparado = await this.archivos.preparar(archivo, actor.id, actor.direccionIp);
    try {
      await this.prisma.$transaction(async (tx) => {
        const documento = await tx.documentoPostulacion.upsert({
          where: { postulacionId_requisitoId: { postulacionId: id, requisitoId } },
          create: { postulacionId: id, requisitoId },
          update: {},
          select: { id: true },
        });
        const nuevo = await tx.archivo.create({ data: { ...preparado, subidoPorId: actor.id }, select: { id: true } });
        let reemplazado: string | null = null;
        if (!doc.requisito.variosArchivos && doc.archivos.length > 0) {
          await this.retirar(tx, documento.id, doc.archivos.map((a) => a.id));
          reemplazado = doc.archivos.map((a) => a.nombre).join(', ');
        }
        await tx.archivoDocumento.create({ data: { documentoId: documento.id, archivoId: nuevo.id } });
        await this.auditoria.registrar(
          {
            actorId: actor.id,
            accion: reemplazado ? 'postulacion.archivo_reemplazado' : 'postulacion.archivo_subido',
            recurso: 'postulacion',
            recursoId: id,
            valorAnterior: reemplazado ? { archivos: reemplazado } : undefined,
            valorNuevo: { requisito: doc.requisito.nombre, archivoId: nuevo.id, nombre: preparado.nombreOriginal, tamano: preparado.tamano },
            direccionIp: actor.direccionIp,
          },
          tx,
        );
      });
    } catch (e) {
      await this.archivos.descartar(preparado.claveAlmacenamiento);
      throw e;
    }
    return this.miPostulacion(actor.id, id);
  }

  /** Quita un archivo: deja de estar vigente y queda archivado, nunca se borra (§15.6). */
  async quitarArchivo(actor: Actor, id: string, archivoId: string): Promise<PostulacionVista> {
    const p = await this.miPostulacion(actor.id, id);
    const doc = p.documentos.find((d) => d.archivos.some((a) => a.id === archivoId));
    if (!doc?.documentoId) throw noEncontrado('El archivo no pertenece a esta postulación.');
    this.comprobarEditable(p, doc);
    await this.prisma.$transaction(async (tx) => {
      await this.retirar(tx, doc.documentoId!, [archivoId]);
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'postulacion.archivo_quitado',
          recurso: 'postulacion',
          recursoId: id,
          valorAnterior: { requisito: doc.requisito.nombre, archivoId },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
    });
    return this.miPostulacion(actor.id, id);
  }

  /** Envío definitivo (§6.4): exige la convocatoria abierta y todos los documentos obligatorios. */
  async enviar(actor: Actor, id: string): Promise<PostulacionVista> {
    const p = await this.miPostulacion(actor.id, id);
    if (p.estado !== 'borrador') throw conflicto('ya-enviada', 'Esta postulación ya fue enviada.');
    if (p.convocatoria.estado !== 'abierta') throw conflicto('convocatoria-no-abierta', 'El plazo de postulación terminó o la convocatoria no está abierta.');
    const faltan = p.documentos.filter((d) => d.requisito.obligatorio && d.archivos.length === 0).map((d) => d.requisito.nombre);
    if (faltan.length) throw solicitudIncorrecta('faltan-documentos', `Faltan documentos obligatorios: ${faltan.join(', ')}.`);

    const usuario = await this.prisma.usuario.findUniqueOrThrow({
      where: { id: actor.id },
      select: { tipoIdentificacion: true, numeroIdentificacion: true, nombres: true, apellidos: true, correo: true, telefono: true, fechaNacimiento: true, direccion: true },
    });
    // Formulario fijo (D-017): los datos personales tal como estaban al enviar.
    const datosEnviados = { ...usuario, fechaNacimiento: usuario.fechaNacimiento ? deFecha(usuario.fechaNacimiento) : null };
    await this.cambiarEstado(p, 'recibida', actor, null, { datosEnviados, enviadaEn: new Date() }, 'postulacion.enviada');
    return this.miPostulacion(actor.id, id);
  }

  /** Descartar el borrador (D-030). Sus archivos quedan archivados. Una enviada no se descarta. */
  async descartar(actor: Actor, id: string): Promise<void> {
    const p = await this.miPostulacion(actor.id, id);
    if (p.estado !== 'borrador') throw conflicto('ya-enviada', 'Una postulación enviada no se puede retirar. Comunícate con la coordinación.');
    const archivos = p.documentos.flatMap((d) => d.archivos.map((a) => a.id));
    await this.prisma.$transaction(async (tx) => {
      if (archivos.length) await tx.archivo.updateMany({ where: { id: { in: archivos }, estado: 'activo' }, data: { estado: 'archivado' } });
      // Los vínculos de archivos se eliminan con la postulación; los archivos y la auditoría quedan.
      // Se borra el recurso: el programa se guarda antes para la auditoría (D-327).
      const programaId = await this.auditoria.resolverPrograma('postulacion', id, tx);
      await tx.postulacion.delete({ where: { id } });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'postulacion.borrador_descartado',
          recurso: 'postulacion',
          recursoId: id,
          programaId,
          valorAnterior: { convocatoriaId: p.convocatoria.id, archivos },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
    });
  }

  /** Devuelve la corrección (§6.4): los documentos corregidos vuelven a revisión. */
  async reenviarCorreccion(actor: Actor, id: string): Promise<PostulacionVista> {
    const p = await this.miPostulacion(actor.id, id);
    if (p.estado !== 'pendiente_correccion') throw conflicto('sin-correccion', 'Esta postulación no tiene una corrección pendiente.');
    const faltan = p.documentos.filter((d) => d.requisito.obligatorio && d.archivos.length === 0).map((d) => d.requisito.nombre);
    if (faltan.length) throw solicitudIncorrecta('faltan-documentos', `Faltan documentos obligatorios: ${faltan.join(', ')}.`);
    const corregidos = p.documentos.filter((d) => d.enCorreccion && d.documentoId).map((d) => d.documentoId!);
    await this.prisma.$transaction(async (tx) => {
      await tx.documentoPostulacion.updateMany({ where: { id: { in: corregidos } }, data: { enCorreccion: false, estado: 'pendiente' } });
      const historialId = await transicionPostulacion(tx, this.auditoria, p, 'en_revision', actor, null, { motivoCorreccion: null }, 'postulacion.correccion_enviada');
      // D-318: lo que hace el postulante no se le avisa a él; la coordinación del programa sabe que hay una corrección por revisar.
      await this.notificaciones.emitir({ tipo: 'correccion_reenviada', claveEvento: `postulacion.correccion_reenviada:${id}:${historialId}`, recurso: 'postulacion', recursoId: id, datos: { postulacionId: id } }, tx);
    });
    return this.miPostulacion(actor.id, id);
  }

  // =============================================================================== revisión

  async listar(
    filtros: { convocatoriaId?: string; estado?: EstadoPostulacion; busqueda?: string },
    programasCoordinador?: string[],
  ): Promise<PostulacionResumen[]> {
    // Los borradores son del postulante: no se revisan hasta que los envía.
    if (filtros.estado === 'borrador') return [];
    const filas = await this.prisma.postulacion.findMany({
      where: dondePostulaciones(filtros, programasCoordinador),
      select: {
        id: true,
        estado: true,
        enviadaEn: true,
        convocatoria: {
          select: {
            id: true,
            nombre: true,
            estado: true,
            cierrePostulaciones: true,
            programa: { select: { codigo: true, nombre: true } },
            requisitos: { where: { obligatorio: true }, select: { id: true } },
          },
        },
        postulante: { select: { nombres: true, apellidos: true, correo: true, numeroIdentificacion: true } },
        documentos: { select: { requisitoId: true, estado: true } },
      },
      orderBy: [{ enviadaEn: 'asc' }, { id: 'asc' }],
    });
    return filas.map((p) => {
      const obligatorios = new Set(p.convocatoria.requisitos.map((r) => r.id));
      return {
        id: p.id,
        estado: p.estado,
        enviadaEn: p.enviadaEn?.toISOString() ?? null,
        convocatoria: {
          id: p.convocatoria.id,
          nombre: p.convocatoria.nombre,
          estado: p.convocatoria.estado,
          cierrePostulaciones: p.convocatoria.cierrePostulaciones ? deFecha(p.convocatoria.cierrePostulaciones) : null,
          programa: p.convocatoria.programa,
        },
        postulante: {
          nombres: p.postulante.nombres,
          apellidos: p.postulante.apellidos,
          correo: p.postulante.correo,
          identificacion: p.postulante.numeroIdentificacion,
        },
        documentos: {
          obligatorios: obligatorios.size,
          aprobados: p.documentos.filter((d) => obligatorios.has(d.requisitoId) && d.estado === 'aprobado').length,
          rechazados: p.documentos.filter((d) => d.estado === 'rechazado').length,
        },
      };
    });
  }

  async buscar(id: string, programasCoordinador?: string[]): Promise<PostulacionVista> {
    const p = await this.prisma.postulacion.findUnique({ where: { id }, select: seleccion });
    if (!p || p.estado === 'borrador' || (programasCoordinador && !programasCoordinador.includes(p.convocatoria.programa.id))) {
      throw noEncontrado('La postulación no existe.');
    }
    return aVista(p);
  }

  /** Aprobar o rechazar un documento (§6.5). La primera revisión pasa la postulación a En revisión. */
  async revisarDocumento(
    actor: Actor,
    id: string,
    documentoId: string,
    resultado: 'aprobado' | 'rechazado',
    observacion: string | undefined,
    programasCoordinador?: string[],
  ): Promise<PostulacionVista> {
    const p = await this.buscar(id, programasCoordinador);
    if (p.estado !== 'recibida' && p.estado !== 'en_revision') {
      throw conflicto('no-revisable', 'Solo se revisan documentos de postulaciones recibidas o en revisión.');
    }
    const doc = p.documentos.find((d) => d.documentoId === documentoId);
    if (!doc) throw noEncontrado('El documento no pertenece a esta postulación.');
    if (doc.archivos.length === 0) throw conflicto('sin-archivos', 'El documento no tiene archivos para revisar.');
    const obs = observacion?.trim() || null;
    if (resultado === 'rechazado' && !obs) throw solicitudIncorrecta('observacion-obligatoria', 'Escribe por qué se rechaza el documento.');

    await this.prisma.$transaction(async (tx) => {
      await tx.documentoPostulacion.update({ where: { id: documentoId }, data: { estado: resultado } });
      await tx.revisionDocumento.create({ data: { documentoId, resultado, observacion: obs, revisorId: actor.id } });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: resultado === 'aprobado' ? 'postulacion.documento_aprobado' : 'postulacion.documento_rechazado',
          recurso: 'postulacion',
          recursoId: id,
          valorAnterior: { documentoId, estado: doc.estado },
          valorNuevo: { documentoId, requisito: doc.requisito.nombre, estado: resultado },
          motivo: obs,
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      if (p.estado === 'recibida') {
        const historialId = await transicionPostulacion(tx, this.auditoria, p, 'en_revision', actor, null, {}, 'postulacion.revision_iniciada');
        await this.emitirCambioDeEstado(tx, p.id, 'en_revision', historialId);
      }
    });
    return this.buscar(id, programasCoordinador);
  }

  /** Solicitar corrección (§6.4): solo los documentos indicados quedan habilitados. */
  async solicitarCorreccion(
    actor: Actor,
    id: string,
    documentoIds: string[],
    motivo: string,
    programasCoordinador?: string[],
  ): Promise<PostulacionVista> {
    const p = await this.buscar(id, programasCoordinador);
    if (p.estado !== 'recibida' && p.estado !== 'en_revision') {
      throw conflicto('no-revisable', 'Solo se pide corrección en postulaciones recibidas o en revisión.');
    }
    const motivoLimpio = motivo.trim();
    if (motivoLimpio.length < 3) throw solicitudIncorrecta('motivo-obligatorio', 'Escribe qué debe corregir.');
    const validos = new Set(p.documentos.map((d) => d.documentoId).filter(Boolean));
    if (!documentoIds.length || documentoIds.some((d) => !validos.has(d))) {
      throw solicitudIncorrecta('documentos-invalidos', 'Elige al menos un documento de esta postulación para corregir.');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.documentoPostulacion.updateMany({ where: { id: { in: documentoIds } }, data: { enCorreccion: true } });
      const historialId = await transicionPostulacion(tx, this.auditoria, p, 'pendiente_correccion', actor, motivoLimpio, { motivoCorreccion: motivoLimpio }, 'postulacion.correccion_solicitada');
      // D-297: el aviso no lleva el motivo ni los documentos; el detalle se ve en la aplicación.
      await this.notificaciones.emitir({ tipo: 'correccion_solicitada', claveEvento: `postulacion.correccion:${id}:${historialId}`, recurso: 'postulacion', recursoId: id, datos: { postulacionId: id } }, tx);
    });
    return this.buscar(id, programasCoordinador);
  }

  /** Validar (D-051): manual y solo con todos los documentos obligatorios aprobados. */
  async validar(actor: Actor, id: string, programasCoordinador?: string[]): Promise<PostulacionVista> {
    const p = await this.buscar(id, programasCoordinador);
    if (p.estado !== 'en_revision' && p.estado !== 'recibida') throw conflicto('no-revisable', 'Solo se valida una postulación recibida o en revisión.');
    const faltan = p.documentos.filter((d) => d.requisito.obligatorio && d.estado !== 'aprobado').map((d) => d.requisito.nombre);
    if (faltan.length) throw conflicto('documentos-sin-aprobar', `Falta aprobar: ${faltan.join(', ')}.`);
    await this.cambiarEstado(p, 'validada', actor, null, { validadaEn: new Date() }, 'postulacion.validada');
    return this.buscar(id, programasCoordinador);
  }

  /**
   * No admitir con motivo, solo para postulaciones pendientes de revisión (recibida, en revisión,
   * pendiente de corrección): es la vía para resolver una que el postulante ya no quiere continuar (D-030).
   * Las validadas se deciden únicamente en Admisiones (§7.1).
   */
  async noAdmitir(actor: Actor, id: string, motivo: string, programasCoordinador?: string[]): Promise<PostulacionVista> {
    const p = await this.buscar(id, programasCoordinador);
    if (p.estado === 'validada') {
      throw conflicto('usar-admisiones', 'Una postulación validada se decide en Admisiones: allí queda la decisión, se aplica el cupo y se avisa al postulante.');
    }
    if (!ESTADOS_PENDIENTES.includes(p.estado)) {
      throw conflicto('cambio-no-permitido', 'Esta postulación ya tiene una decisión.');
    }
    const motivoLimpio = motivo.trim();
    if (motivoLimpio.length < 3) throw solicitudIncorrecta('motivo-obligatorio', 'Escribe el motivo.');
    await this.cambiarEstado(p, 'no_admitida', actor, motivoLimpio, {}, 'postulacion.no_admitida');
    return this.buscar(id, programasCoordinador);
  }

  /**
   * D-034: al terminar la revisión adicional (D-028) tras el cierre de postulaciones, las que siguen
   * pendientes pasan a No admitida. Cuenta desde el día siguiente al cierre (D-047).
   */
  async cerrarRevisionesVencidas(ahora = new Date()): Promise<number> {
    const hoy = hoyEnZona(this.zona, ahora);
    const convocatorias = await this.prisma.convocatoria.findMany({
      where: {
        estado: { in: ['preparacion', 'en_curso', 'cerrada'] },
        cierrePostulaciones: { not: null },
        postulaciones: { some: { estado: { in: [...ESTADOS_PENDIENTES, ...ESTADOS_SIN_DECISION] } } },
      },
      select: { id: true, cierrePostulaciones: true, diasRevision: true },
    });
    let cambios = 0;
    for (const c of convocatorias) {
      const limite = new Date(c.cierrePostulaciones!.getTime() + (c.diasRevision + 1) * 86_400_000);
      if (hoy < limite) continue;
      const pendientes = await this.prisma.postulacion.findMany({
        // La lista de espera con una oferta pendiente espera su respuesta o su vencimiento (D-032).
        where: {
          convocatoriaId: c.id,
          OR: [{ estado: { in: ESTADOS_PENDIENTES } }, { estado: 'validada' }, { estado: 'lista_espera', ofertas: { none: { estado: 'pendiente' } } }],
        },
        select: { id: true, estado: true },
      });
      for (const p of pendientes) {
        const motivo = ESTADOS_PENDIENTES.includes(p.estado) ? MOTIVO_CIERRE : MOTIVO_SIN_DECISION;
        await this.prisma.$transaction(async (tx) => {
          // Orden fijo convocatoria → postulación (D-031): evita cruzarse con una oferta que se envía a la vez.
          if (ESTADOS_SIN_DECISION.includes(p.estado)) {
            await bloquearConvocatoria(tx, c.id);
            if (p.estado === 'lista_espera' && (await tx.ofertaVacante.count({ where: { postulacionId: p.id, estado: 'pendiente' } })) > 0) return;
          }
          const { count } = await tx.postulacion.updateMany({ where: { id: p.id, estado: p.estado }, data: { estado: 'no_admitida', actualizadoEn: new Date() } });
          if (count !== 1) return;
          cambios += 1;
          const historial = await tx.historialPostulacion.create({ data: { postulacionId: p.id, estadoAnterior: p.estado, estadoNuevo: 'no_admitida', motivo } });
          await this.auditoria.registrar(
            {
              actorId: null,
              accion: 'postulacion.no_admitida_automatica',
              recurso: 'postulacion',
              recursoId: p.id,
              valorAnterior: { estado: p.estado },
              valorNuevo: { estado: 'no_admitida' },
              motivo,
            },
            tx,
          );
          // §6.6 / D-034: la persona afectada recibe el aviso del cierre; sin el motivo (D-297).
          await this.emitirCambioDeEstado(tx, p.id, 'no_admitida', historial.id);
        });
      }
    }
    return cambios;
  }

  // =============================================================================== archivos

  /** Descarga con permiso comprobado en el servidor (§15.6): el dueño, o quien revisa la postulación. */
  async archivoParaDescargar(
    usuarioId: string,
    postulacionId: string,
    archivoId: string,
    alcance: { postulante: true } | { postulante: false; programas?: string[] },
  ) {
    const vista = alcance.postulante ? await this.miPostulacion(usuarioId, postulacionId) : await this.buscar(postulacionId, alcance.programas);
    // También se pueden descargar versiones anteriores: se busca en todos los vínculos del documento.
    const vinculo = await this.prisma.archivoDocumento.findFirst({
      where: { archivoId, documento: { postulacionId: vista.id } },
      select: { archivo: { select: { id: true, claveAlmacenamiento: true, nombreOriginal: true, tipoMime: true, tamano: true, estado: true, subidoPorId: true } } },
    });
    if (!vinculo) throw noEncontrado('El archivo no existe.');
    const contenido = await this.archivos.abrir(vinculo.archivo, {
      actorId: usuarioId,
      auditar: ArchivosService.auditarDescarga(vinculo.archivo.subidoPorId, usuarioId, alcance.postulante),
      contexto: { postulacionId },
      programaId: vista.convocatoria.programa.id,
    });
    return { ...vinculo.archivo, contenido };
  }

  // =============================================================================== auxiliares

  private comprobarEditable(p: PostulacionVista, doc: DocumentoVista): void {
    if (p.estado === 'borrador') {
      if (p.convocatoria.estado !== 'abierta') throw conflicto('convocatoria-no-abierta', 'El plazo de postulación terminó.');
      return;
    }
    if (p.estado === 'pendiente_correccion' && doc.enCorreccion) return;
    throw conflicto('no-editable', 'Este documento no se puede cambiar: la postulación ya fue enviada.');
  }

  private async retirar(tx: Cliente, documentoId: string, archivoIds: string[]): Promise<void> {
    await tx.archivoDocumento.updateMany({
      where: { documentoId, archivoId: { in: archivoIds }, vigente: true },
      data: { vigente: false, retiradoEn: new Date() },
    });
    await tx.archivo.updateMany({ where: { id: { in: archivoIds }, estado: 'activo' }, data: { estado: 'archivado' } });
  }

  private async cambiarEstado(
    p: PostulacionVista,
    destino: EstadoPostulacion,
    actor: Actor,
    motivo: string | null,
    extra: Prisma.PostulacionUpdateManyMutationInput,
    accion: AccionAuditoria,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const historialId = await transicionPostulacion(tx, this.auditoria, p, destino, actor, motivo, extra, accion);
      // Lo que hace el propio postulante no se le avisa a él: el envío avisa a quienes revisan (D-294).
      if (destino === 'recibida') {
        await this.notificaciones.emitir({ tipo: 'postulacion_recibida', claveEvento: `postulacion.enviada:${p.id}`, recurso: 'postulacion', recursoId: p.id, datos: { postulacionId: p.id } }, tx);
      } else {
        await this.emitirCambioDeEstado(tx, p.id, destino, historialId);
      }
    });
  }

  /** Aviso al postulante de un cambio de estado hecho por quien revisa. Sin motivo ni observaciones (D-297). */
  private async emitirCambioDeEstado(tx: Prisma.TransactionClient, postulacionId: string, estadoNuevo: EstadoPostulacion, historialId: string): Promise<void> {
    await this.notificaciones.emitir(
      { tipo: 'estado_postulacion_cambiado', claveEvento: `postulacion.estado:${postulacionId}:${estadoNuevo}:${historialId}`, recurso: 'postulacion', recursoId: postulacionId, datos: { postulacionId } },
      tx,
    );
  }
}

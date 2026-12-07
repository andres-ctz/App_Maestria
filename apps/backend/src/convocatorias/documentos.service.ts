import { ForbiddenException, Injectable } from '@nestjs/common';
import { bloquearConvocatoria } from '../admisiones/cupos.js';
import { ArchivosService, type ArchivoRecibido } from '../archivos/archivos.service.js';
import { FORMATOS_POSTULACION } from '../archivos/validacion.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import type { Prisma, VisibilidadDocumento } from '../generated/prisma/client.js';
import { conflicto, noEncontrado, solicitudIncorrecta, textoObligatorio, textoOpcional } from '../institucional/comun.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Actor } from '../usuarios/usuarios.service.js';
import type { CrearDocumentoDto, EditarDocumentoDto } from './dto.js';

/** D-316: documentos activos por convocatoria. */
export const MAX_DOCUMENTOS_ACTIVOS = 20;

/** D-311: en estas convocatorias los documentos son de solo lectura. */
const SOLO_LECTURA = ['cerrada', 'cancelada'];

const seleccionVersion = {
  id: true,
  numero: true,
  vigente: true,
  creadoEn: true,
  retiradoEn: true,
  motivo: true,
  subidoPor: { select: { id: true, nombres: true, apellidos: true } },
  archivo: { select: { nombreOriginal: true, tipoMime: true, tamano: true, formato: true } },
} as const satisfies Prisma.VersionDocumentoConvocatoriaSelect;

const seleccion = {
  id: true,
  convocatoriaId: true,
  titulo: true,
  descripcion: true,
  visibilidad: true,
  estado: true,
  orden: true,
  creadoEn: true,
  archivadoEn: true,
  motivoArchivo: true,
  creadoPor: { select: { id: true, nombres: true, apellidos: true } },
  archivadoPor: { select: { id: true, nombres: true, apellidos: true } },
  versiones: { select: seleccionVersion, orderBy: { numero: 'desc' } },
} as const satisfies Prisma.DocumentoConvocatoriaSelect;

type Fila = Prisma.DocumentoConvocatoriaGetPayload<{ select: typeof seleccion }>;
type Cliente = Prisma.TransactionClient;
type Persona = { id: string; nombres: string; apellidos: string };

export interface VersionDocumentoVista {
  id: string;
  numero: number;
  vigente: boolean;
  nombre: string;
  tipoMime: string;
  tamano: number;
  formato: string;
  subidoPor: Persona;
  creadoEn: string;
  retiradoEn: string | null;
  motivo: string | null;
}

export interface DocumentoConvocatoriaVista {
  id: string;
  convocatoriaId: string;
  titulo: string;
  descripcion: string | null;
  visibilidad: VisibilidadDocumento;
  estado: 'activo' | 'archivado';
  orden: number;
  creadoEn: string;
  creadoPor: Persona;
  archivadoEn: string | null;
  archivadoPor: Persona | null;
  motivoArchivo: string | null;
  /** Versión vigente; las anteriores van en `versiones` (la más reciente primero). */
  versionVigente: VersionDocumentoVista | null;
  versiones: VersionDocumentoVista[];
}

function aVista(d: Fila): DocumentoConvocatoriaVista {
  const versiones = d.versiones.map(
    (v): VersionDocumentoVista => ({
      id: v.id,
      numero: v.numero,
      vigente: v.vigente,
      nombre: v.archivo.nombreOriginal,
      tipoMime: v.archivo.tipoMime,
      tamano: v.archivo.tamano,
      formato: v.archivo.formato,
      subidoPor: v.subidoPor,
      creadoEn: v.creadoEn.toISOString(),
      retiradoEn: v.retiradoEn?.toISOString() ?? null,
      motivo: v.motivo,
    }),
  );
  return {
    id: d.id,
    convocatoriaId: d.convocatoriaId,
    titulo: d.titulo,
    descripcion: d.descripcion,
    visibilidad: d.visibilidad,
    estado: d.estado,
    orden: d.orden,
    creadoEn: d.creadoEn.toISOString(),
    creadoPor: d.creadoPor,
    archivadoEn: d.archivadoEn?.toISOString() ?? null,
    archivadoPor: d.archivadoPor,
    motivoArchivo: d.motivoArchivo,
    versionVigente: versiones.find((v) => v.vigente) ?? null,
    versiones,
  };
}

/** Archivo de una versión listo para servir. */
export type ArchivoDeVersion = Awaited<ReturnType<DocumentosConvocatoriaService['archivoDeVersion']>>;

/**
 * Documentos de la convocatoria (§5.3, D-309…D-316): públicos (catálogo) o privados (solo gestión, D-310). Cada documento
 * tiene un archivo por versión: reemplazar conserva las anteriores (§15.5) y archivar no destruye nada. El coordinador solo
 * alcanza los de sus programas (404 fuera de alcance).
 */
@Injectable()
export class DocumentosConvocatoriaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly archivos: ArchivosService,
  ) {}

  /** Convocatoria alcanzable por quien llama; para el coordinador, una ajena es igual que una inexistente. */
  private async convocatoria(id: string, programas?: string[]) {
    const c = await this.prisma.convocatoria.findUnique({ where: { id }, select: { id: true, estado: true, programaId: true } });
    if (!c || (programas && !programas.includes(c.programaId))) throw noEncontrado('La convocatoria no existe.');
    return c;
  }

  private comprobarEditable(estado: string): void {
    if (SOLO_LECTURA.includes(estado)) {
      throw conflicto('convocatoria-solo-lectura', 'Una convocatoria cerrada o cancelada no admite cambios en sus documentos.');
    }
  }

  /** Antes de recibir un archivo: alcance y estado de la convocatoria, para no recibir lo que se va a rechazar. */
  async comprobarGestionPrevia(convocatoriaId: string, programas?: string[], documentoId?: string): Promise<void> {
    const c = await this.convocatoria(convocatoriaId, programas);
    this.comprobarEditable(c.estado);
    if (documentoId) {
      const d = await this.documento(this.prisma, convocatoriaId, documentoId);
      if (d.estado === 'archivado') throw conflicto('documento-archivado', 'El documento está archivado: restáuralo para reemplazarlo.');
    }
  }

  private async documento(tx: Cliente | PrismaService, convocatoriaId: string, documentoId: string): Promise<Fila> {
    const d = await tx.documentoConvocatoria.findFirst({ where: { id: documentoId, convocatoriaId }, select: seleccion });
    if (!d) throw noEncontrado('El documento no existe.');
    return d;
  }

  private titulo(valor: string): string {
    const titulo = textoObligatorio(valor);
    if (!titulo) throw solicitudIncorrecta('titulo-vacio', 'Escribe el título del documento.');
    return titulo;
  }

  // ------------------------------------------------------------------------------- consulta

  /** Activos; con `archivados`, también los archivados (D-311). Cerradas y canceladas se pueden consultar. */
  async listar(convocatoriaId: string, archivados: boolean, programas?: string[]): Promise<DocumentoConvocatoriaVista[]> {
    await this.convocatoria(convocatoriaId, programas);
    const filas = await this.prisma.documentoConvocatoria.findMany({
      where: { convocatoriaId, ...(archivados ? {} : { estado: 'activo' }) },
      select: seleccion,
      orderBy: [{ estado: 'asc' }, { orden: 'asc' }, { creadoEn: 'asc' }, { id: 'asc' }],
    });
    return filas.map(aVista);
  }

  // ------------------------------------------------------------------------------- cambios

  async agregar(actor: Actor, convocatoriaId: string, dto: CrearDocumentoDto, archivo: ArchivoRecibido | undefined, programas?: string[]): Promise<DocumentoConvocatoriaVista> {
    const c = await this.convocatoria(convocatoriaId, programas);
    this.comprobarEditable(c.estado);
    const titulo = this.titulo(dto.titulo);
    const descripcion = textoOpcional(dto.descripcion) ?? null;
    const preparado = await this.archivos.preparar(archivo, actor.id, actor.direccionIp, FORMATOS_POSTULACION);
    let id: string;
    try {
      id = await this.prisma.$transaction(async (tx) => {
        // La fila de la convocatoria se bloquea: el tope de 20 y el estado se comprueban sin carreras.
        await bloquearConvocatoria(tx, convocatoriaId);
        const actual = await tx.convocatoria.findUniqueOrThrow({ where: { id: convocatoriaId }, select: { estado: true } });
        this.comprobarEditable(actual.estado);
        const { _count, _max } = await tx.documentoConvocatoria.aggregate({
          where: { convocatoriaId, estado: 'activo' },
          _count: true,
          _max: { orden: true },
        });
        if (_count >= MAX_DOCUMENTOS_ACTIVOS) {
          throw conflicto('limite-documentos', `Una convocatoria admite hasta ${MAX_DOCUMENTOS_ACTIVOS} documentos activos. Archiva alguno antes de agregar otro.`);
        }
        const nuevo = await tx.archivo.create({ data: { ...preparado, subidoPorId: actor.id }, select: { id: true } });
        const d = await tx.documentoConvocatoria.create({
          data: {
            convocatoriaId,
            titulo,
            descripcion,
            visibilidad: dto.visibilidad,
            orden: (_max.orden ?? 0) + 1,
            creadoPorId: actor.id,
            versiones: { create: { archivoId: nuevo.id, numero: 1, subidoPorId: actor.id } },
          },
          select: { id: true },
        });
        await this.auditoria.registrar(
          {
            actorId: actor.id,
            accion: 'convocatoria.documento_agregado',
            recurso: 'convocatoria',
            recursoId: convocatoriaId,
            valorNuevo: { documentoId: d.id, titulo, visibilidad: dto.visibilidad, archivoId: nuevo.id, nombre: preparado.nombreOriginal, tamano: preparado.tamano, version: 1 },
            direccionIp: actor.direccionIp,
          },
          tx,
        );
        return d.id;
      });
    } catch (e) {
      await this.archivos.descartar(preparado.claveAlmacenamiento);
      throw e;
    }
    return aVista(await this.documento(this.prisma, convocatoriaId, id));
  }

  async editar(actor: Actor, convocatoriaId: string, documentoId: string, dto: EditarDocumentoDto, programas?: string[]): Promise<DocumentoConvocatoriaVista> {
    const c = await this.convocatoria(convocatoriaId, programas);
    this.comprobarEditable(c.estado);
    const d = await this.documento(this.prisma, convocatoriaId, documentoId);
    if (d.estado === 'archivado') throw conflicto('documento-archivado', 'El documento está archivado: restáuralo para editarlo.');

    const anterior: Record<string, unknown> = {};
    const nuevo: Record<string, unknown> = {};
    const datos: Prisma.DocumentoConvocatoriaUpdateManyMutationInput = {};
    const cambiar = <K extends 'titulo' | 'descripcion' | 'visibilidad' | 'orden'>(campo: K, valor: Fila[K]) => {
      if (valor === d[campo]) return;
      (datos as Record<string, unknown>)[campo] = valor;
      anterior[campo] = d[campo];
      nuevo[campo] = valor;
    };
    if (dto.titulo !== undefined) cambiar('titulo', this.titulo(dto.titulo));
    if (dto.descripcion !== undefined) cambiar('descripcion', textoOpcional(dto.descripcion) ?? null);
    if (dto.visibilidad !== undefined) cambiar('visibilidad', dto.visibilidad);
    if (dto.orden !== undefined) cambiar('orden', dto.orden);
    if (Object.keys(nuevo).length === 0) return aVista(d);

    await this.prisma.$transaction(async (tx) => {
      await bloquearConvocatoria(tx, convocatoriaId);
      const actual = await tx.convocatoria.findUniqueOrThrow({ where: { id: convocatoriaId }, select: { estado: true } });
      this.comprobarEditable(actual.estado);
      // Se vuelve a exigir «activo»: si lo archivaron mientras tanto, no se edita.
      const { count } = await tx.documentoConvocatoria.updateMany({ where: { id: documentoId, estado: 'activo' }, data: datos });
      if (count !== 1) throw conflicto('documento-archivado', 'El documento está archivado: restáuralo para editarlo.');
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'convocatoria.documento_editado',
          recurso: 'convocatoria',
          recursoId: convocatoriaId,
          valorAnterior: { documentoId, ...anterior } as Prisma.InputJsonValue,
          valorNuevo: { documentoId, ...nuevo } as Prisma.InputJsonValue,
          direccionIp: actor.direccionIp,
        },
        tx,
      );
    });
    return aVista(await this.documento(this.prisma, convocatoriaId, documentoId));
  }

  /** Reemplazo (§15.5): la versión anterior queda no vigente y su archivo archivado; la nueva lleva el número siguiente. */
  async reemplazar(
    actor: Actor,
    convocatoriaId: string,
    documentoId: string,
    archivo: ArchivoRecibido | undefined,
    motivo: string | undefined,
    programas?: string[],
  ): Promise<DocumentoConvocatoriaVista> {
    const c = await this.convocatoria(convocatoriaId, programas);
    this.comprobarEditable(c.estado);
    const d = await this.documento(this.prisma, convocatoriaId, documentoId);
    if (d.estado === 'archivado') throw conflicto('documento-archivado', 'El documento está archivado: restáuralo para reemplazarlo.');
    const vigente = d.versiones.find((v) => v.vigente);
    if (!vigente) throw conflicto('sin-version-vigente', 'El documento no tiene una versión vigente.');
    const razon = textoOpcional(motivo) ?? null;

    const preparado = await this.archivos.preparar(archivo, actor.id, actor.direccionIp, FORMATOS_POSTULACION);
    try {
      await this.prisma.$transaction(async (tx) => {
        await bloquearConvocatoria(tx, convocatoriaId);
        const actual = await tx.convocatoria.findUniqueOrThrow({ where: { id: convocatoriaId }, select: { estado: true } });
        this.comprobarEditable(actual.estado);
        // Control de carrera (D-144): solo uno retira la versión vigente; el otro recibe 409 y su archivo se descarta.
        const { count } = await tx.versionDocumentoConvocatoria.updateMany({
          where: { id: vigente.id, vigente: true, documento: { estado: 'activo' } },
          data: { vigente: false, retiradoEn: new Date() },
        });
        if (count !== 1) throw conflicto('version-cambiada', 'El documento cambió mientras lo reemplazabas. Revisa la versión vigente e inténtalo de nuevo.');
        const anterior = await tx.versionDocumentoConvocatoria.findUniqueOrThrow({ where: { id: vigente.id }, select: { archivoId: true } });
        await tx.archivo.updateMany({ where: { id: anterior.archivoId, estado: 'activo' }, data: { estado: 'archivado' } });
        const nuevo = await tx.archivo.create({ data: { ...preparado, subidoPorId: actor.id }, select: { id: true } });
        await tx.versionDocumentoConvocatoria.create({
          data: { documentoId, archivoId: nuevo.id, numero: vigente.numero + 1, subidoPorId: actor.id, motivo: razon },
        });
        await this.auditoria.registrar(
          {
            actorId: actor.id,
            accion: 'convocatoria.documento_reemplazado',
            recurso: 'convocatoria',
            recursoId: convocatoriaId,
            valorAnterior: { documentoId, version: vigente.numero, versionId: vigente.id, nombre: vigente.archivo.nombreOriginal },
            valorNuevo: { documentoId, version: vigente.numero + 1, archivoId: nuevo.id, nombre: preparado.nombreOriginal, tamano: preparado.tamano },
            motivo: razon ?? undefined,
            direccionIp: actor.direccionIp,
          },
          tx,
        );
      });
    } catch (e) {
      await this.archivos.descartar(preparado.claveAlmacenamiento);
      throw e;
    }
    return aVista(await this.documento(this.prisma, convocatoriaId, documentoId));
  }

  /** Archivar no destruye nada (§15.6): el documento y todas sus versiones se conservan. */
  async archivar(actor: Actor, convocatoriaId: string, documentoId: string, motivo: string, programas?: string[]): Promise<DocumentoConvocatoriaVista> {
    const c = await this.convocatoria(convocatoriaId, programas);
    this.comprobarEditable(c.estado);
    await this.documento(this.prisma, convocatoriaId, documentoId);
    const razon = textoObligatorio(motivo);
    if (razon.length < 3) throw solicitudIncorrecta('motivo-obligatorio', 'Escribe el motivo.');
    await this.prisma.$transaction(async (tx) => {
      await bloquearConvocatoria(tx, convocatoriaId);
      const actual = await tx.convocatoria.findUniqueOrThrow({ where: { id: convocatoriaId }, select: { estado: true } });
      this.comprobarEditable(actual.estado);
      const { count } = await tx.documentoConvocatoria.updateMany({
        where: { id: documentoId, estado: 'activo' },
        data: { estado: 'archivado', archivadoEn: new Date(), archivadoPorId: actor.id, motivoArchivo: razon },
      });
      if (count !== 1) throw conflicto('documento-archivado', 'El documento ya está archivado.');
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'convocatoria.documento_archivado',
          recurso: 'convocatoria',
          recursoId: convocatoriaId,
          valorNuevo: { documentoId },
          motivo: razon,
          direccionIp: actor.direccionIp,
        },
        tx,
      );
    });
    return aVista(await this.documento(this.prisma, convocatoriaId, documentoId));
  }

  /** Deshacer el archivado (D-311): quien archivó o la administración. */
  async restaurar(actor: Actor, convocatoriaId: string, documentoId: string, esAdministrador: boolean, programas?: string[]): Promise<DocumentoConvocatoriaVista> {
    const c = await this.convocatoria(convocatoriaId, programas);
    this.comprobarEditable(c.estado);
    const d = await this.documento(this.prisma, convocatoriaId, documentoId);
    if (d.estado !== 'archivado') throw conflicto('documento-activo', 'El documento no está archivado.');
    if (!esAdministrador && d.archivadoPor?.id !== actor.id) {
      throw new ForbiddenException({ error: 'sin-permiso', mensaje: 'Solo quien archivó el documento o la administración puede restaurarlo.' });
    }
    await this.prisma.$transaction(async (tx) => {
      await bloquearConvocatoria(tx, convocatoriaId);
      const actual = await tx.convocatoria.findUniqueOrThrow({ where: { id: convocatoriaId }, select: { estado: true } });
      this.comprobarEditable(actual.estado);
      if ((await tx.documentoConvocatoria.count({ where: { convocatoriaId, estado: 'activo' } })) >= MAX_DOCUMENTOS_ACTIVOS) {
        throw conflicto('limite-documentos', `Una convocatoria admite hasta ${MAX_DOCUMENTOS_ACTIVOS} documentos activos. Archiva alguno antes de restaurar otro.`);
      }
      const { count } = await tx.documentoConvocatoria.updateMany({
        where: { id: documentoId, estado: 'archivado' },
        data: { estado: 'activo', archivadoEn: null, archivadoPorId: null, motivoArchivo: null },
      });
      if (count !== 1) throw conflicto('documento-activo', 'El documento no está archivado.');
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'convocatoria.documento_restaurado',
          recurso: 'convocatoria',
          recursoId: convocatoriaId,
          valorAnterior: { documentoId, archivadoPorId: d.archivadoPor?.id ?? null, motivoArchivo: d.motivoArchivo },
          valorNuevo: { documentoId },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
    });
    return aVista(await this.documento(this.prisma, convocatoriaId, documentoId));
  }

  // ------------------------------------------------------------------------------- descarga

  /** Descarga de gestión de cualquier versión, también de documentos archivados y de convocatorias cerradas (D-313: se audita). */
  async archivoDeVersion(actorId: string, convocatoriaId: string, documentoId: string, versionId: string, programas?: string[], direccionIp?: string | null) {
    const { programaId } = await this.convocatoria(convocatoriaId, programas);
    const v = await this.prisma.versionDocumentoConvocatoria.findFirst({
      where: { id: versionId, documentoId, documento: { convocatoriaId } },
      select: { archivo: { select: { id: true, claveAlmacenamiento: true, nombreOriginal: true, tipoMime: true, tamano: true, estado: true, subidoPorId: true } } },
    });
    if (!v) throw noEncontrado('El archivo no existe.');
    const contenido = await this.archivos.abrir(v.archivo, {
      actorId,
      auditar: ArchivosService.auditarDescarga(v.archivo.subidoPorId, actorId, false),
      contexto: { convocatoriaId, documentoId, versionId },
      direccionIp,
      programaId,
    });
    return { ...v.archivo, contenido };
  }
}

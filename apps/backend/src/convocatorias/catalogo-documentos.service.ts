import { Injectable } from '@nestjs/common';
import { ArchivosService } from '../archivos/archivos.service.js';
import { noEncontrado } from '../institucional/comun.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CatalogoService } from './catalogo.service.js';

export interface DocumentoPublico {
  id: string;
  titulo: string;
  descripcion: string | null;
  nombre: string;
  tipoMime: string;
  tamano: number;
  version: number;
  /** Fecha de la versión vigente (ISO 8601). */
  fecha: string;
}

/**
 * Documentos públicos del catálogo (§5.3, §5.4, D-310, D-314): solo los públicos y activos de convocatorias que el catálogo
 * muestra (D-025), y solo su versión vigente. No acepta ids de archivo y la descarga no se audita (es anónima).
 */
@Injectable()
export class CatalogoDocumentosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalogo: CatalogoService,
    private readonly archivos: ArchivosService,
  ) {}

  private async comprobarVisible(convocatoriaId: string, ahora: Date): Promise<void> {
    const c = await this.prisma.convocatoria.findFirst({ where: { AND: [{ id: convocatoriaId }, this.catalogo.visibles(ahora)] }, select: { id: true } });
    if (!c) throw noEncontrado('La convocatoria no existe o ya no está publicada.');
  }

  private readonly dondeVigente = { visibilidad: 'publico', estado: 'activo' } as const;
  private readonly seleccionVersion = {
    where: { vigente: true },
    select: { numero: true, creadoEn: true, archivo: { select: { nombreOriginal: true, tipoMime: true, tamano: true, estado: true } } },
  } as const;

  /** Única regla de selección: públicos, activos, versión vigente y fuera de cuarentena. Una sola consulta para N convocatorias. */
  private async seleccionar(convocatoriaIds: string[]): Promise<Map<string, DocumentoPublico[]>> {
    const porConvocatoria = new Map<string, DocumentoPublico[]>(convocatoriaIds.map((id) => [id, []]));
    if (convocatoriaIds.length === 0) return porConvocatoria;
    const filas = await this.prisma.documentoConvocatoria.findMany({
      where: { convocatoriaId: { in: convocatoriaIds }, ...this.dondeVigente },
      select: { id: true, convocatoriaId: true, titulo: true, descripcion: true, versiones: this.seleccionVersion },
      orderBy: [{ orden: 'asc' }, { creadoEn: 'asc' }, { id: 'asc' }],
    });
    for (const d of filas) {
      const v = d.versiones[0];
      if (!v || v.archivo.estado === 'en_cuarentena' || v.archivo.estado === 'eliminado') continue;
      porConvocatoria.get(d.convocatoriaId)?.push({
        id: d.id,
        titulo: d.titulo,
        descripcion: d.descripcion,
        nombre: v.archivo.nombreOriginal,
        tipoMime: v.archivo.tipoMime,
        tamano: v.archivo.tamano,
        version: v.numero,
        fecha: v.creadoEn.toISOString(),
      });
    }
    return porConvocatoria;
  }

  async listar(convocatoriaId: string, ahora = new Date()): Promise<DocumentoPublico[]> {
    await this.comprobarVisible(convocatoriaId, ahora);
    return (await this.seleccionar([convocatoriaId])).get(convocatoriaId) ?? [];
  }

  /** Para la lista del catálogo: los ids ya son de convocatorias visibles (D-025), así que no se vuelve a comprobar. */
  async listarDeVarias(convocatoriaIds: string[]): Promise<Map<string, DocumentoPublico[]>> {
    return this.seleccionar(convocatoriaIds);
  }

  async archivo(convocatoriaId: string, documentoId: string, ahora = new Date()) {
    await this.comprobarVisible(convocatoriaId, ahora);
    const d = await this.prisma.documentoConvocatoria.findFirst({
      where: { id: documentoId, convocatoriaId, ...this.dondeVigente },
      select: {
        versiones: {
          where: { vigente: true },
          select: { archivo: { select: { id: true, claveAlmacenamiento: true, nombreOriginal: true, tipoMime: true, tamano: true, estado: true } } },
        },
      },
    });
    const archivo = d?.versiones[0]?.archivo;
    if (!archivo) throw noEncontrado('El documento no existe.');
    // Descarga anónima: no se audita (D-314); un archivo en cuarentena responde 404.
    const contenido = await this.archivos.abrir(archivo, { actorId: '', auditar: false, contexto: {} });
    return { ...archivo, contenido };
  }
}

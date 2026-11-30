import { Injectable } from '@nestjs/common';
import type { EstadoCatalogo, Prisma } from '../generated/prisma/client.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { conCodigoUnico, noEncontrado, normalizarCodigo, textoObligatorio, textoOpcional } from '../institucional/comun.js';
import type { FiltroEstadoDto } from '../institucional/dto.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Actor } from '../usuarios/usuarios.service.js';
import type { TipoDocumentoDto } from './dto.js';

export interface TipoDocumentoVista {
  id: string;
  codigo: string;
  nombre: string;
  descripcion: string | null;
  estado: EstadoCatalogo;
  /** Convocatorias que lo piden como requisito. */
  usos: number;
}

const seleccion = {
  id: true,
  codigo: true,
  nombre: true,
  descripcion: true,
  estado: true,
  _count: { select: { requisitos: true } },
} as const;

type Fila = Prisma.TipoDocumentoGetPayload<{ select: typeof seleccion }>;

function aVista(t: Fila): TipoDocumentoVista {
  return { id: t.id, codigo: t.codigo, nombre: t.nombre, descripcion: t.descripcion, estado: t.estado, usos: t._count.requisitos };
}

const DUPLICADO = 'Ya existe un tipo de documento con ese código.';

/**
 * Catálogo de tipos de documento (D-023). Lo gestiona el administrador; el coordinador lo consulta
 * para configurar los requisitos. No se eliminan: desactivar uno impide pedirlo en convocatorias
 * nuevas, sin tocar las que ya lo piden.
 */
@Injectable()
export class TiposDocumentoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
  ) {}

  async listar(filtros: FiltroEstadoDto): Promise<TipoDocumentoVista[]> {
    const texto = filtros.busqueda?.trim();
    const filas = await this.prisma.tipoDocumento.findMany({
      where: {
        ...(filtros.estado && { estado: filtros.estado }),
        ...(texto && {
          OR: [{ nombre: { contains: texto, mode: 'insensitive' } }, { codigo: { contains: texto, mode: 'insensitive' } }],
        }),
      },
      select: seleccion,
      orderBy: [{ nombre: 'asc' }, { id: 'asc' }],
    });
    return filas.map(aVista);
  }

  async buscar(id: string): Promise<TipoDocumentoVista> {
    const t = await this.prisma.tipoDocumento.findUnique({ where: { id }, select: seleccion });
    if (!t) throw noEncontrado('El tipo de documento no existe.');
    return aVista(t);
  }

  async crear(actor: Actor, dto: TipoDocumentoDto): Promise<TipoDocumentoVista> {
    const datos = this.datos(dto);
    const id = await conCodigoUnico(
      () =>
        this.prisma.$transaction(async (tx) => {
          const t = await tx.tipoDocumento.create({ data: datos, select: { id: true } });
          await this.auditoria.registrar(
            { actorId: actor.id, accion: 'tipo_documento.creado', recurso: 'tipo_documento', recursoId: t.id, valorNuevo: datos, direccionIp: actor.direccionIp },
            tx,
          );
          return t.id;
        }),
      DUPLICADO,
    );
    return this.buscar(id);
  }

  async editar(actor: Actor, id: string, dto: TipoDocumentoDto): Promise<TipoDocumentoVista> {
    const actual = await this.buscar(id);
    const datos = this.datos(dto);
    await conCodigoUnico(
      () =>
        this.prisma.$transaction(async (tx) => {
          await tx.tipoDocumento.update({ where: { id }, data: datos });
          await this.auditoria.registrar(
            {
              actorId: actor.id,
              accion: 'tipo_documento.editado',
              recurso: 'tipo_documento',
              recursoId: id,
              valorAnterior: { codigo: actual.codigo, nombre: actual.nombre, descripcion: actual.descripcion },
              valorNuevo: datos,
              direccionIp: actor.direccionIp,
            },
            tx,
          );
        }),
      DUPLICADO,
    );
    return this.buscar(id);
  }

  async cambiarEstado(actor: Actor, id: string, estado: EstadoCatalogo, motivo?: string): Promise<TipoDocumentoVista> {
    const actual = await this.buscar(id);
    if (actual.estado === estado) return actual;
    await this.prisma.$transaction(async (tx) => {
      await tx.tipoDocumento.update({ where: { id }, data: { estado } });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: estado === 'activo' ? 'tipo_documento.activado' : 'tipo_documento.desactivado',
          recurso: 'tipo_documento',
          recursoId: id,
          valorAnterior: { estado: actual.estado },
          valorNuevo: { estado },
          motivo: motivo?.trim() || null,
          direccionIp: actor.direccionIp,
        },
        tx,
      );
    });
    return this.buscar(id);
  }

  private datos(dto: TipoDocumentoDto) {
    return { codigo: normalizarCodigo(dto.codigo), nombre: textoObligatorio(dto.nombre), descripcion: textoOpcional(dto.descripcion) ?? null };
  }
}

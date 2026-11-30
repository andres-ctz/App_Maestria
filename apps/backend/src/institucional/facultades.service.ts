import { Injectable } from '@nestjs/common';
import type { EstadoCatalogo, Prisma } from '../generated/prisma/client.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Actor } from '../usuarios/usuarios.service.js';
import { conCodigoUnico, conflicto, noEncontrado, normalizarCodigo, textoObligatorio, textoOpcional } from './comun.js';
import type { FacultadDto, FiltroEstadoDto } from './dto.js';

export interface FacultadVista {
  id: string;
  codigo: string;
  nombre: string;
  descripcion: string | null;
  estado: EstadoCatalogo;
  programasActivos: number;
  programasTotales: number;
}

const seleccion = {
  id: true,
  codigo: true,
  nombre: true,
  descripcion: true,
  estado: true,
  programas: { select: { estado: true } },
} as const;

type Fila = Prisma.FacultadGetPayload<{ select: typeof seleccion }>;

function aVista(f: Fila): FacultadVista {
  return {
    id: f.id,
    codigo: f.codigo,
    nombre: f.nombre,
    descripcion: f.descripcion,
    estado: f.estado,
    programasActivos: f.programas.filter((p) => p.estado === 'activo').length,
    programasTotales: f.programas.length,
  };
}

/** Catálogo de facultades (§4.1). Solo el administrador; nunca se eliminan. */
@Injectable()
export class FacultadesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
  ) {}

  async listar(filtros: FiltroEstadoDto): Promise<FacultadVista[]> {
    const texto = filtros.busqueda?.trim();
    const filas = await this.prisma.facultad.findMany({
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

  async crear(actor: Actor, dto: FacultadDto): Promise<FacultadVista> {
    const datos = { codigo: normalizarCodigo(dto.codigo), nombre: textoObligatorio(dto.nombre), descripcion: textoOpcional(dto.descripcion) ?? null };
    const id = await conCodigoUnico(
      () =>
        this.prisma.$transaction(async (tx) => {
          const f = await tx.facultad.create({ data: datos, select: { id: true } });
          await this.auditoria.registrar(
            { actorId: actor.id, accion: 'facultad.creada', recurso: 'facultad', recursoId: f.id, valorNuevo: datos, direccionIp: actor.direccionIp },
            tx,
          );
          return f.id;
        }),
      'Ya existe una facultad con ese código.',
    );
    return this.buscar(id);
  }

  async editar(actor: Actor, id: string, dto: FacultadDto): Promise<FacultadVista> {
    const actual = await this.buscar(id);
    const datos = { codigo: normalizarCodigo(dto.codigo), nombre: textoObligatorio(dto.nombre), descripcion: textoOpcional(dto.descripcion) ?? null };
    await conCodigoUnico(
      () =>
        this.prisma.$transaction(async (tx) => {
          await tx.facultad.update({ where: { id }, data: datos });
          await this.auditoria.registrar(
            {
              actorId: actor.id,
              accion: 'facultad.editada',
              recurso: 'facultad',
              recursoId: id,
              valorAnterior: { codigo: actual.codigo, nombre: actual.nombre, descripcion: actual.descripcion },
              valorNuevo: datos,
              direccionIp: actor.direccionIp,
            },
            tx,
          );
        }),
      'Ya existe una facultad con ese código.',
    );
    return this.buscar(id);
  }

  /** No se desactiva una facultad con programas activos (§4.1). */
  async cambiarEstado(actor: Actor, id: string, estado: EstadoCatalogo, motivo?: string): Promise<FacultadVista> {
    const actual = await this.buscar(id);
    if (actual.estado === estado) return actual;
    if (estado === 'inactivo' && actual.programasActivos > 0) {
      throw conflicto(
        'programas-activos',
        `No se puede desactivar: tiene ${actual.programasActivos} programa(s) activo(s). Desactívalos primero.`,
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.facultad.update({ where: { id }, data: { estado } });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: estado === 'activo' ? 'facultad.activada' : 'facultad.desactivada',
          recurso: 'facultad',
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

  async buscar(id: string): Promise<FacultadVista> {
    const f = await this.prisma.facultad.findUnique({ where: { id }, select: seleccion });
    if (!f) throw noEncontrado('La facultad no existe.');
    return aVista(f);
  }
}

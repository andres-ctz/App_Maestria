import { Injectable } from '@nestjs/common';
import type { EstadoCatalogo, Prisma } from '../generated/prisma/client.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Actor } from '../usuarios/usuarios.service.js';
import { aFecha, conCodigoUnico, conflicto, deFecha, noEncontrado, normalizarCodigo, solicitudIncorrecta, textoObligatorio } from './comun.js';
import type { FiltroEstadoDto, PeriodoDto } from './dto.js';

export interface PeriodoVista {
  id: string;
  codigo: string;
  nombre: string;
  fechaInicio: string;
  fechaFin: string;
  estado: EstadoCatalogo;
  programas: { id: string; codigo: string; nombre: string }[];
}

const seleccion = {
  id: true,
  codigo: true,
  nombre: true,
  fechaInicio: true,
  fechaFin: true,
  estado: true,
  programas: { select: { programa: { select: { id: true, codigo: true, nombre: true } } }, orderBy: { programa: { nombre: 'asc' } } },
} as const;

type Fila = Prisma.PeriodoAcademicoGetPayload<{ select: typeof seleccion }>;

function aVista(p: Fila): PeriodoVista {
  return {
    id: p.id,
    codigo: p.codigo,
    nombre: p.nombre,
    fechaInicio: deFecha(p.fechaInicio),
    fechaFin: deFecha(p.fechaFin),
    estado: p.estado,
    programas: p.programas.map((r) => r.programa),
  };
}

/**
 * Períodos académicos (§4.3). Los gestiona el administrador; no se eliminan. Se pueden desactivar
 * en cualquier momento con motivo (D-043). El coordinador consulta solo los períodos activos
 * asociados a sus programas (§4.4).
 */
@Injectable()
export class PeriodosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
  ) {}

  async listar(filtros: FiltroEstadoDto, programasCoordinador?: string[]): Promise<PeriodoVista[]> {
    const texto = filtros.busqueda?.trim();
    const where: Prisma.PeriodoAcademicoWhereInput = programasCoordinador
      ? { estado: 'activo', programas: { some: { programaId: { in: programasCoordinador } } } }
      : {
          ...(filtros.estado && { estado: filtros.estado }),
          ...(texto && {
            OR: [{ nombre: { contains: texto, mode: 'insensitive' } }, { codigo: { contains: texto, mode: 'insensitive' } }],
          }),
        };
    const filas = await this.prisma.periodoAcademico.findMany({
      where,
      select: seleccion,
      orderBy: [{ fechaInicio: 'desc' }, { id: 'asc' }],
    });
    const vistas = filas.map(aVista);
    // El coordinador solo ve, de cada período, sus propios programas.
    return programasCoordinador
      ? vistas.map((v) => ({ ...v, programas: v.programas.filter((p) => programasCoordinador.includes(p.id)) }))
      : vistas;
  }

  async crear(actor: Actor, dto: PeriodoDto): Promise<PeriodoVista> {
    const datos = this.datos(dto);
    const id = await conCodigoUnico(
      () =>
        this.prisma.$transaction(async (tx) => {
          const p = await tx.periodoAcademico.create({ data: datos, select: { id: true } });
          await this.auditoria.registrar(
            {
              actorId: actor.id,
              accion: 'periodo.creado',
              recurso: 'periodo',
              recursoId: p.id,
              valorNuevo: { ...datos, fechaInicio: dto.fechaInicio, fechaFin: dto.fechaFin },
              direccionIp: actor.direccionIp,
            },
            tx,
          );
          return p.id;
        }),
      'Ya existe un período con ese código.',
    );
    return this.buscar(id);
  }

  /**
   * Editar fechas puede afectar convocatorias y cursos (§4.3, §4.4). Cuando existan, aquí se
   * validará que sus fechas sigan dentro del período. Por ahora se audita el cambio completo.
   */
  async editar(actor: Actor, id: string, dto: PeriodoDto): Promise<PeriodoVista> {
    const actual = await this.buscar(id);
    const datos = this.datos(dto);
    // Las fechas de inicio y fin de sus convocatorias (salvo las canceladas) deben seguir dentro del período.
    const fuera = await this.prisma.convocatoria.count({
      where: {
        periodoId: id,
        estado: { not: 'cancelada' },
        OR: [{ fechaInicio: { lt: datos.fechaInicio } }, { fechaFin: { gt: datos.fechaFin } }],
      },
    });
    if (fuera > 0) {
      throw conflicto('convocatorias-fuera', `Con esas fechas, ${fuera} convocatoria(s) del período quedarían fuera. Ajústalas primero.`);
    }
    await conCodigoUnico(
      () =>
        this.prisma.$transaction(async (tx) => {
          await tx.periodoAcademico.update({ where: { id }, data: datos });
          await this.auditoria.registrar(
            {
              actorId: actor.id,
              accion: 'periodo.editado',
              recurso: 'periodo',
              recursoId: id,
              valorAnterior: { codigo: actual.codigo, nombre: actual.nombre, fechaInicio: actual.fechaInicio, fechaFin: actual.fechaFin },
              valorNuevo: { codigo: datos.codigo, nombre: datos.nombre, fechaInicio: dto.fechaInicio, fechaFin: dto.fechaFin },
              direccionIp: actor.direccionIp,
            },
            tx,
          );
        }),
      'Ya existe un período con ese código.',
    );
    return this.buscar(id);
  }

  async cambiarEstado(actor: Actor, id: string, estado: EstadoCatalogo, motivo?: string): Promise<PeriodoVista> {
    const actual = await this.buscar(id);
    if (actual.estado === estado) return actual;
    if (estado === 'inactivo' && !motivo?.trim()) {
      throw solicitudIncorrecta('motivo-obligatorio', 'Escribe el motivo para desactivar el período.');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.periodoAcademico.update({ where: { id }, data: { estado } });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: estado === 'activo' ? 'periodo.activado' : 'periodo.desactivado',
          recurso: 'periodo',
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

  async buscar(id: string): Promise<PeriodoVista> {
    const p = await this.prisma.periodoAcademico.findUnique({ where: { id }, select: seleccion });
    if (!p) throw noEncontrado('El período no existe.');
    return aVista(p);
  }

  private datos(dto: PeriodoDto) {
    const fechaInicio = aFecha(dto.fechaInicio, 'fecha de inicio');
    const fechaFin = aFecha(dto.fechaFin, 'fecha de fin');
    if (fechaFin <= fechaInicio) {
      throw solicitudIncorrecta('fechas-incoherentes', 'La fecha de fin debe ser posterior a la fecha de inicio.');
    }
    return { codigo: normalizarCodigo(dto.codigo), nombre: textoObligatorio(dto.nombre), fechaInicio, fechaFin };
  }
}

import { Injectable } from '@nestjs/common';
import type { EstadoConvocatoria, Modalidad, Prisma } from '../generated/prisma/client.js';
import { deFecha, noEncontrado } from '../institucional/comun.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { FiltroCatalogoDto } from './dto.js';

/** Estado tal como se muestra en el catálogo público (D-025). */
export type EstadoPublico = 'proximamente' | 'abierta' | 'preparacion' | 'en_curso' | 'cerrada';

export interface ConvocatoriaPublica {
  id: string;
  nombre: string;
  descripcion: string | null;
  informacionPublica: string | null;
  programa: { codigo: string; nombre: string; modalidad: Modalidad; facultad: { id: string; nombre: string } };
  periodo: { codigo: string; nombre: string };
  aperturaPostulaciones: string;
  cierrePostulaciones: string;
  fechaInicio: string;
  fechaFin: string;
  cupos: number;
  estado: EstadoPublico;
  /** Solo en el estado «abierta»: el catálogo permite postular. */
  admitePostulaciones: boolean;
  requisitos: { nombre: string; descripcion: string | null; obligatorio: boolean; variosArchivos: boolean; indicaciones: string | null }[];
}

/** Las cerradas se ven durante 30 días desde el cierre (D-025). */
export const DIAS_CERRADA_VISIBLE = 30;

const PUBLICO: Record<EstadoPublico, EstadoConvocatoria> = {
  proximamente: 'programada',
  abierta: 'abierta',
  preparacion: 'preparacion',
  en_curso: 'en_curso',
  cerrada: 'cerrada',
};

const seleccion = {
  id: true,
  nombre: true,
  descripcion: true,
  informacionPublica: true,
  aperturaPostulaciones: true,
  cierrePostulaciones: true,
  fechaInicio: true,
  fechaFin: true,
  cupos: true,
  estado: true,
  programa: { select: { codigo: true, nombre: true, modalidad: true, facultad: { select: { id: true, nombre: true } } } },
  periodo: { select: { codigo: true, nombre: true } },
  requisitos: {
    select: { obligatorio: true, variosArchivos: true, indicaciones: true, tipoDocumento: { select: { nombre: true, descripcion: true } } },
    orderBy: [{ orden: 'asc' }, { id: 'asc' }],
  },
} as const satisfies Prisma.ConvocatoriaSelect;

type Fila = Prisma.ConvocatoriaGetPayload<{ select: typeof seleccion }>;

function aPublica(c: Fila): ConvocatoriaPublica {
  const estado = (Object.keys(PUBLICO) as EstadoPublico[]).find((k) => PUBLICO[k] === c.estado)!;
  return {
    id: c.id,
    nombre: c.nombre,
    descripcion: c.descripcion,
    informacionPublica: c.informacionPublica,
    programa: c.programa,
    periodo: c.periodo,
    // Fuera de Borrador y Cancelada las fechas son obligatorias (restricción de la base de datos).
    aperturaPostulaciones: deFecha(c.aperturaPostulaciones!),
    cierrePostulaciones: deFecha(c.cierrePostulaciones!),
    fechaInicio: deFecha(c.fechaInicio!),
    fechaFin: deFecha(c.fechaFin!),
    cupos: c.cupos,
    estado,
    admitePostulaciones: estado === 'abierta',
    requisitos: c.requisitos.map((r) => ({
      nombre: r.tipoDocumento.nombre,
      descripcion: r.tipoDocumento.descripcion,
      obligatorio: r.obligatorio,
      variosArchivos: r.variosArchivos,
      indicaciones: r.indicaciones,
    })),
  };
}

/**
 * Catálogo público (§5.4): se consulta sin iniciar sesión y solo muestra lo que permite D-025.
 * Nunca expone motivos de suspensión o cancelación, ni datos internos.
 */
@Injectable()
export class CatalogoService {
  constructor(private readonly prisma: PrismaService) {}

  private visibles(ahora: Date): Prisma.ConvocatoriaWhereInput {
    const limite = new Date(ahora.getTime() - DIAS_CERRADA_VISIBLE * 24 * 60 * 60 * 1000);
    return {
      OR: [{ estado: { in: ['programada', 'abierta', 'preparacion', 'en_curso'] } }, { estado: 'cerrada', cerradaEn: { gte: limite } }],
    };
  }

  async listar(filtros: FiltroCatalogoDto, ahora = new Date()): Promise<ConvocatoriaPublica[]> {
    const texto = filtros.busqueda?.trim();
    const filas = await this.prisma.convocatoria.findMany({
      where: {
        AND: [
          this.visibles(ahora),
          filtros.estado ? { estado: PUBLICO[filtros.estado] } : {},
          filtros.facultadId ? { programa: { facultadId: filtros.facultadId } } : {},
          filtros.modalidad ? { programa: { modalidad: filtros.modalidad } } : {},
          texto
            ? {
                OR: [
                  { nombre: { contains: texto, mode: 'insensitive' } },
                  { programa: { nombre: { contains: texto, mode: 'insensitive' } } },
                  { programa: { codigo: { contains: texto, mode: 'insensitive' } } },
                ],
              }
            : {},
        ],
      },
      select: seleccion,
      orderBy: [{ aperturaPostulaciones: 'asc' }, { id: 'asc' }],
    });
    return filas.map(aPublica);
  }

  async buscar(id: string, ahora = new Date()): Promise<ConvocatoriaPublica> {
    const c = await this.prisma.convocatoria.findFirst({ where: { AND: [{ id }, this.visibles(ahora)] }, select: seleccion });
    if (!c) throw noEncontrado('La convocatoria no existe o ya no está publicada.');
    return aPublica(c);
  }

  /** Facultades con alguna convocatoria visible, para el filtro del catálogo. */
  async facultades(ahora = new Date()): Promise<{ id: string; nombre: string }[]> {
    return this.prisma.facultad.findMany({
      where: { programas: { some: { convocatorias: { some: this.visibles(ahora) } } } },
      select: { id: true, nombre: true },
      orderBy: { nombre: 'asc' },
    });
  }
}

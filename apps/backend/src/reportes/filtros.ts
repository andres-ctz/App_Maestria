import { BadRequestException } from '@nestjs/common';
import { finDelDiaEnZona, instanteEnZona } from '../comun/zona-horaria.js';
import { DEFINICIONES, type ClaveFiltro, type TipoReporte } from './definiciones.js';
import type { FiltroReporteDto } from './dto.js';
import type { FiltrosAplicados, FiltrosNormalizados } from './tipos.js';

const CLAVES: ClaveFiltro[] = ['programaId', 'convocatoriaId', 'periodoId', 'facultadId', 'cursoId', 'asignaturaId', 'estado', 'resultado', 'desde', 'hasta', 'incluirRetiradas'];

const invalida = (error: string, mensaje: string) => new BadRequestException({ error, mensaje });

/**
 * Valida los filtros contra la definición del reporte (§17.2): un filtro que el reporte no declara, un estado fuera de su lista,
 * una fecha inexistente o un rango invertido son 400. `desde` y `hasta` son días de America/Guayaquil: `hasta` incluye todo ese día.
 */
export function normalizarFiltros(tipo: TipoReporte, dto: FiltroReporteDto): { filtros: FiltrosNormalizados; aplicados: FiltrosAplicados } {
  const definicion = DEFINICIONES[tipo];
  const aplicados: FiltrosAplicados = {};
  for (const clave of CLAVES) {
    const valor = dto[clave];
    if (valor === undefined || valor === '') continue;
    const filtro = definicion.filtros.find((x) => x.clave === clave);
    if (!filtro) throw invalida('filtro-no-admitido', `El filtro «${clave}» no se aplica a este reporte.`);
    if (filtro.opciones && !filtro.opciones.some((o) => o.valor === valor)) {
      throw invalida('filtro-invalido', `El valor de «${filtro.etiqueta}» no es válido.`);
    }
    aplicados[clave] = valor;
  }

  const filtros: FiltrosNormalizados = { ...aplicados } as FiltrosNormalizados;
  if (filtros.desde) {
    const d = instanteEnZona(`${filtros.desde}T00:00`);
    if (!d) throw invalida('fecha-invalida', 'La fecha inicial no es válida.');
    filtros.instanteDesde = d;
    filtros.fechaDesde = new Date(`${filtros.desde}T00:00:00Z`);
  }
  if (filtros.hasta) {
    const h = instanteEnZona(`${filtros.hasta}T00:00`);
    if (!h) throw invalida('fecha-invalida', 'La fecha final no es válida.');
    filtros.fechaHasta = new Date(`${filtros.hasta}T00:00:00Z`);
    filtros.instanteHastaExcl = finDelDiaEnZona(filtros.fechaHasta);
  }
  if (filtros.fechaDesde && filtros.fechaHasta && filtros.fechaDesde.getTime() > filtros.fechaHasta.getTime()) {
    throw invalida('rango-invalido', 'La fecha inicial no puede ser posterior a la final.');
  }
  return { filtros, aplicados };
}

/** Rango de un instante (`timestamptz`) para Prisma: desde incluido, hasta excluido (inicio del día siguiente). */
export function rangoInstante(f: FiltrosNormalizados): { gte?: Date; lt?: Date } | undefined {
  if (!f.instanteDesde && !f.instanteHastaExcl) return undefined;
  return { ...(f.instanteDesde && { gte: f.instanteDesde }), ...(f.instanteHastaExcl && { lt: f.instanteHastaExcl }) };
}

/** Rango de una fecha de calendario (`@db.Date`) para Prisma: ambos extremos incluidos. */
export function rangoFecha(f: FiltrosNormalizados): { gte?: Date; lte?: Date } | undefined {
  if (!f.fechaDesde && !f.fechaHasta) return undefined;
  return { ...(f.fechaDesde && { gte: f.fechaDesde }), ...(f.fechaHasta && { lte: f.fechaHasta }) };
}

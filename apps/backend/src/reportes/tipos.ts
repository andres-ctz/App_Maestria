import type { FechaHoraVista } from '../comun/zona-horaria.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import type { ClaveFiltro, TipoReporte } from './definiciones.js';

/** Quién consulta y con qué alcance: administración (todo), coordinación (sus programas) o tutor (lo suyo, D-356). */
export type Quien = { tipo: 'admin' } | { tipo: 'coordinador'; programas: string[] } | { tipo: 'tutor'; usuarioId: string };

/** Fecha de calendario: `iso` AAAA-MM-DD y `texto` DD/MM/AAAA. */
export interface FechaVista {
  iso: string;
  texto: string;
}

/** Valor de una celda: texto, número, fecha (`fecha`), fecha y hora (`fechaHora`) o vacío. */
export type ValorCelda = string | number | null | FechaVista | FechaHoraVista;
export type FilaReporte = Record<string, ValorCelda>;

export type FiltrosAplicados = Partial<Record<ClaveFiltro, string | boolean>>;

/** Filtros ya validados y con las fechas interpretadas en America/Guayaquil. */
export interface FiltrosNormalizados {
  programaId?: string;
  convocatoriaId?: string;
  periodoId?: string;
  facultadId?: string;
  cursoId?: string;
  asignaturaId?: string;
  estado?: string;
  resultado?: string;
  incluirRetiradas?: boolean;
  /** Fechas AAAA-MM-DD tal como llegaron. */
  desde?: string;
  hasta?: string;
  /** Instantes: `desde` a las 00:00 y `hasta` al comenzar el día siguiente (límite superior excluido), hora de Guayaquil. */
  instanteDesde?: Date;
  instanteHastaExcl?: Date;
  /** Para columnas `@db.Date`: medianoche UTC del día, límites incluidos. */
  fechaDesde?: Date;
  fechaHasta?: Date;
}

export interface ContextoConsulta {
  prisma: PrismaService;
  filtros: FiltrosNormalizados;
  quien: Quien;
  /** Programas visibles: `undefined` = todos (administración). */
  alcance: string[] | undefined;
  skip: number;
  take: number;
  ahora: Date;
}

export interface ResultadoConsulta {
  filas: FilaReporte[];
  total: number;
}

export type Consulta = (ctx: ContextoConsulta) => Promise<ResultadoConsulta>;

export type AlcanceVista =
  | { tipo: 'institucional' }
  | { tipo: 'programas'; programas: { id: string; codigo: string; nombre: string }[] }
  | { tipo: 'asignaciones' };

export interface RespuestaReporte {
  reporte: TipoReporte;
  titulo: string;
  columnas: { clave: string; etiqueta: string; tipo: string }[];
  filas: FilaReporte[];
  total: number;
  pagina: number;
  tamano: number;
  generadoEn: FechaHoraVista;
  alcance: AlcanceVista;
  /** Filtros aplicados (solo los indicados). */
  filtros: FiltrosAplicados;
  /** Avisos «Pendiente de definición institucional» que la pantalla debe mostrar. */
  pendientes: string[];
  exportable: boolean;
}

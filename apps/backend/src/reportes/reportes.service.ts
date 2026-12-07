import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { fechaHoraVista } from '../comun/zona-horaria.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { admisiones, convocatorias, documentosPendientes, listasEspera, matriculas, postulaciones, programas } from './consultas/admision.js';
import { DEFINICIONES, TIPOS_REPORTE, columnasVisibles, type Definicion, type TipoReporte } from './definiciones.js';
import { TAMANO_POR_DEFECTO, type FiltroReporteDto } from './dto.js';
import { normalizarFiltros } from './filtros.js';
import type { AlcanceVista, Consulta, FiltrosNormalizados, Quien, RespuestaReporte } from './tipos.js';

/** Reportes con consulta implementada. Los demás de §17.1 se añaden por fases: mientras tanto no se ofrecen ni se sirven. */
const CONSULTAS: Partial<Record<TipoReporte, Consulta>> = {
  programas,
  convocatorias,
  postulaciones,
  'documentos-pendientes': documentosPendientes,
  admisiones,
  'listas-espera': listasEspera,
  matriculas,
};

export interface EntradaCatalogo {
  tipo: TipoReporte;
  titulo: string;
  descripcion: string;
  grupo: Definicion['grupo'];
  columnas: Definicion['columnas'];
  filtros: Definicion['filtros'];
  exportable: boolean;
  incluyeIdentificacion: boolean;
  /** `false` = el reporte existe pero esta persona no lo tiene (ver `motivoNoDisponible`). */
  disponible: boolean;
  /** Pendiente de definición institucional que explica por qué no está disponible. */
  motivoNoDisponible: string | null;
  pendientes: string[];
}

const noEncontrado = (mensaje: string) => new NotFoundException({ error: 'no-encontrado', mensaje });

/**
 * Reportes de §17 (solo lectura). No escribe nada: ni datos ni auditoría (consultar en pantalla no se audita, D-353).
 * El alcance lo decide quien llama (`Quien`): administración todo, coordinación sus programas y el tutor lo suyo (D-356).
 */
@Injectable()
export class ReportesService {
  constructor(private readonly prisma: PrismaService) {}

  /** ¿Existe el reporte para este ámbito? `null` = no es del ámbito; texto = pendiente que lo impide. */
  private acceso(tipo: TipoReporte, quien: Quien): { permitido: true } | { permitido: false; motivo: string | null } {
    const d = DEFINICIONES[tipo];
    if (quien.tipo === 'tutor') return d.ambitos.includes('tutor') ? { permitido: true } : { permitido: false, motivo: null };
    if (!d.ambitos.includes('gestion')) return { permitido: false, motivo: null };
    const rol = quien.tipo === 'admin' ? 'administrador' : 'coordinador';
    return d.rolesGestion.includes(rol) ? { permitido: true } : { permitido: false, motivo: d.motivoSinCoordinacion ?? null };
  }

  catalogo(quien: Quien): { reportes: EntradaCatalogo[] } {
    const reportes: EntradaCatalogo[] = [];
    for (const tipo of TIPOS_REPORTE) {
      if (!CONSULTAS[tipo]) continue;
      const d = DEFINICIONES[tipo];
      const acceso = this.acceso(tipo, quien);
      if (!acceso.permitido && acceso.motivo === null) continue;
      reportes.push({
        tipo,
        titulo: d.titulo,
        descripcion: d.descripcion,
        grupo: d.grupo,
        columnas: acceso.permitido ? columnasVisibles(tipo, quien.tipo === 'tutor') : [],
        filtros: acceso.permitido ? d.filtros : [],
        exportable: acceso.permitido && d.exportable,
        incluyeIdentificacion: d.incluyeIdentificacion && quien.tipo !== 'tutor',
        disponible: acceso.permitido,
        motivoNoDisponible: acceso.permitido ? null : acceso.motivo,
        pendientes: acceso.permitido ? d.pendientes : [],
      });
    }
    return { reportes };
  }

  async consultar(tipo: TipoReporte, dto: FiltroReporteDto, quien: Quien): Promise<RespuestaReporte> {
    const acceso = this.acceso(tipo, quien);
    if (!acceso.permitido) {
      throw new ForbiddenException({ error: 'sin-permiso', mensaje: acceso.motivo ?? 'No tienes permiso para este reporte.' });
    }
    const consulta = CONSULTAS[tipo];
    if (!consulta) throw noEncontrado('Este reporte todavía no está disponible.');

    const { filtros, aplicados } = normalizarFiltros(tipo, dto);
    const alcance = quien.tipo === 'coordinador' ? quien.programas : undefined;
    await this.comprobarAlcance(filtros, alcance);

    const pagina = dto.pagina ?? 1;
    const tamano = dto.tamano ?? TAMANO_POR_DEFECTO;
    const ahora = new Date();
    const { filas, total } = await consulta({ prisma: this.prisma, filtros, quien, alcance, skip: (pagina - 1) * tamano, take: tamano, ahora });
    const d = DEFINICIONES[tipo];
    // Solo salen las columnas del reporte para este ámbito: ninguna clave de más (D-351).
    const columnas = columnasVisibles(tipo, quien.tipo === 'tutor');
    return {
      reporte: tipo,
      titulo: d.titulo,
      columnas,
      filas: filas.map((fila) => Object.fromEntries(columnas.map((col) => [col.clave, fila[col.clave] ?? null]))),
      total,
      pagina,
      tamano,
      generadoEn: fechaHoraVista(ahora),
      alcance: await this.alcanceVista(quien),
      filtros: aplicados,
      pendientes: d.pendientes,
      exportable: d.exportable,
    };
  }

  /** Un programa o una convocatoria fuera del alcance es igual que uno inexistente (404), nunca filas ajenas. */
  private async comprobarAlcance(filtros: FiltrosNormalizados, alcance: string[] | undefined): Promise<void> {
    if (filtros.programaId) {
      const p = await this.prisma.programa.findUnique({ where: { id: filtros.programaId }, select: { id: true } });
      if (!p || (alcance && !alcance.includes(p.id))) throw noEncontrado('El programa no existe.');
    }
    if (filtros.convocatoriaId) {
      const c = await this.prisma.convocatoria.findUnique({ where: { id: filtros.convocatoriaId }, select: { programaId: true } });
      if (!c || (alcance && !alcance.includes(c.programaId))) throw noEncontrado('La convocatoria no existe.');
    }
  }

  private async alcanceVista(quien: Quien): Promise<AlcanceVista> {
    if (quien.tipo === 'admin') return { tipo: 'institucional' };
    if (quien.tipo === 'tutor') return { tipo: 'asignaciones' };
    const programas = await this.prisma.programa.findMany({
      where: { id: { in: quien.programas } },
      select: { id: true, codigo: true, nombre: true },
      orderBy: [{ codigo: 'asc' }, { id: 'asc' }],
    });
    return { tipo: 'programas', programas };
  }
}

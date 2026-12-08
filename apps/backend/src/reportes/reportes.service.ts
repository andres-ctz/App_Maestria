import { BadRequestException, ForbiddenException, Injectable, NotFoundException, Optional, UnprocessableEntityException } from '@nestjs/common';
import { fechaHoraVista } from '../comun/zona-horaria.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { CalculoCalificacionesService } from '../calificaciones/calculo.service.js';
import { cursosDeTutor, type AlcanceDeCurso } from '../cursos/alcance-tutor.js';
import { EstadisticasEvaluacionService } from '../evaluaciones/estadisticas.service.js';
import { InstitucionService } from '../institucion/institucion.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { IndicadoresService } from '../seguimiento/indicadores.service.js';
import { admisiones, convocatorias, documentosPendientes, listasEspera, matriculas, postulaciones, programas } from './consultas/admision.js';
import { actividades, calificaciones, cursos, estudiantes, evaluaciones } from './consultas/academico.js';
import { riesgos, seguimiento, tutores } from './consultas/seguimiento.js';
import { DEFINICIONES, TIPOS_REPORTE, columnasVisibles, type Definicion, type TipoReporte } from './definiciones.js';
import { TAMANO_POR_DEFECTO, type FiltroReporteDto } from './dto.js';
import { normalizarFiltros } from './filtros.js';
import { LIMITE_FILAS, nombreArchivo, TIPO_MIME, type FormatoExportacion, type MetadatosExportacion } from './exportar/comun.js';
import { generarPdf } from './exportar/pdf.js';
import { generarXlsx } from './exportar/xlsx.js';
import type { AlcanceVista, Consulta, ContextoConsulta, FiltrosAplicados, FiltrosNormalizados, Quien, RespuestaReporte } from './tipos.js';

/** Reportes con consulta implementada. Los demás de §17.1 se añaden por fases: mientras tanto no se ofrecen ni se sirven. */
const CONSULTAS: Partial<Record<TipoReporte, Consulta>> = {
  programas,
  convocatorias,
  postulaciones,
  'documentos-pendientes': documentosPendientes,
  admisiones,
  'listas-espera': listasEspera,
  matriculas,
  cursos,
  estudiantes,
  actividades,
  evaluaciones,
  calificaciones,
  seguimiento,
  riesgos,
  tutores,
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

/** Quien exporta: lo que lleva el archivo y la auditoría (D-348). */
export interface ActorExportacion {
  id: string;
  nombres: string;
  apellidos: string;
}

export interface ArchivoReporte {
  contenido: Buffer;
  nombre: string;
  tipoMime: string;
}

const ROL_ETIQUETA = { admin: 'Administrador', coordinador: 'Coordinador', tutor: 'Tutor' } as const;

const noEncontrado = (mensaje: string) => new NotFoundException({ error: 'no-encontrado', mensaje });

/**
 * Reportes de §17 (solo lectura). No escribe nada: ni datos ni auditoría (consultar en pantalla no se audita, D-353).
 * El alcance lo decide quien llama (`Quien`): administración todo, coordinación sus programas y el tutor lo suyo (D-356).
 */
@Injectable()
export class ReportesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly calculo: CalculoCalificacionesService,
    private readonly indicadores: IndicadoresService,
    private readonly estadisticas: EstadisticasEvaluacionService,
    private readonly auditoria: AuditoriaService,
    /** Identidad institucional de los archivos exportados (D-370). Opcional para no cambiar las construcciones de las pruebas anteriores. */
    @Optional() private readonly institucion?: InstitucionService,
  ) {}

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

  /** Acceso, filtros validados y alcance: lo comparten la consulta en pantalla y la exportación (mismas reglas). */
  private async preparar(tipo: TipoReporte, dto: FiltroReporteDto, quien: Quien) {
    const acceso = this.acceso(tipo, quien);
    if (!acceso.permitido) {
      throw new ForbiddenException({ error: 'sin-permiso', mensaje: acceso.motivo ?? 'No tienes permiso para este reporte.' });
    }
    const consulta = CONSULTAS[tipo];
    if (!consulta) throw noEncontrado('Este reporte todavía no está disponible.');

    const { filtros, aplicados } = normalizarFiltros(tipo, dto);
    const alcance = quien.tipo === 'coordinador' ? quien.programas : undefined;
    // D-356: el tutor trabaja solo con sus cursos con asignación activa.
    const cursosTutor = quien.tipo === 'tutor' ? await cursosDeTutor(this.prisma, quien.usuarioId) : undefined;
    await this.comprobarAlcance(filtros, alcance, cursosTutor);
    return { consulta, filtros, aplicados, alcance, cursosTutor };
  }

  private contexto(base: Awaited<ReturnType<ReportesService['preparar']>>, quien: Quien, skip: number, take: number, ahora: Date): ContextoConsulta {
    const servicios = { calculo: this.calculo, indicadores: this.indicadores, estadisticas: this.estadisticas };
    return { prisma: this.prisma, servicios, cursosTutor: base.cursosTutor, filtros: base.filtros, quien, alcance: base.alcance, skip, take, ahora };
  }

  async consultar(tipo: TipoReporte, dto: FiltroReporteDto, quien: Quien): Promise<RespuestaReporte> {
    const base = await this.preparar(tipo, dto, quien);
    const { consulta, aplicados } = base;

    const pagina = dto.pagina ?? 1;
    const tamano = dto.tamano ?? TAMANO_POR_DEFECTO;
    const ahora = new Date();
    const { filas, total } = await consulta(this.contexto(base, quien, (pagina - 1) * tamano, tamano, ahora));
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

  /**
   * Exporta un reporte a XLSX o PDF (§17.3). Mismos accesos, alcance y filtros que la consulta; sin paginación. Se cuenta antes de generar
   * (D-349) y el evento de auditoría se registra ANTES de producir el archivo para escribir su id dentro de él (D-348, D-353).
   */
  async exportar(tipo: TipoReporte, dto: FiltroReporteDto, formato: FormatoExportacion, quien: Quien, actor: ActorExportacion): Promise<ArchivoReporte> {
    if (dto.pagina !== undefined || dto.tamano !== undefined) {
      throw new BadRequestException({ error: 'filtro-no-admitido', mensaje: 'La exportación no admite paginación.' });
    }
    const base = await this.preparar(tipo, dto, quien);
    const d = DEFINICIONES[tipo];
    if (!d.exportable) throw noEncontrado('Este reporte no se puede exportar.');

    const limite = LIMITE_FILAS[formato];
    const ahora = new Date();
    const demasiadas = (total: number) =>
      new UnprocessableEntityException({
        error: 'demasiadas-filas',
        mensaje: `El reporte tiene ${total} filas y el máximo para ${formato === 'xlsx' ? 'Excel' : 'PDF'} es ${limite}. Acota los filtros.`,
      });
    const { total } = await base.consulta(this.contexto(base, quien, 0, 1, ahora));
    if (total > limite) throw demasiadas(total);
    const resultado = await base.consulta(this.contexto(base, quien, 0, limite, ahora));
    if (resultado.total > limite) throw demasiadas(resultado.total);

    const columnas = columnasVisibles(tipo, quien.tipo === 'tutor');
    const filas = resultado.filas.map((fila) => Object.fromEntries(columnas.map((col) => [col.clave, fila[col.clave] ?? null])));
    const generadoEn = fechaHoraVista(ahora);

    const alcance = await this.alcanceTexto(quien);
    // D-353: el evento se registra ANTES de generar el archivo porque el identificador de auditoría va impreso dentro de él; si la generación
    // falla queda constancia del intento (exportación solicitada) y no hay archivo sin rastro.
    const identificador = await this.auditoria.registrar({
      actorId: actor.id,
      accion: 'reporte.exportado',
      recurso: 'reporte',
      recursoId: tipo,
      valorNuevo: { tipo, formato, filtros: base.aplicados as Record<string, string | boolean>, filas: filas.length, ambito: quien.tipo === 'tutor' ? 'tutor' : 'gestion', alcance },
      programaId: base.filtros.programaId ?? (quien.tipo === 'coordinador' && quien.programas.length === 1 ? quien.programas[0]! : null),
    });

    const meta: MetadatosExportacion = {
      titulo: d.titulo,
      identificador,
      generadoPor: `${actor.nombres} ${actor.apellidos}`,
      rol: ROL_ETIQUETA[quien.tipo],
      generadoEn,
      alcance,
      filtros: await this.filtrosLegibles(tipo, base.aplicados),
      filas: filas.length,
      pendientes: d.pendientes,
    };
    const datos = { meta, columnas, filas, institucion: await this.institucion?.identidadParaDocumentos() };
    return {
      contenido: formato === 'xlsx' ? await generarXlsx(datos) : await generarPdf(datos),
      nombre: nombreArchivo(tipo, generadoEn, formato),
      tipoMime: TIPO_MIME[formato],
    };
  }

  /** Alcance en texto para el archivo: institucional, códigos de programa o «cursos y asignaturas asignados». */
  private async alcanceTexto(quien: Quien): Promise<string> {
    const a = await this.alcanceVista(quien);
    if (a.tipo === 'institucional') return 'Institucional';
    if (a.tipo === 'asignaciones') return 'Cursos y asignaturas asignados';
    return `Programas: ${a.programas.map((p) => p.codigo).join(', ') || 'ninguno'}`;
  }

  /** Filtros aplicados con etiquetas legibles: nombres en lugar de identificadores, estados con su nombre y fechas DD/MM/AAAA. */
  private async filtrosLegibles(tipo: TipoReporte, aplicados: FiltrosAplicados): Promise<{ etiqueta: string; valor: string }[]> {
    const resultado: { etiqueta: string; valor: string }[] = [];
    for (const filtro of DEFINICIONES[tipo].filtros) {
      const valor = aplicados[filtro.clave];
      if (valor === undefined) continue;
      const id = String(valor);
      let texto: string | undefined;
      switch (filtro.tipo) {
        case 'programa': {
          const x = await this.prisma.programa.findUnique({ where: { id }, select: { codigo: true, nombre: true } });
          texto = x ? `${x.codigo} · ${x.nombre}` : undefined;
          break;
        }
        case 'convocatoria':
          texto = (await this.prisma.convocatoria.findUnique({ where: { id }, select: { nombre: true } }))?.nombre;
          break;
        case 'periodo': {
          const x = await this.prisma.periodoAcademico.findUnique({ where: { id }, select: { codigo: true, nombre: true } });
          texto = x ? `${x.codigo} · ${x.nombre}` : undefined;
          break;
        }
        case 'facultad':
          texto = (await this.prisma.facultad.findUnique({ where: { id }, select: { nombre: true } }))?.nombre;
          break;
        case 'curso':
          texto = (await this.prisma.curso.findUnique({ where: { id }, select: { nombre: true } }))?.nombre;
          break;
        case 'asignatura':
          texto = (await this.prisma.asignatura.findUnique({ where: { id }, select: { nombre: true } }))?.nombre;
          break;
        case 'estado':
          texto = filtro.opciones?.find((o) => o.valor === id)?.etiqueta;
          break;
        case 'fecha':
          texto = id.split('-').reverse().join('/');
          break;
        case 'booleano':
          texto = valor === true || valor === 'true' ? 'Sí' : 'No';
          break;
      }
      resultado.push({ etiqueta: filtro.etiqueta, valor: texto ?? id });
    }
    return resultado;
  }

  /**
   * Un programa, convocatoria, curso o asignatura fuera del alcance es igual que uno inexistente (404), nunca filas ajenas. Para el tutor el
   * alcance son sus cursos con asignación activa y sus asignaturas (D-356): no se confirma la existencia de nada más.
   */
  private async comprobarAlcance(filtros: FiltrosNormalizados, alcance: string[] | undefined, cursosTutor: Map<string, AlcanceDeCurso> | undefined): Promise<void> {
    if (cursosTutor) return this.comprobarAlcanceTutor(filtros, cursosTutor);
    if (filtros.programaId) {
      const p = await this.prisma.programa.findUnique({ where: { id: filtros.programaId }, select: { id: true } });
      if (!p || (alcance && !alcance.includes(p.id))) throw noEncontrado('El programa no existe.');
    }
    if (filtros.convocatoriaId) {
      const c = await this.prisma.convocatoria.findUnique({ where: { id: filtros.convocatoriaId }, select: { programaId: true } });
      if (!c || (alcance && !alcance.includes(c.programaId))) throw noEncontrado('La convocatoria no existe.');
    }
    // Facultad y período no son recursos de un programa: existen o no, y la coordinación solo los ve si alguno de sus programas los usa.
    if (filtros.facultadId && !(await this.prisma.facultad.findFirst({ where: { id: filtros.facultadId, ...(alcance && { programas: { some: { id: { in: alcance } } } }) }, select: { id: true } }))) {
      throw noEncontrado('La facultad no existe.');
    }
    if (filtros.periodoId && !(await this.prisma.periodoAcademico.findFirst({ where: { id: filtros.periodoId, ...(alcance && { programas: { some: { programaId: { in: alcance } } } }) }, select: { id: true } }))) {
      throw noEncontrado('El período no existe.');
    }
    if (filtros.cursoId) {
      const c = await this.prisma.curso.findUnique({ where: { id: filtros.cursoId }, select: { convocatoria: { select: { programaId: true } } } });
      if (!c || (alcance && !alcance.includes(c.convocatoria.programaId))) throw noEncontrado('El curso no existe.');
    }
    if (filtros.asignaturaId) {
      const a = await this.prisma.asignatura.findUnique({ where: { id: filtros.asignaturaId }, select: { cursoId: true, curso: { select: { convocatoria: { select: { programaId: true } } } } } });
      if (!a || (alcance && !alcance.includes(a.curso.convocatoria.programaId)) || (filtros.cursoId && a.cursoId !== filtros.cursoId)) throw noEncontrado('La asignatura no existe.');
    }
  }

  private async comprobarAlcanceTutor(filtros: FiltrosNormalizados, cursosTutor: Map<string, AlcanceDeCurso>): Promise<void> {
    if (filtros.cursoId && !cursosTutor.has(filtros.cursoId)) throw noEncontrado('El curso no existe.');
    if (filtros.asignaturaId) {
      const a = await this.prisma.asignatura.findUnique({ where: { id: filtros.asignaturaId }, select: { cursoId: true } });
      const alcanzada = a ? cursosTutor.get(a.cursoId) : undefined;
      if (!a || !alcanzada || !(alcanzada.completo || alcanzada.asignaturaIds.includes(filtros.asignaturaId)) || (filtros.cursoId && a.cursoId !== filtros.cursoId)) {
        throw noEncontrado('La asignatura no existe.');
      }
    }
    if (filtros.programaId || filtros.convocatoriaId || filtros.facultadId || filtros.periodoId) {
      const propios = await this.prisma.curso.findMany({ where: { id: { in: [...cursosTutor.keys()] } }, select: { convocatoriaId: true, convocatoria: { select: { programaId: true, periodoId: true, programa: { select: { facultadId: true } } } } } });
      if (filtros.facultadId && !propios.some((c) => c.convocatoria.programa.facultadId === filtros.facultadId)) throw noEncontrado('La facultad no existe.');
      if (filtros.periodoId && !propios.some((c) => c.convocatoria.periodoId === filtros.periodoId)) throw noEncontrado('El período no existe.');
      if (filtros.programaId && !propios.some((c) => c.convocatoria.programaId === filtros.programaId)) throw noEncontrado('El programa no existe.');
      if (filtros.convocatoriaId && !propios.some((c) => c.convocatoriaId === filtros.convocatoriaId)) throw noEncontrado('La convocatoria no existe.');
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

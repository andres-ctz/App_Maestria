import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { finalizarAsignacionesVigentes } from '../cursos/alcance-tutor.js';
import { ConfigService } from '@nestjs/config';
import { Prisma, type EstadoCatalogo, type EstadoConvocatoria, type Modalidad } from '../generated/prisma/client.js';
import { bloquearConvocatoria, contarOcupados } from '../admisiones/cupos.js';
import { cancelarPendientesPorSistema } from '../actividades/plazos.js';
import { cerrarIntentosDelCurso } from '../evaluaciones/cierre.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { copiarEstructura, crearCursoDeConvocatoria, leerEstadoBloqueando } from '../cursos/estructura.js';
import { aFecha, conflicto, deFecha, noEncontrado, solicitudIncorrecta, textoObligatorio, textoOpcional } from '../institucional/comun.js';
import { MatriculasService } from '../matriculas/matriculas.service.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Actor } from '../usuarios/usuarios.service.js';
import type { ConvocatoriaDto, FiltroConvocatoriasDto, RequisitoDto } from './dto.js';
import { zonaInstitucional } from '../comun/zona-horaria.js';

export interface RequisitoVista {
  id: string;
  tipoDocumento: { id: string; codigo: string; nombre: string; estado: EstadoCatalogo };
  obligatorio: boolean;
  variosArchivos: boolean;
  indicaciones: string | null;
  orden: number;
}

export interface ConvocatoriaVista {
  id: string;
  nombre: string;
  descripcion: string | null;
  informacionPublica: string | null;
  programa: { id: string; codigo: string; nombre: string; modalidad: Modalidad; estado: EstadoCatalogo; facultad: { id: string; nombre: string } };
  periodo: { id: string; codigo: string; nombre: string; estado: EstadoCatalogo; fechaInicio: string; fechaFin: string };
  aperturaPostulaciones: string | null;
  cierrePostulaciones: string | null;
  fechaInicio: string | null;
  fechaFin: string | null;
  diasRevision: number;
  cupos: number;
  estado: EstadoConvocatoria;
  estadoAnterior: EstadoConvocatoria | null;
  motivoEstado: string | null;
  cerradaEn: string | null;
  origen: { id: string; nombre: string } | null;
  requisitos: RequisitoVista[];
}

/** Cambios manuales de estado (D-026). Suspender, reanudar y cancelar son solo del administrador (D-036). */
export type Transicion = 'programar' | 'iniciar' | 'cerrar' | 'suspender' | 'reanudar' | 'cancelar';

/** Estados en los que el programa debe estar activo (D-029). */
export const ESTADOS_VIGENTES: EstadoConvocatoria[] = ['programada', 'abierta', 'preparacion', 'en_curso'];

type Campo = 'programaId' | 'periodoId' | 'aperturaPostulaciones' | 'cierrePostulaciones' | 'fechaInicio' | 'requisitos';

/**
 * Qué deja de poder cambiarse según el estado. Abierta la convocatoria, los postulantes ya cuentan con
 * la apertura y con los requisitos; cerradas y canceladas son históricas y no se editan.
 */
const BLOQUEOS: Record<EstadoConvocatoria, Campo[] | 'todo'> = {
  borrador: [],
  programada: ['programaId', 'periodoId'],
  abierta: ['programaId', 'periodoId', 'aperturaPostulaciones', 'requisitos'],
  preparacion: ['programaId', 'periodoId', 'aperturaPostulaciones', 'cierrePostulaciones', 'requisitos'],
  en_curso: ['programaId', 'periodoId', 'aperturaPostulaciones', 'cierrePostulaciones', 'fechaInicio', 'requisitos'],
  suspendida: ['programaId', 'periodoId', 'aperturaPostulaciones', 'cierrePostulaciones', 'fechaInicio', 'requisitos'],
  cerrada: 'todo',
  cancelada: 'todo',
};

const NOMBRE_CAMPO: Record<Campo, string> = {
  programaId: 'el programa',
  periodoId: 'el período',
  aperturaPostulaciones: 'la apertura de postulaciones',
  cierrePostulaciones: 'el cierre de postulaciones',
  fechaInicio: 'la fecha de inicio',
  requisitos: 'los requisitos',
};

export const ETIQUETA_ESTADO: Record<EstadoConvocatoria, string> = {
  borrador: 'Borrador',
  programada: 'Programada',
  abierta: 'Abierta',
  preparacion: 'Preparación',
  en_curso: 'En curso',
  cerrada: 'Cerrada',
  suspendida: 'Suspendida',
  cancelada: 'Cancelada',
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
  diasRevision: true,
  cupos: true,
  estado: true,
  estadoAnterior: true,
  motivoEstado: true,
  cerradaEn: true,
  programa: { select: { id: true, codigo: true, nombre: true, modalidad: true, estado: true, facultad: { select: { id: true, nombre: true } } } },
  periodo: { select: { id: true, codigo: true, nombre: true, estado: true, fechaInicio: true, fechaFin: true } },
  origen: { select: { id: true, nombre: true } },
  requisitos: {
    select: {
      id: true,
      obligatorio: true,
      variosArchivos: true,
      indicaciones: true,
      orden: true,
      tipoDocumento: { select: { id: true, codigo: true, nombre: true, estado: true } },
    },
    orderBy: [{ orden: 'asc' }, { id: 'asc' }],
  },
} as const satisfies Prisma.ConvocatoriaSelect;

type Fila = Prisma.ConvocatoriaGetPayload<{ select: typeof seleccion }>;

const fechaONulo = (f: Date | null) => (f ? deFecha(f) : null);

function aVista(c: Fila): ConvocatoriaVista {
  return {
    id: c.id,
    nombre: c.nombre,
    descripcion: c.descripcion,
    informacionPublica: c.informacionPublica,
    programa: c.programa,
    periodo: { ...c.periodo, fechaInicio: deFecha(c.periodo.fechaInicio), fechaFin: deFecha(c.periodo.fechaFin) },
    aperturaPostulaciones: fechaONulo(c.aperturaPostulaciones),
    cierrePostulaciones: fechaONulo(c.cierrePostulaciones),
    fechaInicio: fechaONulo(c.fechaInicio),
    fechaFin: fechaONulo(c.fechaFin),
    diasRevision: c.diasRevision,
    cupos: c.cupos,
    estado: c.estado,
    estadoAnterior: c.estadoAnterior,
    motivoEstado: c.motivoEstado,
    cerradaEn: c.cerradaEn?.toISOString() ?? null,
    origen: c.origen,
    requisitos: c.requisitos,
  };
}

/** Fecha de calendario de hoy en la zona horaria institucional, como medianoche UTC (igual que las columnas DATE). */
export function hoyEnZona(zona: string, ahora = new Date()): Date {
  const iso = new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora);
  return new Date(`${iso}T00:00:00Z`);
}

interface Fechas {
  aperturaPostulaciones: Date | null;
  cierrePostulaciones: Date | null;
  fechaInicio: Date | null;
  fechaFin: Date | null;
}

/** Orden apertura ≤ cierre ≤ inicio ≤ fin, y el curso dentro del período (§4.3). */
export function validarFechas(f: Fechas, periodo: { fechaInicio: Date; fechaFin: Date }, exigirCompletas: boolean): void {
  const { aperturaPostulaciones: ap, cierrePostulaciones: ci, fechaInicio: ini, fechaFin: fin } = f;
  if (exigirCompletas && (!ap || !ci || !ini || !fin)) {
    throw solicitudIncorrecta('fechas-incompletas', 'Completa las fechas de postulación y las fechas de inicio y fin.');
  }
  if (ap && ci && ap > ci) throw solicitudIncorrecta('fechas-incoherentes', 'El cierre de postulaciones no puede ser anterior a la apertura.');
  if (ci && ini && ci > ini) throw solicitudIncorrecta('fechas-incoherentes', 'Las postulaciones deben cerrar antes de la fecha de inicio.');
  if (ini && fin && ini > fin) throw solicitudIncorrecta('fechas-incoherentes', 'La fecha de fin no puede ser anterior a la de inicio.');
  if ((ini && ini < periodo.fechaInicio) || (fin && fin > periodo.fechaFin)) {
    throw solicitudIncorrecta(
      'fuera-del-periodo',
      `Las fechas de inicio y fin deben estar dentro del período (${aDdMmAaaa(periodo.fechaInicio)} al ${aDdMmAaaa(periodo.fechaFin)}).`,
    );
  }
}

function aDdMmAaaa(f: Date): string {
  const [a, m, d] = deFecha(f).split('-');
  return `${d}/${m}/${a}`;
}

function fechaOpcional(valor: string | null | undefined, campo: string): Date | null {
  return valor ? aFecha(valor, campo) : null;
}

/**
 * Convocatorias (§5): datos, requisitos (§6.2), flujo de estados (D-026, D-036), duplicación (D-027)
 * y cambios automáticos por fecha. El coordinador trabaja solo con las de sus programas (§2.3).
 */
@Injectable()
export class ConvocatoriasService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ConvocatoriasService.name);
  private temporizador?: NodeJS.Timeout;
  private readonly zona: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    config: ConfigService,
    private readonly matriculas: MatriculasService,
    private readonly notificaciones: NotificacionesService = new NotificacionesService(prisma),
  ) {
    this.zona = config.get<string>('TIME_ZONE') ?? zonaInstitucional();
  }

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    const ejecutar = () =>
      this.sincronizar().catch((error: unknown) => this.logger.error('No se pudieron actualizar los estados de las convocatorias', error));
    void ejecutar();
    this.temporizador = setInterval(ejecutar, 60_000);
    this.temporizador.unref();
  }

  onModuleDestroy(): void {
    if (this.temporizador) clearInterval(this.temporizador);
  }

  hoy(ahora = new Date()): Date {
    return hoyEnZona(this.zona, ahora);
  }

  // ------------------------------------------------------------------------------- consultas

  async listar(filtros: FiltroConvocatoriasDto, programasCoordinador?: string[]): Promise<ConvocatoriaVista[]> {
    const texto = filtros.busqueda?.trim();
    const filas = await this.prisma.convocatoria.findMany({
      where: {
        AND: [
          programasCoordinador ? { programaId: { in: programasCoordinador } } : {},
          filtros.programaId ? { programaId: filtros.programaId } : {},
          filtros.estado ? { estado: filtros.estado } : {},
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
      orderBy: [{ creadoEn: 'desc' }, { id: 'asc' }],
    });
    return filas.map(aVista);
  }

  async buscar(id: string, programasCoordinador?: string[]): Promise<ConvocatoriaVista> {
    const c = await this.prisma.convocatoria.findUnique({ where: { id }, select: seleccion });
    // Para el coordinador, una convocatoria de otro programa es igual que una inexistente.
    if (!c || (programasCoordinador && !programasCoordinador.includes(c.programa.id))) throw noEncontrado('La convocatoria no existe.');
    return aVista(c);
  }

  // ------------------------------------------------------------------------------- datos

  async crear(actor: Actor, dto: ConvocatoriaDto, programasCoordinador?: string[]): Promise<ConvocatoriaVista> {
    if (programasCoordinador && !programasCoordinador.includes(dto.programaId)) {
      throw solicitudIncorrecta('programa-ajeno', 'Solo puedes crear convocatorias de los programas que coordinas.');
    }
    const datos = this.datos(dto);
    const periodo = await this.comprobarOferta(dto.programaId, dto.periodoId);
    validarFechas(datos, periodo, false);
    const id = await this.prisma.$transaction(async (tx) => {
      const c = await tx.convocatoria.create({ data: datos, select: { id: true } });
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'convocatoria.creada', recurso: 'convocatoria', recursoId: c.id, valorNuevo: this.paraAuditoria(dto), direccionIp: actor.direccionIp },
        tx,
      );
      // D-076: el curso nace con la convocatoria, en la misma transacción.
      const cursoId = await crearCursoDeConvocatoria(tx, { id: c.id, nombre: datos.nombre, descripcion: datos.descripcion });
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'curso.creado', recurso: 'curso', recursoId: cursoId, valorNuevo: { convocatoriaId: c.id, nombre: datos.nombre }, direccionIp: actor.direccionIp },
        tx,
      );
      return c.id;
    });
    return this.buscar(id);
  }

  async editar(actor: Actor, id: string, dto: ConvocatoriaDto, programasCoordinador?: string[]): Promise<ConvocatoriaVista> {
    const actual = await this.buscar(id, programasCoordinador);
    if (programasCoordinador && !programasCoordinador.includes(dto.programaId)) {
      throw solicitudIncorrecta('programa-ajeno', 'Solo puedes usar los programas que coordinas.');
    }
    const datos = this.datos(dto);
    this.comprobarBloqueos(actual, {
      programaId: dto.programaId !== actual.programa.id,
      periodoId: dto.periodoId !== actual.periodo.id,
      aperturaPostulaciones: fechaONulo(datos.aperturaPostulaciones) !== actual.aperturaPostulaciones,
      cierrePostulaciones: fechaONulo(datos.cierrePostulaciones) !== actual.cierrePostulaciones,
      fechaInicio: fechaONulo(datos.fechaInicio) !== actual.fechaInicio,
      requisitos: false,
    });
    const periodo = await this.comprobarOferta(dto.programaId, dto.periodoId);
    validarFechas(datos, periodo, actual.estado !== 'borrador');
    // Con las postulaciones abiertas, el cierre se puede mover, pero no a una fecha ya pasada.
    if (
      actual.estado === 'abierta' &&
      fechaONulo(datos.cierrePostulaciones) !== actual.cierrePostulaciones &&
      datos.cierrePostulaciones! < this.hoy()
    ) {
      throw solicitudIncorrecta('cierre-vencido', 'El nuevo cierre de postulaciones no puede ser una fecha pasada.');
    }
    await this.prisma.$transaction(async (tx) => {
      // D-060: no se pueden bajar los cupos por debajo de los ocupados (asignados más ofertas pendientes).
      // Se bloquea siempre: otra transacción pudo reservar cupos tras la lectura de `actual`.
      await bloquearConvocatoria(tx, id);
      const { ocupados } = await contarOcupados(tx, id);
      if (datos.cupos < ocupados) {
        throw conflicto('cupos-ocupados', `No se pueden bajar los cupos a ${datos.cupos}: ya hay ${ocupados} ocupados (asignados más ofertas pendientes).`);
      }
      await tx.convocatoria.update({ where: { id }, data: datos });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'convocatoria.editada',
          recurso: 'convocatoria',
          recursoId: id,
          valorAnterior: {
            nombre: actual.nombre,
            programaId: actual.programa.id,
            periodoId: actual.periodo.id,
            aperturaPostulaciones: actual.aperturaPostulaciones,
            cierrePostulaciones: actual.cierrePostulaciones,
            fechaInicio: actual.fechaInicio,
            fechaFin: actual.fechaFin,
            cupos: actual.cupos,
            diasRevision: actual.diasRevision,
          },
          valorNuevo: this.paraAuditoria(dto),
          direccionIp: actor.direccionIp,
        },
        tx,
      );
    });
    return this.buscar(id);
  }

  // ------------------------------------------------------------------------------- requisitos

  async agregarRequisito(actor: Actor, id: string, dto: RequisitoDto, programasCoordinador?: string[]): Promise<ConvocatoriaVista> {
    const actual = await this.buscar(id, programasCoordinador);
    this.comprobarBloqueos(actual, { requisitos: true });
    const tipo = await this.prisma.tipoDocumento.findUnique({ where: { id: dto.tipoDocumentoId }, select: { estado: true, nombre: true } });
    if (!tipo) throw solicitudIncorrecta('tipo-inexistente', 'El tipo de documento no existe.');
    if (tipo.estado !== 'activo') throw conflicto('tipo-inactivo', `«${tipo.nombre}» está inactivo y no se puede pedir en convocatorias.`);
    const orden = actual.requisitos.reduce((max, r) => Math.max(max, r.orden), 0) + 1;
    const datos = {
      convocatoriaId: id,
      tipoDocumentoId: dto.tipoDocumentoId,
      obligatorio: dto.obligatorio ?? true,
      variosArchivos: dto.variosArchivos ?? false,
      indicaciones: textoOpcional(dto.indicaciones) ?? null,
      orden,
    };
    try {
      await this.prisma.$transaction(async (tx) => {
        const r = await tx.requisitoConvocatoria.create({ data: datos, select: { id: true } });
        await this.auditoria.registrar(
          {
            actorId: actor.id,
            accion: 'convocatoria.requisito_agregado',
            recurso: 'convocatoria',
            recursoId: id,
            valorNuevo: { requisitoId: r.id, tipoDocumento: tipo.nombre, obligatorio: datos.obligatorio, variosArchivos: datos.variosArchivos },
            direccionIp: actor.direccionIp,
          },
          tx,
        );
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw conflicto('requisito-duplicado', `La convocatoria ya pide «${tipo.nombre}».`);
      }
      throw error;
    }
    return this.buscar(id);
  }

  async editarRequisito(
    actor: Actor,
    id: string,
    requisitoId: string,
    dto: Omit<RequisitoDto, 'tipoDocumentoId'>,
    programasCoordinador?: string[],
  ): Promise<ConvocatoriaVista> {
    const actual = await this.buscar(id, programasCoordinador);
    this.comprobarBloqueos(actual, { requisitos: true });
    const requisito = actual.requisitos.find((r) => r.id === requisitoId);
    if (!requisito) throw noEncontrado('El requisito no existe.');
    const datos = {
      obligatorio: dto.obligatorio ?? requisito.obligatorio,
      variosArchivos: dto.variosArchivos ?? requisito.variosArchivos,
      indicaciones: dto.indicaciones === undefined ? requisito.indicaciones : (textoOpcional(dto.indicaciones) ?? null),
    };
    await this.prisma.$transaction(async (tx) => {
      await tx.requisitoConvocatoria.update({ where: { id: requisitoId }, data: datos });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'convocatoria.requisito_editado',
          recurso: 'convocatoria',
          recursoId: id,
          valorAnterior: { requisitoId, obligatorio: requisito.obligatorio, variosArchivos: requisito.variosArchivos, indicaciones: requisito.indicaciones },
          valorNuevo: { requisitoId, ...datos },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
    });
    return this.buscar(id);
  }

  async quitarRequisito(actor: Actor, id: string, requisitoId: string, programasCoordinador?: string[]): Promise<ConvocatoriaVista> {
    const actual = await this.buscar(id, programasCoordinador);
    this.comprobarBloqueos(actual, { requisitos: true });
    const requisito = actual.requisitos.find((r) => r.id === requisitoId);
    if (!requisito) throw noEncontrado('El requisito no existe.');
    await this.prisma.$transaction(async (tx) => {
      await tx.requisitoConvocatoria.delete({ where: { id: requisitoId } });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'convocatoria.requisito_quitado',
          recurso: 'convocatoria',
          recursoId: id,
          valorAnterior: { requisitoId, tipoDocumento: requisito.tipoDocumento.nombre, obligatorio: requisito.obligatorio },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
    });
    return this.buscar(id);
  }

  // ------------------------------------------------------------------------------- estados

  async cambiarEstado(actor: Actor, id: string, transicion: Transicion, motivo?: string, programasCoordinador?: string[]): Promise<ConvocatoriaVista> {
    const actual = await this.buscar(id, programasCoordinador);
    const motivoLimpio = motivo?.trim() || null;
    const { destino, extra } = await this.destino(actual, transicion, motivoLimpio);

    await this.prisma.$transaction(async (tx) => {
      // Solo cambia si nadie la movió entretanto (otra persona o el cambio automático).
      const { count } = await tx.convocatoria.updateMany({ where: { id, estado: actual.estado }, data: { estado: destino, ...extra } });
      if (count !== 1) throw conflicto('estado-cambiado', 'La convocatoria cambió de estado mientras tanto. Vuelve a cargarla.');
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: `convocatoria.${transicion}`,
          recurso: 'convocatoria',
          recursoId: id,
          valorAnterior: { estado: actual.estado },
          valorNuevo: { estado: destino },
          motivo: motivoLimpio,
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      // D-069: las matrículas vigentes pasan a Finalizada en la misma transacción del cierre.
      if (transicion === 'cerrar') await this.matriculas.finalizarVigentes(tx, id, actor.id, actor.direccionIp);
      // D-179: al finalizar o cancelar el curso, las solicitudes de plazo pendientes de sus actividades y evaluaciones (D-245) las cancela el sistema.
      if (transicion === 'cerrar' || transicion === 'cancelar') {
        const delCurso = { asignatura: { curso: { convocatoriaId: id } } };
        await cancelarPendientesPorSistema(tx, this.auditoria, { OR: [{ actividad: delCurso }, { evaluacion: delCurso }] }, new Date(), {
          actorId: actor.id,
          direccionIp: actor.direccionIp,
          razon: transicion === 'cerrar' ? 'Curso finalizado' : 'Curso cancelado',
        });
      }
      // D-207: al suspender, finalizar o cancelar el curso, los intentos de evaluación en curso se cierran con lo guardado.
      if (transicion === 'suspender' || transicion === 'cerrar' || transicion === 'cancelar') {
        const razon = transicion === 'suspender' ? 'Curso suspendido' : transicion === 'cerrar' ? 'Curso finalizado' : 'Curso cancelado';
        await cerrarIntentosDelCurso(tx, this.auditoria, id, new Date(), actor, razon);
      }
      // D-075: al cancelar, las matrículas vigentes pasan a Retirada; al suspender siguen vigentes.
      if (transicion === 'cancelar') {
        await this.matriculas.retirarVigentesPorCancelacion(tx, id, actor.id, actor.direccionIp);
        // D-090: sus asignaciones de tutor vigentes se finalizan en la misma operación.
        await finalizarAsignacionesVigentes(tx, this.auditoria, { curso: { convocatoriaId: id } }, 'Convocatoria cancelada', actor);
      }
      // Módulo 14 (§14.2, D-300): suspensión, reanudación y cancelación se avisan a los estudiantes y a los tutores del curso. Sin motivo (D-297).
      if (transicion === 'suspender' || transicion === 'reanudar' || transicion === 'cancelar') {
        const hecho = { suspender: 'suspendido', reanudar: 'reanudado', cancelar: 'cancelado' }[transicion] as 'suspendido' | 'reanudado' | 'cancelado';
        const instante = Date.now();
        for (const audiencia of ['estudiantes', 'tutores'] as const) {
          await this.notificaciones.emitir(
            { tipo: `curso_${hecho}`, claveEvento: `curso.${hecho}:${id}:${audiencia}:${instante}`, recurso: 'convocatoria', recursoId: id, datos: { convocatoriaId: id, audiencia } },
            tx,
          );
        }
      }
    });
    // Programar o reanudar con fechas ya alcanzadas la lleva al estado que le toca.
    if (transicion === 'programar' || transicion === 'reanudar') await this.sincronizar();
    return this.buscar(id);
  }

  private async destino(
    actual: ConvocatoriaVista,
    transicion: Transicion,
    motivo: string | null,
  ): Promise<{ destino: EstadoConvocatoria; extra: Prisma.ConvocatoriaUpdateManyMutationInput }> {
    const no = (mensaje: string) => conflicto('cambio-no-permitido', mensaje);
    const exigirMotivo = () => {
      if (!motivo) throw solicitudIncorrecta('motivo-obligatorio', 'Escribe el motivo.');
    };
    const estado = actual.estado;

    switch (transicion) {
      case 'programar': {
        if (estado !== 'borrador') throw no('Solo se programa una convocatoria en Borrador.');
        await this.comprobarVigencia(actual.programa.id, actual.periodo.id);
        const fechas = {
          aperturaPostulaciones: fechaOpcional(actual.aperturaPostulaciones, 'apertura'),
          cierrePostulaciones: fechaOpcional(actual.cierrePostulaciones, 'cierre'),
          fechaInicio: fechaOpcional(actual.fechaInicio, 'fecha de inicio'),
          fechaFin: fechaOpcional(actual.fechaFin, 'fecha de fin'),
        };
        validarFechas(fechas, { fechaInicio: aFecha(actual.periodo.fechaInicio, 'fecha'), fechaFin: aFecha(actual.periodo.fechaFin, 'fecha') }, true);
        if (fechas.cierrePostulaciones! < this.hoy()) {
          throw solicitudIncorrecta('cierre-vencido', 'El cierre de postulaciones ya pasó. Cambia las fechas antes de programarla.');
        }
        return { destino: 'programada', extra: {} };
      }
      case 'iniciar':
        if (estado !== 'preparacion') throw no('Solo se inicia una convocatoria en Preparación.');
        return { destino: 'en_curso', extra: {} };
      case 'cerrar':
        if (estado !== 'en_curso') throw no('Solo se cierra una convocatoria En curso.');
        return { destino: 'cerrada', extra: { cerradaEn: new Date() } };
      case 'suspender':
        if (!ESTADOS_VIGENTES.includes(estado)) throw no('Solo se suspende una convocatoria Programada, Abierta, en Preparación o En curso.');
        exigirMotivo();
        return { destino: 'suspendida', extra: { estadoAnterior: estado, motivoEstado: motivo } };
      case 'reanudar':
        if (estado !== 'suspendida' || !actual.estadoAnterior) throw no('Solo se reanuda una convocatoria suspendida.');
        await this.comprobarVigencia(actual.programa.id);
        return { destino: actual.estadoAnterior, extra: { estadoAnterior: null, motivoEstado: null } };
      case 'cancelar':
        if (estado === 'cerrada' || estado === 'cancelada') throw no('Una convocatoria cerrada o cancelada no se puede cancelar.');
        exigirMotivo();
        return { destino: 'cancelada', extra: { estadoAnterior: null, motivoEstado: motivo, canceladaEn: new Date() } };
    }
  }

  /** Duplicar (D-027): nace en Borrador con su configuración, sin fechas. Solo el administrador (D-036). */
  async duplicar(actor: Actor, id: string): Promise<ConvocatoriaVista> {
    const origen = await this.buscar(id);
    const nombre = `${origen.nombre} (copia)`.slice(0, 200);
    const nuevoId = await this.prisma.$transaction(async (tx) => {
      const c = await tx.convocatoria.create({
        data: {
          nombre,
          descripcion: origen.descripcion,
          informacionPublica: origen.informacionPublica,
          programaId: origen.programa.id,
          periodoId: origen.periodo.id,
          cupos: origen.cupos,
          diasRevision: origen.diasRevision,
          origenId: origen.id,
          requisitos: {
            create: origen.requisitos.map((r) => ({
              tipoDocumentoId: r.tipoDocumento.id,
              obligatorio: r.obligatorio,
              variosArchivos: r.variosArchivos,
              indicaciones: r.indicaciones,
              orden: r.orden,
            })),
          },
        },
        select: { id: true },
      });
      // D-076 y D-079: el curso de la copia nace con ella y recibe la estructura del curso de origen (sin matrículas ni tutores).
      await leerEstadoBloqueando(tx, origen.id); // lectura consistente de la estructura de origen
      const cursoOrigen = await tx.curso.findUnique({ where: { convocatoriaId: origen.id }, select: { id: true } });
      const cursoId = await crearCursoDeConvocatoria(tx, { id: c.id, nombre, descripcion: origen.descripcion }, cursoOrigen?.id ?? null);
      const copiados = cursoOrigen ? await copiarEstructura(tx, cursoOrigen.id, cursoId) : { modulos: 0, asignaturas: 0 };
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'curso.creado',
          recurso: 'curso',
          recursoId: cursoId,
          valorNuevo: { convocatoriaId: c.id, nombre, origenId: cursoOrigen?.id ?? null, ...copiados },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'convocatoria.duplicada',
          recurso: 'convocatoria',
          recursoId: c.id,
          valorNuevo: { origenId: origen.id, nombre, requisitos: origen.requisitos.length },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      return c.id;
    });
    return this.buscar(nuevoId);
  }

  /**
   * Cambios automáticos por fecha (D-026): Programada → Abierta el día de apertura y Abierta →
   * Preparación al terminar el día de cierre (zona horaria institucional). Se auditan sin actor.
   */
  async sincronizar(ahora = new Date()): Promise<number> {
    const hoy = this.hoy(ahora);
    let cambios = 0;
    const pasos: { desde: EstadoConvocatoria; hasta: EstadoConvocatoria; where: Prisma.ConvocatoriaWhereInput; motivo: string }[] = [
      { desde: 'programada', hasta: 'abierta', where: { aperturaPostulaciones: { lte: hoy } }, motivo: 'Cambio automático: llegó la fecha de apertura de postulaciones.' },
      { desde: 'abierta', hasta: 'preparacion', where: { cierrePostulaciones: { lt: hoy } }, motivo: 'Cambio automático: terminó el plazo de postulaciones.' },
    ];
    for (const paso of pasos) {
      const pendientes = await this.prisma.convocatoria.findMany({ where: { estado: paso.desde, ...paso.where }, select: { id: true, programaId: true } });
      for (const { id, programaId } of pendientes) {
        await this.prisma.$transaction(async (tx) => {
          const { count } = await tx.convocatoria.updateMany({ where: { id, estado: paso.desde }, data: { estado: paso.hasta } });
          if (count !== 1) return;
          cambios += 1;
          await this.auditoria.registrar(
            {
              actorId: null,
              accion: paso.hasta === 'abierta' ? 'convocatoria.abierta_automaticamente' : 'convocatoria.preparacion_automatica',
              recurso: 'convocatoria',
              recursoId: id,
              programaId,
              valorAnterior: { estado: paso.desde },
              valorNuevo: { estado: paso.hasta },
              motivo: paso.motivo,
            },
            tx,
          );
          // D-426: un aviso por postulación (recibidas, en revisión, pendientes de corrección y borradores), sin motivo (D-297).
          if (paso.hasta === 'preparacion') {
            const postulaciones = await tx.postulacion.findMany({
              where: { convocatoriaId: id, estado: { in: ['borrador', 'recibida', 'en_revision', 'pendiente_correccion'] } },
              select: { id: true, estado: true },
            });
            for (const p of postulaciones) {
              await this.notificaciones.emitir(
                { tipo: 'convocatoria_cerrada', claveEvento: `convocatoria.cerrada:${p.id}`, recurso: 'postulacion', recursoId: p.id, datos: { postulacionId: p.id, borrador: p.estado === 'borrador' } },
                tx,
              );
            }
          }
        });
      }
    }
    return cambios;
  }

  // ------------------------------------------------------------------------------- auxiliares

  private comprobarBloqueos(actual: ConvocatoriaVista, cambios: Partial<Record<Campo, boolean>>): void {
    const bloqueos = BLOQUEOS[actual.estado];
    const etiqueta = ETIQUETA_ESTADO[actual.estado];
    if (bloqueos === 'todo') throw conflicto('convocatoria-historica', `Una convocatoria ${etiqueta.toLowerCase()} ya no se modifica.`);
    const campo = bloqueos.find((c) => cambios[c]);
    if (campo) throw conflicto('campo-bloqueado', `Con la convocatoria en ${etiqueta} ya no se puede cambiar ${NOMBRE_CAMPO[campo]}.`);
  }

  /** El programa y el período deben existir y estar asociados (§4.4). Devuelve las fechas del período. */
  private async comprobarOferta(programaId: string, periodoId: string) {
    const oferta = await this.prisma.programaPeriodo.findUnique({
      where: { programaId_periodoId: { programaId, periodoId } },
      select: { periodo: { select: { fechaInicio: true, fechaFin: true } } },
    });
    if (!oferta) throw solicitudIncorrecta('periodo-no-asociado', 'El período elegido no está asociado al programa.');
    return oferta.periodo;
  }

  /** D-029: solo un programa activo tiene convocatorias vigentes. Programar exige además el período activo. */
  private async comprobarVigencia(programaId: string, periodoId?: string): Promise<void> {
    const programa = await this.prisma.programa.findUnique({ where: { id: programaId }, select: { estado: true } });
    if (programa?.estado !== 'activo') throw conflicto('programa-inactivo', 'El programa está inactivo: no puede tener convocatorias vigentes.');
    if (periodoId) {
      const periodo = await this.prisma.periodoAcademico.findUnique({ where: { id: periodoId }, select: { estado: true } });
      if (periodo?.estado !== 'activo') throw conflicto('periodo-inactivo', 'El período está inactivo.');
    }
  }

  private datos(dto: ConvocatoriaDto) {
    return {
      nombre: textoObligatorio(dto.nombre),
      descripcion: textoOpcional(dto.descripcion) ?? null,
      informacionPublica: textoOpcional(dto.informacionPublica) ?? null,
      programaId: dto.programaId,
      periodoId: dto.periodoId,
      aperturaPostulaciones: fechaOpcional(dto.aperturaPostulaciones, 'apertura de postulaciones'),
      cierrePostulaciones: fechaOpcional(dto.cierrePostulaciones, 'fecha de cierre de postulaciones'),
      fechaInicio: fechaOpcional(dto.fechaInicio, 'fecha de inicio'),
      fechaFin: fechaOpcional(dto.fechaFin, 'fecha de fin'),
      cupos: dto.cupos,
      diasRevision: dto.diasRevision ?? 7,
    };
  }

  private paraAuditoria(dto: ConvocatoriaDto): Prisma.InputJsonObject {
    return {
      nombre: dto.nombre.trim(),
      programaId: dto.programaId,
      periodoId: dto.periodoId,
      aperturaPostulaciones: dto.aperturaPostulaciones ?? null,
      cierrePostulaciones: dto.cierrePostulaciones ?? null,
      fechaInicio: dto.fechaInicio ?? null,
      fechaFin: dto.fechaFin ?? null,
      cupos: dto.cupos,
      diasRevision: dto.diasRevision ?? 7,
    };
  }
}

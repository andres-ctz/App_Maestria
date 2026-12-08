import { ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma, type EstadoAsignacion, type EstadoCatalogo, type Modalidad, type UnidadDuracion } from '../generated/prisma/client.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Actor } from '../usuarios/usuarios.service.js';
import { conCodigoUnico, conflicto, noEncontrado, normalizarCodigo, solicitudIncorrecta, textoObligatorio, textoOpcional } from './comun.js';
import type { FiltroEstadoDto, ProgramaDto } from './dto.js';

export interface AsignacionVista {
  id: string;
  coordinador: { id: string; nombres: string; apellidos: string; correo: string };
  estado: EstadoAsignacion;
  fechaInicio: string;
  fechaFin: string | null;
  motivo: string | null;
}

export interface ProgramaVista {
  id: string;
  codigo: string;
  nombre: string;
  facultad: { id: string; codigo: string; nombre: string; estado: EstadoCatalogo };
  modalidad: Modalidad;
  descripcion: string | null;
  informacionAcademica: string | null;
  duracion: { valor: number; unidad: UnidadDuracion } | null;
  estado: EstadoCatalogo;
  periodos: { id: string; codigo: string; nombre: string; estado: EstadoCatalogo; fechaInicio: string; fechaFin: string }[];
  /** Vigentes primero (activa, suspendida) y después el historial (finalizada). */
  asignaciones: AsignacionVista[];
}

export type CambioAsignacion = 'suspender' | 'reactivar' | 'finalizar';

const ORDEN_ASIGNACION: Record<EstadoAsignacion, number> = { activa: 0, suspendida: 1, finalizada: 2 };

const seleccion = {
  id: true,
  codigo: true,
  nombre: true,
  modalidad: true,
  descripcion: true,
  informacionAcademica: true,
  duracionValor: true,
  duracionUnidad: true,
  estado: true,
  facultad: { select: { id: true, codigo: true, nombre: true, estado: true } },
  periodos: {
    select: { periodo: { select: { id: true, codigo: true, nombre: true, estado: true, fechaInicio: true, fechaFin: true } } },
    orderBy: { periodo: { fechaInicio: 'desc' } },
  },
  coordinadores: {
    select: {
      id: true,
      estado: true,
      fechaInicio: true,
      fechaFin: true,
      motivo: true,
      coordinador: { select: { id: true, nombres: true, apellidos: true, correo: true } },
    },
    orderBy: { fechaInicio: 'desc' },
  },
} as const;

type Fila = Prisma.ProgramaGetPayload<{ select: typeof seleccion }>;

function aVista(p: Fila): ProgramaVista {
  return {
    id: p.id,
    codigo: p.codigo,
    nombre: p.nombre,
    facultad: p.facultad,
    modalidad: p.modalidad,
    descripcion: p.descripcion,
    informacionAcademica: p.informacionAcademica,
    duracion: p.duracionValor && p.duracionUnidad ? { valor: p.duracionValor, unidad: p.duracionUnidad } : null,
    estado: p.estado,
    periodos: p.periodos.map(({ periodo }) => ({
      ...periodo,
      fechaInicio: periodo.fechaInicio.toISOString().slice(0, 10),
      fechaFin: periodo.fechaFin.toISOString().slice(0, 10),
    })),
    asignaciones: p.coordinadores
      .map((a) => ({
        id: a.id,
        coordinador: a.coordinador,
        estado: a.estado,
        fechaInicio: a.fechaInicio.toISOString(),
        fechaFin: a.fechaFin?.toISOString() ?? null,
        motivo: a.motivo,
      }))
      .sort((a, b) => ORDEN_ASIGNACION[a.estado] - ORDEN_ASIGNACION[b.estado]),
  };
}

/**
 * Programas (§4.2), su relación con períodos (§4.4) y sus coordinadores (§2.4).
 * Solo el administrador crea, edita, activa y desactiva (D-024). El coordinador consulta los
 * programas donde tiene una asignación activa; por ahora no los edita (pendiente de definir).
 */
@Injectable()
export class ProgramasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
  ) {}

  /** Programas donde el coordinador tiene una asignación activa. Las suspendidas no dan acceso. */
  async programasDeCoordinador(usuarioId: string): Promise<string[]> {
    const filas = await this.prisma.asignacionCoordinador.findMany({
      where: { coordinadorId: usuarioId, estado: 'activa' },
      select: { programaId: true },
    });
    return filas.map((f) => f.programaId);
  }

  async listar(filtros: FiltroEstadoDto & { facultadId?: string }, programasCoordinador?: string[]): Promise<ProgramaVista[]> {
    const texto = filtros.busqueda?.trim();
    const filas = await this.prisma.programa.findMany({
      where: {
        ...(programasCoordinador && { id: { in: programasCoordinador } }),
        ...(filtros.estado && { estado: filtros.estado }),
        ...(filtros.facultadId && { facultadId: filtros.facultadId }),
        ...(texto && {
          OR: [{ nombre: { contains: texto, mode: 'insensitive' } }, { codigo: { contains: texto, mode: 'insensitive' } }],
        }),
      },
      select: seleccion,
      orderBy: [{ nombre: 'asc' }, { id: 'asc' }],
    });
    return filas.map(aVista);
  }

  async buscar(id: string, programasCoordinador?: string[]): Promise<ProgramaVista> {
    // Para el coordinador, un programa ajeno es igual que uno inexistente.
    if (programasCoordinador && !programasCoordinador.includes(id)) throw noEncontrado('El programa no existe.');
    const p = await this.prisma.programa.findUnique({ where: { id }, select: seleccion });
    if (!p) throw noEncontrado('El programa no existe.');
    return aVista(p);
  }

  async crear(actor: Actor, dto: ProgramaDto): Promise<ProgramaVista> {
    const datos = await this.datos(dto);
    const id = await conCodigoUnico(
      () =>
        this.prisma.$transaction(async (tx) => {
          const p = await tx.programa.create({ data: datos, select: { id: true } });
          await this.auditoria.registrar(
            { actorId: actor.id, accion: 'programa.creado', recurso: 'programa', recursoId: p.id, valorNuevo: datos, direccionIp: actor.direccionIp },
            tx,
          );
          return p.id;
        }),
      'Ya existe un programa con ese código institucional.',
    );
    return this.buscar(id);
  }

  /**
   * Editar. El cambio de código institucional queda auditado con su valor anterior (§4.2).
   * El coordinador (con `programasCoordinador`) solo edita sus programas y no cambia el código ni la
   * facultad (D-045); crear, activar y desactivar siguen siendo del administrador (D-024).
   */
  async editar(actor: Actor, id: string, dto: ProgramaDto, programasCoordinador?: string[]): Promise<ProgramaVista> {
    const actual = await this.buscar(id, programasCoordinador);
    if (programasCoordinador && (normalizarCodigo(dto.codigo) !== actual.codigo || dto.facultadId !== actual.facultad.id)) {
      throw new ForbiddenException({ error: 'campo-reservado', mensaje: 'Solo la administración puede cambiar el código o la facultad del programa.' });
    }
    const datos = await this.datos(dto, actual.estado);
    const anterior = {
      codigo: actual.codigo,
      nombre: actual.nombre,
      facultadId: actual.facultad.id,
      modalidad: actual.modalidad,
      descripcion: actual.descripcion,
      informacionAcademica: actual.informacionAcademica,
      duracionValor: actual.duracion?.valor ?? null,
      duracionUnidad: actual.duracion?.unidad ?? null,
    };
    await conCodigoUnico(
      () =>
        this.prisma.$transaction(async (tx) => {
          await tx.programa.update({ where: { id }, data: datos });
          await this.auditoria.registrar(
            {
              actorId: actor.id,
              accion: anterior.codigo !== datos.codigo ? 'programa.codigo_cambiado' : 'programa.editado',
              recurso: 'programa',
              recursoId: id,
              valorAnterior: anterior,
              valorNuevo: datos,
              direccionIp: actor.direccionIp,
            },
            tx,
          );
        }),
      'Ya existe un programa con ese código institucional.',
    );
    return this.buscar(id);
  }

  /**
   * Activar exige una facultad activa. No se desactiva un programa con convocatorias en Programada,
   * Abierta, Preparación o En curso (D-029): antes hay que cerrarlas o cancelarlas.
   */
  async cambiarEstado(actor: Actor, id: string, estado: EstadoCatalogo, motivo?: string): Promise<ProgramaVista> {
    const actual = await this.buscar(id);
    if (actual.estado === estado) return actual;
    if (estado === 'activo' && actual.facultad.estado !== 'activo') {
      throw conflicto('facultad-inactiva', 'La facultad del programa está inactiva. Actívala primero.');
    }
    if (estado === 'inactivo') {
      const vigentes = await this.prisma.convocatoria.count({
        where: { programaId: id, estado: { in: ['programada', 'abierta', 'preparacion', 'en_curso'] } },
      });
      if (vigentes > 0) {
        throw conflicto(
          'convocatorias-vigentes',
          `No se puede desactivar: tiene ${vigentes} convocatoria(s) vigente(s). Ciérralas o cancélalas primero.`,
        );
      }
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.programa.update({ where: { id }, data: { estado } });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: estado === 'activo' ? 'programa.activado' : 'programa.desactivado',
          recurso: 'programa',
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

  /** Asocia un período activo al programa (§4.4). Repetir la asociación no hace nada. */
  async asociarPeriodo(actor: Actor, programaId: string, periodoId: string): Promise<ProgramaVista> {
    const programa = await this.buscar(programaId);
    if (programa.periodos.some((p) => p.id === periodoId)) return programa;
    const periodo = await this.prisma.periodoAcademico.findUnique({ where: { id: periodoId }, select: { estado: true, codigo: true } });
    if (!periodo) throw noEncontrado('El período no existe.');
    if (periodo.estado !== 'activo') throw conflicto('periodo-inactivo', 'Solo se pueden asociar períodos activos.');
    await this.prisma.$transaction(async (tx) => {
      await tx.programaPeriodo.create({ data: { programaId, periodoId, asignadoPorId: actor.id } });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'programa.periodo_asociado',
          recurso: 'programa',
          recursoId: programaId,
          valorNuevo: { periodoId, periodo: periodo.codigo },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
    });
    return this.buscar(programaId);
  }

  /** Quita la asociación, salvo que el programa ya tenga convocatorias en ese período (se conservan). */
  async desasociarPeriodo(actor: Actor, programaId: string, periodoId: string): Promise<ProgramaVista> {
    const programa = await this.buscar(programaId);
    const periodo = programa.periodos.find((p) => p.id === periodoId);
    if (!periodo) return programa;
    const convocatorias = await this.prisma.convocatoria.count({ where: { programaId, periodoId } });
    if (convocatorias > 0) {
      throw conflicto('periodo-con-convocatorias', `No se puede quitar: el programa tiene ${convocatorias} convocatoria(s) en este período.`);
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.programaPeriodo.delete({ where: { programaId_periodoId: { programaId, periodoId } } });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'programa.periodo_desasociado',
          recurso: 'programa',
          recursoId: programaId,
          valorAnterior: { periodoId, periodo: periodo.codigo },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
    });
    return this.buscar(programaId);
  }

  /** Asigna un coordinador al programa (§2.4). Debe ser una cuenta activa con el rol de coordinador. */
  async asignarCoordinador(actor: Actor, programaId: string, coordinadorId: string, motivo?: string): Promise<ProgramaVista> {
    const programa = await this.buscar(programaId);
    if (programa.estado !== 'activo') throw conflicto('programa-inactivo', 'Activa el programa antes de asignarle coordinadores.');
    const usuario = await this.prisma.usuario.findUnique({
      where: { id: coordinadorId },
      select: { estado: true, correo: true, roles: { select: { rol: true } } },
    });
    if (!usuario) throw noEncontrado('La cuenta no existe.');
    if (usuario.estado !== 'activo') throw conflicto('cuenta-inactiva', 'La cuenta está desactivada.');
    if (!usuario.roles.some((r) => r.rol === 'coordinador')) {
      throw conflicto('sin-rol-coordinador', 'La cuenta no tiene el rol de coordinador. Asígnaselo primero en Usuarios y roles.');
    }
    try {
      await this.prisma.$transaction(async (tx) => {
        const a = await tx.asignacionCoordinador.create({
          data: { coordinadorId, programaId, asignadoPorId: actor.id, motivo: motivo?.trim() || null },
          select: { id: true },
        });
        await this.auditoria.registrar(
          {
            actorId: actor.id,
            accion: 'asignacion.creada',
            recurso: 'asignacion_coordinador',
            recursoId: a.id,
            valorNuevo: { coordinadorId, correo: usuario.correo, programaId, programa: programa.codigo, estado: 'activa' },
            motivo: motivo?.trim() || null,
            direccionIp: actor.direccionIp,
          },
          tx,
        );
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw conflicto('ya-asignado', 'Esta persona ya tiene una asignación vigente en el programa.');
      }
      throw error;
    }
    return this.buscar(programaId);
  }

  /**
   * Reasignar (D-429): finaliza la asignación vigente y crea la del nuevo coordinador en una sola transacción.
   * El nuevo debe ser una cuenta activa con el rol de coordinador y distinta de la actual.
   */
  async reasignarCoordinador(
    actor: Actor,
    asignacionId: string,
    coordinadorId: string,
    motivo: string,
  ): Promise<{ anterior: AsignacionVista; nueva: AsignacionVista }> {
    const actual = await this.prisma.asignacionCoordinador.findUnique({
      where: { id: asignacionId },
      select: { id: true, estado: true, programaId: true, coordinadorId: true, programa: { select: { codigo: true, estado: true } } },
    });
    if (!actual) throw noEncontrado('La asignación no existe.');
    if (actual.programa.estado !== 'activo') throw conflicto('programa-inactivo', 'El programa está inactivo; actívalo antes de reasignar su coordinación.');
    if (actual.estado === 'finalizada') throw conflicto('asignacion-no-vigente', 'Solo se puede reasignar una asignación vigente.');
    if (actual.coordinadorId === coordinadorId) throw conflicto('mismo-coordinador', 'Elige un coordinador distinto del actual.');
    const usuario = await this.prisma.usuario.findUnique({
      where: { id: coordinadorId },
      select: { estado: true, correo: true, roles: { select: { rol: true } } },
    });
    if (!usuario) throw noEncontrado('La cuenta no existe.');
    if (usuario.estado !== 'activo') throw conflicto('cuenta-inactiva', 'La cuenta está desactivada.');
    if (!usuario.roles.some((r) => r.rol === 'coordinador')) {
      throw conflicto('sin-rol-coordinador', 'La cuenta no tiene el rol de coordinador. Asígnaselo primero en Usuarios y roles.');
    }

    const texto = motivo?.trim();
    if (!texto) throw solicitudIncorrecta('motivo-obligatorio', 'Escribe el motivo de la reasignación.');
    const seleccionAsignacion = {
      id: true,
      estado: true,
      fechaInicio: true,
      fechaFin: true,
      motivo: true,
      coordinador: { select: { id: true, nombres: true, apellidos: true, correo: true } },
    } as const;
    const vista = (a: Prisma.AsignacionCoordinadorGetPayload<{ select: typeof seleccionAsignacion }>): AsignacionVista => ({
      id: a.id,
      coordinador: a.coordinador,
      estado: a.estado,
      fechaInicio: a.fechaInicio.toISOString(),
      fechaFin: a.fechaFin?.toISOString() ?? null,
      motivo: a.motivo,
    });

    try {
      return await this.prisma.$transaction(async (tx) => {
        // La condición sobre el estado evita que dos reasignaciones simultáneas finalicen la misma asignación.
        const { count } = await tx.asignacionCoordinador.updateMany({
          where: { id: asignacionId, estado: { in: ['activa', 'suspendida'] } },
          data: { estado: 'finalizada', fechaFin: new Date(), asignadoPorId: actor.id, motivo: texto },
        });
        if (count === 0) throw conflicto('asignacion-no-vigente', 'Solo se puede reasignar una asignación vigente.');
        const nueva = await tx.asignacionCoordinador.create({
          data: { coordinadorId, programaId: actual.programaId, asignadoPorId: actor.id, motivo: texto },
          select: { id: true },
        });
        await this.auditoria.registrar(
          {
            actorId: actor.id,
            accion: 'programa.coordinador_reasignado',
            recurso: 'asignacion_coordinador',
            recursoId: nueva.id,
            valorAnterior: { asignacionId, coordinadorId: actual.coordinadorId, estado: actual.estado },
            valorNuevo: { asignacionId: nueva.id, coordinadorId, correo: usuario.correo, programaId: actual.programaId, programa: actual.programa.codigo },
            motivo: texto,
            direccionIp: actor.direccionIp,
          },
          tx,
        );
        const [anterior, creada] = await Promise.all([
          tx.asignacionCoordinador.findUniqueOrThrow({ where: { id: asignacionId }, select: seleccionAsignacion }),
          tx.asignacionCoordinador.findUniqueOrThrow({ where: { id: nueva.id }, select: seleccionAsignacion }),
        ]);
        return { anterior: vista(anterior), nueva: vista(creada) };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw conflicto('ya-asignado', 'Esta persona ya tiene una asignación vigente en el programa.');
      }
      throw error;
    }
  }

  /**
   * Suspender (activa → suspendida), reactivar (suspendida → activa) o finalizar (vigente →
   * finalizada, sin vuelta atrás). Siempre con motivo; queda el historial (§2.4).
   */
  async cambiarAsignacion(actor: Actor, asignacionId: string, cambio: CambioAsignacion, motivo: string): Promise<ProgramaVista> {
    const asignacion = await this.prisma.asignacionCoordinador.findUnique({
      where: { id: asignacionId },
      select: { id: true, estado: true, programaId: true, coordinadorId: true },
    });
    if (!asignacion) throw noEncontrado('La asignación no existe.');
    const destino: Record<CambioAsignacion, { desde: EstadoAsignacion[]; hasta: EstadoAsignacion }> = {
      suspender: { desde: ['activa'], hasta: 'suspendida' },
      reactivar: { desde: ['suspendida'], hasta: 'activa' },
      finalizar: { desde: ['activa', 'suspendida'], hasta: 'finalizada' },
    };
    const regla = destino[cambio];
    if (!regla.desde.includes(asignacion.estado)) {
      throw conflicto('cambio-no-permitido', `No se puede ${cambio} una asignación ${asignacion.estado}.`);
    }
    if (!motivo?.trim()) throw solicitudIncorrecta('motivo-obligatorio', 'Escribe el motivo del cambio.');

    const ahora = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.asignacionCoordinador.update({
        where: { id: asignacionId },
        data: {
          estado: regla.hasta,
          asignadoPorId: actor.id,
          motivo: motivo.trim(),
          ...(regla.hasta === 'finalizada' && { fechaFin: ahora }),
        },
      });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: `asignacion.${regla.hasta === 'activa' ? 'reactivada' : regla.hasta}`,
          recurso: 'asignacion_coordinador',
          recursoId: asignacionId,
          valorAnterior: { estado: asignacion.estado },
          valorNuevo: { estado: regla.hasta, coordinadorId: asignacion.coordinadorId, programaId: asignacion.programaId },
          motivo: motivo.trim(),
          direccionIp: actor.direccionIp,
        },
        tx,
      );
    });
    return this.buscar(asignacion.programaId);
  }

  private async datos(dto: ProgramaDto, estadoActual: EstadoCatalogo = 'activo') {
    const facultad = await this.prisma.facultad.findUnique({ where: { id: dto.facultadId }, select: { estado: true } });
    if (!facultad) throw solicitudIncorrecta('facultad-inexistente', 'La facultad elegida no existe.');
    // Un programa activo no puede quedar en una facultad inactiva (§4.1).
    if (estadoActual === 'activo' && facultad.estado !== 'activo') {
      throw conflicto('facultad-inactiva', 'La facultad elegida está inactiva.');
    }
    const tieneDuracion = dto.duracionValor != null;
    return {
      codigo: normalizarCodigo(dto.codigo),
      nombre: textoObligatorio(dto.nombre),
      facultadId: dto.facultadId,
      modalidad: dto.modalidad,
      descripcion: textoOpcional(dto.descripcion) ?? null,
      informacionAcademica: textoOpcional(dto.informacionAcademica) ?? null,
      duracionValor: tieneDuracion ? dto.duracionValor! : null,
      duracionUnidad: tieneDuracion ? dto.duracionUnidad! : null,
    };
  }
}

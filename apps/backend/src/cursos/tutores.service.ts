import { Injectable } from '@nestjs/common';
import { Prisma, type EstadoAsignacion, type EstadoConvocatoria, type EstadoUsuario } from '../generated/prisma/client.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { conflicto, noEncontrado, solicitudIncorrecta, textoOpcional } from '../institucional/comun.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Actor } from '../usuarios/usuarios.service.js';
import { cursosDeTutor } from './alcance-tutor.js';
import type { AsignarTutorDto, ReasignarTutorDto } from './dto.js';
import { ETIQUETA_ESTADO_CURSO, estadoDeCurso, matriculasVisibles } from './estado.js';
import { leerEstadoBloqueando } from './estructura.js';
import { aBase, seleccionBase, seleccionDetalle, type AsignaturaVista, type CursoBase, type ModuloVista } from './cursos.service.js';

export type CambioAsignacionTutor = 'suspender' | 'reactivar' | 'finalizar';

/** Asignación tal como la ven el administrador y el coordinador (D-095): con historial y motivos. */
export interface AsignacionTutorVista {
  id: string;
  tutor: { id: string; nombres: string; apellidos: string; correo: string; estado: EstadoUsuario };
  /** `null`: asignación al curso completo (D-085). */
  asignatura: { id: string; nombre: string } | null;
  estado: EstadoAsignacion;
  /** Marcas de tiempo ISO 8601 (UTC), como en las asignaciones de coordinador. */
  fechaInicio: string;
  fechaFin: string | null;
  motivo: string | null;
  asignadoPor: { id: string; nombres: string; apellidos: string };
}

export interface EstudianteDeTutor {
  matriculaId: string;
  nombres: string;
  apellidos: string;
  correo: string;
}

export interface TutorCursoResumen extends CursoBase {
  /** Asignado al curso completo (alcanza todas las asignaturas). */
  alcanceCompleto: boolean;
  /** Estado Finalizado: se consulta en solo lectura (D-089). */
  soloLectura: boolean;
  totalAsignaturasAlcanzadas: number;
  totalEstudiantes: number;
}

export interface TutorAsignaturaVista extends AsignaturaVista {
  alcanzada: boolean;
}

export interface TutorCursoVista extends CursoBase {
  alcanceCompleto: boolean;
  soloLectura: boolean;
  modulos: (Omit<ModuloVista, 'asignaturas'> & { asignaturas: TutorAsignaturaVista[] })[];
  asignaturasDirectas: TutorAsignaturaVista[];
  /** D-086 y D-094: todos los estudiantes con matrícula Vigente del curso, sin identificación ni teléfono. */
  estudiantes: EstudianteDeTutor[];
}

const VIGENTES: EstadoAsignacion[] = ['activa', 'suspendida'];
/** D-089: con el curso en estos estados se puede asignar y reactivar; en los demás solo finalizar. */
const ASIGNABLES: EstadoConvocatoria[] = ['borrador', 'programada', 'abierta', 'preparacion', 'en_curso', 'suspendida'];

const seleccionVista = {
  id: true,
  estado: true,
  fechaInicio: true,
  fechaFin: true,
  motivo: true,
  tutor: { select: { id: true, nombres: true, apellidos: true, correo: true, estado: true } },
  asignatura: { select: { id: true, nombre: true } },
  asignadoPor: { select: { id: true, nombres: true, apellidos: true } },
} as const satisfies Prisma.AsignacionTutorSelect;

type FilaVista = Prisma.AsignacionTutorGetPayload<{ select: typeof seleccionVista }>;

function aVista(a: FilaVista): AsignacionTutorVista {
  return { ...a, fechaInicio: a.fechaInicio.toISOString(), fechaFin: a.fechaFin?.toISOString() ?? null };
}

function motivoObligatorio(motivo: string | undefined): string {
  const limpio = textoOpcional(motivo);
  if (!limpio) throw solicitudIncorrecta('motivo-obligatorio', 'Escribe el motivo del cambio.');
  return limpio;
}

/**
 * Asignaciones de tutores (§9.3, D-084…D-097). Solo el administrador cambia; el coordinador consulta los cursos de sus programas
 * (404 fuera) y el tutor ve únicamente lo que su sesión alcanza.
 */
@Injectable()
export class TutoresService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly notificaciones: NotificacionesService = new NotificacionesService(prisma),
  ) {}

  // ------------------------------------------------------------------------------- consulta (administrador y coordinador)

  /** Vigentes primero y luego el historial (D-095). */
  async listarDeCurso(cursoId: string, programasCoordinador?: string[]): Promise<AsignacionTutorVista[]> {
    const curso = await this.prisma.curso.findUnique({ where: { id: cursoId }, select: { convocatoria: { select: { programaId: true } } } });
    if (!curso || (programasCoordinador && !programasCoordinador.includes(curso.convocatoria.programaId))) throw noEncontrado('El curso no existe.');
    const filas = await this.prisma.asignacionTutor.findMany({
      where: { cursoId },
      select: seleccionVista,
      orderBy: [{ tutor: { apellidos: 'asc' } }, { tutor: { nombres: 'asc' } }, { id: 'asc' }],
    });
    const vigentes = filas.filter((f) => VIGENTES.includes(f.estado));
    const historial = filas.filter((f) => !VIGENTES.includes(f.estado)).sort((a, b) => (b.fechaFin?.getTime() ?? 0) - (a.fechaFin?.getTime() ?? 0));
    return [...vigentes, ...historial].map(aVista);
  }

  // ------------------------------------------------------------------------------- escritura (solo administrador)

  async asignar(actor: Actor, cursoId: string, dto: AsignarTutorDto): Promise<{ asignacionId: string; tutores: AsignacionTutorVista[] }> {
    const motivo = textoOpcional(dto.motivo) ?? null;
    const asignaturaId = dto.asignaturaId ?? null;
    const asignacionId = await this.prisma.$transaction(async (tx) => {
      const estado = await this.estadoDelCurso(tx, cursoId);
      this.exigirAsignable(estado, 'asignar');
      const tutor = await this.comprobarTutor(tx, dto.tutorId);
      if (asignaturaId) await this.comprobarAsignatura(tx, asignaturaId, cursoId);
      const a = await this.conAsignacionUnica(() =>
        tx.asignacionTutor.create({ data: { tutorId: dto.tutorId, cursoId, asignaturaId, asignadoPorId: actor.id, motivo }, select: { id: true } }),
      );
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'asignacion_tutor.creada',
          recurso: 'asignacion_tutor',
          recursoId: a.id,
          valorNuevo: { tutorId: dto.tutorId, correo: tutor.correo, cursoId, asignaturaId, estado: 'activa' },
          motivo,
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      // Módulo 14 (D-096, D-300): aviso al tutor asignado.
      await this.avisarAsignacion(tx, a.id);
      return a.id;
    });
    return { asignacionId, tutores: await this.listarDeCurso(cursoId) };
  }

  /** D-093: suspender (activa → suspendida), reactivar (suspendida → activa) o finalizar (vigente → finalizada, definitivo). */
  async cambiar(actor: Actor, id: string, cambio: CambioAsignacionTutor, motivoEntrada: string): Promise<AsignacionTutorVista[]> {
    const motivo = motivoObligatorio(motivoEntrada);
    const regla: Record<CambioAsignacionTutor, { desde: EstadoAsignacion[]; hasta: EstadoAsignacion; accion: 'suspendida' | 'reactivada' | 'finalizada' }> = {
      suspender: { desde: ['activa'], hasta: 'suspendida', accion: 'suspendida' },
      reactivar: { desde: ['suspendida'], hasta: 'activa', accion: 'reactivada' },
      finalizar: { desde: VIGENTES, hasta: 'finalizada', accion: 'finalizada' },
    };
    const { desde, hasta, accion } = regla[cambio];
    const cursoId = await this.prisma.$transaction(async (tx) => {
      const a = await this.leerAsignacion(tx, id);
      const estadoCurso = await leerEstadoBloqueando(tx, a.curso.convocatoria.id);
      if (cambio !== 'finalizar') this.exigirAsignable(estadoCurso, cambio);
      // Reactivar exige lo mismo que asignar: cuenta activa y rol tutor (D-092).
      if (cambio === 'reactivar') await this.comprobarTutor(tx, a.tutorId);
      if (!desde.includes(a.estado)) throw conflicto('cambio-no-permitido', `No se puede ${cambio} una asignación ${a.estado}.`);
      // Condicionado al estado leído: si otra persona la cambió entretanto, no se pisa (409).
      const { count } = await tx.asignacionTutor.updateMany({
        where: { id, estado: { in: desde } },
        data: { estado: hasta, asignadoPorId: actor.id, motivo, ...(hasta === 'finalizada' && { fechaFin: new Date() }) },
      });
      if (count !== 1) throw this.cambiada();
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: `asignacion_tutor.${accion}`,
          recurso: 'asignacion_tutor',
          recursoId: id,
          valorAnterior: { estado: a.estado },
          valorNuevo: { estado: hasta, tutorId: a.tutorId, cursoId: a.cursoId, asignaturaId: a.asignaturaId },
          motivo,
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      return a.cursoId;
    });
    return this.listarDeCurso(cursoId);
  }

  /** D-093: una sola operación. Finaliza la asignación vigente y crea otra igual (mismo alcance) para el nuevo tutor, con una auditoría. */
  async reasignar(actor: Actor, id: string, dto: ReasignarTutorDto): Promise<{ asignacionId: string; tutores: AsignacionTutorVista[] }> {
    const motivo = motivoObligatorio(dto.motivo);
    const { cursoId, nuevaId } = await this.prisma.$transaction(async (tx) => {
      const a = await this.leerAsignacion(tx, id);
      const estadoCurso = await leerEstadoBloqueando(tx, a.curso.convocatoria.id);
      this.exigirAsignable(estadoCurso, 'reasignar');
      if (!VIGENTES.includes(a.estado)) throw conflicto('cambio-no-permitido', `No se puede reasignar una asignación ${a.estado}.`);
      if (dto.nuevoTutorId === a.tutorId) throw conflicto('mismo-tutor', 'Elige un tutor distinto al actual.');
      const nuevo = await this.comprobarTutor(tx, dto.nuevoTutorId);
      const { count } = await tx.asignacionTutor.updateMany({
        where: { id, estado: { in: VIGENTES } },
        data: { estado: 'finalizada', fechaFin: new Date(), asignadoPorId: actor.id, motivo },
      });
      if (count !== 1) throw this.cambiada();
      const creada = await this.conAsignacionUnica(() =>
        tx.asignacionTutor.create({
          data: { tutorId: dto.nuevoTutorId, cursoId: a.cursoId, asignaturaId: a.asignaturaId, asignadoPorId: actor.id, motivo },
          select: { id: true },
        }),
      );
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'asignacion_tutor.reasignada',
          recurso: 'asignacion_tutor',
          recursoId: id,
          valorAnterior: { estado: a.estado, tutorId: a.tutorId },
          valorNuevo: { estado: 'finalizada', nuevaAsignacionId: creada.id, tutorId: dto.nuevoTutorId, correo: nuevo.correo, cursoId: a.cursoId, asignaturaId: a.asignaturaId },
          motivo,
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'asignacion_tutor.creada',
          recurso: 'asignacion_tutor',
          recursoId: creada.id,
          valorNuevo: { tutorId: dto.nuevoTutorId, correo: nuevo.correo, cursoId: a.cursoId, asignaturaId: a.asignaturaId, estado: 'activa', asignacionAnteriorId: id },
          motivo,
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      await this.avisarAsignacion(tx, creada.id);
      return { cursoId: a.cursoId, nuevaId: creada.id };
    });
    return { asignacionId: nuevaId, tutores: await this.listarDeCurso(cursoId) };
  }

  /** Una sola vez por asignación; sin motivo ni datos del curso en el evento (D-297). */
  private avisarAsignacion(tx: Prisma.TransactionClient, asignacionId: string): Promise<void> {
    return this.notificaciones.emitir({ tipo: 'tutor_asignado', claveEvento: `tutor.asignado:${asignacionId}`, recurso: 'asignacion_tutor', recursoId: asignacionId, datos: { asignacionId } }, tx);
  }

  // ------------------------------------------------------------------------------- tutor (alcance solo de la sesión)

  async misCursosTutor(usuarioId: string): Promise<TutorCursoResumen[]> {
    const alcance = await cursosDeTutor(this.prisma, usuarioId);
    if (!alcance.size) return [];
    const cursos = await this.prisma.curso.findMany({
      where: { id: { in: [...alcance.keys()] } },
      select: { ...seleccionBase, _count: { select: { asignaturas: true } } },
      orderBy: [{ creadoEn: 'desc' }, { id: 'asc' }],
    });
    const conteo = await this.prisma.matricula.groupBy({
      by: ['convocatoriaId', 'estado'],
      where: { convocatoriaId: { in: cursos.map((c) => c.convocatoria.id) }, estado: { in: ['vigente', 'finalizada'] } },
      _count: { _all: true },
    });
    const estadoDe = new Map(cursos.map((c) => [c.convocatoria.id, matriculasVisibles(aBase(c).estado)]));
    const estudiantes = new Map<string, number>();
    for (const g of conteo) {
      if (estadoDe.get(g.convocatoriaId) === g.estado) estudiantes.set(g.convocatoriaId, g._count._all);
    }
    return cursos.map((c) => {
      const a = alcance.get(c.id)!;
      const base = aBase(c);
      return {
        ...base,
        alcanceCompleto: a.completo,
        soloLectura: esSoloLectura(base.estado),
        totalAsignaturasAlcanzadas: a.completo ? c._count.asignaturas : a.asignaturaIds.length,
        totalEstudiantes: estudiantes.get(c.convocatoria.id) ?? 0,
      };
    });
  }

  /** Un curso que la sesión no alcanza (sin asignación activa, o Cancelado) es igual que uno inexistente. */
  async cursoDeTutor(usuarioId: string, cursoId: string): Promise<TutorCursoVista> {
    const alcance = (await cursosDeTutor(this.prisma, usuarioId)).get(cursoId);
    if (!alcance) throw noEncontrado('El curso no existe.');
    const c = await this.prisma.curso.findUnique({ where: { id: cursoId }, select: seleccionDetalle });
    if (!c) throw noEncontrado('El curso no existe.');
    const matriculas = await this.prisma.matricula.findMany({
      where: { convocatoriaId: c.convocatoria.id, estado: matriculasVisibles(aBase(c).estado) },
      select: { id: true, estudiante: { select: { nombres: true, apellidos: true, correo: true } } },
      orderBy: [{ estudiante: { apellidos: 'asc' } }, { estudiante: { nombres: 'asc' } }, { id: 'asc' }],
    });
    const marcar = (a: AsignaturaVista): TutorAsignaturaVista => ({ ...a, alcanzada: alcance.completo || alcance.asignaturaIds.includes(a.id) });
    const base = aBase(c);
    return {
      ...base,
      alcanceCompleto: alcance.completo,
      soloLectura: esSoloLectura(base.estado),
      modulos: c.modulos.map((m) => ({ ...m, asignaturas: m.asignaturas.map(marcar) })),
      asignaturasDirectas: c.asignaturas.map(marcar),
      estudiantes: matriculas.map((m) => ({ matriculaId: m.id, nombres: m.estudiante.nombres, apellidos: m.estudiante.apellidos, correo: m.estudiante.correo })),
    };
  }

  // ------------------------------------------------------------------------------- auxiliares

  /** Bloquea la convocatoria del curso (FOR SHARE) y devuelve su estado, para que cancelarla no se cruce con esta operación. */
  private async estadoDelCurso(tx: Prisma.TransactionClient, cursoId: string): Promise<EstadoConvocatoria> {
    const c = await tx.curso.findUnique({ where: { id: cursoId }, select: { convocatoria: { select: { id: true } } } });
    if (!c) throw noEncontrado('El curso no existe.');
    return leerEstadoBloqueando(tx, c.convocatoria.id);
  }

  private async leerAsignacion(tx: Prisma.TransactionClient, id: string) {
    const a = await tx.asignacionTutor.findUnique({
      where: { id },
      select: { id: true, estado: true, tutorId: true, cursoId: true, asignaturaId: true, curso: { select: { convocatoria: { select: { id: true } } } } },
    });
    if (!a) throw noEncontrado('La asignación no existe.');
    return a;
  }

  /** D-089. */
  private exigirAsignable(estado: EstadoConvocatoria, que: string): void {
    if (ASIGNABLES.includes(estado)) return;
    const etiqueta = ETIQUETA_ESTADO_CURSO[estadoDeCurso(estado)];
    throw conflicto('curso-no-admite-asignaciones', `Con el curso en estado «${etiqueta}» solo se pueden finalizar asignaciones; no se puede ${que}.`);
  }

  /** D-092: rol tutor y cuenta activa, leídos en la transacción. El bloqueo FOR SHARE coincide con el FOR UPDATE de quien le quita el rol. */
  private async comprobarTutor(tx: Prisma.TransactionClient, tutorId: string): Promise<{ correo: string }> {
    await tx.$queryRaw`SELECT id FROM usuarios WHERE id = ${tutorId} FOR SHARE`;
    const u = await tx.usuario.findUnique({ where: { id: tutorId }, select: { correo: true, estado: true, roles: { select: { rol: true } } } });
    if (!u) throw noEncontrado('La cuenta no existe.');
    if (u.estado !== 'activo') throw conflicto('cuenta-inactiva', 'La cuenta está desactivada.');
    if (!u.roles.some((r) => r.rol === 'tutor')) {
      throw conflicto('sin-rol-tutor', 'La cuenta no tiene el rol de tutor. Asígnaselo primero en Usuarios y roles.');
    }
    return { correo: u.correo };
  }

  /** §19, regla 6: la asignatura debe ser del mismo curso. La clave foránea compuesta lo garantiza también en la base. */
  private async comprobarAsignatura(tx: Prisma.TransactionClient, asignaturaId: string, cursoId: string): Promise<void> {
    const a = await tx.asignatura.findFirst({ where: { id: asignaturaId, cursoId }, select: { id: true } });
    if (!a) throw solicitudIncorrecta('asignatura-invalida', 'La asignatura no existe o no pertenece a este curso.');
  }

  /** D-093: la asignación vigente repetida con el mismo alcance (P2002) es un 409. */
  private async conAsignacionUnica<T>(operacion: () => Promise<T>): Promise<T> {
    try {
      return await operacion();
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002') throw conflicto('ya-asignado', 'Este tutor ya tiene una asignación vigente con el mismo alcance.');
        if (error.code === 'P2003') throw solicitudIncorrecta('asignatura-invalida', 'La asignatura no existe o no pertenece a este curso.');
      }
      throw error;
    }
  }

  private cambiada() {
    return conflicto('estado-cambiado', 'La asignación cambió de estado mientras tanto. Vuelve a cargarla.');
  }
}


/** D-089 y D-098: el tutor solo consulta los cursos Finalizados y Suspendidos. */
export function esSoloLectura(estado: string): boolean {
  return estado === 'finalizado' || estado === 'suspendido';
}

export { matriculasVisibles } from './estado.js';

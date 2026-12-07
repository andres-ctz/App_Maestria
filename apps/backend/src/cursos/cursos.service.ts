import { Injectable } from '@nestjs/common';
import { Prisma, type EstadoConvocatoria } from '../generated/prisma/client.js';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { conflicto, deFecha, noEncontrado, solicitudIncorrecta, textoObligatorio, textoOpcional } from '../institucional/comun.js';
import { leerEstadoBloqueando } from './estructura.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Actor } from '../usuarios/usuarios.service.js';
import type { AsignaturaDto, CursoDto, FiltroCursosDto, ModuloDto } from './dto.js';
import {
  CONVOCATORIAS_POR_ESTADO_CURSO,
  ETIQUETA_ESTADO_CURSO,
  edicionDeEstructura,
  estadoDeCurso,
  type EdicionEstructura,
  type EstadoCurso,
} from './estado.js';

export interface AsignaturaVista {
  id: string;
  moduloId: string | null;
  nombre: string;
  descripcion: string | null;
  orden: number;
}

export interface ModuloVista {
  id: string;
  nombre: string;
  descripcion: string | null;
  orden: number;
  asignaturas: AsignaturaVista[];
}

export interface CursoBase {
  id: string;
  nombre: string;
  descripcion: string | null;
  convocatoria: { id: string; nombre: string; estado: EstadoConvocatoria };
  programa: { id: string; codigo: string; nombre: string };
  periodo: { id: string; codigo: string; nombre: string };
  /** Fechas de la convocatoria (AAAA-MM-DD), como en el resto de la API. */
  fechaInicio: string | null;
  fechaFin: string | null;
  /** Estado derivado del de la convocatoria (D-077). */
  estado: EstadoCurso;
  estadoEtiqueta: string;
}

export interface CursoResumen extends CursoBase {
  totalModulos: number;
  totalAsignaturas: number;
}

export interface CursoVista extends CursoBase {
  origenId: string | null;
  /** Cuánto se puede editar la estructura ahora (D-080). */
  edicion: EdicionEstructura;
  modulos: ModuloVista[];
  /** Asignaturas que no están en ningún módulo. */
  asignaturasDirectas: AsignaturaVista[];
}

/** Nombre normalizado; si solo eran espacios queda vacío y es un 400 (no un 500 de la base). */
function nombreDe(valor: string): string {
  const nombre = textoObligatorio(valor);
  if (!nombre) throw solicitudIncorrecta('nombre-vacio', 'Escribe el nombre.');
  return nombre;
}

/** Tutor tal como lo ve el estudiante (D-088, D-096): solo nombre y correo. */
export interface TutorPublico {
  nombres: string;
  apellidos: string;
  correo: string;
}

/** Asignatura de «Mi curso»: con los tutores asignados solo a ella. */
export interface MiAsignaturaVista extends AsignaturaVista {
  tutores: TutorPublico[];
}

/** Lo que ve el estudiante: la estructura y sus tutores, sin datos internos. */
export interface MiCursoVista extends CursoBase {
  matriculaId: string;
  /** D-126: con la matrícula Finalizada (curso Finalizado), o con el curso Suspendido, el estudiante solo consulta. */
  soloLectura: boolean;
  /** Tutores asignados al curso completo (D-096). */
  tutoresCurso: TutorPublico[];
  modulos: (Omit<ModuloVista, 'asignaturas'> & { asignaturas: MiAsignaturaVista[] })[];
  asignaturasDirectas: MiAsignaturaVista[];
}

const ORDEN = [{ orden: 'asc' }, { nombre: 'asc' }, { id: 'asc' }] as const satisfies Prisma.AsignaturaOrderByWithRelationInput[];
const selAsignatura = { id: true, moduloId: true, nombre: true, descripcion: true, orden: true } as const;

export const seleccionBase = {
  id: true,
  nombre: true,
  descripcion: true,
  origenId: true,
  convocatoria: {
    select: {
      id: true,
      nombre: true,
      estado: true,
      fechaInicio: true,
      fechaFin: true,
      programa: { select: { id: true, codigo: true, nombre: true } },
      periodo: { select: { id: true, codigo: true, nombre: true } },
    },
  },
} as const satisfies Prisma.CursoSelect;

export const seleccionDetalle = {
  ...seleccionBase,
  modulos: {
    select: { id: true, nombre: true, descripcion: true, orden: true, asignaturas: { select: selAsignatura, orderBy: [...ORDEN] } },
    orderBy: [...ORDEN],
  },
  asignaturas: { where: { moduloId: null }, select: selAsignatura, orderBy: [...ORDEN] },
} as const satisfies Prisma.CursoSelect;

const seleccionResumen = {
  ...seleccionBase,
  _count: { select: { modulos: true, asignaturas: true } },
} as const satisfies Prisma.CursoSelect;

type FilaBase = Prisma.CursoGetPayload<{ select: typeof seleccionBase }>;
type FilaDetalle = Prisma.CursoGetPayload<{ select: typeof seleccionDetalle }>;
type FilaResumen = Prisma.CursoGetPayload<{ select: typeof seleccionResumen }>;

const fechaONulo = (f: Date | null) => (f ? deFecha(f) : null);

export function aBase(c: FilaBase): CursoBase {
  const estado = estadoDeCurso(c.convocatoria.estado);
  return {
    id: c.id,
    nombre: c.nombre,
    descripcion: c.descripcion,
    convocatoria: { id: c.convocatoria.id, nombre: c.convocatoria.nombre, estado: c.convocatoria.estado },
    programa: c.convocatoria.programa,
    periodo: c.convocatoria.periodo,
    fechaInicio: fechaONulo(c.convocatoria.fechaInicio),
    fechaFin: fechaONulo(c.convocatoria.fechaFin),
    estado,
    estadoEtiqueta: ETIQUETA_ESTADO_CURSO[estado],
  };
}

function aVistaDetalle(c: FilaDetalle): CursoVista {
  return {
    ...aBase(c),
    origenId: c.origenId,
    edicion: edicionDeEstructura(c.convocatoria.estado),
    modulos: c.modulos,
    asignaturasDirectas: c.asignaturas,
  };
}

function aResumen(c: FilaResumen): CursoResumen {
  return { ...aBase(c), totalModulos: c._count.modulos, totalAsignaturas: c._count.asignaturas };
}

type Operacion = 'crear' | 'editar' | 'quitar' | 'mover';

/** Datos del curso que hacen falta para autorizar y validar una escritura. */
interface Contexto {
  cursoId: string;
  estado: EstadoConvocatoria;
}

/**
 * Cursos, módulos y asignaturas (§9.1–9.2). El curso es 1:1 con la convocatoria (D-076): su programa,
 * período, fechas y estado se derivan de ella. El coordinador solo ve y edita los de sus programas (404 fuera).
 */
@Injectable()
export class CursosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
  ) {}

  // ------------------------------------------------------------------------------- consultas

  async listar(filtros: FiltroCursosDto, programasCoordinador?: string[]): Promise<CursoResumen[]> {
    const filas = await this.prisma.curso.findMany({
      where: {
        convocatoria: {
          AND: [
            programasCoordinador ? { programaId: { in: programasCoordinador } } : {},
            filtros.programaId ? { programaId: filtros.programaId } : {},
            filtros.periodoId ? { periodoId: filtros.periodoId } : {},
            filtros.estado ? { estado: { in: CONVOCATORIAS_POR_ESTADO_CURSO[filtros.estado] } } : {},
          ],
        },
      },
      select: seleccionResumen,
      orderBy: [{ creadoEn: 'desc' }, { id: 'asc' }],
    });
    return filas.map(aResumen);
  }

  async buscar(id: string, programasCoordinador?: string[]): Promise<CursoVista> {
    const c = await this.prisma.curso.findUnique({ where: { id }, select: seleccionDetalle });
    // Para el coordinador, un curso de otro programa es igual que uno inexistente.
    if (!c || (programasCoordinador && !programasCoordinador.includes(c.convocatoria.programa.id))) throw noEncontrado('El curso no existe.');
    return aVistaDetalle(c);
  }

  /** Cursos de las matrículas Vigentes de la persona (D-082) y, en solo consulta, Finalizadas (D-126). Las Retiradas no dan acceso. */
  async misCursos(usuarioId: string): Promise<MiCursoVista[]> {
    const filas = await this.prisma.matricula.findMany({
      where: { estudianteId: usuarioId, estado: { in: ['vigente', 'finalizada'] } },
      select: { id: true, estado: true, convocatoria: { select: { curso: { select: seleccionDetalle } } } },
      orderBy: [{ matriculadaEn: 'desc' }, { id: 'asc' }],
    });
    // D-088 y D-096: solo asignaciones activas de tutores con la cuenta activa; solo nombres y correo.
    const cursoIds = filas.flatMap((m) => (m.convocatoria.curso ? [m.convocatoria.curso.id] : []));
    const asignaciones = cursoIds.length
      ? await this.prisma.asignacionTutor.findMany({
          where: { cursoId: { in: cursoIds }, estado: 'activa', tutor: { estado: 'activo' } },
          select: { cursoId: true, asignaturaId: true, tutor: { select: { nombres: true, apellidos: true, correo: true } } },
          orderBy: [{ tutor: { apellidos: 'asc' } }, { tutor: { nombres: 'asc' } }, { id: 'asc' }],
        })
      : [];
    const tutoresDe = (cursoId: string, asignaturaId: string | null): TutorPublico[] =>
      asignaciones
        .filter((a) => a.cursoId === cursoId && a.asignaturaId === asignaturaId)
        .map((a) => ({ nombres: a.tutor.nombres, apellidos: a.tutor.apellidos, correo: a.tutor.correo }));
    const conTutores = (cursoId: string, a: AsignaturaVista): MiAsignaturaVista => ({ ...a, tutores: tutoresDe(cursoId, a.id) });

    const cursos: MiCursoVista[] = [];
    for (const m of filas) {
      const c = m.convocatoria.curso;
      if (!c) continue;
      cursos.push({
        ...aBase(c),
        matriculaId: m.id,
        soloLectura: m.estado === 'finalizada' || c.convocatoria.estado === 'cerrada' || c.convocatoria.estado === 'suspendida',
        tutoresCurso: tutoresDe(c.id, null),
        modulos: c.modulos.map((mod) => ({ ...mod, asignaturas: mod.asignaturas.map((a) => conTutores(c.id, a)) })),
        asignaturasDirectas: c.asignaturas.map((a) => conTutores(c.id, a)),
      });
    }
    return cursos;
  }

  // ------------------------------------------------------------------------------- curso

  async editarCurso(actor: Actor, id: string, dto: CursoDto, programasCoordinador?: string[]): Promise<CursoVista> {
    await this.prisma.$transaction(async (tx) => {
      const ctx = await this.contextoDeCurso(tx, id, programasCoordinador);
      this.exigir(ctx.estado, 'editar');
      const actual = await tx.curso.findUniqueOrThrow({ where: { id }, select: { nombre: true, descripcion: true } });
      const datos = { nombre: nombreDe(dto.nombre), descripcion: textoOpcional(dto.descripcion) ?? null };
      await tx.curso.update({ where: { id }, data: datos });
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'curso.editado', recurso: 'curso', recursoId: id, valorAnterior: actual, valorNuevo: datos, direccionIp: actor.direccionIp },
        tx,
      );
    });
    return this.buscar(id);
  }

  // ------------------------------------------------------------------------------- módulos

  async crearModulo(actor: Actor, cursoId: string, dto: ModuloDto, programasCoordinador?: string[]): Promise<{ moduloId: string; curso: CursoVista }> {
    const moduloId = await this.prisma.$transaction(async (tx) => {
      const ctx = await this.contextoDeCurso(tx, cursoId, programasCoordinador);
      this.exigir(ctx.estado, 'crear');
      const orden = dto.orden ?? (await this.siguienteOrdenModulo(tx, cursoId));
      const datos = { cursoId, nombre: nombreDe(dto.nombre), descripcion: textoOpcional(dto.descripcion) ?? null, orden };
      const m = await this.conNombreUnico(() => tx.moduloCurso.create({ data: datos, select: { id: true } }), 'módulo', datos.nombre);
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'modulo.creado', recurso: 'modulo', recursoId: m.id, valorNuevo: datos, direccionIp: actor.direccionIp },
        tx,
      );
      return m.id;
    });
    return { moduloId, curso: await this.buscar(cursoId) };
  }

  async editarModulo(actor: Actor, id: string, dto: ModuloDto, programasCoordinador?: string[]): Promise<CursoVista> {
    const cursoId = await this.prisma.$transaction(async (tx) => {
      const { modulo, estado } = await this.contextoDeModulo(tx, id, programasCoordinador);
      this.exigir(estado, 'editar');
      const datos = { nombre: nombreDe(dto.nombre), descripcion: textoOpcional(dto.descripcion) ?? null, orden: dto.orden ?? modulo.orden };
      await this.conNombreUnico(() => tx.moduloCurso.update({ where: { id }, data: datos }), 'módulo', datos.nombre);
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'modulo.editado',
          recurso: 'modulo',
          recursoId: id,
          valorAnterior: { nombre: modulo.nombre, descripcion: modulo.descripcion, orden: modulo.orden },
          valorNuevo: datos,
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      return modulo.cursoId;
    });
    return this.buscar(cursoId);
  }

  /** D-081: un módulo con asignaturas no se quita (primero se mueven o se quitan sus asignaturas). */
  async quitarModulo(actor: Actor, id: string, programasCoordinador?: string[]): Promise<CursoVista> {
    const cursoId = await this.prisma.$transaction(async (tx) => {
      const { modulo, estado } = await this.contextoDeModulo(tx, id, programasCoordinador);
      this.exigir(estado, 'quitar');
      const hijas = await tx.asignatura.count({ where: { moduloId: id } });
      if (hijas > 0) throw this.moduloConAsignaturas(hijas);
      // Se borra el recurso: el programa se guarda antes para la auditoría (D-327).
      const programaId = await this.auditoria.resolverPrograma('modulo', id, tx);
      try {
        await tx.moduloCurso.delete({ where: { id } });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') throw this.moduloConAsignaturas();
        throw error;
      }
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'modulo.quitado', recurso: 'modulo', recursoId: id, programaId, valorAnterior: modulo, direccionIp: actor.direccionIp },
        tx,
      );
      return modulo.cursoId;
    });
    return this.buscar(cursoId);
  }

  // ------------------------------------------------------------------------------- asignaturas

  async crearAsignatura(
    actor: Actor,
    cursoId: string,
    dto: AsignaturaDto,
    programasCoordinador?: string[],
  ): Promise<{ asignaturaId: string; curso: CursoVista }> {
    const asignaturaId = await this.prisma.$transaction(async (tx) => {
      const ctx = await this.contextoDeCurso(tx, cursoId, programasCoordinador);
      this.exigir(ctx.estado, 'crear');
      const moduloId = dto.moduloId ?? null;
      if (moduloId) await this.comprobarModulo(tx, moduloId, cursoId);
      const orden = dto.orden ?? (await this.siguienteOrdenAsignatura(tx, cursoId, moduloId));
      const datos = { cursoId, moduloId, nombre: nombreDe(dto.nombre), descripcion: textoOpcional(dto.descripcion) ?? null, orden };
      const a = await this.conNombreUnico(() => tx.asignatura.create({ data: datos, select: { id: true } }), 'asignatura', datos.nombre);
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'asignatura.creada', recurso: 'asignatura', recursoId: a.id, valorNuevo: datos, direccionIp: actor.direccionIp },
        tx,
      );
      return a.id;
    });
    return { asignaturaId, curso: await this.buscar(cursoId) };
  }

  /** Pasarla a otro módulo (o a «sin módulo») es mover: con el curso En curso no se permite (D-080). */
  async editarAsignatura(actor: Actor, id: string, dto: AsignaturaDto, programasCoordinador?: string[]): Promise<CursoVista> {
    const cursoId = await this.prisma.$transaction(async (tx) => {
      const { asignatura, estado } = await this.contextoDeAsignatura(tx, id, programasCoordinador);
      const destino = dto.moduloId === undefined ? asignatura.moduloId : dto.moduloId;
      const mueve = destino !== asignatura.moduloId;
      this.exigir(estado, mueve ? 'mover' : 'editar');
      if (destino && mueve) await this.comprobarModulo(tx, destino, asignatura.cursoId);
      const orden = dto.orden ?? (mueve ? await this.siguienteOrdenAsignatura(tx, asignatura.cursoId, destino) : asignatura.orden);
      const datos = { moduloId: destino, nombre: nombreDe(dto.nombre), descripcion: textoOpcional(dto.descripcion) ?? null, orden };
      await this.conNombreUnico(() => tx.asignatura.update({ where: { id }, data: datos }), 'asignatura', datos.nombre);
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'asignatura.editada',
          recurso: 'asignatura',
          recursoId: id,
          valorAnterior: { moduloId: asignatura.moduloId, nombre: asignatura.nombre, descripcion: asignatura.descripcion, orden: asignatura.orden },
          valorNuevo: datos,
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      return asignatura.cursoId;
    });
    return this.buscar(cursoId);
  }

  async quitarAsignatura(actor: Actor, id: string, programasCoordinador?: string[]): Promise<CursoVista> {
    const cursoId = await this.prisma.$transaction(async (tx) => {
      const { asignatura, estado } = await this.contextoDeAsignatura(tx, id, programasCoordinador);
      this.exigir(estado, 'quitar');
      // D-091: con asignaciones de tutor (vigentes o finalizadas) no se quita, para no perder el historial.
      const tutores = await tx.asignacionTutor.count({ where: { asignaturaId: id } });
      if (tutores > 0) throw this.asignaturaConTutores();
      // D-121: con conjuntos de grupos tampoco, para no perder el historial.
      if ((await tx.conjuntoGrupos.count({ where: { asignaturaId: id } })) > 0) throw this.asignaturaConGrupos();
      // D-152: con actividades tampoco.
      if ((await tx.actividad.count({ where: { asignaturaId: id } })) > 0) throw this.asignaturaConActividades();
      // Se borra el recurso: el programa se guarda antes para la auditoría (D-327).
      const programaId = await this.auditoria.resolverPrograma('asignatura', id, tx);
      try {
        await tx.asignatura.delete({ where: { id } });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
          // Una clave foránea que aparece entre la comprobación y el borrado: se distingue por la tabla que la causa.
          const detalle = `${JSON.stringify(error.meta ?? {})} ${error.message}`;
          throw detalle.includes('actividades')
            ? this.asignaturaConActividades()
            : detalle.includes('conjuntos_grupos')
              ? this.asignaturaConGrupos()
              : this.asignaturaConTutores();
        }
        throw error;
      }
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'asignatura.quitada', recurso: 'asignatura', recursoId: id, programaId, valorAnterior: asignatura, direccionIp: actor.direccionIp },
        tx,
      );
      return asignatura.cursoId;
    });
    return this.buscar(cursoId);
  }

  // ------------------------------------------------------------------------------- auxiliares

  /** D-080. Suspendida cuenta como solo lectura. */
  private exigir(estado: EstadoConvocatoria, operacion: Operacion): void {
    const edicion = edicionDeEstructura(estado);
    const etiqueta = ETIQUETA_ESTADO_CURSO[estadoDeCurso(estado)];
    if (edicion === 'lectura') {
      throw conflicto('estructura-solo-lectura', `Con el curso en estado «${etiqueta}» la estructura es de solo lectura.`);
    }
    if (edicion === 'parcial' && (operacion === 'quitar' || operacion === 'mover')) {
      throw conflicto(
        'estructura-bloqueada',
        `Con el curso en estado «${etiqueta}» solo se pueden crear módulos y asignaturas y editar su nombre, descripción y orden; no se quitan ni se cambian de módulo.`,
      );
    }
  }

  private async contextoDeCurso(tx: Prisma.TransactionClient, id: string, alcance?: string[]): Promise<Contexto> {
    const c = await tx.curso.findUnique({ where: { id }, select: { id: true, convocatoria: { select: { id: true, programaId: true } } } });
    if (!c || (alcance && !alcance.includes(c.convocatoria.programaId))) throw noEncontrado('El curso no existe.');
    return { cursoId: c.id, estado: await leerEstadoBloqueando(tx, c.convocatoria.id) };
  }

  private async contextoDeModulo(tx: Prisma.TransactionClient, id: string, alcance?: string[]) {
    const m = await tx.moduloCurso.findUnique({
      where: { id },
      select: { id: true, cursoId: true, nombre: true, descripcion: true, orden: true, curso: { select: { convocatoria: { select: { id: true, programaId: true } } } } },
    });
    if (!m || (alcance && !alcance.includes(m.curso.convocatoria.programaId))) throw noEncontrado('El módulo no existe.');
    const { curso, ...modulo } = m;
    return { modulo, estado: await leerEstadoBloqueando(tx, curso.convocatoria.id) };
  }

  private async contextoDeAsignatura(tx: Prisma.TransactionClient, id: string, alcance?: string[]) {
    const a = await tx.asignatura.findUnique({
      where: { id },
      select: { id: true, cursoId: true, moduloId: true, nombre: true, descripcion: true, orden: true, curso: { select: { convocatoria: { select: { id: true, programaId: true } } } } },
    });
    if (!a || (alcance && !alcance.includes(a.curso.convocatoria.programaId))) throw noEncontrado('La asignatura no existe.');
    const { curso, ...asignatura } = a;
    return { asignatura, estado: await leerEstadoBloqueando(tx, curso.convocatoria.id) };
  }

  /** §19, regla 6: el módulo debe ser del mismo curso. La clave foránea compuesta lo garantiza también en la base. */
  private async comprobarModulo(tx: Prisma.TransactionClient, moduloId: string, cursoId: string): Promise<void> {
    const m = await tx.moduloCurso.findFirst({ where: { id: moduloId, cursoId }, select: { id: true } });
    if (!m) throw solicitudIncorrecta('modulo-invalido', 'El módulo no existe o no pertenece a este curso.');
  }

  private async siguienteOrdenModulo(tx: Prisma.TransactionClient, cursoId: string): Promise<number> {
    const { _max } = await tx.moduloCurso.aggregate({ where: { cursoId }, _max: { orden: true } });
    return (_max.orden ?? 0) + 1;
  }

  private async siguienteOrdenAsignatura(tx: Prisma.TransactionClient, cursoId: string, moduloId: string | null): Promise<number> {
    const { _max } = await tx.asignatura.aggregate({ where: { cursoId, moduloId }, _max: { orden: true } });
    return (_max.orden ?? 0) + 1;
  }

  private asignaturaConTutores() {
    return conflicto('asignatura-con-tutores', 'La asignatura tiene asignaciones de tutor (vigentes o finalizadas): no se puede quitar para conservar el historial.');
  }

  private asignaturaConActividades() {
    return conflicto('asignatura-con-actividades', 'La asignatura tiene actividades: no se puede quitar para conservar el historial.');
  }

  private asignaturaConGrupos() {
    return conflicto('asignatura-con-grupos', 'La asignatura tiene conjuntos de grupos: no se puede quitar para conservar el historial.');
  }

  private moduloConAsignaturas(cantidad?: number) {
    const detalle = cantidad ? ` (${cantidad})` : '';
    return conflicto('modulo-con-asignaturas', `El módulo tiene asignaturas${detalle}: muévelas o quítalas antes de quitar el módulo.`);
  }

  /** D-081: el nombre es único dentro del curso (P2002 → 409). Un módulo inexistente en la clave compuesta (P2003) es un 400. */
  private async conNombreUnico<T>(operacion: () => Promise<T>, que: 'módulo' | 'asignatura', nombre: string): Promise<T> {
    try {
      return await operacion();
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002') throw conflicto('nombre-duplicado', `Ya existe ${que === 'módulo' ? 'un módulo' : 'una asignatura'} llamado «${nombre}» en este curso.`);
        if (error.code === 'P2003') throw solicitudIncorrecta('modulo-invalido', 'El módulo no existe o no pertenece a este curso.');
      }
      throw error;
    }
  }
}

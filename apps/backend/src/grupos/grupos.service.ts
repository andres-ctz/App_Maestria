import { randomInt } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { cursosDeTutor, tutorAlcanzaAsignatura } from '../cursos/alcance-tutor.js';
import { ETIQUETA_ESTADO_CURSO, estadoDeCurso, type EstadoCurso } from '../cursos/estado.js';
import { leerEstadoBloqueando } from '../cursos/estructura.js';
import { matriculasVisibles } from '../cursos/tutores.service.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { Prisma, type CausaFinPertenencia, type EstadoConvocatoria, type ModoConjunto, type OrigenPertenencia } from '../generated/prisma/client.js';
import { aFecha, conflicto, deFecha, noEncontrado, solicitudIncorrecta, textoObligatorio, textoOpcional } from '../institucional/comun.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Actor } from '../usuarios/usuarios.service.js';
import type { AbrirInscripcionDto, AsignarIntegranteDto, CrearConjuntoDto, EditarConjuntoDto, EditarGrupoDto, GrupoDto, MoverIntegranteDto } from './dto.js';
import { estadoGestionGrupos } from './pertenencias.js';
import { zonaInstitucional } from '../comun/zona-horaria.js';

type Tx = Prisma.TransactionClient;

/** Tiempo máximo de las transacciones que bloquean (los bloqueos esperan en cola). */
const OPCIONES_TX = { timeout: 15_000 };

// ------------------------------------------------------------------------------- vistas

export interface IntegranteVista {
  pertenenciaId: string;
  matriculaId: string;
  nombres: string;
  apellidos: string;
  correo: string;
  /** Marca de tiempo ISO 8601 (UTC). */
  desde: string;
  origen: OrigenPertenencia;
  motivo: string | null;
}

export interface EstudianteSinGrupo {
  matriculaId: string;
  nombres: string;
  apellidos: string;
  correo: string;
}

export interface GrupoVista {
  id: string;
  nombre: string;
  orden: number;
  capacidadMaxima: number;
  capacidadMinima: number | null;
  totalIntegrantes: number;
  plazasLibres: number;
  /** D-106: la mínima solo marca el grupo; no impide nada. */
  porDebajoDelMinimo: boolean;
  integrantes: IntegranteVista[];
  /** D-127: archivado = no admite integrantes; conserva su historial. */
  archivado: boolean;
  archivadoEn: string | null;
}

/** Pertenencia terminada (D-108, D-122). */
export interface HistorialPertenenciaVista {
  id: string;
  grupoId: string;
  grupo: string;
  matriculaId: string;
  nombres: string;
  apellidos: string;
  correo: string;
  desde: string;
  hasta: string;
  origen: OrigenPertenencia;
  causaFin: CausaFinPertenencia;
  motivoInicio: string | null;
  motivoFin: string | null;
  registradoPor: string;
  finalizadoPor: string | null;
}

export interface ConjuntoVista {
  id: string;
  asignaturaId: string;
  nombre: string;
  descripcion: string | null;
  modo: ModoConjunto;
  inscripcionAbierta: boolean;
  /** AAAA-MM-DD; vence al terminar ese día, hora de Ecuador (D-117). */
  fechaLimiteInscripcion: string | null;
  inscripcionVencida: boolean;
  /** D-127: un conjunto archivado deja de admitir integrantes en todos sus grupos. */
  archivado: boolean;
  archivadoEn: string | null;
  grupos: GrupoVista[];
  /** Estudiantes del curso sin grupo en este conjunto. */
  sinGrupo: EstudianteSinGrupo[];
  historial: HistorialPertenenciaVista[];
}

interface CursoResumenGrupos {
  id: string;
  nombre: string;
  estado: EstadoCurso;
  estadoEtiqueta: string;
}

export interface GruposDeAsignaturaVista {
  asignatura: { id: string; nombre: string };
  curso: CursoResumenGrupos;
  /** D-112: Suspendido y Finalizado solo se consultan. */
  soloLectura: boolean;
  conjuntos: ConjuntoVista[];
}

export interface GruposDeCursoVista {
  curso: CursoResumenGrupos;
  asignaturas: { id: string; nombre: string; conjuntos: ConjuntoVista[] }[];
}

export interface TutorGruposIndice {
  cursos: (CursoResumenGrupos & { soloLectura: boolean; asignaturas: { id: string; nombre: string; totalConjuntos: number }[] })[];
}

export interface RepartoResultado {
  asignados: { matriculaId: string; nombres: string; apellidos: string; correo: string; grupoId: string; grupo: string }[];
  /** No cupieron por la capacidad máxima (D-119): quedan sin grupo. */
  noUbicados: EstudianteSinGrupo[];
  conjunto: ConjuntoVista;
}

/** Lo que ve el estudiante de sus compañeros (D-110): nombres, apellidos y correo; nunca identificación ni teléfono. */
export interface CompaneroVista {
  nombres: string;
  apellidos: string;
  correo: string;
}

export interface ConjuntoEstudianteVista {
  id: string;
  nombre: string;
  descripcion: string | null;
  modo: ModoConjunto;
  inscripcionAbierta: boolean;
  fechaLimiteInscripcion: string | null;
  inscripcionVencida: boolean;
  /** Inscripción abierta, vigente, curso en gestión y sin grupo todavía (D-104, D-105, D-112). */
  puedeUnirse: boolean;
  miGrupo: { id: string; nombre: string; capacidadMaxima: number; capacidadMinima: number | null; totalIntegrantes: number; companeros: CompaneroVista[] } | null;
  /** D-118: solo nombre y plazas libres de los grupos con plaza, y solo si `puedeUnirse`. */
  gruposDisponibles: { id: string; nombre: string; plazasLibres: number }[];
}

export interface MisGruposVista {
  cursos: (CursoResumenGrupos & { soloLectura: boolean; asignaturas: { id: string; nombre: string; conjuntos: ConjuntoEstudianteVista[] }[] })[];
}

// ------------------------------------------------------------------------------- utilidades

/** Fecha de hoy (AAAA-MM-DD) en Ecuador. */
export function hoyEnEcuador(ahora: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zonaInstitucional(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora);
}

/** D-117: la fecha límite vence al terminar ese día en Ecuador. */
export function inscripcionVencida(fechaLimite: Date | null, ahora: Date = new Date()): boolean {
  return !!fechaLimite && deFecha(fechaLimite) < hoyEnEcuador(ahora);
}

function nombreDe(valor: string): string {
  const nombre = textoObligatorio(valor);
  if (!nombre) throw solicitudIncorrecta('nombre-vacio', 'Escribe el nombre.');
  return nombre;
}

function motivoObligatorio(motivo: string | undefined): string {
  const limpio = textoOpcional(motivo);
  if (!limpio || limpio.length < 3) throw solicitudIncorrecta('motivo-obligatorio', 'Escribe el motivo.');
  return limpio;
}

function persona(p: { nombres: string; apellidos: string }): string {
  return `${p.nombres} ${p.apellidos}`;
}

const porNombre = (a: { apellidos: string; nombres: string }, b: { apellidos: string; nombres: string }) =>
  a.apellidos.localeCompare(b.apellidos, 'es') || a.nombres.localeCompare(b.nombres, 'es');

function validarCapacidad(maxima: number, minima: number | null | undefined): number | null {
  if (!Number.isInteger(maxima) || maxima < 1) throw solicitudIncorrecta('capacidad-invalida', 'La capacidad máxima debe ser de 1 o más.');
  if (minima == null) return null;
  if (!Number.isInteger(minima) || minima < 1 || minima > maxima) {
    throw solicitudIncorrecta('capacidad-invalida', 'La capacidad mínima debe estar entre 1 y la máxima.');
  }
  return minima;
}

/** Fecha límite opcional (D-105, D-117): una fecha que ya pasó no sirve para abrir ni crear. */
function fechaLimite(valor: string | null | undefined): Date | null {
  if (!valor) return null;
  const fecha = aFecha(valor, 'fecha límite');
  if (deFecha(fecha) < hoyEnEcuador()) throw solicitudIncorrecta('fecha-limite-pasada', 'La fecha límite de inscripción ya pasó.');
  return fecha;
}

function esViolacionDeCapacidad(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  const texto = `${error.message} ${JSON.stringify(error.meta ?? {})}`;
  // Solo la restricción del contador (no cualquier CHECK): `grupos_integrantes`.
  return texto.includes('grupos_integrantes');
}

/** El disparador de inserción rechaza a una matrícula no vigente con el HINT «matricula-no-vigente». */
function esMatriculaNoVigente(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  return `${error.message} ${JSON.stringify(error.meta ?? {})}`.includes('matricula-no-vigente');
}

/** Orden fijo de bloqueos de grupos (id ascendente) y lectura de sus integrantes ya bloqueados. */
async function bloquearGrupos(tx: Tx, ids: string[]): Promise<Map<string, { integrantes: number; capacidadMaxima: number }>> {
  const mapa = new Map<string, { integrantes: number; capacidadMaxima: number }>();
  if (!ids.length) return mapa;
  const filas = await tx.$queryRaw<{ id: string; integrantes: number; capacidad_maxima: number }[]>`
    SELECT id, integrantes, capacidad_maxima FROM grupos WHERE id IN (${Prisma.join([...new Set(ids)].sort())}) ORDER BY id FOR UPDATE`;
  for (const f of filas) mapa.set(f.id, { integrantes: f.integrantes, capacidadMaxima: f.capacidad_maxima });
  return mapa;
}

/** Bloquea con FOR SHARE las matrículas Vigentes de la lista (orden de id) y devuelve las que siguen vigentes. */
async function bloquearMatriculasVigentes(tx: Tx, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const filas = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM matriculas WHERE id IN (${Prisma.join([...new Set(ids)].sort())}) AND estado = 'vigente' ORDER BY id FOR SHARE`;
  return new Set(filas.map((f) => f.id));
}

interface ContextoConjunto {
  asignatura: { id: string; nombre: string; cursoId: string };
  convocatoriaId: string;
  estado: EstadoConvocatoria;
}

interface FilaConjunto {
  archivadoEn: Date | null;
  id: string;
  asignaturaId: string;
  nombre: string;
  modo: ModoConjunto;
  inscripcionAbierta: boolean;
  fechaLimiteInscripcion: Date | null;
}

const seleccionConjunto = { archivadoEn: true, id: true, asignaturaId: true, nombre: true, modo: true, inscripcionAbierta: true, fechaLimiteInscripcion: true } as const;

/**
 * Grupos de estudiantes (§9.4, D-102…D-122).
 *
 * Quién: gestionan los tutores que alcanzan la asignatura con una asignación activa (D-103); el estudiante se une a
 * conjuntos por inscripción (D-104); el administrador y el coordinador de sus programas solo consultan (D-122). Todo
 * alcance sale de la sesión y se comprueba dentro de la transacción; lo que la sesión no alcanza es un 404.
 *
 * ORDEN DE BLOQUEOS en las escrituras (el mismo en todas, para evitar interbloqueos 40P01):
 *   1. convocatoria FOR SHARE (`leerEstadoBloqueando`): suspender, cerrar o cancelar espera a que terminemos;
 *   2. conjunto FOR UPDATE: serializa las escrituras de un conjunto (capacidad y «uno por conjunto» exactos);
 *   3. matrículas afectadas FOR SHARE WHERE estado='vigente' (una consulta, por id): un retiro espera o falla limpio;
 *   4. grupos FOR UPDATE por id ascendente (el disparador de la base los bloquea al contar integrantes).
 * El retiro de matrícula (`cerrarPertenenciasDeMatricula`) bloquea solo matrícula → grupos por id; nunca el conjunto.
 */
@Injectable()
export class GruposService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly notificaciones: NotificacionesService = new NotificacionesService(prisma),
  ) {}

  // ================================================================================ consulta: tutor

  /** Asignaturas que la sesión alcanza, por curso (D-103). Los cursos Cancelados no aparecen. */
  async indiceDeTutor(usuarioId: string): Promise<TutorGruposIndice> {
    const alcance = await cursosDeTutor(this.prisma, usuarioId);
    if (!alcance.size) return { cursos: [] };
    const cursos = await this.prisma.curso.findMany({
      where: { id: { in: [...alcance.keys()] } },
      select: {
        id: true,
        nombre: true,
        convocatoria: { select: { estado: true } },
        asignaturas: {
          select: { id: true, nombre: true, _count: { select: { conjuntosGrupos: true } } },
          orderBy: [{ orden: 'asc' }, { nombre: 'asc' }, { id: 'asc' }],
        },
      },
      orderBy: [{ creadoEn: 'desc' }, { id: 'asc' }],
    });
    return {
      cursos: cursos.map((c) => {
        const a = alcance.get(c.id)!;
        const resumen = resumenDeCurso(c.id, c.nombre, c.convocatoria.estado);
        return {
          ...resumen,
          soloLectura: estadoGestionGrupos(c.convocatoria.estado) !== 'gestion',
          asignaturas: c.asignaturas
            .filter((x) => a.completo || a.asignaturaIds.includes(x.id))
            .map((x) => ({ id: x.id, nombre: x.nombre, totalConjuntos: x._count.conjuntosGrupos })),
        };
      }),
    };
  }

  /** Conjuntos de una asignatura que la sesión alcanza; si no, 404. */
  async deAsignaturaParaTutor(usuarioId: string, asignaturaId: string): Promise<GruposDeAsignaturaVista> {
    const a = await this.prisma.asignatura.findUnique({
      where: { id: asignaturaId },
      select: { id: true, nombre: true, cursoId: true, curso: { select: { id: true, nombre: true, convocatoria: { select: { id: true, estado: true } } } } },
    });
    if (!a || a.curso.convocatoria.estado === 'cancelada' || !(await tutorAlcanzaAsignatura(this.prisma, usuarioId, asignaturaId))) {
      throw noEncontrado('La asignatura no existe.');
    }
    const estado = a.curso.convocatoria.estado;
    return {
      asignatura: { id: a.id, nombre: a.nombre },
      curso: resumenDeCurso(a.curso.id, a.curso.nombre, estado),
      soloLectura: estadoGestionGrupos(estado) !== 'gestion',
      conjuntos: await this.vistasDeConjuntos(this.prisma, { asignaturaId }, a.curso.convocatoria.id, estado),
    };
  }

  // ================================================================================ consulta: administrador y coordinador

  /** D-122: integrantes, historial y motivos. 404 fuera del alcance del coordinador. */
  async deCurso(cursoId: string, programasCoordinador?: string[]): Promise<GruposDeCursoVista> {
    const c = await this.prisma.curso.findUnique({
      where: { id: cursoId },
      select: {
        id: true,
        nombre: true,
        convocatoria: { select: { id: true, estado: true, programaId: true } },
        asignaturas: {
          where: { conjuntosGrupos: { some: {} } },
          select: { id: true, nombre: true },
          orderBy: [{ orden: 'asc' }, { nombre: 'asc' }, { id: 'asc' }],
        },
      },
    });
    if (!c || (programasCoordinador && !programasCoordinador.includes(c.convocatoria.programaId))) throw noEncontrado('El curso no existe.');
    const asignaturas = [];
    for (const a of c.asignaturas) {
      asignaturas.push({ id: a.id, nombre: a.nombre, conjuntos: await this.vistasDeConjuntos(this.prisma, { asignaturaId: a.id }, c.convocatoria.id, c.convocatoria.estado) });
    }
    return { curso: resumenDeCurso(c.id, c.nombre, c.convocatoria.estado), asignaturas };
  }

  // ================================================================================ escritura: tutor

  async crearConjunto(actor: Actor, asignaturaId: string, dto: CrearConjuntoDto): Promise<{ conjuntoId: string; conjunto: ConjuntoVista }> {
    const nombre = nombreDe(dto.nombre);
    const grupos = this.gruposIniciales(dto);
    const limite = dto.modo === 'inscripcion' ? fechaLimite(dto.fechaLimiteInscripcion) : null;
    if (dto.modo === 'manual' && dto.fechaLimiteInscripcion) {
      throw solicitudIncorrecta('fecha-limite-solo-inscripcion', 'La fecha límite solo existe en los conjuntos por inscripción.');
    }
    const conjuntoId = await this.prisma.$transaction(async (tx) => {
      await this.contextoDeAsignatura(tx, actor.id, asignaturaId, true);
      const creado = await this.conNombreUnico(
        () =>
          tx.conjuntoGrupos.create({
            data: {
              asignaturaId,
              nombre,
              descripcion: textoOpcional(dto.descripcion) ?? null,
              modo: dto.modo,
              fechaLimiteInscripcion: limite,
              creadoPorId: actor.id,
              grupos: { create: grupos },
            },
            select: { id: true },
          }),
        'conjunto',
      );
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'conjunto_grupos.creado',
          recurso: 'conjunto_grupos',
          recursoId: creado.id,
          valorNuevo: { asignaturaId, nombre, modo: dto.modo, fechaLimiteInscripcion: limite ? deFecha(limite) : null, grupos: grupos.map((g) => ({ nombre: g.nombre, capacidadMaxima: g.capacidadMaxima, capacidadMinima: g.capacidadMinima })) },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      return creado.id;
    }, OPCIONES_TX);
    return { conjuntoId, conjunto: await this.conjunto(conjuntoId) };
  }

  /** PUT: reemplaza nombre, descripción y fecha límite. El modo no cambia (D-116). */
  async editarConjunto(actor: Actor, conjuntoId: string, dto: EditarConjuntoDto): Promise<ConjuntoVista> {
    const nombre = nombreDe(dto.nombre);
    await this.prisma.$transaction(async (tx) => {
      const { conjunto } = await this.contextoDeConjunto(tx, actor.id, conjuntoId, true);
      if (conjunto.modo === 'manual' && dto.fechaLimiteInscripcion) {
        throw solicitudIncorrecta('fecha-limite-solo-inscripcion', 'La fecha límite solo existe en los conjuntos por inscripción.');
      }
      // Conservar una fecha ya existente (aunque haya vencido) no es un error: solo una fecha nueva debe ser futura.
      const igual = !!dto.fechaLimiteInscripcion && !!conjunto.fechaLimiteInscripcion && dto.fechaLimiteInscripcion === deFecha(conjunto.fechaLimiteInscripcion);
      const limite = conjunto.modo !== 'inscripcion' ? null : igual ? conjunto.fechaLimiteInscripcion : fechaLimite(dto.fechaLimiteInscripcion);
      const datos = { nombre, descripcion: textoOpcional(dto.descripcion) ?? null, fechaLimiteInscripcion: limite };
      await this.conNombreUnico(() => tx.conjuntoGrupos.update({ where: { id: conjuntoId }, data: datos }), 'conjunto');
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'conjunto_grupos.editado',
          recurso: 'conjunto_grupos',
          recursoId: conjuntoId,
          valorAnterior: { nombre: conjunto.nombre, fechaLimiteInscripcion: conjunto.fechaLimiteInscripcion ? deFecha(conjunto.fechaLimiteInscripcion) : null },
          valorNuevo: { nombre, descripcion: datos.descripcion, fechaLimiteInscripcion: limite ? deFecha(limite) : null },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
    }, OPCIONES_TX);
    return this.conjunto(conjuntoId);
  }

  /** D-105: la abre el tutor, con fecha límite opcional. Condicionado al estado leído (409 si ya estaba abierta). */
  async abrirInscripcion(actor: Actor, conjuntoId: string, dto: AbrirInscripcionDto): Promise<ConjuntoVista> {
    await this.prisma.$transaction(async (tx) => {
      const { conjunto } = await this.contextoDeConjunto(tx, actor.id, conjuntoId, true);
      if (conjunto.modo !== 'inscripcion') throw conflicto('conjunto-manual', 'Un conjunto manual no tiene inscripción (D-116).');
      const nueva = dto.fechaLimiteInscripcion === undefined ? conjunto.fechaLimiteInscripcion : fechaLimite(dto.fechaLimiteInscripcion);
      if (inscripcionVencida(nueva)) throw solicitudIncorrecta('fecha-limite-pasada', 'La fecha límite de inscripción ya pasó.');
      const { count } = await tx.conjuntoGrupos.updateMany({
        where: { id: conjuntoId, modo: 'inscripcion', inscripcionAbierta: false },
        data: { inscripcionAbierta: true, fechaLimiteInscripcion: nueva },
      });
      if (count !== 1) throw conflicto('inscripcion-ya-abierta', 'La inscripción ya está abierta.');
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'conjunto_grupos.inscripcion_abierta',
          recurso: 'conjunto_grupos',
          recursoId: conjuntoId,
          valorAnterior: { inscripcionAbierta: false },
          valorNuevo: { inscripcionAbierta: true, fechaLimiteInscripcion: nueva ? deFecha(nueva) : null },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
    }, OPCIONES_TX);
    return this.conjunto(conjuntoId);
  }

  async cerrarInscripcion(actor: Actor, conjuntoId: string): Promise<ConjuntoVista> {
    await this.prisma.$transaction(async (tx) => {
      const { conjunto } = await this.contextoDeConjunto(tx, actor.id, conjuntoId, true);
      if (conjunto.modo !== 'inscripcion') throw conflicto('conjunto-manual', 'Un conjunto manual no tiene inscripción (D-116).');
      const { count } = await tx.conjuntoGrupos.updateMany({ where: { id: conjuntoId, inscripcionAbierta: true }, data: { inscripcionAbierta: false } });
      if (count !== 1) throw conflicto('inscripcion-ya-cerrada', 'La inscripción ya está cerrada.');
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'conjunto_grupos.inscripcion_cerrada',
          recurso: 'conjunto_grupos',
          recursoId: conjuntoId,
          valorAnterior: { inscripcionAbierta: true },
          valorNuevo: { inscripcionAbierta: false },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
    }, OPCIONES_TX);
    return this.conjunto(conjuntoId);
  }

  async agregarGrupo(actor: Actor, conjuntoId: string, dto: GrupoDto): Promise<ConjuntoVista> {
    const minima = validarCapacidad(dto.capacidadMaxima, dto.capacidadMinima);
    await this.prisma.$transaction(async (tx) => {
      await this.contextoDeConjunto(tx, actor.id, conjuntoId, true);
      const { _max } = await tx.grupo.aggregate({ where: { conjuntoId }, _max: { orden: true } });
      const orden = (_max.orden ?? 0) + 1;
      const nombre = dto.nombre ? nombreDe(dto.nombre) : `Grupo ${orden}`;
      const g = await this.conNombreUnico(
        () => tx.grupo.create({ data: { conjuntoId, nombre, orden, capacidadMaxima: dto.capacidadMaxima, capacidadMinima: minima }, select: { id: true } }),
        'grupo',
      );
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'grupo.creado',
          recurso: 'grupo',
          recursoId: g.id,
          valorNuevo: { conjuntoId, nombre, orden, capacidadMaxima: dto.capacidadMaxima, capacidadMinima: minima },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
    }, OPCIONES_TX);
    return this.conjunto(conjuntoId);
  }

  /** PUT: reemplaza nombre y capacidades. No se baja la máxima por debajo de los integrantes (D-113). */
  async editarGrupo(actor: Actor, grupoId: string, dto: EditarGrupoDto): Promise<ConjuntoVista> {
    const nombre = nombreDe(dto.nombre);
    const minima = validarCapacidad(dto.capacidadMaxima, dto.capacidadMinima);
    const conjuntoId = await this.prisma.$transaction(async (tx) => {
      const { grupo } = await this.contextoDeGrupo(tx, actor.id, grupoId, true);
      const bloqueado = (await bloquearGrupos(tx, [grupoId])).get(grupoId);
      if (!bloqueado) throw noEncontrado('El grupo no existe.');
      if (dto.capacidadMaxima < bloqueado.integrantes) {
        throw conflicto('capacidad-menor-que-integrantes', `El grupo tiene ${bloqueado.integrantes} integrantes: la capacidad máxima no puede ser menor. Mueve o quita a alguien primero.`);
      }
      try {
        await this.conNombreUnico(
          () => tx.grupo.update({ where: { id: grupoId }, data: { nombre, capacidadMaxima: dto.capacidadMaxima, capacidadMinima: minima } }),
          'grupo',
        );
      } catch (error) {
        if (esViolacionDeCapacidad(error)) throw conflicto('capacidad-menor-que-integrantes', 'La capacidad máxima no puede ser menor que los integrantes del grupo.');
        throw error;
      }
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'grupo.editado',
          recurso: 'grupo',
          recursoId: grupoId,
          valorAnterior: { nombre: grupo.nombre, capacidadMaxima: grupo.capacidadMaxima, capacidadMinima: grupo.capacidadMinima },
          valorNuevo: { nombre, capacidadMaxima: dto.capacidadMaxima, capacidadMinima: minima },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      return grupo.conjuntoId;
    }, OPCIONES_TX);
    return this.conjunto(conjuntoId);
  }

  /** D-109, D-115: solo si nunca tuvo integrantes; con historial no se borra. Un conjunto conserva al menos un grupo. */
  async borrarGrupo(actor: Actor, grupoId: string): Promise<ConjuntoVista> {
    const conjuntoId = await this.prisma.$transaction(async (tx) => {
      const { grupo } = await this.contextoDeGrupo(tx, actor.id, grupoId, true);
      await bloquearGrupos(tx, [grupoId]);
      if ((await tx.pertenenciaGrupo.count({ where: { grupoId } })) > 0) throw this.conHistorial('grupo-con-historial', 'El grupo tiene o tuvo integrantes: no se borra para conservar el historial.');
      if ((await tx.grupo.count({ where: { conjuntoId: grupo.conjuntoId, archivadoEn: null, id: { not: grupoId } } })) < 1) {
        throw conflicto('ultimo-grupo', 'Un conjunto necesita al menos un grupo. Borra el conjunto si ya no hace falta.');
      }
      // Se borra el recurso: el programa se guarda antes para la auditoría (D-327).
      const programaId = await this.auditoria.resolverPrograma('grupo', grupoId, tx);
      try {
        await tx.grupo.delete({ where: { id: grupoId } });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') throw this.conHistorial('grupo-con-historial', 'El grupo tiene o tuvo integrantes: no se borra.');
        throw error;
      }
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'grupo.borrado', recurso: 'grupo', recursoId: grupoId, programaId, valorAnterior: { conjuntoId: grupo.conjuntoId, nombre: grupo.nombre }, direccionIp: actor.direccionIp },
        tx,
      );
      return grupo.conjuntoId;
    }, OPCIONES_TX);
    return this.conjunto(conjuntoId);
  }

  /** D-109, D-115: solo si ningún grupo tuvo integrantes. Devuelve los conjuntos que quedan en la asignatura. */
  async borrarConjunto(actor: Actor, conjuntoId: string): Promise<GruposDeAsignaturaVista> {
    const asignaturaId = await this.prisma.$transaction(async (tx) => {
      const { conjunto } = await this.contextoDeConjunto(tx, actor.id, conjuntoId, true);
      if ((await tx.pertenenciaGrupo.count({ where: { conjuntoId } })) > 0) {
        throw this.conHistorial('conjunto-con-historial', 'El conjunto tiene o tuvo integrantes: no se borra para conservar el historial.');
      }
      // Se borra el recurso: el programa se guarda antes para la auditoría (D-327).
      const programaId = await this.auditoria.resolverPrograma('conjunto_grupos', conjuntoId, tx);
      try {
        await tx.grupo.deleteMany({ where: { conjuntoId } });
        await tx.conjuntoGrupos.delete({ where: { id: conjuntoId } });
      } catch (error) {
        // Una actividad que lo use (§10.8) o un integrante agregado entre medias.
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') throw this.conHistorial('conjunto-con-historial', 'El conjunto está en uso: no se borra.');
        throw error;
      }
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'conjunto_grupos.borrado', recurso: 'conjunto_grupos', recursoId: conjuntoId, programaId, valorAnterior: { asignaturaId: conjunto.asignaturaId, nombre: conjunto.nombre, modo: conjunto.modo }, direccionIp: actor.direccionIp },
        tx,
      );
      return conjunto.asignaturaId;
    }, OPCIONES_TX);
    return this.deAsignaturaParaTutor(actor.id, asignaturaId);
  }

  /** Asigna una matrícula Vigente del curso a un grupo. Un estudiante ya ubicado en el conjunto se mueve, no se asigna. */
  async asignar(actor: Actor, grupoId: string, dto: AsignarIntegranteDto): Promise<ConjuntoVista> {
    const motivo = textoOpcional(dto.motivo) ?? null;
    const conjuntoId = await this.prisma.$transaction(async (tx) => {
      const { grupo, conjunto, contexto } = await this.contextoDeGrupo(tx, actor.id, grupoId, true);
      if (conjunto.archivadoEn) throw this.conjuntoArchivado();
      if (grupo.archivadoEn) throw this.grupoArchivado();
      const m = await tx.matricula.findFirst({ where: { id: dto.matriculaId, convocatoriaId: contexto.convocatoriaId }, select: { id: true, estudianteId: true } });
      if (!m) throw noEncontrado('La matrícula no existe en este curso.');
      if (!(await bloquearMatriculasVigentes(tx, [m.id])).has(m.id)) throw conflicto('matricula-no-vigente', 'Solo se ubica a estudiantes con matrícula vigente.');
      if (await tx.pertenenciaGrupo.findFirst({ where: { conjuntoId: grupo.conjuntoId, matriculaId: m.id, fechaFin: null }, select: { id: true } })) {
        throw conflicto('ya-en-grupo', 'El estudiante ya está en un grupo de este conjunto: muévelo en lugar de asignarlo.');
      }
      await this.exigirPlaza(tx, grupoId);
      const p = await this.crearPertenencia(tx, { grupoId, conjuntoId: grupo.conjuntoId, matriculaId: m.id, estudianteId: m.estudianteId, origen: 'tutor', motivoInicio: motivo, registradoPorId: actor.id });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'pertenencia_grupo.creada',
          recurso: 'pertenencia_grupo',
          recursoId: p.id,
          valorNuevo: { grupoId, conjuntoId: grupo.conjuntoId, matriculaId: m.id, origen: 'tutor' },
          motivo,
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      await this.avisarCambioDeGrupo(tx, 'asignado', p.id, m.id);
      return grupo.conjuntoId;
    }, OPCIONES_TX);
    return this.conjunto(conjuntoId);
  }

  /** D-114: mover exige motivo. Cierra la pertenencia y abre la nueva en la misma transacción (D-108). */
  async mover(actor: Actor, pertenenciaId: string, dto: MoverIntegranteDto): Promise<ConjuntoVista> {
    const motivo = motivoObligatorio(dto.motivo);
    const conjuntoId = await this.prisma.$transaction(async (tx) => {
      const { pertenencia, conjunto } = await this.contextoDePertenencia(tx, actor.id, pertenenciaId);
      const destino = await tx.grupo.findFirst({ where: { id: dto.grupoDestinoId, conjuntoId: pertenencia.conjuntoId }, select: { id: true, archivadoEn: true } });
      if (!destino) throw solicitudIncorrecta('grupo-invalido', 'El grupo no existe o no es de este conjunto.');
      if (conjunto.archivadoEn) throw this.conjuntoArchivado();
      if (destino.archivadoEn) throw this.grupoArchivado();
      if (destino.id === pertenencia.grupoId) throw conflicto('mismo-grupo', 'El estudiante ya está en ese grupo.');
      if (!(await bloquearMatriculasVigentes(tx, [pertenencia.matriculaId])).has(pertenencia.matriculaId)) {
        throw conflicto('matricula-no-vigente', 'Solo se mueve a estudiantes con matrícula vigente.');
      }
      const grupos = await bloquearGrupos(tx, [pertenencia.grupoId, destino.id]);
      const d = grupos.get(destino.id);
      if (!d) throw solicitudIncorrecta('grupo-invalido', 'El grupo no existe o no es de este conjunto.');
      if (d.integrantes >= d.capacidadMaxima) throw this.grupoLleno();
      const { count } = await tx.pertenenciaGrupo.updateMany({
        where: { id: pertenenciaId, fechaFin: null },
        data: { fechaFin: new Date(), causaFin: 'movido', motivoFin: motivo, finalizadoPorId: actor.id },
      });
      if (count !== 1) throw this.pertenenciaCambiada();
      const nueva = await this.crearPertenencia(tx, {
        grupoId: destino.id,
        conjuntoId: pertenencia.conjuntoId,
        matriculaId: pertenencia.matriculaId,
        estudianteId: pertenencia.estudianteId,
        origen: 'tutor',
        motivoInicio: motivo,
        registradoPorId: actor.id,
      });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'pertenencia_grupo.movida',
          recurso: 'pertenencia_grupo',
          recursoId: pertenenciaId,
          valorAnterior: { grupoId: pertenencia.grupoId },
          valorNuevo: { grupoId: destino.id, nuevaPertenenciaId: nueva.id, matriculaId: pertenencia.matriculaId, causaFin: 'movido' },
          motivo,
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      await this.avisarCambioDeGrupo(tx, 'movido', nueva.id, pertenencia.matriculaId);
      return pertenencia.conjuntoId;
    }, OPCIONES_TX);
    return this.conjunto(conjuntoId);
  }

  /** D-114: lo deja sin grupo, con motivo obligatorio y auditoría. */
  async quitar(actor: Actor, pertenenciaId: string, motivoEntrada: string): Promise<ConjuntoVista> {
    const motivo = motivoObligatorio(motivoEntrada);
    const conjuntoId = await this.prisma.$transaction(async (tx) => {
      const { pertenencia } = await this.contextoDePertenencia(tx, actor.id, pertenenciaId);
      await bloquearGrupos(tx, [pertenencia.grupoId]);
      const { count } = await tx.pertenenciaGrupo.updateMany({
        where: { id: pertenenciaId, fechaFin: null },
        data: { fechaFin: new Date(), causaFin: 'quitado', motivoFin: motivo, finalizadoPorId: actor.id },
      });
      if (count !== 1) throw this.pertenenciaCambiada();
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'pertenencia_grupo.quitada',
          recurso: 'pertenencia_grupo',
          recursoId: pertenenciaId,
          valorAnterior: { grupoId: pertenencia.grupoId, matriculaId: pertenencia.matriculaId },
          valorNuevo: { causaFin: 'quitado' },
          motivo,
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      await this.avisarCambioDeGrupo(tx, 'quitado', pertenenciaId, pertenencia.matriculaId);
      return pertenencia.conjuntoId;
    }, OPCIONES_TX);
    return this.conjunto(conjuntoId);
  }

  /**
   * D-127: archiva un grupo sin integrantes vigentes (conserva su historial). No se archiva el último grupo no archivado de
   * un conjunto (D-124). El nombre sigue ocupado (D-120).
   */
  async archivarGrupo(actor: Actor, grupoId: string): Promise<ConjuntoVista> {
    const conjuntoId = await this.prisma.$transaction(async (tx) => {
      const { grupo, conjunto } = await this.contextoDeGrupo(tx, actor.id, grupoId, true);
      if (conjunto.archivadoEn) throw this.conjuntoArchivado();
      if (grupo.archivadoEn) throw conflicto('grupo-ya-archivado', 'El grupo ya está archivado.');
      const bloqueado = (await bloquearGrupos(tx, [grupoId])).get(grupoId);
      if (!bloqueado) throw noEncontrado('El grupo no existe.');
      if (bloqueado.integrantes > 0) throw conflicto('grupo-con-integrantes', 'El grupo tiene integrantes vigentes: muévelos o quítalos antes de archivarlo.');
      if ((await tx.grupo.count({ where: { conjuntoId: grupo.conjuntoId, archivadoEn: null, id: { not: grupoId } } })) < 1) {
        throw conflicto('ultimo-grupo-activo', 'Un conjunto necesita al menos un grupo sin archivar. Archiva el conjunto si ya no hace falta.');
      }
      const { count } = await tx.grupo.updateMany({ where: { id: grupoId, archivadoEn: null }, data: { archivadoEn: new Date(), archivadoPorId: actor.id } });
      if (count !== 1) throw conflicto('grupo-ya-archivado', 'El grupo ya está archivado.');
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'grupo.archivado',
          recurso: 'grupo',
          recursoId: grupoId,
          valorAnterior: { archivado: false },
          valorNuevo: { archivado: true, conjuntoId: grupo.conjuntoId, nombre: grupo.nombre },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      return grupo.conjuntoId;
    }, OPCIONES_TX);
    return this.conjunto(conjuntoId);
  }

  /** D-127: restaura un grupo archivado; si su conjunto sigue archivado, primero se restaura el conjunto. */
  async restaurarGrupo(actor: Actor, grupoId: string): Promise<ConjuntoVista> {
    const conjuntoId = await this.prisma.$transaction(async (tx) => {
      const { grupo, conjunto } = await this.contextoDeGrupo(tx, actor.id, grupoId, true);
      if (conjunto.archivadoEn) throw this.conjuntoArchivado();
      if (!grupo.archivadoEn) throw conflicto('grupo-no-archivado', 'El grupo no está archivado.');
      const { count } = await tx.grupo.updateMany({ where: { id: grupoId, archivadoEn: { not: null } }, data: { archivadoEn: null, archivadoPorId: null } });
      if (count !== 1) throw conflicto('grupo-no-archivado', 'El grupo no está archivado.');
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'grupo.restaurado',
          recurso: 'grupo',
          recursoId: grupoId,
          valorAnterior: { archivado: true },
          valorNuevo: { archivado: false, conjuntoId: grupo.conjuntoId, nombre: grupo.nombre },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      return grupo.conjuntoId;
    }, OPCIONES_TX);
    return this.conjunto(conjuntoId);
  }

  /** D-127: archiva un conjunto sin integrantes vigentes en ningún grupo; sus grupos dejan de usarse (no se tocan uno a uno). */
  async archivarConjunto(actor: Actor, conjuntoId: string): Promise<ConjuntoVista> {
    await this.prisma.$transaction(async (tx) => {
      const { conjunto } = await this.contextoDeConjunto(tx, actor.id, conjuntoId, true);
      if (conjunto.archivadoEn) throw conflicto('conjunto-ya-archivado', 'El conjunto ya está archivado.');
      // Con el conjunto bloqueado nadie incorpora integrantes: solo pueden salir.
      if ((await tx.pertenenciaGrupo.count({ where: { conjuntoId, fechaFin: null } })) > 0) {
        throw conflicto('conjunto-con-integrantes', 'El conjunto tiene integrantes vigentes: muévelos o quítalos antes de archivarlo.');
      }
      const { count } = await tx.conjuntoGrupos.updateMany({ where: { id: conjuntoId, archivadoEn: null }, data: { archivadoEn: new Date(), archivadoPorId: actor.id } });
      if (count !== 1) throw conflicto('conjunto-ya-archivado', 'El conjunto ya está archivado.');
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'conjunto_grupos.archivado',
          recurso: 'conjunto_grupos',
          recursoId: conjuntoId,
          valorAnterior: { archivado: false },
          valorNuevo: { archivado: true, asignaturaId: conjunto.asignaturaId, nombre: conjunto.nombre },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
    }, OPCIONES_TX);
    return this.conjunto(conjuntoId);
  }

  async restaurarConjunto(actor: Actor, conjuntoId: string): Promise<ConjuntoVista> {
    await this.prisma.$transaction(async (tx) => {
      const { conjunto } = await this.contextoDeConjunto(tx, actor.id, conjuntoId, true);
      if (!conjunto.archivadoEn) throw conflicto('conjunto-no-archivado', 'El conjunto no está archivado.');
      const { count } = await tx.conjuntoGrupos.updateMany({ where: { id: conjuntoId, archivadoEn: { not: null } }, data: { archivadoEn: null, archivadoPorId: null } });
      if (count !== 1) throw conflicto('conjunto-no-archivado', 'El conjunto no está archivado.');
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'conjunto_grupos.restaurado',
          recurso: 'conjunto_grupos',
          recursoId: conjuntoId,
          valorAnterior: { archivado: true },
          valorNuevo: { archivado: false, asignaturaId: conjunto.asignaturaId, nombre: conjunto.nombre },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
    }, OPCIONES_TX);
    return this.conjunto(conjuntoId);
  }

  /**
   * D-111, D-119: distribuye al azar a los estudiantes Vigentes sin grupo en el conjunto, de forma equilibrada (siempre al
   * grupo con menos integrantes que tenga plaza; el desempate es aleatorio con `crypto.randomInt`). Los que no caben quedan sin
   * grupo y se devuelven en `noUbicados`. Se permite con la inscripción abierta.
   */
  async repartirFaltantes(actor: Actor, conjuntoId: string): Promise<RepartoResultado> {
    const { asignados, noUbicados } = await this.prisma.$transaction(async (tx) => {
      const { conjunto, contexto } = await this.contextoDeConjunto(tx, actor.id, conjuntoId, true);
      if (conjunto.archivadoEn) throw this.conjuntoArchivado();
      // Matrículas Vigentes del curso, bloqueadas por id: un retiro o una inscripción simultánea espera o ya no cuenta.
      const vigentes = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM matriculas WHERE convocatoria_id = ${contexto.convocatoriaId} AND estado = 'vigente' ORDER BY id FOR SHARE`;
      const ubicados = new Set(
        (await tx.pertenenciaGrupo.findMany({ where: { conjuntoId, fechaFin: null }, select: { matriculaId: true } })).map((p) => p.matriculaId),
      );
      const faltantes = await tx.matricula.findMany({
        where: { id: { in: vigentes.map((v) => v.id).filter((id) => !ubicados.has(id)) } },
        select: { id: true, estudianteId: true, estudiante: { select: { nombres: true, apellidos: true, correo: true } } },
      });
      const grupos = await tx.grupo.findMany({ where: { conjuntoId, archivadoEn: null }, select: { id: true, nombre: true }, orderBy: [{ orden: 'asc' }, { id: 'asc' }] });
      const bloqueados = await bloquearGrupos(tx, grupos.map((g) => g.id));
      const cupo = new Map(grupos.map((g) => [g.id, { ...bloqueados.get(g.id)!, nombre: g.nombre }]));

      const mezclados = [...faltantes];
      for (let i = mezclados.length - 1; i > 0; i -= 1) {
        const j = randomInt(i + 1);
        [mezclados[i], mezclados[j]] = [mezclados[j]!, mezclados[i]!];
      }
      const asignados: RepartoResultado['asignados'] = [];
      const noUbicados: EstudianteSinGrupo[] = [];
      const distribucion: Record<string, number> = {};
      const pertenenciaIds: { pertenenciaId: string; matriculaId: string; grupoId: string }[] = [];
      const ahora = new Date();
      for (const m of mezclados) {
        const conPlaza = [...cupo.entries()].filter(([, g]) => g.integrantes < g.capacidadMaxima);
        if (!conPlaza.length) {
          noUbicados.push({ matriculaId: m.id, ...m.estudiante });
          continue;
        }
        const menor = Math.min(...conPlaza.map(([, g]) => g.integrantes));
        const empatados = conPlaza.filter(([, g]) => g.integrantes === menor);
        const [grupoId, g] = empatados[randomInt(empatados.length)]!;
        g.integrantes += 1;
        distribucion[grupoId] = (distribucion[grupoId] ?? 0) + 1;
        const creada = await this.crearPertenencia(tx, { grupoId, conjuntoId, matriculaId: m.id, estudianteId: m.estudianteId, origen: 'reparto', motivoInicio: null, registradoPorId: actor.id, fechaInicio: ahora });
        pertenenciaIds.push({ pertenenciaId: creada.id, matriculaId: m.id, grupoId });
        await this.avisarCambioDeGrupo(tx, 'asignado', creada.id, m.id);
        asignados.push({ matriculaId: m.id, ...m.estudiante, grupoId, grupo: g.nombre });
      }
      // Sin faltantes no hay nada que auditar.
      if (mezclados.length) await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'conjunto_grupos.repartido',
          recurso: 'conjunto_grupos',
          recursoId: conjuntoId,
          valorNuevo: {
            asignados: asignados.length,
            noUbicados: noUbicados.map((n) => n.matriculaId),
            distribucion,
            pertenencias: pertenenciaIds,
          },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      return { asignados, noUbicados };
    }, OPCIONES_TX);
    asignados.sort(porNombre);
    noUbicados.sort(porNombre);
    return { asignados, noUbicados, conjunto: await this.conjunto(conjuntoId) };
  }

  // ================================================================================ estudiante

  /**
   * D-110: su grupo y sus compañeros; con la inscripción abierta, los grupos con plazas (D-118). Matrículas propias Vigentes y,
   * en solo consulta, Finalizadas (D-126); nunca Retiradas. Los archivados no se muestran (D-127).
   */
  async misGrupos(usuarioId: string): Promise<MisGruposVista> {
    const matriculas = await this.prisma.matricula.findMany({
      where: { estudianteId: usuarioId, estado: { in: ['vigente', 'finalizada'] } },
      select: {
        id: true,
        estado: true,
        convocatoria: {
          select: {
            estado: true,
            curso: {
              select: {
                id: true,
                nombre: true,
                asignaturas: {
                  where: { conjuntosGrupos: { some: { archivadoEn: null } } },
                  orderBy: [{ orden: 'asc' }, { nombre: 'asc' }, { id: 'asc' }],
                  select: {
                    id: true,
                    nombre: true,
                    conjuntosGrupos: {
                      where: { archivadoEn: null },
                      orderBy: [{ creadoEn: 'asc' }, { id: 'asc' }],
                      select: {
                        id: true,
                        nombre: true,
                        descripcion: true,
                        modo: true,
                        inscripcionAbierta: true,
                        fechaLimiteInscripcion: true,
                        grupos: { where: { archivadoEn: null }, orderBy: [{ orden: 'asc' }, { id: 'asc' }], select: { id: true, nombre: true, capacidadMaxima: true, capacidadMinima: true, integrantes: true } },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      orderBy: [{ matriculadaEn: 'desc' }, { id: 'asc' }],
    });
    const propias = await this.prisma.pertenenciaGrupo.findMany({
      where: { matriculaId: { in: matriculas.map((m) => m.id) }, fechaFin: null },
      select: { matriculaId: true, conjuntoId: true, grupoId: true },
    });
    const gruposPropios = [...new Set(propias.map((p) => p.grupoId))];
    const otros = gruposPropios.length
      ? await this.prisma.pertenenciaGrupo.findMany({
          where: { grupoId: { in: gruposPropios }, fechaFin: null, estudianteId: { not: usuarioId } },
          select: { grupoId: true, estudiante: { select: { nombres: true, apellidos: true, correo: true } } },
        })
      : [];

    const cursos: MisGruposVista['cursos'] = [];
    for (const m of matriculas) {
      const c = m.convocatoria.curso;
      if (!c || !c.asignaturas.length) continue;
      const estado = m.convocatoria.estado;
      const lectura = estadoGestionGrupos(estado) !== 'gestion' || m.estado === 'finalizada';
      cursos.push({
        ...resumenDeCurso(c.id, c.nombre, estado),
        soloLectura: lectura,
        asignaturas: c.asignaturas.map((a) => ({
          id: a.id,
          nombre: a.nombre,
          conjuntos: a.conjuntosGrupos.map((cj): ConjuntoEstudianteVista => {
            const mia = propias.find((p) => p.matriculaId === m.id && p.conjuntoId === cj.id);
            const grupo = mia ? cj.grupos.find((g) => g.id === mia.grupoId) : undefined;
            const vencida = inscripcionVencida(cj.fechaLimiteInscripcion);
            const puedeUnirse = !lectura && cj.modo === 'inscripcion' && cj.inscripcionAbierta && !vencida && !mia;
            return {
              id: cj.id,
              nombre: cj.nombre,
              descripcion: cj.descripcion,
              modo: cj.modo,
              inscripcionAbierta: cj.inscripcionAbierta,
              fechaLimiteInscripcion: cj.fechaLimiteInscripcion ? deFecha(cj.fechaLimiteInscripcion) : null,
              inscripcionVencida: vencida,
              puedeUnirse,
              miGrupo: grupo
                ? {
                    id: grupo.id,
                    nombre: grupo.nombre,
                    capacidadMaxima: grupo.capacidadMaxima,
                    capacidadMinima: grupo.capacidadMinima,
                    totalIntegrantes: grupo.integrantes,
                    companeros: otros.filter((o) => o.grupoId === grupo.id).map((o) => ({ ...o.estudiante })).sort(porNombre),
                  }
                : null,
              gruposDisponibles: puedeUnirse
                ? cj.grupos.filter((g) => g.integrantes < g.capacidadMaxima).map((g) => ({ id: g.id, nombre: g.nombre, plazasLibres: g.capacidadMaxima - g.integrantes }))
                : [],
            };
          }),
        })),
      });
    }
    return { cursos };
  }

  /**
   * D-104: el estudiante se une a un grupo de un conjunto por inscripción; no puede salir ni cambiarse. La persona y la
   * matrícula salen siempre de la sesión. Un grupo de un curso donde no tiene matrícula Vigente es un 404.
   */
  async unirse(actor: Actor, grupoId: string): Promise<MisGruposVista> {
    await this.prisma.$transaction(async (tx) => {
      const g = await tx.grupo.findUnique({
        where: { id: grupoId },
        select: { id: true, conjuntoId: true, archivadoEn: true, conjunto: { select: { asignatura: { select: { curso: { select: { convocatoriaId: true } } } } } } },
      });
      const convocatoriaId = g?.conjunto.asignatura.curso.convocatoriaId;
      const propia = convocatoriaId
        ? await tx.matricula.findFirst({ where: { estudianteId: actor.id, convocatoriaId, estado: 'vigente' }, select: { id: true } })
        : null;
      if (!g || !convocatoriaId || !propia) throw noEncontrado('El grupo no existe.');
      const estado = await leerEstadoBloqueando(tx, convocatoriaId);
      const gestion = estadoGestionGrupos(estado);
      if (gestion === 'sin_acceso') throw noEncontrado('El grupo no existe.');
      if (gestion === 'lectura') throw this.soloLectura(estado);
      await tx.$queryRaw`SELECT id FROM conjuntos_grupos WHERE id = ${g.conjuntoId} FOR UPDATE`;
      const conjunto = await tx.conjuntoGrupos.findUnique({ where: { id: g.conjuntoId }, select: seleccionConjunto });
      if (!conjunto || conjunto.archivadoEn || g.archivadoEn) throw noEncontrado('El grupo no existe.'); // D-127: el estudiante nunca ve lo archivado
      if (conjunto.modo !== 'inscripcion') throw conflicto('conjunto-manual', 'Este conjunto lo arma el tutor: no admite inscripción.');
      if (!conjunto.inscripcionAbierta) throw conflicto('inscripcion-cerrada', 'La inscripción está cerrada.');
      if (inscripcionVencida(conjunto.fechaLimiteInscripcion)) throw conflicto('inscripcion-vencida', 'La fecha límite de inscripción ya pasó.');
      // Sigue vigente: si un retiro se confirmó antes, ya no hay matrícula que ubicar (404 como si no existiera).
      if (!(await bloquearMatriculasVigentes(tx, [propia.id])).has(propia.id)) throw noEncontrado('El grupo no existe.');
      if (await tx.pertenenciaGrupo.findFirst({ where: { conjuntoId: g.conjuntoId, matriculaId: propia.id, fechaFin: null }, select: { id: true } })) {
        throw conflicto('ya-en-grupo', 'Ya estás en un grupo de este conjunto. Solo el tutor puede cambiarte.');
      }
      await this.exigirPlaza(tx, grupoId);
      const p = await this.crearPertenencia(tx, { grupoId, conjuntoId: g.conjuntoId, matriculaId: propia.id, estudianteId: actor.id, origen: 'inscripcion', motivoInicio: null, registradoPorId: actor.id });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'pertenencia_grupo.creada',
          recurso: 'pertenencia_grupo',
          recursoId: p.id,
          valorNuevo: { grupoId, conjuntoId: g.conjuntoId, matriculaId: propia.id, origen: 'inscripcion' },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
    }, OPCIONES_TX);
    return this.misGrupos(actor.id);
  }

  // ================================================================================ contexto y alcance

  /** Bloquea la convocatoria y comprueba el alcance de la sesión (404 si no alcanza o el curso está Cancelado). */
  private async contextoDeAsignatura(tx: Tx, usuarioId: string, asignaturaId: string, escritura: boolean): Promise<ContextoConjunto> {
    const a = await tx.asignatura.findUnique({
      where: { id: asignaturaId },
      select: { id: true, nombre: true, cursoId: true, curso: { select: { convocatoriaId: true } } },
    });
    if (!a) throw noEncontrado('La asignatura no existe.');
    const estado = await leerEstadoBloqueando(tx, a.curso.convocatoriaId);
    if (estadoGestionGrupos(estado) === 'sin_acceso' || !(await tutorAlcanzaAsignatura(tx, usuarioId, asignaturaId))) throw noEncontrado('La asignatura no existe.');
    if (escritura && estadoGestionGrupos(estado) !== 'gestion') throw this.soloLectura(estado);
    return { asignatura: { id: a.id, nombre: a.nombre, cursoId: a.cursoId }, convocatoriaId: a.curso.convocatoriaId, estado };
  }

  /** Convocatoria FOR SHARE, alcance y conjunto FOR UPDATE; devuelve el conjunto releído ya bloqueado. */
  private async contextoDeConjunto(tx: Tx, usuarioId: string, conjuntoId: string, escritura: boolean): Promise<{ conjunto: FilaConjunto; contexto: ContextoConjunto }> {
    const previo = await tx.conjuntoGrupos.findUnique({ where: { id: conjuntoId }, select: { asignaturaId: true } });
    if (!previo) throw noEncontrado('El conjunto no existe.');
    const contexto = await this.contextoDeAsignatura(tx, usuarioId, previo.asignaturaId, escritura);
    await tx.$queryRaw`SELECT id FROM conjuntos_grupos WHERE id = ${conjuntoId} FOR UPDATE`;
    const conjunto = await tx.conjuntoGrupos.findUnique({ where: { id: conjuntoId }, select: seleccionConjunto });
    if (!conjunto) throw noEncontrado('El conjunto no existe.');
    return { conjunto, contexto };
  }

  private async contextoDeGrupo(tx: Tx, usuarioId: string, grupoId: string, escritura: boolean) {
    const previo = await tx.grupo.findUnique({ where: { id: grupoId }, select: { conjuntoId: true } });
    if (!previo) throw noEncontrado('El grupo no existe.');
    const { conjunto, contexto } = await this.contextoDeConjunto(tx, usuarioId, previo.conjuntoId, escritura);
    const grupo = await tx.grupo.findFirst({ where: { id: grupoId, conjuntoId: conjunto.id }, select: { id: true, conjuntoId: true, nombre: true, capacidadMaxima: true, capacidadMinima: true, archivadoEn: true } });
    if (!grupo) throw noEncontrado('El grupo no existe.');
    return { grupo, conjunto, contexto };
  }

  private async contextoDePertenencia(tx: Tx, usuarioId: string, pertenenciaId: string) {
    const previo = await tx.pertenenciaGrupo.findUnique({ where: { id: pertenenciaId }, select: { conjuntoId: true } });
    if (!previo) throw noEncontrado('La pertenencia no existe.');
    const { conjunto, contexto } = await this.contextoDeConjunto(tx, usuarioId, previo.conjuntoId, true);
    const pertenencia = await tx.pertenenciaGrupo.findUnique({
      where: { id: pertenenciaId },
      select: { id: true, grupoId: true, conjuntoId: true, matriculaId: true, estudianteId: true, fechaFin: true },
    });
    if (!pertenencia) throw noEncontrado('La pertenencia no existe.');
    if (pertenencia.fechaFin) throw this.pertenenciaCambiada();
    return { pertenencia, conjunto, contexto };
  }

  // ================================================================================ auxiliares

  /** Lectura completa de un conjunto para responder tras una escritura. */
  private async conjunto(conjuntoId: string): Promise<ConjuntoVista> {
    const c = await this.prisma.conjuntoGrupos.findUniqueOrThrow({
      where: { id: conjuntoId },
      select: { asignaturaId: true, asignatura: { select: { curso: { select: { convocatoria: { select: { id: true, estado: true } } } } } } },
    });
    const conv = c.asignatura.curso.convocatoria;
    const [vista] = await this.vistasDeConjuntos(this.prisma, { id: conjuntoId }, conv.id, conv.estado);
    return vista!;
  }

  private async vistasDeConjuntos(
    db: Pick<PrismaService, 'conjuntoGrupos' | 'matricula'>,
    donde: Prisma.ConjuntoGruposWhereInput,
    convocatoriaId: string,
    estado: EstadoConvocatoria,
  ): Promise<ConjuntoVista[]> {
    const conjuntos = await db.conjuntoGrupos.findMany({
      where: donde,
      orderBy: [{ creadoEn: 'asc' }, { id: 'asc' }],
      select: {
        ...seleccionConjunto,
        descripcion: true,
        grupos: { orderBy: [{ orden: 'asc' }, { id: 'asc' }], select: { id: true, nombre: true, orden: true, capacidadMaxima: true, capacidadMinima: true, integrantes: true, archivadoEn: true } },
        pertenencias: {
          orderBy: [{ fechaInicio: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            grupoId: true,
            matriculaId: true,
            fechaInicio: true,
            fechaFin: true,
            origen: true,
            causaFin: true,
            motivoInicio: true,
            motivoFin: true,
            estudiante: { select: { nombres: true, apellidos: true, correo: true } },
            registradoPor: { select: { nombres: true, apellidos: true } },
            finalizadoPor: { select: { nombres: true, apellidos: true } },
          },
        },
      },
    });
    if (!conjuntos.length) return [];
    const matriculas = await db.matricula.findMany({
      where: { convocatoriaId, estado: matriculasVisibles(estadoDeCurso(estado)) },
      select: { id: true, estudiante: { select: { nombres: true, apellidos: true, correo: true } } },
    });
    return conjuntos.map((c) => {
      const vigentes = c.pertenencias.filter((p) => !p.fechaFin);
      const ubicados = new Set(vigentes.map((p) => p.matriculaId));
      const nombreGrupo = new Map(c.grupos.map((g) => [g.id, g.nombre]));
      return {
        id: c.id,
        asignaturaId: c.asignaturaId,
        nombre: c.nombre,
        descripcion: c.descripcion,
        modo: c.modo,
        inscripcionAbierta: c.inscripcionAbierta,
        fechaLimiteInscripcion: c.fechaLimiteInscripcion ? deFecha(c.fechaLimiteInscripcion) : null,
        inscripcionVencida: inscripcionVencida(c.fechaLimiteInscripcion),
        archivado: !!c.archivadoEn,
        archivadoEn: c.archivadoEn ? c.archivadoEn.toISOString() : null,
        grupos: c.grupos.map((g) => {
          const integrantes = vigentes
            .filter((p) => p.grupoId === g.id)
            .map((p) => ({ pertenenciaId: p.id, matriculaId: p.matriculaId, ...p.estudiante, desde: p.fechaInicio.toISOString(), origen: p.origen, motivo: p.motivoInicio }))
            .sort(porNombre);
          return {
            id: g.id,
            nombre: g.nombre,
            orden: g.orden,
            capacidadMaxima: g.capacidadMaxima,
            capacidadMinima: g.capacidadMinima,
            totalIntegrantes: g.integrantes,
            plazasLibres: Math.max(g.capacidadMaxima - g.integrantes, 0),
            porDebajoDelMinimo: !g.archivadoEn && g.capacidadMinima !== null && g.integrantes < g.capacidadMinima,
            integrantes,
            archivado: !!g.archivadoEn,
            archivadoEn: g.archivadoEn ? g.archivadoEn.toISOString() : null,
          };
        }),
        sinGrupo: matriculas
          .filter((m) => !ubicados.has(m.id))
          .map((m) => ({ matriculaId: m.id, ...m.estudiante }))
          .sort(porNombre),
        historial: c.pertenencias
          .filter((p): p is typeof p & { fechaFin: Date; causaFin: CausaFinPertenencia } => !!p.fechaFin && !!p.causaFin)
          .sort((a, b) => b.fechaFin.getTime() - a.fechaFin.getTime() || b.id.localeCompare(a.id))
          .map((p) => ({
            id: p.id,
            grupoId: p.grupoId,
            grupo: nombreGrupo.get(p.grupoId) ?? '',
            matriculaId: p.matriculaId,
            ...p.estudiante,
            desde: p.fechaInicio.toISOString(),
            hasta: p.fechaFin.toISOString(),
            origen: p.origen,
            causaFin: p.causaFin,
            motivoInicio: p.motivoInicio,
            motivoFin: p.motivoFin,
            registradoPor: persona(p.registradoPor),
            finalizadoPor: p.finalizadoPor ? persona(p.finalizadoPor) : null,
          })),
      };
    });
  }

  /** Grupos del conjunto nuevo: los indicados, o «Grupo 1…N» con la misma capacidad. Validados y sin nombres repetidos (D-120). */
  private gruposIniciales(dto: CrearConjuntoDto) {
    let base: { nombre: string; capacidadMaxima: number; capacidadMinima: number | null; orden: number }[];
    if (dto.grupos?.length) {
      base = dto.grupos.map((g, i) => ({
        nombre: g.nombre ? nombreDe(g.nombre) : `Grupo ${i + 1}`,
        capacidadMaxima: g.capacidadMaxima,
        capacidadMinima: validarCapacidad(g.capacidadMaxima, g.capacidadMinima),
        orden: i + 1,
      }));
    } else if (dto.cantidadGrupos && dto.capacidadMaxima) {
      const minima = validarCapacidad(dto.capacidadMaxima, dto.capacidadMinima);
      base = Array.from({ length: dto.cantidadGrupos }, (_, i) => ({ nombre: `Grupo ${i + 1}`, capacidadMaxima: dto.capacidadMaxima!, capacidadMinima: minima, orden: i + 1 }));
    } else {
      throw solicitudIncorrecta('grupos-requeridos', 'Indica los grupos, o la cantidad de grupos y su capacidad máxima.');
    }
    const vistos = new Set<string>();
    for (const g of base) {
      const clave = g.nombre.toLowerCase();
      if (vistos.has(clave)) throw solicitudIncorrecta('nombre-duplicado', `Hay dos grupos llamados «${g.nombre}».`);
      vistos.add(clave);
    }
    return base;
  }

  /**
   * Módulo 14 (D-122, D-300): aviso al estudiante cuando el tutor lo asigna, mueve o quita de un grupo. Una clave por hecho (la pertenencia
   * creada o terminada); sin motivo ni nombre del grupo en el evento (D-297). Unirse por cuenta propia no avisa.
   */
  private avisarCambioDeGrupo(tx: Tx, hecho: 'asignado' | 'movido' | 'quitado', pertenenciaId: string, matriculaId: string): Promise<void> {
    return this.notificaciones.emitir({ tipo: 'grupo_cambiado', claveEvento: `grupo.${hecho}:${pertenenciaId}`, recurso: 'pertenencia_grupo', recursoId: pertenenciaId, datos: { matriculaId } }, tx);
  }

  private crearPertenencia(
    tx: Tx,
    d: { grupoId: string; conjuntoId: string; matriculaId: string; estudianteId: string; origen: OrigenPertenencia; motivoInicio: string | null; registradoPorId: string; fechaInicio?: Date },
  ) {
    return this.conCapacidad(() => tx.pertenenciaGrupo.create({ data: { ...d, fechaInicio: d.fechaInicio ?? new Date() }, select: { id: true } }));
  }

  /** Con el conjunto bloqueado, los integrantes solo pueden bajar: esta lectura es exacta para subir (D-106, D-113). */
  private async exigirPlaza(tx: Tx, grupoId: string): Promise<void> {
    const g = (await bloquearGrupos(tx, [grupoId])).get(grupoId);
    if (!g) throw noEncontrado('El grupo no existe.');
    if (g.integrantes >= g.capacidadMaxima) throw this.grupoLleno();
  }

  /** Respaldo de la base: «uno por conjunto» (23505 → P2002) y capacidad (23514). */
  private async conCapacidad<T>(operacion: () => Promise<T>): Promise<T> {
    try {
      return await operacion();
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw conflicto('ya-en-grupo', 'El estudiante ya está en un grupo de este conjunto.');
      if (esViolacionDeCapacidad(error)) throw this.grupoLleno();
      if (esMatriculaNoVigente(error)) throw conflicto('matricula-no-vigente', 'Solo se ubica a estudiantes con matrícula vigente.');
      throw error;
    }
  }

  /** D-120: nombre único sin distinguir mayúsculas (P2002 → 409). */
  private async conNombreUnico<T>(operacion: () => Promise<T>, que: 'conjunto' | 'grupo'): Promise<T> {
    try {
      return await operacion();
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw conflicto('nombre-duplicado', que === 'conjunto' ? 'Ya existe un conjunto con ese nombre en la asignatura.' : 'Ya existe un grupo con ese nombre en el conjunto.');
      }
      throw error;
    }
  }

  private conjuntoArchivado() {
    return conflicto('conjunto-archivado', 'El conjunto está archivado: restáuralo para usarlo.');
  }

  private grupoArchivado() {
    return conflicto('grupo-archivado', 'El grupo está archivado: restáuralo para usarlo.');
  }

  private grupoLleno() {
    return conflicto('grupo-lleno', 'El grupo ya alcanzó su capacidad máxima.');
  }

  private conHistorial(error: string, mensaje: string) {
    return conflicto(error, mensaje);
  }

  private pertenenciaCambiada() {
    return conflicto('pertenencia-cambiada', 'La pertenencia cambió mientras tanto. Vuelve a cargar los grupos.');
  }

  private soloLectura(estado: EstadoConvocatoria) {
    const etiqueta = ETIQUETA_ESTADO_CURSO[estadoDeCurso(estado)];
    return conflicto('grupos-solo-lectura', `Con el curso en estado «${etiqueta}» los grupos son de solo lectura.`);
  }
}

function resumenDeCurso(id: string, nombre: string, estadoConvocatoria: EstadoConvocatoria): CursoResumenGrupos {
  const estado = estadoDeCurso(estadoConvocatoria);
  return { id, nombre, estado, estadoEtiqueta: ETIQUETA_ESTADO_CURSO[estado] };
}

import { ConflictException, Injectable } from '@nestjs/common';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { tutorAlcanzaAsignatura } from '../cursos/alcance-tutor.js';
import { ETIQUETA_ESTADO_CURSO, estadoDeCurso } from '../cursos/estado.js';
import { leerEstadoBloqueando } from '../cursos/estructura.js';
import { Prisma, type EstadoConvocatoria } from '../generated/prisma/client.js';
import { conflicto, noEncontrado, solicitudIncorrecta, textoOpcional } from '../institucional/comun.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { recalcularRiesgo } from '../riesgo/recalcular.js';
import type { CrearPonderacionDto, EditarPonderacionDto } from './dto.js';
import { asignaturaCongelada } from './congelada.js';
import type { Actor } from './plantillas.service.js';
import { comprobarAsignacion, planCompleto, puntosValidos, resumirCategoria, sumarPuntos, type ResumenCategoria } from './reglas.js';

type Tx = Prisma.TransactionClient;

/** Quién actúa: el tutor se limita a su alcance; el administrador ve y asigna plantilla en cualquier asignatura. */
export type Quien = { tipo: 'tutor'; usuarioId: string } | { tipo: 'admin' };

const OPCIONES_TX = { timeout: 15_000 };
const MENSAJE_ASIGNATURA = 'La asignatura no existe.';
const MENSAJE_PONDERACION = 'La ponderación no existe.';

/**
 * Plan de calificación y ponderaciones (§12.2, §19 punto 7; D-263…D-267, D-272). Estados del curso: se escribe con el curso En preparación,
 * En curso o Finalizado (la invalidación de evaluaciones, D-250, también se puede hacer Finalizado y libera puntos que el tutor debe poder
 * reasignar antes del cierre). Suspendido es solo lectura (409) y Cancelado no existe para el tutor (404).
 */
@Injectable()
export class PlanesCalificacionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
  ) {}

  // ------------------------------------------------------------------ lectura

  async ver(quien: Quien, asignaturaId: string) {
    return this.prisma.$transaction(async (tx) => {
      const a = await tx.asignatura.findUnique({ where: { id: asignaturaId }, select: { curso: { select: { convocatoria: { select: { estado: true } } } } } });
      if (!a) throw noEncontrado(MENSAJE_ASIGNATURA);
      if (quien.tipo === 'tutor' && (a.curso.convocatoria.estado === 'cancelada' || !(await tutorAlcanzaAsignatura(tx, quien.usuarioId, asignaturaId)))) {
        throw noEncontrado(MENSAJE_ASIGNATURA);
      }
      return vistaPlan(tx, quien, asignaturaId);
    });
  }

  // ------------------------------------------------------------------ plantilla del plan (D-264)

  /**
   * Asigna la plantilla (copia sus categorías, D-263) o la cambia mientras no haya ponderaciones vigentes. Solo plantillas activas. Las
   * categorías anteriores se conservan como reemplazadas porque las ponderaciones retiradas las referencian.
   */
  async asignarPlantilla(actor: Actor, quien: Quien, asignaturaId: string, plantillaId: string) {
    return this.prisma.$transaction(async (tx) => {
      await exigirEscritura(tx, quien, asignaturaId, MENSAJE_ASIGNATURA);
      await tx.$queryRaw`SELECT 1 FROM plantillas_calificacion WHERE id = ${plantillaId} FOR SHARE`;
      const plantilla = await tx.plantillaCalificacion.findUnique({ where: { id: plantillaId }, include: { categorias: { orderBy: [{ orden: 'asc' }, { creadoEn: 'asc' }] } } });
      if (!plantilla) throw noEncontrado('La plantilla no existe.');
      if (plantilla.estado !== 'activa') throw conflicto('plantilla-inactiva', 'Solo se puede asignar una plantilla activa.');
      const existente = await tx.planCalificacion.findUnique({ where: { asignaturaId }, select: { id: true } });
      if (existente) await bloquearPlan(tx, existente.id);
      await asignaturaCongelada(tx, asignaturaId);
      const previo = existente
        ? await tx.planCalificacion.findUniqueOrThrow({ where: { id: existente.id }, select: { id: true, plantillaId: true, versionPlantilla: true, plantilla: { select: { nombre: true } } } })
        : null;
      if (previo) {
        const vigentes = await tx.ponderacion.count({ where: { planId: previo.id, retiradaEn: null } });
        if (vigentes > 0) throw conflicto('plan-con-ponderaciones', 'El plan ya tiene ponderaciones vigentes: retíralas antes de cambiar de plantilla.');
        if (previo.plantillaId === plantilla.id && previo.versionPlantilla === plantilla.version) {
          throw conflicto('plan-sin-cambios', 'El plan ya usa esta plantilla en su versión actual.');
        }
      }
      const categorias = plantilla.categorias.map((c, orden) => ({ nombre: c.nombre, puntos: c.puntos, orden }));
      let planId: string;
      if (previo) {
        planId = previo.id;
        await tx.categoriaPlan.updateMany({ where: { planId, reemplazadaEn: null }, data: { reemplazadaEn: new Date() } });
        await tx.planCalificacion.update({ where: { id: planId }, data: { plantillaId: plantilla.id, versionPlantilla: plantilla.version } });
        await tx.categoriaPlan.createMany({ data: categorias.map((c) => ({ ...c, planId })) });
      } else {
        const creado = await tx.planCalificacion
          .create({ data: { asignaturaId, plantillaId: plantilla.id, versionPlantilla: plantilla.version, creadoPorId: actor.id, categorias: { create: categorias } }, select: { id: true } })
          .catch((e: unknown) => {
            if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw conflicto('plan-ya-asignado', 'La asignatura ya tiene un plan: recarga la página.');
            throw e;
          });
        planId = creado.id;
      }
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'plan.plantilla_asignada',
          recurso: 'plan_calificacion',
          recursoId: planId,
          valorAnterior: previo ? { plantillaId: previo.plantillaId, plantilla: previo.plantilla.nombre, version: previo.versionPlantilla } : undefined,
          valorNuevo: {
            asignaturaId,
            plantillaId: plantilla.id,
            plantilla: plantilla.nombre,
            version: plantilla.version,
            categorias: categorias.map((c) => ({ nombre: c.nombre, puntos: c.puntos.toFixed(2) })),
          },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      return vistaPlan(tx, quien, asignaturaId);
    }, OPCIONES_TX);
  }

  // ------------------------------------------------------------------ ponderaciones (D-265, D-266, D-272)

  async crearPonderacion(actor: Actor, asignaturaId: string, dto: CrearPonderacionDto) {
    if (!dto.actividadId === !dto.evaluacionId) {
      throw solicitudIncorrecta('un-solo-elemento', 'Una ponderación apunta a una actividad o a una evaluación, no a ambas ni a ninguna.');
    }
    const puntos = puntosDe(dto.puntos);
    const quien: Quien = { tipo: 'tutor', usuarioId: actor.id };
    return this.prisma.$transaction(async (tx) => {
      await exigirEscritura(tx, quien, asignaturaId, MENSAJE_ASIGNATURA);
      const plan = await tx.planCalificacion.findUnique({ where: { asignaturaId }, select: { id: true } });
      if (!plan) throw conflicto('sin-plan', 'Elige primero una plantilla de calificación para la asignatura.');
      await bloquearPlan(tx, plan.id);
      // Orden de bloqueos (congelada.ts): el elemento (evaluación FOR SHARE) antes que la asignatura.
      const elemento = await elementoDeAsignatura(tx, asignaturaId, dto.actividadId, dto.evaluacionId);
      await asignaturaCongelada(tx, asignaturaId);
      const categoria = await categoriaDelPlan(tx, plan.id, dto.categoriaPlanId);
      if (elemento.invalidada) throw conflicto('elemento-invalidado', 'Una evaluación invalidada no se pondera.');
      const ya = await tx.ponderacion.count({ where: { retiradaEn: null, ...(dto.actividadId ? { actividadId: dto.actividadId } : { evaluacionId: dto.evaluacionId }) } });
      if (ya > 0) throw conflicto('elemento-ya-ponderado', 'Ese elemento ya tiene una ponderación vigente: edítala o retírala.');
      const resumen = await resumenDeCategoria(tx, categoria.id, categoria.puntos);
      rechazarSiNoCabe(resumen, puntos);
      const creada = await tx.ponderacion.create({
        data: { planId: plan.id, categoriaPlanId: categoria.id, actividadId: dto.actividadId, evaluacionId: dto.evaluacionId, puntos, creadoPorId: actor.id },
        select: { id: true },
      });
      const despues = instantanea(categoria, elemento, puntos);
      await tx.versionPonderacion.create({ data: { ponderacionId: creada.id, version: 1, tipo: 'creada', cambiadoPorId: actor.id, despues } });
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'ponderacion.creada', recurso: 'ponderacion', recursoId: creada.id, valorNuevo: despues, direccionIp: actor.direccionIp },
        tx,
      );
      // D-398: crear o reasignar una ponderación cambia el plan (y con él el riesgo); el recálculo va en esta misma transacción.
      await recalcularRiesgo(tx, { asignaturaId });
      return { ponderacionId: creada.id, ...(await vistaPlan(tx, quien, asignaturaId)) };
    }, OPCIONES_TX);
  }

  /** Cambia los puntos y/o la categoría. Con calificaciones publicadas del elemento hace falta motivo (D-272). */
  async editarPonderacion(actor: Actor, ponderacionId: string, dto: EditarPonderacionDto) {
    const puntos = puntosDe(dto.puntos);
    const quien: Quien = { tipo: 'tutor', usuarioId: actor.id };
    return this.prisma.$transaction(async (tx) => {
      const { asignaturaId, planId } = await ubicar(tx, ponderacionId);
      await exigirEscritura(tx, quien, asignaturaId, MENSAJE_PONDERACION);
      await bloquearPlan(tx, planId);
      await asignaturaCongelada(tx, asignaturaId);
      const actual = await leerPonderacion(tx, ponderacionId);
      if (actual.retiradaEn) throw conflicto('ponderacion-retirada', 'La ponderación ya está retirada.');
      if (actual.evaluacion?.invalidadaEn) throw conflicto('elemento-invalidado', 'La evaluación está invalidada: solo se puede retirar su ponderación.');
      const destino = actual.categoriaPlanId === (dto.categoriaPlanId ?? actual.categoriaPlanId) ? actual.categoria : await categoriaDelPlan(tx, planId, dto.categoriaPlanId!);
      if (destino.reemplazadaEn) throw conflicto('categoria-reemplazada', 'La categoría ya no pertenece al plan vigente.');
      if (destino.id === actual.categoriaPlanId && puntos.equals(actual.puntos)) throw solicitudIncorrecta('sin-cambios', 'No hay cambios que guardar.');
      const motivo = exigirMotivo(dto.motivo, publicado(actual), 'Este elemento ya tiene calificaciones publicadas: escribe el motivo del cambio.');
      const resumen = await resumenDeCategoria(tx, destino.id, destino.puntos, ponderacionId);
      rechazarSiNoCabe(resumen, puntos);
      const elemento = elementoDe(actual);
      const antes = instantanea(actual.categoria, elemento, actual.puntos);
      const despues = instantanea(destino, elemento, puntos);
      const version = actual.version + 1;
      await tx.ponderacion.update({ where: { id: ponderacionId }, data: { puntos, categoriaPlanId: destino.id, version } });
      await tx.versionPonderacion.create({ data: { ponderacionId, version, tipo: 'modificada', cambiadoPorId: actor.id, motivo, antes, despues } });
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'ponderacion.modificada', recurso: 'ponderacion', recursoId: ponderacionId, valorAnterior: antes, valorNuevo: despues, motivo, direccionIp: actor.direccionIp },
        tx,
      );
      await recalcularRiesgo(tx, { asignaturaId });
      return { ponderacionId, ...(await vistaPlan(tx, quien, asignaturaId)) };
    }, OPCIONES_TX);
  }

  /** Retira la ponderación (no se borra: queda el historial). Sus puntos vuelven a estar disponibles. Motivo obligatorio como al editar. */
  async retirarPonderacion(actor: Actor, ponderacionId: string, motivoEntrada?: string) {
    const quien: Quien = { tipo: 'tutor', usuarioId: actor.id };
    return this.prisma.$transaction(async (tx) => {
      const { asignaturaId, planId } = await ubicar(tx, ponderacionId);
      await exigirEscritura(tx, quien, asignaturaId, MENSAJE_PONDERACION);
      await bloquearPlan(tx, planId);
      await asignaturaCongelada(tx, asignaturaId);
      const actual = await leerPonderacion(tx, ponderacionId);
      if (actual.retiradaEn) throw conflicto('ponderacion-retirada', 'La ponderación ya está retirada.');
      const motivo = exigirMotivo(motivoEntrada, publicado(actual), 'Este elemento ya tiene calificaciones publicadas: escribe el motivo del retiro.');
      const antes = instantanea(actual.categoria, elementoDe(actual), actual.puntos);
      const version = actual.version + 1;
      await tx.ponderacion.update({ where: { id: ponderacionId }, data: { retiradaEn: new Date(), retiradaPorId: actor.id, motivoRetiro: motivo, version } });
      await tx.versionPonderacion.create({ data: { ponderacionId, version, tipo: 'retirada', cambiadoPorId: actor.id, motivo, antes, despues: { ...antes, retirada: true } } });
      await this.auditoria.registrar(
        { actorId: actor.id, accion: 'ponderacion.retirada', recurso: 'ponderacion', recursoId: ponderacionId, valorAnterior: antes, valorNuevo: { ...antes, retirada: true }, motivo, direccionIp: actor.direccionIp },
        tx,
      );
      await recalcularRiesgo(tx, { asignaturaId });
      return { ponderacionId, ...(await vistaPlan(tx, quien, asignaturaId)) };
    }, OPCIONES_TX);
  }
}

// ==================================================================== ayudantes

/** El curso admite escribir el plan: En preparación, En curso o Finalizado. */
function admiteEscritura(estado: EstadoConvocatoria): boolean {
  const e = estadoDeCurso(estado);
  return e === 'en_preparacion' || e === 'en_curso' || e === 'finalizado';
}

/** Convocatoria FOR SHARE (primer bloqueo de toda escritura), alcance del tutor (404) y estado del curso (409 si es solo lectura). */
async function exigirEscritura(tx: Tx, quien: Quien, asignaturaId: string, mensaje: string): Promise<void> {
  const a = await tx.asignatura.findUnique({ where: { id: asignaturaId }, select: { curso: { select: { convocatoriaId: true } } } });
  if (!a) throw noEncontrado(mensaje);
  const estado = await leerEstadoBloqueando(tx, a.curso.convocatoriaId);
  if (quien.tipo === 'tutor' && (estado === 'cancelada' || !(await tutorAlcanzaAsignatura(tx, quien.usuarioId, asignaturaId)))) throw noEncontrado(mensaje);
  if (!admiteEscritura(estado)) {
    throw conflicto('plan-solo-lectura', `Con el curso en estado «${ETIQUETA_ESTADO_CURSO[estadoDeCurso(estado)]}» el plan de calificación es de solo lectura.`);
  }
}

async function bloquearPlan(tx: Tx, planId: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM planes_calificacion WHERE id = ${planId} FOR UPDATE`;
}

function puntosDe(valor: number): Prisma.Decimal {
  const puntos = new Prisma.Decimal(String(valor));
  if (!puntosValidos(puntos)) throw solicitudIncorrecta('puntos-invalidos', 'Los puntos deben ser mayores que 0, hasta 100 y con dos decimales como máximo.');
  return puntos;
}

async function ubicar(tx: Tx, ponderacionId: string): Promise<{ asignaturaId: string; planId: string }> {
  const p = await tx.ponderacion.findUnique({ where: { id: ponderacionId }, select: { planId: true, plan: { select: { asignaturaId: true } } } });
  if (!p) throw noEncontrado(MENSAJE_PONDERACION);
  return { asignaturaId: p.plan.asignaturaId, planId: p.planId };
}

const INCLUIR_PONDERACION = {
  categoria: true,
  actividad: { select: { id: true, titulo: true, estado: true, calificacionesPublicadasEn: true } },
  evaluacion: { select: { id: true, titulo: true, estado: true, calificacionesPublicadasEn: true, invalidadaEn: true } },
} satisfies Prisma.PonderacionInclude;

async function leerPonderacion(tx: Tx, id: string) {
  const p = await tx.ponderacion.findUnique({ where: { id }, include: INCLUIR_PONDERACION });
  if (!p) throw noEncontrado(MENSAJE_PONDERACION);
  return p;
}
type PonderacionLeida = Awaited<ReturnType<typeof leerPonderacion>>;

function publicado(p: PonderacionLeida): boolean {
  return !!(p.actividad?.calificacionesPublicadasEn ?? p.evaluacion?.calificacionesPublicadasEn);
}

function elementoDe(p: PonderacionLeida) {
  return p.actividad ? { tipo: 'actividad' as const, id: p.actividad.id, titulo: p.actividad.titulo } : { tipo: 'evaluacion' as const, id: p.evaluacion!.id, titulo: p.evaluacion!.titulo };
}

/** D-272: con calificaciones publicadas el motivo es obligatorio (3 a 2000 caracteres); si no, es opcional. */
function exigirMotivo(entrada: string | undefined, obligatorio: boolean, mensaje: string): string | null {
  const motivo = textoOpcional(entrada) ?? null;
  if (motivo && (motivo.length < 3 || motivo.length > 2000)) throw solicitudIncorrecta('motivo-invalido', 'El motivo debe tener de 3 a 2000 caracteres.');
  if (obligatorio && !motivo) throw solicitudIncorrecta('motivo-obligatorio', mensaje);
  return motivo;
}

async function categoriaDelPlan(tx: Tx, planId: string, categoriaPlanId: string) {
  const categoria = await tx.categoriaPlan.findFirst({ where: { id: categoriaPlanId, planId, reemplazadaEn: null } });
  if (!categoria) throw solicitudIncorrecta('categoria-invalida', 'La categoría no pertenece al plan de la asignatura.');
  return categoria;
}

/** Actividad o evaluación de ESTA asignatura (si es de otra, o no existe, es `elemento-ajeno`). La evaluación se bloquea FOR SHARE: no se invalida a medias. */
async function elementoDeAsignatura(tx: Tx, asignaturaId: string, actividadId?: string, evaluacionId?: string) {
  if (actividadId) {
    const a = await tx.actividad.findFirst({ where: { id: actividadId, asignaturaId }, select: { id: true, titulo: true } });
    if (!a) throw solicitudIncorrecta('elemento-ajeno', 'La actividad no existe en esta asignatura.');
    return { tipo: 'actividad' as const, id: a.id, titulo: a.titulo, invalidada: false };
  }
  await tx.$queryRaw`SELECT 1 FROM evaluaciones WHERE id = ${evaluacionId!} FOR SHARE`;
  const e = await tx.evaluacion.findFirst({ where: { id: evaluacionId, asignaturaId }, select: { id: true, titulo: true, invalidadaEn: true } });
  if (!e) throw solicitudIncorrecta('elemento-ajeno', 'La evaluación no existe en esta asignatura.');
  return { tipo: 'evaluacion' as const, id: e.id, titulo: e.titulo, invalidada: !!e.invalidadaEn };
}

/** Resumen de la categoría con sus ponderaciones vigentes (la invalidación se lee de la evaluación). `excluirId`: la ponderación que se edita. */
async function resumenDeCategoria(tx: Tx, categoriaId: string, puntos: Prisma.Decimal, excluirId?: string): Promise<ResumenCategoria> {
  const filas = await tx.ponderacion.findMany({
    where: { categoriaPlanId: categoriaId, retiradaEn: null, ...(excluirId ? { id: { not: excluirId } } : {}) },
    select: { puntos: true, evaluacion: { select: { invalidadaEn: true } } },
  });
  return resumirCategoria(puntos, filas.map((f) => ({ puntos: f.puntos, invalidada: !!f.evaluacion?.invalidadaEn })));
}

function rechazarSiNoCabe(resumen: ResumenCategoria, puntos: Prisma.Decimal): void {
  const error = comprobarAsignacion(resumen.disponibles, puntos);
  if (!error) return;
  const mensaje =
    error.error === 'categoria-agotada'
      ? `La categoría ya usó sus ${resumen.puntos.toFixed(2)} puntos: no queda nada por asignar.`
      : `La categoría solo tiene ${error.disponibles.toFixed(2)} puntos disponibles y se piden ${puntos.toFixed(2)}.`;
  throw new ConflictException({
    error: error.error,
    mensaje,
    puntosCategoria: resumen.puntos.toFixed(2),
    usados: resumen.usados.toFixed(2),
    disponibles: error.disponibles.toFixed(2),
    solicitados: puntos.toFixed(2),
  });
}

function instantanea(categoria: { id: string; nombre: string }, elemento: { tipo: string; id: string; titulo: string }, puntos: Prisma.Decimal) {
  return { categoriaPlanId: categoria.id, categoria: categoria.nombre, elemento: { tipo: elemento.tipo, id: elemento.id, titulo: elemento.titulo }, puntos: puntos.toFixed(2) };
}

// ==================================================================== vista

const f2 = (d: Prisma.Decimal) => d.toFixed(2);

/** Contenido del plan para el tutor (editable) y el administrador (solo lectura de ponderaciones). D-267: incluye lo que falta por ponderar. */
export async function vistaPlan(tx: Tx, quien: Quien, asignaturaId: string) {
  const asignatura = await tx.asignatura.findUniqueOrThrow({
    where: { id: asignaturaId },
    select: {
      id: true,
      nombre: true,
      curso: { select: { id: true, nombre: true, convocatoria: { select: { estado: true } } } },
      plan: {
        select: {
          id: true,
          versionPlantilla: true,
          creadoEn: true,
          plantilla: { select: { id: true, nombre: true, version: true } },
          categorias: { where: { reemplazadaEn: null }, orderBy: [{ orden: 'asc' }, { creadoEn: 'asc' }] },
          ponderaciones: { where: { retiradaEn: null }, orderBy: { creadoEn: 'asc' }, include: INCLUIR_PONDERACION },
        },
      },
    },
  });
  const estado = estadoDeCurso(asignatura.curso.convocatoria.estado);
  const escribible = admiteEscritura(asignatura.curso.convocatoria.estado);
  const plan = asignatura.plan;

  const categorias = (plan?.categorias ?? []).map((c) => {
    const propias = plan!.ponderaciones.filter((p) => p.categoriaPlanId === c.id);
    const resumen = resumirCategoria(c.puntos, propias.map((p) => ({ puntos: p.puntos, invalidada: !!p.evaluacion?.invalidadaEn })));
    return { c, propias, resumen };
  });
  const vigentes = plan?.ponderaciones.length ?? 0;
  const cambiarPlantilla = escribible && vigentes === 0;

  const [actividades, evaluaciones, plantillas] = await Promise.all([
    tx.actividad.findMany({
      where: { asignaturaId, ponderaciones: { none: { retiradaEn: null } } },
      orderBy: [{ fechaVencimiento: 'asc' }, { creadoEn: 'asc' }],
      select: { id: true, titulo: true, estado: true, calificacionesPublicadasEn: true },
    }),
    tx.evaluacion.findMany({
      where: { asignaturaId, invalidadaEn: null, ponderaciones: { none: { retiradaEn: null } } },
      orderBy: [{ fechaApertura: 'asc' }, { creadoEn: 'asc' }],
      select: { id: true, titulo: true, estado: true, calificacionesPublicadasEn: true, sustituyeAId: true },
    }),
    cambiarPlantilla
      ? tx.plantillaCalificacion.findMany({ where: { estado: 'activa' }, orderBy: { nombre: 'asc' }, include: { categorias: { orderBy: [{ orden: 'asc' }, { creadoEn: 'asc' }] } } })
      : Promise.resolve([]),
  ]);

  // D-266: la sustituta propone la categoría y los puntos de la ponderación de la invalidada (la vigente o, si se retiró, la más reciente).
  const idsInvalidadas = evaluaciones.flatMap((e) => (e.sustituyeAId ? [e.sustituyeAId] : []));
  const previas = plan && idsInvalidadas.length
    ? await tx.ponderacion.findMany({ where: { planId: plan.id, evaluacionId: { in: idsInvalidadas } }, orderBy: { creadoEn: 'desc' } })
    : [];
  const categoriasVigentes = new Map(categorias.map(({ c }) => [c.id, c]));
  const propuestaDe = (invalidadaId: string | null) => {
    if (!invalidadaId) return undefined;
    const deElla = previas.filter((p) => p.evaluacionId === invalidadaId);
    const p = deElla.find((x) => !x.retiradaEn) ?? deElla[0];
    const categoria = p ? categoriasVigentes.get(p.categoriaPlanId) : undefined;
    return p && categoria ? { categoriaPlanId: p.categoriaPlanId, categoria: categoria.nombre, puntos: f2(p.puntos) } : undefined;
  };

  const sinPonderar = [
    ...actividades.map((a) => ({ tipo: 'actividad' as const, id: a.id, titulo: a.titulo, estado: a.estado, invalidada: false, calificacionesPublicadas: !!a.calificacionesPublicadasEn })),
    ...evaluaciones.map((e) => {
      const propuesta = propuestaDe(e.sustituyeAId);
      return {
        tipo: 'evaluacion' as const,
        id: e.id,
        titulo: e.titulo,
        estado: e.estado,
        invalidada: false,
        calificacionesPublicadas: !!e.calificacionesPublicadasEn,
        ...(propuesta ? { propuesta } : {}),
      };
    }),
  ];

  const resumenes = categorias.map((x) => x.resumen);
  return {
    asignatura: { id: asignatura.id, nombre: asignatura.nombre, cursoId: asignatura.curso.id, curso: asignatura.curso.nombre, estadoCurso: estado },
    plan: plan
      ? {
          id: plan.id,
          plantilla: { id: plan.plantilla.id, nombre: plan.plantilla.nombre, versionActual: plan.plantilla.version },
          versionPlantilla: plan.versionPlantilla,
          totalPuntos: f2(sumarPuntos(categorias.map((x) => x.c.puntos))),
          usados: f2(sumarPuntos(resumenes.map((r) => r.usados))),
          disponibles: f2(sumarPuntos(resumenes.map((r) => r.disponibles))),
          liberados: f2(sumarPuntos(resumenes.map((r) => r.liberados))),
          completo: planCompleto(resumenes),
          categorias: categorias.map(({ c, propias, resumen }) => ({
            id: c.id,
            nombre: c.nombre,
            puntos: f2(c.puntos),
            orden: c.orden,
            usados: f2(resumen.usados),
            disponibles: f2(resumen.disponibles),
            liberados: f2(resumen.liberados),
            liberadosPendientes: f2(resumen.liberadosPendientes),
            ponderaciones: propias.map((p) => {
              const el = p.actividad
                ? { tipo: 'actividad' as const, id: p.actividad.id, titulo: p.actividad.titulo, estado: p.actividad.estado, invalidada: false, calificacionesPublicadas: !!p.actividad.calificacionesPublicadasEn }
                : { tipo: 'evaluacion' as const, id: p.evaluacion!.id, titulo: p.evaluacion!.titulo, estado: p.evaluacion!.estado, invalidada: !!p.evaluacion!.invalidadaEn, calificacionesPublicadas: !!p.evaluacion!.calificacionesPublicadasEn };
              return { id: p.id, categoriaPlanId: p.categoriaPlanId, puntos: f2(p.puntos), version: p.version, liberada: el.invalidada, elemento: el, creadoEn: p.creadoEn, actualizadoEn: p.actualizadoEn };
            }),
          })),
        }
      : null,
    elementosSinPonderar: sinPonderar,
    plantillasDisponibles: plantillas.map((p) => ({
      id: p.id,
      nombre: p.nombre,
      version: p.version,
      totalPuntos: f2(sumarPuntos(p.categorias.map((c) => c.puntos))),
      categorias: p.categorias.map((c) => ({ nombre: c.nombre, puntos: f2(c.puntos) })),
    })),
    permisos: { ponderar: quien.tipo === 'tutor' && escribible && !!plan, cambiarPlantilla },
  };
}

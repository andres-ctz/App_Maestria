import { ConflictException, HttpException, Injectable } from '@nestjs/common';
import { AuditoriaService } from '../auditoria/auditoria.service.js';
import { notaMinimaPara } from '../comun/calificacion.js';
import { tutorAlcanzaAsignatura } from '../cursos/alcance-tutor.js';
import { ETIQUETA_ESTADO_CURSO, estadoDeCurso } from '../cursos/estado.js';
import { leerEstadoBloqueando } from '../cursos/estructura.js';
import { Prisma, type EstadoConvocatoria } from '../generated/prisma/client.js';
import { conflicto, noEncontrado, solicitudIncorrecta, textoOpcional } from '../institucional/comun.js';
import { NotificacionesService } from '../notificaciones/notificaciones.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { recalcularRiesgo } from '../riesgo/recalcular.js';
import { CalculoCalificacionesService } from './calculo.service.js';
import { vistaPlan, type Quien } from './planes.service.js';
import type { Actor } from './plantillas.service.js';

type Tx = Prisma.TransactionClient;

const OPCIONES_TX = { timeout: 30_000 };
const MENSAJE_ASIGNATURA = 'La asignatura no existe.';
const ESTADOS_VIGENTES = ['cerrado', 'publicado'] as const;

const INCLUIR_CIERRE = {
  cerradoPor: { select: { id: true, nombres: true, apellidos: true } },
  reabiertoPor: { select: { id: true, nombres: true, apellidos: true } },
  publicadoPor: { select: { id: true, nombres: true, apellidos: true } },
  resultados: { select: { matriculaId: true, notaFinal: true, aprobado: true, detalle: true, matricula: { select: { estudiante: { select: { nombres: true, apellidos: true, correo: true } } } } } },
} satisfies Prisma.CierreCalificacionInclude;

type CierreLeido = Prisma.CierreCalificacionGetPayload<{ include: typeof INCLUIR_CIERRE }>;

/**
 * Cierre, reapertura y versiones de las calificaciones de una asignatura (§12.5, §12.7; D-262, D-166, D-269). El cierre congela la asignatura
 * (`asignaturaCongelada`). Orden de bloqueos: convocatoria FOR SHARE → plan FOR UPDATE → asignatura FOR NO KEY UPDATE → cierre FOR UPDATE; las
 * escrituras que congela el cierre toman la asignatura FOR SHARE al final de sus propios bloqueos, así que no hay ciclos.
 */
@Injectable()
export class CierresCalificacionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly calculo: CalculoCalificacionesService,
    private readonly notificaciones: NotificacionesService = new NotificacionesService(prisma),
  ) {}

  // ------------------------------------------------------------------ cerrar

  /** Cierra una asignatura: recalcula con las precondiciones y guarda la versión y la nota final de cada matrícula. */
  async cerrar(actor: Actor, asignaturaId: string, ahoraEntrada?: Date) {
    const admin: Quien = { tipo: 'admin' };
    return this.prisma.$transaction(async (tx) => {
      const { convocatoriaId } = await bloquear(tx, asignaturaId);
      const ahora = ahoraEntrada ?? new Date(); // M3: se toma después de los bloqueos
      const vigente = await tx.cierreCalificacion.findFirst({ where: { asignaturaId, estado: { in: [...ESTADOS_VIGENTES] } }, select: { numero: true } });
      if (vigente) throw conflicto('ya-cerrada', `La asignatura ya tiene un cierre vigente (versión ${vigente.numero}): reábrelo para cerrar de nuevo.`);

      // M7: las matrículas que cuentan no cambian de estado mientras se calcula y se guarda (orden por id: sin ciclos entre cierres).
      await tx.$queryRaw`SELECT id FROM matriculas WHERE convocatoria_id = ${convocatoriaId} AND estado IN ('vigente', 'finalizada') ORDER BY id FOR SHARE`;
      const vista = await this.calculo.calcular(tx, admin, asignaturaId, ahora);
      if (!vista.precondiciones.puedeCerrar) {
        throw new ConflictException({ error: 'no-se-puede-cerrar', mensaje: 'La asignatura no cumple las condiciones de cierre.', motivos: vista.precondiciones.motivos });
      }
      // D-276: sin estudiantes vigentes ni finalizados no hay nada que cerrar.
      if (!vista.estudiantes.length) throw conflicto('sin-estudiantes', 'La asignatura no tiene estudiantes vigentes ni finalizados: no hay calificaciones que cerrar.');
      const sinNota = vista.estudiantes.filter((e) => e.notaProvisional === null);
      if (sinNota.length) {
        throw new ConflictException({
          error: 'no-se-puede-cerrar',
          mensaje: 'Hay estudiantes sin nota final.',
          motivos: [{ codigo: 'estudiantes-sin-nota', texto: 'Hay estudiantes sin nota final.', cantidad: sinNota.length, elementos: [] }],
        });
      }
      const plan = (await vistaPlan(tx, admin, asignaturaId)).plan!;
      const notaMinima = notaMinimaPara(asignaturaId);
      const ultimo = await tx.cierreCalificacion.aggregate({ where: { asignaturaId }, _max: { numero: true } });
      const numero = (ultimo._max.numero ?? 0) + 1;
      const foto = {
        plan: {
          plantilla: plan.plantilla,
          versionPlantilla: plan.versionPlantilla,
          totalPuntos: plan.totalPuntos,
          categorias: plan.categorias.map((c) => ({
            id: c.id,
            nombre: c.nombre,
            puntos: c.puntos,
            ponderaciones: c.ponderaciones.map((p) => ({ id: p.id, puntos: p.puntos, version: p.version, elemento: { tipo: p.elemento.tipo, id: p.elemento.id, titulo: p.elemento.titulo } })),
          })),
        },
        elementos: vista.elementos,
      };
      const creado = await tx.cierreCalificacion
        .create({ data: { asignaturaId, numero, cerradoPorId: actor.id, notaMinima, foto: foto as unknown as Prisma.InputJsonValue }, select: { id: true } })
        .catch((e: unknown) => {
          if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw conflicto('ya-cerrada', 'La asignatura ya tiene un cierre vigente: recarga la página.');
          throw e;
        });
      await tx.resultadoCierre.createMany({
        data: vista.estudiantes.map((e) => ({
          cierreId: creado.id,
          matriculaId: e.matriculaId,
          notaFinal: e.notaProvisional!,
          aprobado: e.aprobado === true,
          detalle: { elementos: e.elementos, sumaAportes: e.sumaAportes } as unknown as Prisma.InputJsonValue,
        })),
      });
      const aprobados = vista.estudiantes.filter((e) => e.aprobado === true).length;
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'calificaciones.cerradas',
          recurso: 'cierre_calificacion',
          recursoId: creado.id,
          valorNuevo: { asignaturaId, numero, notaMinima, estudiantes: vista.estudiantes.length, aprobados, reprobados: vista.estudiantes.length - aprobados },
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      return vistaCierre(await tx.cierreCalificacion.findUniqueOrThrow({ where: { id: creado.id }, include: INCLUIR_CIERRE }));
    }, OPCIONES_TX);
  }

  /** D-262: intenta cerrar cada asignatura del curso, cada una en su transacción; devuelve por asignatura «cerrado» o sus motivos. */
  async cerrarCurso(actor: Actor, cursoId: string, ahora?: Date) {
    const curso = await this.prisma.curso.findUnique({ where: { id: cursoId }, select: { id: true, nombre: true, asignaturas: { orderBy: [{ orden: 'asc' }, { nombre: 'asc' }], select: { id: true, nombre: true } } } });
    if (!curso) throw noEncontrado('El curso no existe.');
    const resultados: Array<{ asignaturaId: string; asignatura: string } & (
      | { estado: 'cerrado'; cierre: { id: string; numero: number } }
      | { estado: 'no-cerrado'; error: string; mensaje: string; motivos: unknown[] }
    )> = [];
    for (const a of curso.asignaturas) {
      try {
        const cierre = await this.cerrar(actor, a.id, ahora);
        resultados.push({ asignaturaId: a.id, asignatura: a.nombre, estado: 'cerrado', cierre: { id: cierre.id, numero: cierre.numero } });
      } catch (error) {
        if (!(error instanceof HttpException)) throw error;
        const cuerpo = error.getResponse() as { error?: string; mensaje?: string; motivos?: unknown[] };
        resultados.push({ asignaturaId: a.id, asignatura: a.nombre, estado: 'no-cerrado', error: cuerpo.error ?? 'error', mensaje: cuerpo.mensaje ?? error.message, motivos: cuerpo.motivos ?? [] });
      }
    }
    return { cursoId: curso.id, curso: curso.nombre, cerradas: resultados.filter((r) => r.estado === 'cerrado').length, noCerradas: resultados.filter((r) => r.estado === 'no-cerrado').length, resultados };
  }

  // ------------------------------------------------------------------ reabrir

  /** §12.5: solo un cierre en estado «cerrado» (no publicado), con motivo. La versión queda de solo lectura; no se avisa al tutor. */
  async reabrir(actor: Actor, cierreId: string, motivoEntrada: string | undefined) {
    const motivo = textoOpcional(motivoEntrada);
    if (!motivo) throw solicitudIncorrecta('motivo-obligatorio', 'Escribe el motivo de la reapertura.');
    if (motivo.length < 3 || motivo.length > 2000) throw solicitudIncorrecta('motivo-invalido', 'El motivo debe tener de 3 a 2000 caracteres.');
    return this.prisma.$transaction(async (tx) => {
      const previo = await tx.cierreCalificacion.findUnique({ where: { id: cierreId }, select: { asignaturaId: true } });
      if (!previo) throw noEncontrado('El cierre no existe.');
      const { estado } = await bloquear(tx, previo.asignaturaId);
      await tx.$queryRaw`SELECT id FROM cierres_calificacion WHERE id = ${cierreId} FOR UPDATE`;
      const c = await tx.cierreCalificacion.findUniqueOrThrow({ where: { id: cierreId }, select: { estado: true, numero: true } });
      if (c.estado === 'publicado') throw conflicto('cierre-publicado', 'Un cierre publicado no se reabre.');
      if (c.estado !== 'cerrado') throw conflicto('cierre-no-vigente', 'Ese cierre ya fue reabierto.');
      exigirCursoAdmite(estado, 'reabrir');
      await tx.cierreCalificacion.update({ where: { id: cierreId }, data: { estado: 'reabierto', reabiertoPorId: actor.id, reabiertoEn: new Date(), motivoReapertura: motivo } });
      await this.auditoria.registrar(
        {
          actorId: actor.id,
          accion: 'calificaciones.reabiertas',
          recurso: 'cierre_calificacion',
          recursoId: cierreId,
          valorAnterior: { estado: 'cerrado' },
          valorNuevo: { estado: 'reabierto', asignaturaId: previo.asignaturaId, numero: c.numero },
          motivo,
          direccionIp: actor.direccionIp,
        },
        tx,
      );
      return vistaCierre(await tx.cierreCalificacion.findUniqueOrThrow({ where: { id: cierreId }, include: INCLUIR_CIERRE }));
    }, OPCIONES_TX);
  }

  // ------------------------------------------------------------------ publicar (§12.6)

  /** §12.6, D-006: publica el cierre vigente «cerrado» de la asignatura. Definitivo: un cierre publicado no se reabre ni se retira. */
  async publicar(actor: Actor, cierreId: string) {
    return this.prisma.$transaction(async (tx) => {
      const previo = await tx.cierreCalificacion.findUnique({ where: { id: cierreId }, select: { asignaturaId: true } });
      if (!previo) throw noEncontrado('El cierre no existe.');
      return this.publicarEn(tx, actor, cierreId, previo.asignaturaId);
    }, OPCIONES_TX);
  }

  /** Publica el cierre vigente de la asignatura (lote por curso): 409 `cierre-no-vigente` si no hay cierre cerrado. */
  private async publicarVigente(actor: Actor, asignaturaId: string) {
    return this.prisma.$transaction(async (tx) => {
      const vigente = await tx.cierreCalificacion.findFirst({ where: { asignaturaId, estado: { in: [...ESTADOS_VIGENTES] } }, select: { id: true } });
      if (!vigente) throw conflicto('cierre-no-vigente', 'La asignatura no tiene un cierre vigente que publicar.');
      return this.publicarEn(tx, actor, vigente.id, asignaturaId);
    }, OPCIONES_TX);
  }

  private async publicarEn(tx: Tx, actor: Actor, cierreId: string, asignaturaId: string) {
    const { estado } = await bloquear(tx, asignaturaId);
    await tx.$queryRaw`SELECT id FROM cierres_calificacion WHERE id = ${cierreId} FOR UPDATE`;
    const c = await tx.cierreCalificacion.findUniqueOrThrow({ where: { id: cierreId }, select: { estado: true, numero: true, asignatura: { select: { nombre: true } }, _count: { select: { resultados: true } } } });
    if (c.estado === 'publicado') throw conflicto('ya-publicado', 'Ese cierre ya está publicado.');
    if (c.estado !== 'cerrado') throw conflicto('cierre-no-vigente', 'Ese cierre fue reabierto: ya no es el vigente y no se publica.');
    exigirCursoAdmite(estado, 'publicar');
    await tx.cierreCalificacion.update({ where: { id: cierreId }, data: { estado: 'publicado', publicadoPorId: actor.id, publicadoEn: new Date() } });
    await this.auditoria.registrar(
      {
        actorId: actor.id,
        accion: 'calificaciones.publicadas',
        recurso: 'cierre_calificacion',
        recursoId: cierreId,
        valorAnterior: { estado: 'cerrado' },
        valorNuevo: { estado: 'publicado', asignaturaId, asignatura: c.asignatura.nombre, numero: c.numero, estudiantes: c._count.resultados },
        direccionIp: actor.direccionIp,
      },
      tx,
    );
    // Módulo 14 (§12.6, D-299): «Publicación de resultados» a los estudiantes del resultado, sin la nota final (D-297). Reabrir no avisa (§12.5).
    await this.notificaciones.emitir({ tipo: 'resultados_publicados', claveEvento: `cierre.publicado:${cierreId}`, recurso: 'cierre_calificacion', recursoId: cierreId, datos: { cierreId } }, tx);
    // D-397, D-398: el nivel de la asignatura sale ahora de su resultado publicado. Sin aviso de riesgo (D-417): ya llega «resultados publicados».
    await recalcularRiesgo(tx, { asignaturaId, notificar: false });
    return vistaCierre(await tx.cierreCalificacion.findUniqueOrThrow({ where: { id: cierreId }, include: INCLUIR_CIERRE }));
  }

  /** Publica en lote las asignaturas cerradas del curso, cada una en su transacción; informa el resultado por asignatura. */
  async publicarCurso(actor: Actor, cursoId: string) {
    const curso = await this.prisma.curso.findUnique({ where: { id: cursoId }, select: { id: true, nombre: true, asignaturas: { orderBy: [{ orden: 'asc' }, { nombre: 'asc' }], select: { id: true, nombre: true } } } });
    if (!curso) throw noEncontrado('El curso no existe.');
    const resultados: Array<{ asignaturaId: string; asignatura: string } & (
      | { estado: 'publicado'; cierre: { id: string; numero: number } }
      | { estado: 'no-publicado'; error: string; mensaje: string }
    )> = [];
    for (const a of curso.asignaturas) {
      try {
        const cierre = await this.publicarVigente(actor, a.id);
        resultados.push({ asignaturaId: a.id, asignatura: a.nombre, estado: 'publicado', cierre: { id: cierre.id, numero: cierre.numero } });
      } catch (error) {
        if (!(error instanceof HttpException)) throw error;
        const cuerpo = error.getResponse() as { error?: string; mensaje?: string };
        resultados.push({ asignaturaId: a.id, asignatura: a.nombre, estado: 'no-publicado', error: cuerpo.error ?? 'error', mensaje: cuerpo.mensaje ?? error.message });
      }
    }
    return { cursoId: curso.id, curso: curso.nombre, publicadas: resultados.filter((r) => r.estado === 'publicado').length, noPublicadas: resultados.filter((r) => r.estado === 'no-publicado').length, resultados };
  }

  // ------------------------------------------------------------------ historial (§12.7)

  /** Todas las versiones con sus resultados, de la más reciente a la primera. El tutor solo ve asignaturas de su alcance (404 si no). */
  async historial(quien: Quien, asignaturaId: string) {
    const a = await this.prisma.asignatura.findUnique({ where: { id: asignaturaId }, select: { id: true, nombre: true, curso: { select: { id: true, nombre: true, convocatoria: { select: { estado: true } } } } } });
    if (!a) throw noEncontrado(MENSAJE_ASIGNATURA);
    if (quien.tipo === 'tutor' && (a.curso.convocatoria.estado === 'cancelada' || !(await tutorAlcanzaAsignatura(this.prisma, quien.usuarioId, asignaturaId)))) throw noEncontrado(MENSAJE_ASIGNATURA);
    const cierres = await this.prisma.cierreCalificacion.findMany({ where: { asignaturaId }, orderBy: { numero: 'desc' }, include: INCLUIR_CIERRE });
    return {
      asignatura: { id: a.id, nombre: a.nombre, cursoId: a.curso.id, curso: a.curso.nombre },
      cierres: cierres.map((c) => vistaCierre(c, quien.tipo === 'admin')),
    };
  }
}

/** D-275: publicar y reabrir exigen el curso En curso o Finalizado. */
function exigirCursoAdmite(estado: EstadoConvocatoria, accion: 'publicar' | 'reabrir'): void {
  const curso = estadoDeCurso(estado);
  if (curso !== 'en_curso' && curso !== 'finalizado') {
    throw conflicto('curso-no-admite', `Con el curso en estado «${ETIQUETA_ESTADO_CURSO[curso]}» no se puede ${accion} el cierre: solo En curso o Finalizado.`);
  }
}

/** Convocatoria FOR SHARE → plan FOR UPDATE → asignatura FOR NO KEY UPDATE (la asignatura debe existir). Devuelve la convocatoria y su estado. */
async function bloquear(tx: Tx, asignaturaId: string): Promise<{ convocatoriaId: string; estado: EstadoConvocatoria }> {
  const a = await tx.asignatura.findUnique({ where: { id: asignaturaId }, select: { curso: { select: { convocatoriaId: true } } } });
  if (!a) throw noEncontrado(MENSAJE_ASIGNATURA);
  const estado = await leerEstadoBloqueando(tx, a.curso.convocatoriaId);
  await tx.$queryRaw`SELECT id FROM planes_calificacion WHERE asignatura_id = ${asignaturaId} FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM asignaturas WHERE id = ${asignaturaId} FOR NO KEY UPDATE`;
  return { convocatoriaId: a.curso.convocatoriaId, estado };
}

function vistaCierre(c: CierreLeido, puedeReabrir = true) {
  const foto = c.foto as { plan?: unknown; elementos?: unknown };
  const resultados = c.resultados
    .map((r) => ({
      matriculaId: r.matriculaId,
      estudiante: { nombres: r.matricula.estudiante.nombres, apellidos: r.matricula.estudiante.apellidos, correo: r.matricula.estudiante.correo },
      notaFinal: r.notaFinal.toFixed(2),
      aprobado: r.aprobado,
      detalle: r.detalle,
    }))
    .sort((x, y) => `${x.estudiante.apellidos} ${x.estudiante.nombres}`.localeCompare(`${y.estudiante.apellidos} ${y.estudiante.nombres}`, 'es'));
  return {
    id: c.id,
    asignaturaId: c.asignaturaId,
    numero: c.numero,
    estado: c.estado,
    vigente: c.estado === 'cerrado' || c.estado === 'publicado',
    cerradoEn: c.cerradoEn,
    cerradoPor: c.cerradoPor,
    reabiertoEn: c.reabiertoEn,
    reabiertoPor: c.reabiertoPor,
    motivoReapertura: c.motivoReapertura,
    publicadoEn: c.publicadoEn,
    publicadoPor: c.publicadoPor,
    notaMinima: c.notaMinima.toFixed(2),
    plan: foto.plan ?? null,
    elementos: foto.elementos ?? [],
    resultados,
    permisos: { reabrir: puedeReabrir && c.estado === 'cerrado' },
  };
}

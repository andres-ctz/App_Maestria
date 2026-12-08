import { Injectable } from '@nestjs/common';
import { concesionesDeActividades, concesionesDeEvaluaciones, concesionesDelSujeto } from '../actividades/plazos.js';
import { notaMinimaPara } from '../comun/calificacion.js';
import { fechaHoraVista, type FechaHoraVista } from '../comun/zona-horaria.js';
import { notaDeEvaluacion } from '../calificaciones/reglas.js';
import { CalculoCalificacionesService } from '../calificaciones/calculo.service.js';
import type { Quien } from '../calificaciones/planes.service.js';
import type { Prisma } from '../generated/prisma/client.js';
import { deFecha } from '../institucional/comun.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { estaBajoMinimo, estaVencido, estadoDeActividadParaMatricula, estadoDeEvaluacionParaMatricula, fechaTexto, notaDeActividadParaMatricula } from './reglas.js';

type Cliente = PrismaService | Prisma.TransactionClient;

export interface AsignaturaRef {
  id: string;
  nombre: string;
}

export interface ProgresoActividades {
  total: number;
  entregadas: number;
  vencidas: number;
  pendientes: number;
  /** Actividad grupal vencida cuyo estudiante no tiene grupo y no figura en ningún intento: no cuenta como vencida (no es su omisión). Suma al total. */
  sinGrupo: number;
}
export interface ProgresoEvaluaciones {
  total: number;
  rendidas: number;
  sinRendir: number;
  pendientes: number;
}

/** Indicadores factuales de una matrícula (§13.2; D-285: conteos sin umbrales; D-286: se calculan al consultar y no se guardan). */
export interface IndicadoresMatricula {
  calculadoEn: FechaHoraVista;
  actividadesVencidas: { cantidad: number; items: Array<{ id: string; titulo: string; asignatura: AsignaturaRef; plazo: FechaHoraVista }> };
  evaluacionesSinRendir: { cantidad: number; items: Array<{ id: string; titulo: string; asignatura: AsignaturaRef; cierre: FechaHoraVista; motivo: 'sin-intentos' | 'no-rendida' }> };
  calificacionesBajoMinimo: {
    cantidad: number;
    provisionales: number;
    items: Array<{ tipo: 'actividad' | 'evaluacion'; id: string; titulo: string; asignatura: AsignaturaRef; nota: string; notaMinima: string; provisional: boolean }>;
  };
  progreso: { actividades: ProgresoActividades; evaluaciones: ProgresoEvaluaciones; calificaciones: { ponderados: number; calificados: number } };
  asignaturasNoAprobadas: { cantidad: number; items: Array<{ asignatura: AsignaturaRef; notaFinal: string; notaMinima: string; cierreNumero: number; publicadoEn: FechaHoraVista | null }> };
  fechasLimitePendientes: { cantidad: number; items: Array<{ tipo: 'actividad' | 'evaluacion'; id: string; titulo: string; asignatura: AsignaturaRef; fechaLimite: FechaHoraVista }> };
  compromisosVencidos: { cantidad: number; items: Array<{ id: string; descripcion: string; fechaLimite: { fecha: string; texto: string } }> };
}

/** Resumen para listas: solo conteos. */
export interface ResumenIndicadores {
  actividadesVencidas: number;
  evaluacionesSinRendir: number;
  calificacionesBajoMinimo: number;
  calificacionesBajoMinimoProvisionales: number;
  asignaturasNoAprobadas: number;
  fechasLimitePendientes: number;
  compromisosVencidos: number;
  progreso: IndicadoresMatricula['progreso'];
}

export interface OpcionesIndicadores {
  /** Asignaturas del curso que se consideran (alcance del tutor, D-282); `null` o ausente: todas. */
  asignaturasPermitidas?: (cursoId: string) => Set<string> | null;
  /** El estudiante solo ve notas publicadas: las provisionales no se cuentan. */
  soloPublicadas?: boolean;
}

export interface NotaProvisionalAsignatura {
  asignatura: AsignaturaRef;
  planCompleto: boolean;
  notaProvisional: string | null;
  motivoSinNota: 'plan-incompleto' | 'pendientes' | null;
  notaMinima: number;
  aprobado: boolean | null;
}

export function resumirIndicadores(i: IndicadoresMatricula): ResumenIndicadores {
  return {
    actividadesVencidas: i.actividadesVencidas.cantidad,
    evaluacionesSinRendir: i.evaluacionesSinRendir.cantidad,
    calificacionesBajoMinimo: i.calificacionesBajoMinimo.cantidad,
    calificacionesBajoMinimoProvisionales: i.calificacionesBajoMinimo.provisionales,
    asignaturasNoAprobadas: i.asignaturasNoAprobadas.cantidad,
    fechasLimitePendientes: i.fechasLimitePendientes.cantidad,
    compromisosVencidos: i.compromisosVencidos.cantidad,
    progreso: i.progreso,
  };
}

const f2 = (d: Prisma.Decimal | { toFixed(n: number): string }) => d.toFixed(2);

/**
 * Indicadores académicos factuales por matrícula (§13.2). Carga en bloque por curso (sin consultas por matrícula) y aplica las reglas puras
 * de `reglas.ts` y las de actividades, evaluaciones y calificaciones. No calcula niveles de riesgo (§23 pendiente) ni guarda nada.
 */
@Injectable()
export class IndicadoresService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly calculo: CalculoCalificacionesService,
  ) {}

  async deMatriculas(objetivos: Array<{ matriculaId: string; cursoId: string }>, opciones: OpcionesIndicadores = {}, ahora: Date = new Date(), cliente: Cliente = this.prisma): Promise<Map<string, IndicadoresMatricula>> {
    const salida = new Map<string, IndicadoresMatricula>();
    if (!objetivos.length) return salida;
    const matriculaIds = objetivos.map((o) => o.matriculaId);
    const cursoIds = [...new Set(objetivos.map((o) => o.cursoId))];

    const asignaturas = await cliente.asignatura.findMany({ where: { cursoId: { in: cursoIds } }, select: { id: true, nombre: true, cursoId: true } });
    const permitidas = new Map<string, Set<string> | null>(cursoIds.map((c) => [c, opciones.asignaturasPermitidas?.(c) ?? null]));
    const incluidas = asignaturas.filter((a) => {
      const p = permitidas.get(a.cursoId);
      return !p || p.has(a.id);
    });
    const asignaturaIds = incluidas.map((a) => a.id);
    const asignaturaDe = new Map(incluidas.map((a) => [a.id, a]));

    const [actividades, evaluaciones, compromisos] = await Promise.all([
      cliente.actividad.findMany({
        where: { asignaturaId: { in: asignaturaIds }, estado: 'publicada' },
        orderBy: [{ vencimientoVigente: 'asc' }, { id: 'asc' }],
        select: { id: true, titulo: true, asignaturaId: true, modalidad: true, conjuntoId: true, estado: true, fechaPublicacion: true, vencimientoVigente: true, calificacionesPublicadasEn: true },
      }),
      cliente.evaluacion.findMany({
        where: { asignaturaId: { in: asignaturaIds }, estado: 'publicada', invalidadaEn: null },
        orderBy: [{ cierreVigente: 'asc' }, { id: 'asc' }],
        select: { id: true, titulo: true, asignaturaId: true, estado: true, fechaApertura: true, cierreVigente: true, calificacionesPublicadasEn: true },
      }),
      cliente.compromiso.findMany({ where: { matriculaId: { in: matriculaIds }, estado: 'pendiente' }, orderBy: [{ fechaLimite: 'asc' }, { id: 'asc' }], select: { id: true, matriculaId: true, descripcion: true, fechaLimite: true } }),
    ]);
    const actividadIds = actividades.map((a) => a.id);
    const evaluacionIds = evaluaciones.map((e) => e.id);
    const conjuntoIds = [...new Set(actividades.flatMap((a) => (a.modalidad === 'grupal' && a.conjuntoId ? [a.conjuntoId] : [])))];

    const [concesionesAct, concesionesEv, pertenencias, ponderaciones, cierres] = await Promise.all([
      concesionesDeActividades(cliente, actividadIds),
      concesionesDeEvaluaciones(cliente, evaluacionIds, matriculaIds),
      conjuntoIds.length ? cliente.pertenenciaGrupo.findMany({ where: { matriculaId: { in: matriculaIds }, conjuntoId: { in: conjuntoIds }, fechaFin: null }, select: { matriculaId: true, grupoId: true, conjuntoId: true } }) : [],
      cliente.ponderacion.findMany({
        where: { retiradaEn: null, plan: { asignaturaId: { in: asignaturaIds } }, OR: [{ actividadId: { not: null } }, { evaluacion: { invalidadaEn: null } }] },
        select: { actividadId: true, evaluacionId: true, plan: { select: { asignaturaId: true } } },
      }),
      cliente.cierreCalificacion.findMany({
        where: { asignaturaId: { in: asignaturaIds }, estado: 'publicado' },
        orderBy: { numero: 'desc' },
        select: { id: true, asignaturaId: true, numero: true, notaMinima: true, publicadoEn: true, resultados: { where: { matriculaId: { in: matriculaIds } }, select: { matriculaId: true, notaFinal: true, aprobado: true } } },
      }),
    ]);
    const grupoIds = [...new Set(pertenencias.map((p) => p.grupoId))];
    const [entregas, intentosGrupo, intentosEv, calificacionesEv, integrantes] = await Promise.all([
      // Solo importa si la entrega tiene al menos un intento: se agrupa en la base (la entrega es única por actividad y matrícula o grupo).
      actividadIds.length
        ? cliente.entrega.groupBy({
            by: ['actividadId', 'matriculaId', 'grupoId'],
            where: { actividadId: { in: actividadIds }, intentos: { some: {} }, OR: [{ matriculaId: { in: matriculaIds } }, ...(grupoIds.length ? [{ grupoId: { in: grupoIds } }] : [])] },
          })
        : [],
      // D-160: quien entregó con su grupo anterior conserva ese intento (figura en IntegranteIntento aunque ya no esté en el grupo).
      actividadIds.length
        ? cliente.integranteIntento.findMany({ where: { matriculaId: { in: matriculaIds }, intento: { entrega: { actividadId: { in: actividadIds } } } }, select: { matriculaId: true, intento: { select: { entrega: { select: { actividadId: true } } } } } })
        : [],
      // M4: un intento en curso no cuenta como rendido; solo los finalizados.
      evaluacionIds.length ? cliente.intentoEvaluacion.groupBy({ by: ['evaluacionId', 'matriculaId'], where: { evaluacionId: { in: evaluacionIds }, matriculaId: { in: matriculaIds }, estado: 'finalizado' }, _count: { _all: true } }) : [],
      evaluacionIds.length ? cliente.calificacionEvaluacion.findMany({ where: { evaluacionId: { in: evaluacionIds }, matriculaId: { in: matriculaIds } }, select: { evaluacionId: true, matriculaId: true, noRendida: true, nota: true } }) : [],
      actividadIds.length
        ? cliente.integranteCalificacion.findMany({
            where: { matriculaId: { in: matriculaIds }, calificacion: { entrega: { actividadId: { in: actividadIds } } } },
            select: { matriculaId: true, notaAjustada: true, calificacion: { select: { id: true, nota: true, sinEntrega: true, intento: { select: { enviadoEn: true } }, entrega: { select: { actividadId: true } } } } },
          })
        : [],
    ]);

    const grupoDe = new Map(pertenencias.map((p) => [`${p.matriculaId}|${p.conjuntoId}`, p.grupoId]));
    const conEntrega = new Set<string>();
    for (const e of entregas) {
      if (e.matriculaId) conEntrega.add(`${e.actividadId}|m|${e.matriculaId}`);
      if (e.grupoId) conEntrega.add(`${e.actividadId}|g|${e.grupoId}`);
    }
    const enIntentoDeGrupo = new Set(intentosGrupo.map((i) => `${i.intento.entrega.actividadId}|${i.matriculaId}`));
    const intentosDeEv = new Map(intentosEv.map((g) => [`${g.evaluacionId}|${g.matriculaId}`, g._count._all]));
    const calificacionDeEv = new Map(calificacionesEv.map((c) => [`${c.evaluacionId}|${c.matriculaId}`, c]));
    const filasDeActividad = new Map<string, typeof integrantes>();
    for (const f of integrantes) {
      const clave = `${f.matriculaId}|${f.calificacion.entrega.actividadId}`;
      filasDeActividad.set(clave, [...(filasDeActividad.get(clave) ?? []), f]);
    }
    const compromisosDe = new Map<string, typeof compromisos>();
    for (const c of compromisos) {
      const l = compromisosDe.get(c.matriculaId);
      if (l) l.push(c);
      else compromisosDe.set(c.matriculaId, [c]);
    }
    // Agrupa por curso una sola vez (en vez de filtrar toda la lista por cada matrícula).
    const porCurso = <T extends { asignaturaId: string }>(lista: T[]) => {
      const m = new Map<string, T[]>();
      for (const x of lista) {
        const cursoId = asignaturaDe.get(x.asignaturaId)?.cursoId;
        if (!cursoId) continue;
        const l = m.get(cursoId);
        if (l) l.push(x);
        else m.set(cursoId, [x]);
      }
      return m;
    };
    const actividadesDeCurso = porCurso(actividades);
    const evaluacionesDeCurso = porCurso(evaluaciones);
    const ponderacionesDeCurso = new Map<string, typeof ponderaciones>();
    for (const p of ponderaciones) {
      const cursoId = asignaturaDe.get(p.plan.asignaturaId)?.cursoId;
      if (cursoId) ponderacionesDeCurso.set(cursoId, [...(ponderacionesDeCurso.get(cursoId) ?? []), p]);
    }
    const asignaturasDeCurso = new Map<string, typeof incluidas>();
    for (const a of incluidas) asignaturasDeCurso.set(a.cursoId, [...(asignaturasDeCurso.get(a.cursoId) ?? []), a]);
    // Solo el cierre publicado más reciente de cada asignatura (la lista llega ordenada por número descendente).
    const cierrePorAsignatura = new Map<string, (typeof cierres)[number]>();
    for (const c of cierres) if (!cierrePorAsignatura.has(c.asignaturaId)) cierrePorAsignatura.set(c.asignaturaId, c);

    for (const o of objetivos) {
      const ref = (asignaturaId: string): AsignaturaRef => {
        const a = asignaturaDe.get(asignaturaId)!;
        return { id: a.id, nombre: a.nombre };
      };

      const vencidas: IndicadoresMatricula['actividadesVencidas']['items'] = [];
      const sinRendir: IndicadoresMatricula['evaluacionesSinRendir']['items'] = [];
      const bajoMinimo: IndicadoresMatricula['calificacionesBajoMinimo']['items'] = [];
      const pendientes: IndicadoresMatricula['fechasLimitePendientes']['items'] = [];
      const progAct: ProgresoActividades = { total: 0, entregadas: 0, vencidas: 0, pendientes: 0, sinGrupo: 0 };
      const progEv: ProgresoEvaluaciones = { total: 0, rendidas: 0, sinRendir: 0, pendientes: 0 };
      const notas = new Map<string, { nota: Prisma.Decimal; publicada: boolean }>();

      for (const a of actividadesDeCurso.get(o.cursoId) ?? []) {
        const grupoId = a.modalidad === 'grupal' && a.conjuntoId ? (grupoDe.get(`${o.matriculaId}|${a.conjuntoId}`) ?? null) : null;
        const propios = a.modalidad === 'grupal' ? 0 : conEntrega.has(`${a.id}|m|${o.matriculaId}`) ? 1 : 0;
        // Entrega del grupo actual o intento en que figuró con un grupo anterior (D-160).
        const delGrupo = a.modalidad === 'grupal' && (enIntentoDeGrupo.has(`${a.id}|${o.matriculaId}`) || (grupoId && conEntrega.has(`${a.id}|g|${grupoId}`))) ? 1 : 0;
        const concesiones = concesionesDelSujeto(concesionesAct.get(a.id), { matriculaId: a.modalidad === 'grupal' ? null : o.matriculaId, grupoId });
        const e = estadoDeActividadParaMatricula(a, concesiones, propios + delGrupo, ahora);
        if (e.visible) {
          progAct.total += 1;
          if (e.estado === 'entregada') progAct.entregadas += 1;
          else if (e.estado === 'vencida' && a.modalidad === 'grupal' && !grupoId) {
            // M5: sin grupo no hay a quién atribuir la omisión: no se cuenta como vencida.
            progAct.sinGrupo += 1;
          } else if (e.estado === 'vencida') {
            progAct.vencidas += 1;
            vencidas.push({ id: a.id, titulo: a.titulo, asignatura: ref(a.asignaturaId), plazo: fechaHoraVista(e.plazo) });
          } else {
            progAct.pendientes += 1;
            pendientes.push({ tipo: 'actividad', id: a.id, titulo: a.titulo, asignatura: ref(a.asignaturaId), fechaLimite: fechaHoraVista(e.plazo) });
          }
        }
        const nota = notaDeActividadParaMatricula(
          (filasDeActividad.get(`${o.matriculaId}|${a.id}`) ?? []).map((f) => ({ calificacionId: f.calificacion.id, sinEntrega: f.calificacion.sinEntrega, enviadoEn: f.calificacion.intento?.enviadoEn ?? null, nota: f.calificacion.nota, notaAjustada: f.notaAjustada })),
        );
        if (nota) notas.set(`actividad|${a.id}`, { nota, publicada: !!a.calificacionesPublicadasEn });
        if (nota && !(opciones.soloPublicadas && !a.calificacionesPublicadasEn) && estaBajoMinimo(nota, notaMinimaPara(a.asignaturaId))) {
          bajoMinimo.push({ tipo: 'actividad', id: a.id, titulo: a.titulo, asignatura: ref(a.asignaturaId), nota: f2(nota), notaMinima: notaMinimaPara(a.asignaturaId).toFixed(2), provisional: !a.calificacionesPublicadasEn });
        }
      }

      for (const ev of evaluacionesDeCurso.get(o.cursoId) ?? []) {
        const concedidas = concesionesDelSujeto(concesionesEv.get(ev.id), { matriculaId: o.matriculaId });
        const c = calificacionDeEv.get(`${ev.id}|${o.matriculaId}`) ?? null;
        // D-213: el estudiante no ve «No rendida» ni la calificación antes de publicar: su estado se calcula como si no hubiera calificación.
        const cEstado = opciones.soloPublicadas && !ev.calificacionesPublicadasEn ? null : c;
        const e = estadoDeEvaluacionParaMatricula(ev, concedidas, intentosDeEv.get(`${ev.id}|${o.matriculaId}`) ?? 0, cEstado, ahora);
        if (e.visible) {
          progEv.total += 1;
          if (e.estado === 'rendida') progEv.rendidas += 1;
          else if (e.estado === 'sin_rendir') {
            progEv.sinRendir += 1;
            sinRendir.push({ id: ev.id, titulo: ev.titulo, asignatura: ref(ev.asignaturaId), cierre: fechaHoraVista(e.cierre), motivo: cEstado?.noRendida ? 'no-rendida' : 'sin-intentos' });
          } else {
            progEv.pendientes += 1;
            if (e.disponibilidad === 'abierta') pendientes.push({ tipo: 'evaluacion', id: ev.id, titulo: ev.titulo, asignatura: ref(ev.asignaturaId), fechaLimite: fechaHoraVista(e.cierre) });
          }
        }
        if (c) {
          const nota = notaDeEvaluacion(c);
          notas.set(`evaluacion|${ev.id}`, { nota, publicada: !!ev.calificacionesPublicadasEn });
          if (!(opciones.soloPublicadas && !ev.calificacionesPublicadasEn) && estaBajoMinimo(nota, notaMinimaPara(ev.asignaturaId))) {
            bajoMinimo.push({ tipo: 'evaluacion', id: ev.id, titulo: ev.titulo, asignatura: ref(ev.asignaturaId), nota: f2(nota), notaMinima: notaMinimaPara(ev.asignaturaId).toFixed(2), provisional: !ev.calificacionesPublicadasEn });
          }
        }
      }

      const ponderados = ponderacionesDeCurso.get(o.cursoId) ?? [];
      const calificados = ponderados.filter((p) => {
        const n = notas.get(p.actividadId ? `actividad|${p.actividadId}` : `evaluacion|${p.evaluacionId}`);
        return !!n?.publicada;
      }).length;

      const noAprobadas: IndicadoresMatricula['asignaturasNoAprobadas']['items'] = [];
      for (const a of asignaturasDeCurso.get(o.cursoId) ?? []) {
        const cierre = cierrePorAsignatura.get(a.id);
        const r = cierre?.resultados.find((x) => x.matriculaId === o.matriculaId);
        if (cierre && r && !r.aprobado) {
          noAprobadas.push({ asignatura: ref(a.id), notaFinal: f2(r.notaFinal), notaMinima: f2(cierre.notaMinima), cierreNumero: cierre.numero, publicadoEn: cierre.publicadoEn ? fechaHoraVista(cierre.publicadoEn) : null });
        }
      }

      const vencidosCompromisos = (compromisosDe.get(o.matriculaId) ?? []).filter((c) => estaVencido('pendiente', c.fechaLimite, ahora));
      pendientes.sort((x, y) => x.fechaLimite.iso.localeCompare(y.fechaLimite.iso) || x.id.localeCompare(y.id));
      salida.set(o.matriculaId, {
        calculadoEn: fechaHoraVista(ahora),
        actividadesVencidas: { cantidad: vencidas.length, items: vencidas },
        evaluacionesSinRendir: { cantidad: sinRendir.length, items: sinRendir },
        calificacionesBajoMinimo: { cantidad: bajoMinimo.length, provisionales: bajoMinimo.filter((x) => x.provisional).length, items: bajoMinimo },
        progreso: { actividades: progAct, evaluaciones: progEv, calificaciones: { ponderados: ponderados.length, calificados } },
        asignaturasNoAprobadas: { cantidad: noAprobadas.length, items: noAprobadas },
        fechasLimitePendientes: { cantidad: pendientes.length, items: pendientes },
        compromisosVencidos: {
          cantidad: vencidosCompromisos.length,
          items: vencidosCompromisos.map((c) => {
            const fecha = deFecha(c.fechaLimite);
            return { id: c.id, descripcion: c.descripcion, fechaLimite: { fecha, texto: fechaTexto(fecha) } };
          }),
        },
      });
    }
    return salida;
  }

  /**
   * Nota provisional ponderada de la matrícula en cada asignatura indicada (solo tutor y administrador; P4: el coordinador no la ve).
   * Reutiliza el cálculo de la fase C de calificaciones; con una asignatura que el tutor no alcanza, ese cálculo responde 404, así que quien
   * llama solo debe pasar las alcanzadas.
   * Coste: `CalculoCalificacionesService.calcular` trabaja por asignatura y calcula a todos los estudiantes (no admite filtrar por matrícula sin
   * tocar ese servicio), así que cada asignatura cuesta una transacción completa; se lanzan en paralelo para no sumar sus esperas.
   */
  async notasProvisionales(quien: Quien, asignaturas: AsignaturaRef[], matriculaId: string, ahora: Date = new Date()): Promise<NotaProvisionalAsignatura[]> {
    const filas = await Promise.all(
      asignaturas.map(async (a): Promise<NotaProvisionalAsignatura | null> => {
        const calculo = await this.prisma.$transaction((tx) => this.calculo.calcular(tx, quien, a.id, ahora), { timeout: 15_000 });
        const e = calculo.estudiantes.find((x) => x.matriculaId === matriculaId);
        if (!e) return null;
        return { asignatura: a, planCompleto: calculo.planCompleto, notaProvisional: e.notaProvisional, motivoSinNota: e.motivoSinNota, notaMinima: calculo.notaMinima, aprobado: e.aprobado };
      }),
    );
    return filas.filter((f): f is NotaProvisionalAsignatura => f !== null);
  }
}

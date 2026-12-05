import { Injectable } from '@nestjs/common';
import { calificacionQueCuenta } from '../actividades/reglas.js';
import { notaMinimaPara } from '../comun/calificacion.js';
import { tutorAlcanzaAsignatura } from '../cursos/alcance-tutor.js';
import { ETIQUETA_ESTADO_CURSO, estadoDeCurso } from '../cursos/estado.js';
import type { Prisma } from '../generated/prisma/client.js';
import { noEncontrado } from '../institucional/comun.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { vistaPlan, type Quien } from './planes.service.js';
import {
  aporteDe,
  esAprobada,
  notaDeActividad,
  notaDeAsignatura,
  notaDeEvaluacion,
  precondicionesDeCierre,
  sumarPuntos,
  type ElementoRef,
} from './reglas.js';

type Tx = Prisma.TransactionClient;

const OPCIONES_TX = { timeout: 15_000 };
const MENSAJE_ASIGNATURA = 'La asignatura no existe.';
const ESTADOS_MATRICULA = ['vigente', 'finalizada'] as const;

type EstadoNota = 'calificada' | 'sin-calificar' | 'sin-publicar';

/**
 * Vista previa provisional de las notas de una asignatura y precondiciones de cierre (§12.3, §12.4, §12.9). Solo lectura: no guarda nada ni
 * audita. P2: no calcula promedio final del curso. Siempre `provisional: true` (todavía no hay cierre).
 */
@Injectable()
export class CalculoCalificacionesService {
  constructor(private readonly prisma: PrismaService) {}

  async ver(quien: Quien, asignaturaId: string, ahora: Date = new Date()) {
    return this.prisma.$transaction((tx) => this.calcular(tx, quien, asignaturaId, ahora), OPCIONES_TX);
  }

  /** El mismo cálculo dentro de una transacción ajena (el cierre lo recalcula con sus bloqueos). */
  async calcular(tx: Tx, quien: Quien, asignaturaId: string, ahora: Date = new Date()) {
    {
      const a = await tx.asignatura.findUnique({ where: { id: asignaturaId }, select: { curso: { select: { convocatoriaId: true, convocatoria: { select: { estado: true } } } } } });
      if (!a) throw noEncontrado(MENSAJE_ASIGNATURA);
      const estadoConv = a.curso.convocatoria.estado;
      if (quien.tipo === 'tutor' && (estadoConv === 'cancelada' || !(await tutorAlcanzaAsignatura(tx, quien.usuarioId, asignaturaId)))) throw noEncontrado(MENSAJE_ASIGNATURA);

      const vista = await vistaPlan(tx, quien, asignaturaId);
      const plan = vista.plan;
      const estadoCurso = estadoDeCurso(estadoConv);
      const notaMinima = notaMinimaPara(asignaturaId);

      // Ponderaciones vigentes con su elemento; las de evaluaciones invalidadas (liberadas) no aportan (P1).
      const elementos = (plan?.categorias ?? []).flatMap((c) =>
        c.ponderaciones
          .filter((p) => !p.liberada)
          .map((p) => ({
            ponderacionId: p.id,
            tipo: p.elemento.tipo,
            id: p.elemento.id,
            titulo: p.elemento.titulo,
            categoria: c.nombre,
            puntos: p.puntos,
            calificacionesPublicadas: p.elemento.calificacionesPublicadas,
          })),
      );
      const actividadIds = elementos.filter((e) => e.tipo === 'actividad').map((e) => e.id);
      const evaluacionIds = elementos.filter((e) => e.tipo === 'evaluacion').map((e) => e.id);

      const matriculas = await tx.matricula.findMany({
        where: { convocatoriaId: a.curso.convocatoriaId, estado: { in: [...ESTADOS_MATRICULA] } },
        select: { id: true, estado: true, estudiante: { select: { nombres: true, apellidos: true, correo: true } } },
      });
      matriculas.sort((x, y) => `${x.estudiante.apellidos} ${x.estudiante.nombres}`.localeCompare(`${y.estudiante.apellidos} ${y.estudiante.nombres}`, 'es'));
      const matriculaIds = matriculas.map((m) => m.id);

      const [integrantes, calificacionesEv] = await Promise.all([
        actividadIds.length && matriculaIds.length
          ? tx.integranteCalificacion.findMany({
              where: { matriculaId: { in: matriculaIds }, calificacion: { entrega: { actividadId: { in: actividadIds } } } },
              select: { matriculaId: true, notaAjustada: true, calificacion: { select: { id: true, nota: true, sinEntrega: true, intento: { select: { enviadoEn: true } }, entrega: { select: { actividadId: true } } } } },
            })
          : [],
        evaluacionIds.length && matriculaIds.length
          ? tx.calificacionEvaluacion.findMany({ where: { evaluacionId: { in: evaluacionIds }, matriculaId: { in: matriculaIds } }, select: { evaluacionId: true, matriculaId: true, noRendida: true, nota: true } })
          : [],
      ]);

      const porActividad = new Map<string, typeof integrantes>();
      for (const f of integrantes) {
        const clave = `${f.matriculaId}|${f.calificacion.entrega.actividadId}`;
        porActividad.set(clave, [...(porActividad.get(clave) ?? []), f]);
      }
      const porEvaluacion = new Map(calificacionesEv.map((c) => [`${c.matriculaId}|${c.evaluacionId}`, c]));

      const estudiantes = matriculas.map((m) => {
        const filas = elementos.map((e) => {
          let nota: Prisma.Decimal | null = null;
          if (e.tipo === 'actividad') {
            const lista = porActividad.get(`${m.id}|${e.id}`) ?? [];
            const elegida = calificacionQueCuenta(lista.map((f) => ({ calificacionId: f.calificacion.id, sinEntrega: f.calificacion.sinEntrega, enviadoEn: f.calificacion.intento?.enviadoEn ?? null, fila: f })));
            if (elegida) nota = notaDeActividad(elegida.fila.calificacion.nota, elegida.fila.notaAjustada);
          } else {
            const c = porEvaluacion.get(`${m.id}|${e.id}`);
            if (c) nota = notaDeEvaluacion(c);
          }
          // Sin publicar o sin calificar: pendiente (no 0).
          const estado: EstadoNota = !e.calificacionesPublicadas ? 'sin-publicar' : nota === null ? 'sin-calificar' : 'calificada';
          const contada = estado === 'calificada' ? nota : null;
          return { ponderacionId: e.ponderacionId, estado, nota: contada, aporte: contada ? aporteDe(contada, e.puntos) : null };
        });
        const { nota, motivo } = notaDeAsignatura({ planCompleto: !!plan?.completo, aportes: filas.map((f) => f.aporte) });
        return {
          matriculaId: m.id,
          estadoMatricula: m.estado,
          estudiante: { nombres: m.estudiante.nombres, apellidos: m.estudiante.apellidos, correo: m.estudiante.correo },
          elementos: filas.map((f) => ({ ponderacionId: f.ponderacionId, estado: f.estado, nota: f.nota?.toFixed(2) ?? null, aporte: f.aporte?.toFixed(4) ?? null })),
          sumaAportes: sumarPuntos(filas.flatMap((f) => (f.aporte ? [f.aporte] : []))).toFixed(4),
          notaProvisional: nota?.toFixed(2) ?? null,
          motivoSinNota: motivo,
          aprobado: nota ? esAprobada(nota, notaMinima) : null,
        };
      });

      const cierreVigente = await tx.cierreCalificacion.findFirst({
        where: { asignaturaId, estado: { in: ['cerrado', 'publicado'] } },
        select: { id: true, numero: true, estado: true, cerradoEn: true, cerradoPor: { select: { id: true, nombres: true, apellidos: true } } },
      });

      const precondiciones = precondicionesDeCierre({
        cursoAdmite: estadoCurso === 'en_curso' || estadoCurso === 'finalizado',
        etiquetaCurso: ETIQUETA_ESTADO_CURSO[estadoCurso],
        planCompleto: !!plan?.completo,
        liberadosPendientes: sumarPuntos((plan?.categorias ?? []).map((c) => c.liberadosPendientes)),
        sinPublicar: elementos.filter((e) => !e.calificacionesPublicadas).map(({ tipo, id, titulo }) => ({ tipo, id, titulo })),
        porRevisar: await this.porRevisar(tx, asignaturaId, matriculaIds, ahora),
        plazosPendientes: await this.plazosPendientes(tx, elementos, ahora),
      });

      return {
        asignatura: vista.asignatura,
        provisional: true as const,
        notaMinima,
        planCompleto: !!plan?.completo,
        elementos: elementos.map((e) => ({ ponderacionId: e.ponderacionId, tipo: e.tipo, id: e.id, titulo: e.titulo, categoria: e.categoria, puntos: e.puntos, calificacionesPublicadas: e.calificacionesPublicadas })),
        estudiantes,
        precondiciones,
        cierreVigente: cierreVigente
          ? { id: cierreVigente.id, numero: cierreVigente.numero, estado: cierreVigente.estado, cerradoEn: cierreVigente.cerradoEn, cerradoPor: cierreVigente.cerradoPor, permisos: { reabrir: quien.tipo === 'admin' && cierreVigente.estado === 'cerrado' } }
          : null,
      };
    }
  }

  /**
   * Criterio de la bandeja «Por revisar» (D-216) para esta asignatura, sin alcance de tutor. Actividades publicadas: entregas con intentos sin
   * calificar o con un intento posterior al que cuenta. Evaluaciones publicadas no invalidadas: estudiantes con intento finalizado sin
   * calificación, con un intento finalizado posterior al que cuenta, o sin intentos con el cierre general ya pasado.
   */
  private async porRevisar(tx: Tx, asignaturaId: string, matriculaIds: string[], ahora: Date): Promise<Array<{ elemento: ElementoRef; cantidad: number }>> {
    const [entregas, evaluaciones] = await Promise.all([
      tx.entrega.findMany({
        where: { intentos: { some: {} }, actividad: { asignaturaId, estado: 'publicada' }, OR: [{ matriculaId: null }, { matricula: { estado: { not: 'retirada' } } }] },
        select: { actividad: { select: { id: true, titulo: true } }, intentos: { select: { numero: true }, orderBy: { numero: 'desc' }, take: 1 }, calificacion: { select: { intento: { select: { numero: true } } } } },
      }),
      tx.evaluacion.findMany({
        where: { asignaturaId, estado: 'publicada', invalidadaEn: null },
        select: {
          id: true,
          titulo: true,
          cierreVigente: true,
          intentos: { where: { matriculaId: { in: matriculaIds } }, select: { matriculaId: true, numero: true, estado: true } },
          calificaciones: { where: { matriculaId: { in: matriculaIds } }, select: { matriculaId: true, intento: { select: { numero: true } } } },
        },
      }),
    ]);
    const cuentas = new Map<string, { elemento: ElementoRef; cantidad: number }>();
    const sumar = (elemento: ElementoRef) => {
      const clave = `${elemento.tipo}|${elemento.id}`;
      const previo = cuentas.get(clave);
      if (previo) previo.cantidad += 1;
      else cuentas.set(clave, { elemento, cantidad: 1 });
    };
    for (const en of entregas) {
      const ultimo = en.intentos[0]!.numero;
      const contado = en.calificacion?.intento?.numero ?? null;
      if (!en.calificacion || (contado !== null && ultimo > contado)) sumar({ tipo: 'actividad', id: en.actividad.id, titulo: en.actividad.titulo });
    }
    for (const e of evaluaciones) {
      for (const matriculaId of matriculaIds) {
        const intentos = e.intentos.filter((i) => i.matriculaId === matriculaId);
        const finalizados = intentos.filter((i) => i.estado === 'finalizado');
        const c = e.calificaciones.find((x) => x.matriculaId === matriculaId);
        let pendiente = false;
        if (!c) {
          if (finalizados.length && !intentos.some((i) => i.estado === 'en_curso')) pendiente = true;
          else if (!intentos.length && e.cierreVigente.getTime() <= ahora.getTime()) pendiente = true;
        } else {
          const contado = c.intento?.numero ?? null;
          pendiente = contado !== null && finalizados.some((i) => i.numero > contado);
        }
        if (pendiente) sumar({ tipo: 'evaluacion', id: e.id, titulo: e.titulo });
      }
    }
    return [...cuentas.values()];
  }

  /**
   * D-176, D-254: en los elementos ponderados, solicitudes de plazo pendientes y cierres efectivos futuros (el plazo general vigente o una
   * fecha concedida a estudiantes concretos todavía por llegar).
   */
  private async plazosPendientes(tx: Tx, elementos: Array<ElementoRef & { id: string }>, ahora: Date): Promise<Array<{ elemento: ElementoRef; cantidad: number }>> {
    const actividadIds = elementos.filter((e) => e.tipo === 'actividad').map((e) => e.id);
    const evaluacionIds = elementos.filter((e) => e.tipo === 'evaluacion').map((e) => e.id);
    if (!elementos.length) return [];
    const [actividades, evaluaciones, solicitudes] = await Promise.all([
      tx.actividad.findMany({ where: { id: { in: actividadIds }, vencimientoVigente: { gt: ahora } }, select: { id: true } }),
      tx.evaluacion.findMany({ where: { id: { in: evaluacionIds }, cierreVigente: { gt: ahora } }, select: { id: true } }),
      tx.solicitudPlazo.findMany({
        where: {
          OR: [{ actividadId: { in: actividadIds } }, { evaluacionId: { in: evaluacionIds } }],
          AND: [
            {
              OR: [
                { estado: 'pendiente' },
                {
                  estado: 'aprobada',
                  alcance: 'seleccionados',
                  nuevaFecha: { gt: ahora },
                  // M1: también los plazos concedidos a un grupo (no archivado).
                  destinatarios: { some: { OR: [{ matriculaId: { not: null }, matricula: { estado: { in: [...ESTADOS_MATRICULA] } } }, { grupoId: { not: null }, grupo: { archivadoEn: null } }] } },
                },
              ],
            },
          ],
        },
        select: { actividadId: true, evaluacionId: true },
      }),
    ]);
    const cantidad = new Map<string, number>();
    const sumar = (tipo: string, id: string | null) => id && cantidad.set(`${tipo}|${id}`, (cantidad.get(`${tipo}|${id}`) ?? 0) + 1);
    for (const a of actividades) sumar('actividad', a.id);
    for (const e of evaluaciones) sumar('evaluacion', e.id);
    for (const s of solicitudes) {
      sumar('actividad', s.actividadId);
      sumar('evaluacion', s.evaluacionId);
    }
    return elementos.flatMap((e) => {
      const n = cantidad.get(`${e.tipo}|${e.id}`);
      return n ? [{ elemento: { tipo: e.tipo, id: e.id, titulo: e.titulo }, cantidad: n }] : [];
    });
  }
}

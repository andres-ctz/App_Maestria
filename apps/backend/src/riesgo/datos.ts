import { claveNota, notasPorElemento, type ElementoDeNota } from '../calificaciones/notas.js';
import { aporteDe, planCompleto, resumirCategoria, sumarPuntos } from '../calificaciones/reglas.js';
import { notaMinimaPara } from '../comun/calificacion.js';
import { Prisma } from '../generated/prisma/client.js';
import type { DatosRiesgoAsignatura, DatosRiesgoMatricula } from '../seguimiento/riesgo.js';

type Tx = Prisma.TransactionClient;

/**
 * Datos de riesgo de las matrículas dadas en un curso (D-389, D-395): en bloque, con una cantidad fija de consultas (planes, notas, cierres)
 * que no crece con el número de matrículas. Solo cuenta lo publicado: un elemento sin publicar, o publicado sin nota para esa matrícula, es
 * «no evaluado»; «Sin entrega» y «No rendida» valen 0. Las ponderaciones de evaluaciones invalidadas (liberadas) no aportan (P1).
 */
export async function datosRiesgoDelCurso(tx: Tx, cursoId: string, matriculaIds: string[]): Promise<Map<string, DatosRiesgoMatricula>> {
  const salida = new Map<string, DatosRiesgoMatricula>(matriculaIds.map((id) => [id, { asignaturas: [] }]));
  const asignaturas = await tx.asignatura.findMany({
    where: { cursoId },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      plan: {
        select: {
          categorias: { where: { reemplazadaEn: null }, select: { id: true, puntos: true } },
          ponderaciones: {
            where: { retiradaEn: null },
            select: {
              categoriaPlanId: true,
              puntos: true,
              actividadId: true,
              evaluacionId: true,
              actividad: { select: { calificacionesPublicadasEn: true } },
              evaluacion: { select: { invalidadaEn: true, calificacionesPublicadasEn: true } },
            },
          },
        },
      },
    },
  });

  // Elementos que cuentan (vigentes, no liberados) por asignatura; solo los publicados necesitan nota.
  const vistas = asignaturas.map((a) => {
    const plan = a.plan;
    const categorias = plan?.categorias ?? [];
    const resumenes = categorias.map((c) =>
      resumirCategoria(
        c.puntos,
        (plan?.ponderaciones ?? []).filter((p) => p.categoriaPlanId === c.id).map((p) => ({ puntos: p.puntos, invalidada: !!p.evaluacion?.invalidadaEn })),
      ),
    );
    const elementos = (plan?.ponderaciones ?? [])
      .filter((p) => !p.evaluacion?.invalidadaEn && categorias.some((c) => c.id === p.categoriaPlanId))
      .map((p) => ({
        tipo: p.actividadId ? ('actividad' as const) : ('evaluacion' as const),
        id: (p.actividadId ?? p.evaluacionId)!,
        puntos: p.puntos,
        publicado: !!(p.actividad?.calificacionesPublicadasEn ?? p.evaluacion?.calificacionesPublicadasEn),
      }));
    return { id: a.id, completo: planCompleto(resumenes), total: sumarPuntos(categorias.map((c) => c.puntos)), elementos };
  });

  const publicados: ElementoDeNota[] = vistas.flatMap((v) => v.elementos.filter((e) => e.publicado).map(({ tipo, id }) => ({ tipo, id })));
  const asignaturaIds = asignaturas.map((a) => a.id);
  const [notas, cierres] = await Promise.all([
    notasPorElemento(tx, publicados, matriculaIds),
    asignaturaIds.length && matriculaIds.length
      ? tx.cierreCalificacion.findMany({
          where: { asignaturaId: { in: asignaturaIds }, estado: 'publicado' },
          select: { asignaturaId: true, resultados: { where: { matriculaId: { in: matriculaIds } }, select: { matriculaId: true, aprobado: true } } },
        })
      : [],
  ]);
  const cierrePublicado = new Map<string, boolean>();
  for (const c of cierres) for (const r of c.resultados) cierrePublicado.set(`${r.matriculaId}|${c.asignaturaId}`, r.aprobado);

  for (const matriculaId of matriculaIds) {
    const lista: DatosRiesgoAsignatura[] = vistas.map((v) => {
      let evaluados = new Prisma.Decimal(0);
      let obtenidos = new Prisma.Decimal(0);
      for (const e of v.elementos) {
        const nota = e.publicado ? notas.get(claveNota(matriculaId, e.tipo, e.id)) : undefined;
        if (!nota) continue;
        evaluados = evaluados.plus(e.puntos);
        obtenidos = obtenidos.plus(aporteDe(nota, e.puntos));
      }
      const aprobado = cierrePublicado.get(`${matriculaId}|${v.id}`);
      return {
        asignaturaId: v.id,
        planCompleto: v.completo,
        totalPuntos: v.total,
        evaluados,
        obtenidos,
        noEvaluados: Prisma.Decimal.max(v.total.minus(evaluados), 0),
        cierrePublicado: aprobado === undefined ? null : { aprobado },
        notaMinima: notaMinimaPara(v.id),
      };
    });
    salida.set(matriculaId, { asignaturas: lista });
  }
  return salida;
}

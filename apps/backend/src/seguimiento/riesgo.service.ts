import { Injectable } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { IndicadoresService } from './indicadores.service.js';
import { CRITERIOS_RIESGO_VIGENTES, type CriteriosRiesgo, type NivelRiesgo } from './riesgo.js';

export type ResultadoEvaluarRiesgo =
  | { estado: 'pendiente-definicion-institucional' }
  | { estado: 'evaluado'; versionCriterios: string; evaluaciones: Array<{ id: string; matriculaId: string; nivel: NivelRiesgo }> };

/**
 * Motor de riesgo (§13.3, §13.4), inactivo: sin criterios configurados no calcula ni escribe nada. Con criterios (solo se inyectan en pruebas)
 * guarda una fila por matrícula evaluada y nunca sobrescribe las anteriores (historial). No expuesto por ningún endpoint.
 */
@Injectable()
export class RiesgoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly indicadores: IndicadoresService,
  ) {}

  async evaluar(matriculaIds: string[], criterios: CriteriosRiesgo | null = CRITERIOS_RIESGO_VIGENTES, ahora = new Date()): Promise<ResultadoEvaluarRiesgo> {
    if (!criterios) return { estado: 'pendiente-definicion-institucional' };
    const matriculas = await this.prisma.matricula.findMany({
      where: { id: { in: matriculaIds }, estado: { in: ['vigente', 'finalizada'] }, convocatoria: { curso: { isNot: null } } },
      select: { id: true, convocatoria: { select: { curso: { select: { id: true } } } } },
    });
    const calculados = await this.indicadores.deMatriculas(
      matriculas.map((m) => ({ matriculaId: m.id, cursoId: m.convocatoria.curso!.id })),
      {},
      ahora,
    );
    const evaluaciones: Array<{ id: string; matriculaId: string; nivel: NivelRiesgo }> = [];
    await this.prisma.$transaction(async (tx) => {
      for (const m of matriculas) {
        const indicadores = calculados.get(m.id)!;
        const r = criterios.evaluar(indicadores);
        if (!r) continue;
        const fila = await tx.evaluacionRiesgo.create({
          data: {
            matriculaId: m.id,
            nivel: r.nivel,
            indicadores: JSON.parse(JSON.stringify(indicadores)) as Prisma.InputJsonValue,
            explicacion: r.explicacion,
            versionCriterios: criterios.version,
            calculadoEn: ahora,
          },
          select: { id: true },
        });
        evaluaciones.push({ id: fila.id, matriculaId: m.id, nivel: r.nivel });
      }
    });
    return { estado: 'evaluado', versionCriterios: criterios.version, evaluaciones };
  }
}

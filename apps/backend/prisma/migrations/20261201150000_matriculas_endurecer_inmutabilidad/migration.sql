-- Endurece las restricciones de matrículas (revisión de D-065, D-073).

-- Una matrícula vigente no trae datos de retiro ni de finalización; una retirada exige también quién la retiró.
ALTER TABLE "matriculas" DROP CONSTRAINT "matriculas_retiro";
ALTER TABLE "matriculas" ADD CONSTRAINT "matriculas_retiro" CHECK ("estado" <> 'retirada' OR ("motivo_retiro" IS NOT NULL AND "retirada_en" IS NOT NULL AND "retirada_por_id" IS NOT NULL));
ALTER TABLE "matriculas" ADD CONSTRAINT "matriculas_vigente_sin_cierre" CHECK ("estado" <> 'vigente' OR ("retirada_en" IS NULL AND "motivo_retiro" IS NULL AND "retirada_por_id" IS NULL AND "finalizada_en" IS NULL));

-- Finalizada y retirada son definitivas: solo se actualiza «actualizado_en». En cualquier estado, el comprobante,
-- el cupo, la convocatoria, el estudiante y el responsable no cambian.
CREATE OR REPLACE FUNCTION matricula_inmutable() RETURNS trigger AS $$
BEGIN
  IF OLD."estado" <> 'vigente' AND NEW."estado" IS DISTINCT FROM OLD."estado" THEN
    RAISE EXCEPTION 'Una matrícula finalizada o retirada no cambia de estado';
  END IF;
  IF OLD."estado" <> 'vigente' AND (to_jsonb(NEW) - 'actualizado_en') IS DISTINCT FROM (to_jsonb(OLD) - 'actualizado_en') THEN
    RAISE EXCEPTION 'Una matrícula finalizada o retirada no se modifica';
  END IF;
  IF NEW."codigo" IS DISTINCT FROM OLD."codigo"
    OR NEW."postulacion_id" IS DISTINCT FROM OLD."postulacion_id"
    OR NEW."matriculada_en" IS DISTINCT FROM OLD."matriculada_en" THEN
    RAISE EXCEPTION 'El código, la postulación y la fecha de matrícula no se modifican';
  END IF;
  IF NEW."comprobante_id" IS DISTINCT FROM OLD."comprobante_id"
    OR NEW."asignacion_cupo_id" IS DISTINCT FROM OLD."asignacion_cupo_id"
    OR NEW."convocatoria_id" IS DISTINCT FROM OLD."convocatoria_id"
    OR NEW."estudiante_id" IS DISTINCT FROM OLD."estudiante_id"
    OR NEW."responsable_id" IS DISTINCT FROM OLD."responsable_id" THEN
    RAISE EXCEPTION 'El comprobante, el cupo, la convocatoria, el estudiante y el responsable no se modifican';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- La excepción del puntero `riesgo_actual_id` (20261207170000) queda acotada: solo en matrículas finalizadas (a nulo, siempre) y solo hacia una evaluación de la misma matrícula o a nulo.
CREATE OR REPLACE FUNCTION matricula_inmutable() RETURNS trigger AS $$
BEGIN
  IF OLD."estado" <> 'vigente' AND NEW."estado" IS DISTINCT FROM OLD."estado" THEN
    RAISE EXCEPTION 'Una matrícula finalizada o retirada no cambia de estado';
  END IF;
  IF OLD."estado" <> 'vigente' AND (to_jsonb(NEW) - 'actualizado_en' - 'riesgo_actual_id') IS DISTINCT FROM (to_jsonb(OLD) - 'actualizado_en' - 'riesgo_actual_id') THEN
    RAISE EXCEPTION 'Una matrícula finalizada o retirada no se modifica';
  END IF;
  -- El puntero de riesgo solo se mueve en una matrícula finalizada, y solo hacia una evaluación de esa misma matrícula (o a nulo).
  IF OLD."estado" <> 'vigente' AND NEW."riesgo_actual_id" IS DISTINCT FROM OLD."riesgo_actual_id" THEN
    -- (A nulo se permite siempre: es lo que hace la FK ON DELETE SET NULL.)
    IF NEW."riesgo_actual_id" IS NOT NULL AND OLD."estado" <> 'finalizada' THEN
      RAISE EXCEPTION 'Una matrícula retirada no se modifica';
    END IF;
    IF NEW."riesgo_actual_id" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "evaluaciones_riesgo" WHERE "id" = NEW."riesgo_actual_id" AND "matricula_id" = NEW."id") THEN
      RAISE EXCEPTION 'La evaluación de riesgo vigente debe ser de la misma matrícula';
    END IF;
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

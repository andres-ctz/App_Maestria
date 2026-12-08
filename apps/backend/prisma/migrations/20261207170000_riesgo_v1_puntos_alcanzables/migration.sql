-- Riesgo académico v1 «puntos alcanzables» (D-389…D-399): el nivel nulo es «Sin calcular» y la matrícula apunta a su evaluación vigente.
ALTER TABLE "evaluaciones_riesgo" ALTER COLUMN "nivel" DROP NOT NULL;

ALTER TABLE "matriculas" ADD COLUMN "riesgo_actual_id" TEXT;

CREATE UNIQUE INDEX "matriculas_riesgo_actual_id_key" ON "matriculas"("riesgo_actual_id");

ALTER TABLE "matriculas" ADD CONSTRAINT "matriculas_riesgo_actual_id_fkey" FOREIGN KEY ("riesgo_actual_id") REFERENCES "evaluaciones_riesgo"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Una matrícula finalizada o retirada no se modifica salvo «actualizado_en» y, desde ahora, el puntero a su evaluación de riesgo vigente
-- (el riesgo de un curso finalizado también se calcula, D-398). Lo demás de la función es igual a 20261201150000.
CREATE OR REPLACE FUNCTION matricula_inmutable() RETURNS trigger AS $$
BEGIN
  IF OLD."estado" <> 'vigente' AND NEW."estado" IS DISTINCT FROM OLD."estado" THEN
    RAISE EXCEPTION 'Una matrícula finalizada o retirada no cambia de estado';
  END IF;
  IF OLD."estado" <> 'vigente' AND (to_jsonb(NEW) - 'actualizado_en' - 'riesgo_actual_id') IS DISTINCT FROM (to_jsonb(OLD) - 'actualizado_en' - 'riesgo_actual_id') THEN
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

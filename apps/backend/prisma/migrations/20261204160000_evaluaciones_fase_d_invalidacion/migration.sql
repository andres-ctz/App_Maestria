-- Fase D de §11, invalidación y sustituta (D-250…D-253): una evaluación invalidada queda solo de lectura, sin cambiar las
-- calificaciones ya registradas; una sustituta puede enlazar a la invalidada de su misma asignatura.

ALTER TABLE "evaluaciones"
  ADD COLUMN "invalidada_en" TIMESTAMPTZ(3),
  ADD COLUMN "invalidada_por_id" TEXT,
  ADD COLUMN "motivo_invalidacion" TEXT,
  ADD COLUMN "sustituye_a_id" TEXT;

-- Todo o nada: la fecha, quien la invalidó y el motivo (3 a 2000 caracteres) van juntos.
ALTER TABLE "evaluaciones" ADD CONSTRAINT "evaluaciones_invalidacion_completa" CHECK (
  ("invalidada_en" IS NULL AND "invalidada_por_id" IS NULL AND "motivo_invalidacion" IS NULL)
  OR ("invalidada_en" IS NOT NULL AND "invalidada_por_id" IS NOT NULL AND "motivo_invalidacion" IS NOT NULL
      AND char_length("motivo_invalidacion") BETWEEN 3 AND 2000)
);
ALTER TABLE "evaluaciones" ADD CONSTRAINT "evaluaciones_no_se_sustituye_a_si_misma" CHECK ("sustituye_a_id" IS NULL OR "sustituye_a_id" <> "id");

-- Una invalidada solo tiene una sustituta.
CREATE UNIQUE INDEX "evaluaciones_sustituye_a_id_key" ON "evaluaciones"("sustituye_a_id");
CREATE INDEX "evaluaciones_invalidada_por_id_idx" ON "evaluaciones"("invalidada_por_id");

ALTER TABLE "evaluaciones" ADD CONSTRAINT "evaluaciones_invalidada_por_id_fkey" FOREIGN KEY ("invalidada_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "evaluaciones" ADD CONSTRAINT "evaluaciones_sustituye_a_id_fkey" FOREIGN KEY ("sustituye_a_id") REFERENCES "evaluaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- La invalidación es irreversible (D-250) y la sustituta solo apunta a una evaluación ya invalidada de la misma asignatura (D-253).
CREATE FUNCTION "evaluacion_invalidacion_validar"() RETURNS trigger AS $$
DECLARE
  objetivo RECORD;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD."invalidada_en" IS NOT NULL AND (
       NEW."invalidada_en" IS DISTINCT FROM OLD."invalidada_en"
       OR NEW."invalidada_por_id" IS DISTINCT FROM OLD."invalidada_por_id"
       OR NEW."motivo_invalidacion" IS DISTINCT FROM OLD."motivo_invalidacion") THEN
    RAISE EXCEPTION 'La invalidación de una evaluación no se revierte ni se modifica.' USING ERRCODE = 'check_violation', HINT = 'invalidacion-irreversible';
  END IF;
  IF NEW."sustituye_a_id" IS NOT NULL AND (TG_OP = 'INSERT' OR NEW."sustituye_a_id" IS DISTINCT FROM OLD."sustituye_a_id") THEN
    SELECT "asignatura_id", "invalidada_en" INTO objetivo FROM "evaluaciones" WHERE "id" = NEW."sustituye_a_id";
    IF NOT FOUND OR objetivo."invalidada_en" IS NULL OR objetivo."asignatura_id" IS DISTINCT FROM NEW."asignatura_id" THEN
      RAISE EXCEPTION 'Una sustituta solo reemplaza a una evaluación invalidada de la misma asignatura.' USING ERRCODE = 'check_violation', HINT = 'sustituta-invalida';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "evaluaciones_invalidacion_validar" BEFORE INSERT OR UPDATE ON "evaluaciones" FOR EACH ROW EXECUTE FUNCTION "evaluacion_invalidacion_validar"();

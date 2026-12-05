-- Evaluaciones de riesgo académico (§13.3, §13.4): estructura preparada e inactiva (criterios pendientes, §23). Solo inserciones.
CREATE TYPE "nivel_riesgo" AS ENUM ('bajo', 'medio', 'alto');

CREATE TABLE "evaluaciones_riesgo" (
    "id" TEXT NOT NULL,
    "matricula_id" TEXT NOT NULL,
    "nivel" "nivel_riesgo" NOT NULL,
    "indicadores" JSONB NOT NULL,
    "explicacion" TEXT NOT NULL,
    "version_criterios" TEXT NOT NULL,
    "calculado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evaluaciones_riesgo_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "evaluaciones_riesgo_matricula_id_calculado_en_idx" ON "evaluaciones_riesgo"("matricula_id", "calculado_en");

ALTER TABLE "evaluaciones_riesgo" ADD CONSTRAINT "evaluaciones_riesgo_matricula_id_fkey" FOREIGN KEY ("matricula_id") REFERENCES "matriculas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "evaluaciones_riesgo" ADD CONSTRAINT "evaluaciones_riesgo_textos" CHECK (char_length("explicacion") >= 1 AND char_length("version_criterios") >= 1);

-- Solo inserción: sin UPDATE; sin DELETE salvo en las pruebas (`app.limpieza_pruebas`, ver 20261203120000).
CREATE TRIGGER "evaluaciones_riesgo_inmutable" BEFORE UPDATE ON "evaluaciones_riesgo" FOR EACH ROW EXECUTE FUNCTION "envio_inmutable"();
CREATE TRIGGER "evaluaciones_riesgo_sin_borrado" BEFORE DELETE ON "evaluaciones_riesgo" FOR EACH ROW EXECUTE FUNCTION "envio_sin_borrado"();

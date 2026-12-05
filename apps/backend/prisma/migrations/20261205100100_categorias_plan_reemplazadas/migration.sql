-- D-264: cambiar de plantilla (mientras no haya ponderaciones vigentes) conserva las categorías anteriores como reemplazadas,
-- porque las ponderaciones retiradas siguen apuntando a ellas.
ALTER TABLE "categorias_plan" ADD COLUMN "reemplazada_en" TIMESTAMPTZ(3);

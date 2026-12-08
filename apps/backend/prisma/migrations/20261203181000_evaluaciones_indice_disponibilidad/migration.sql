-- La unicidad (evaluación, ciclo, tipo) pasa a ser un índice PARCIAL, como en las actividades: una extensión (fase D) puede repetirse en un ciclo.
-- Prisma no modela los índices parciales (`migrate diff` los ignora).
DROP INDEX "cambios_disponibilidad_evaluacion_ciclo_tipo";
CREATE UNIQUE INDEX "cambios_disponibilidad_evaluacion_ciclo_tipo" ON "cambios_disponibilidad_evaluacion" ("evaluacion_id", "ciclo", "tipo") WHERE "tipo" <> 'extendida';

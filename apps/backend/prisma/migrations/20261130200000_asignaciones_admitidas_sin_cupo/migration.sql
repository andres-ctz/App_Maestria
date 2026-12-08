-- Idempotente: toda postulación Admitida debe tener una asignación de cupo vigente (D-031, D-032).
-- Cubre las admitidas anteriores al módulo de admisiones.
INSERT INTO "asignaciones_cupo" ("id", "convocatoria_id", "postulacion_id")
SELECT gen_random_uuid()::text, p."convocatoria_id", p."id"
FROM "postulaciones" p
WHERE p."estado" = 'admitida'
  AND NOT EXISTS (
    SELECT 1 FROM "asignaciones_cupo" a WHERE a."postulacion_id" = p."id" AND a."liberada_en" IS NULL
  );

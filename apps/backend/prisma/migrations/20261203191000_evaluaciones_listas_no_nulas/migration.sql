-- Las listas de la fotografía del intento y de la respuesta nunca son NULL: vacías es «sin opciones».
UPDATE "preguntas_intento" SET "orden_opciones" = '{}' WHERE "orden_opciones" IS NULL;
UPDATE "respuestas_intento" SET "opciones_elegidas" = '{}' WHERE "opciones_elegidas" IS NULL;
ALTER TABLE "preguntas_intento" ALTER COLUMN "orden_opciones" SET DEFAULT ARRAY[]::TEXT[], ALTER COLUMN "orden_opciones" SET NOT NULL;
ALTER TABLE "respuestas_intento" ALTER COLUMN "opciones_elegidas" SET DEFAULT ARRAY[]::TEXT[], ALTER COLUMN "opciones_elegidas" SET NOT NULL;

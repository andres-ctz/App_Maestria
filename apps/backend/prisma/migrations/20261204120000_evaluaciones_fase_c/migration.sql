-- Evaluaciones en línea, fase C (§11.13): preguntas al azar por grupos (D-203, D-233…D-238).
-- Una evaluación se compone de ELEMENTOS que comparten la numeración de posiciones: preguntas fijas y grupos al azar. Un grupo es una
-- lista de preguntas (cada una con su versión fijada, D-234) de la que cada intento sortea `cantidad` (D-235).

-- CreateTable
CREATE TABLE "grupos_azar_evaluacion" (
    "id" TEXT NOT NULL,
    "evaluacion_id" TEXT NOT NULL,
    "orden" INTEGER NOT NULL,
    "nombre" TEXT,
    "tema_id" TEXT,
    "cantidad" INTEGER NOT NULL,
    "puntos" DECIMAL(6,2) NOT NULL,
    "obligatoria" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "grupos_azar_evaluacion_pkey" PRIMARY KEY ("id")
);

-- AlterTable: una pregunta de un grupo no tiene posición ni puntos propios (los del grupo); la fija, sí.
ALTER TABLE "preguntas_evaluacion" ADD COLUMN "grupo_id" TEXT,
ALTER COLUMN "orden" DROP NOT NULL,
ALTER COLUMN "puntos" DROP NOT NULL;

-- AlterTable: de qué grupo salió la pregunta en este intento (nulo = fija).
ALTER TABLE "preguntas_intento" ADD COLUMN "grupo_azar_id" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "grupos_azar_evaluacion_id_evaluacion_id_key" ON "grupos_azar_evaluacion"("id", "evaluacion_id");

-- CreateIndex
CREATE UNIQUE INDEX "grupos_azar_evaluacion_evaluacion_id_orden_key" ON "grupos_azar_evaluacion"("evaluacion_id", "orden");

-- CreateIndex
CREATE INDEX "grupos_azar_evaluacion_tema_id_idx" ON "grupos_azar_evaluacion"("tema_id");

-- CreateIndex
CREATE INDEX "preguntas_evaluacion_grupo_id_idx" ON "preguntas_evaluacion"("grupo_id");

-- CreateIndex
CREATE INDEX "preguntas_intento_grupo_azar_id_idx" ON "preguntas_intento"("grupo_azar_id");

-- AddForeignKey
ALTER TABLE "grupos_azar_evaluacion" ADD CONSTRAINT "grupos_azar_evaluacion_evaluacion_id_fkey" FOREIGN KEY ("evaluacion_id") REFERENCES "evaluaciones"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "grupos_azar_evaluacion" ADD CONSTRAINT "grupos_azar_evaluacion_tema_id_fkey" FOREIGN KEY ("tema_id") REFERENCES "temas_pregunta"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey: el grupo de una pregunta es de la misma evaluación (clave compuesta; con `grupo_id` nulo no se comprueba).
ALTER TABLE "preguntas_evaluacion" ADD CONSTRAINT "preguntas_evaluacion_grupo_id_evaluacion_id_fkey" FOREIGN KEY ("grupo_id", "evaluacion_id") REFERENCES "grupos_azar_evaluacion"("id", "evaluacion_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "preguntas_intento" ADD CONSTRAINT "preguntas_intento_grupo_azar_id_fkey" FOREIGN KEY ("grupo_azar_id") REFERENCES "grupos_azar_evaluacion"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;


-- ---------------------------------------------------------------------------------------------------------------
-- Reglas de la base de las preguntas al azar (§11.13, D-233…D-238).
-- ---------------------------------------------------------------------------------------------------------------

-- Grupo: posición 1…100 (como las fijas), de 1 a 100 preguntas por intento (D-236), puntos > 0 por pregunta y nombre opcional de 1 a 100.
ALTER TABLE "grupos_azar_evaluacion" ADD CONSTRAINT "grupos_azar_evaluacion_orden" CHECK ("orden" BETWEEN 1 AND 100);
ALTER TABLE "grupos_azar_evaluacion" ADD CONSTRAINT "grupos_azar_evaluacion_cantidad" CHECK ("cantidad" BETWEEN 1 AND 100);
ALTER TABLE "grupos_azar_evaluacion" ADD CONSTRAINT "grupos_azar_evaluacion_puntos" CHECK ("puntos" > 0);
ALTER TABLE "grupos_azar_evaluacion" ADD CONSTRAINT "grupos_azar_evaluacion_nombre" CHECK ("nombre" IS NULL OR char_length("nombre") BETWEEN 1 AND 100);

-- El tema (solo informativo: dice de dónde salió la lista, D-234) es de la misma asignatura que la evaluación.
CREATE FUNCTION "grupo_azar_evaluacion_validar"() RETURNS trigger AS $$
DECLARE
  asig_evaluacion text;
  asig_tema text;
BEGIN
  IF NEW."tema_id" IS NOT NULL THEN
    SELECT "asignatura_id" INTO asig_evaluacion FROM "evaluaciones" WHERE "id" = NEW."evaluacion_id";
    SELECT "asignatura_id" INTO asig_tema FROM "temas_pregunta" WHERE "id" = NEW."tema_id";
    IF asig_evaluacion IS DISTINCT FROM asig_tema THEN
      RAISE EXCEPTION 'El tema no es de la asignatura de la evaluación.' USING ERRCODE = 'check_violation', HINT = 'tema-ajeno';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "grupos_azar_evaluacion_validar" BEFORE INSERT OR UPDATE ON "grupos_azar_evaluacion" FOR EACH ROW EXECUTE FUNCTION "grupo_azar_evaluacion_validar"();

-- Pregunta de la evaluación: o es fija (con posición y puntos) o es de un grupo (sin ninguno de los dos, y nunca obligatoria por sí
-- sola: la obligatoriedad es del grupo, D-238). Las filas existentes son todas fijas.
ALTER TABLE "preguntas_evaluacion" ADD CONSTRAINT "preguntas_evaluacion_posicion" CHECK (("grupo_id" IS NULL) = ("orden" IS NOT NULL) AND ("grupo_id" IS NULL) = ("puntos" IS NOT NULL));
ALTER TABLE "preguntas_evaluacion" ADD CONSTRAINT "preguntas_evaluacion_grupo_no_obligatoria" CHECK ("grupo_id" IS NULL OR NOT "obligatoria");

-- La pregunta de un intento que sale de un grupo es de un grupo de ESE intento.
CREATE FUNCTION "pregunta_intento_validar_grupo"() RETURNS trigger AS $$
BEGIN
  IF NEW."grupo_azar_id" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "grupos_azar_evaluacion" g JOIN "intentos_evaluacion" i ON i."evaluacion_id" = g."evaluacion_id"
    WHERE g."id" = NEW."grupo_azar_id" AND i."id" = NEW."intento_id"
  ) THEN
    RAISE EXCEPTION 'El grupo no es de la evaluación del intento.' USING ERRCODE = 'check_violation', HINT = 'grupo-ajeno';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "preguntas_intento_validar_grupo" BEFORE INSERT ON "preguntas_intento" FOR EACH ROW EXECUTE FUNCTION "pregunta_intento_validar_grupo"();

-- Estructura de la evaluación (diferido: se comprueba al confirmar, con todas las filas ya escritas):
--   · las posiciones de las fijas y de los grupos no se repiten entre sí (cada tabla ya las hace únicas por separado);
--   · cada grupo tiene al menos tantas preguntas como las que sortea;
--   · lo que ve el estudiante (fijas + suma de cantidades) no pasa de 100 (D-190, D-236);
--   · entre todos los grupos no hay más de 300 preguntas (D-236).
CREATE FUNCTION "evaluacion_estructura_validar"() RETURNS trigger AS $$
DECLARE
  v_evaluacion text;
  fijas int;
  vistas int;
  en_grupos int;
  repetidas int;
  insuficientes int;
BEGIN
  IF TG_OP = 'DELETE' THEN v_evaluacion := OLD."evaluacion_id"; ELSE v_evaluacion := NEW."evaluacion_id"; END IF;
  SELECT count(*) INTO fijas FROM "preguntas_evaluacion" WHERE "evaluacion_id" = v_evaluacion AND "grupo_id" IS NULL;
  SELECT fijas + coalesce(sum("cantidad"), 0) INTO vistas FROM "grupos_azar_evaluacion" WHERE "evaluacion_id" = v_evaluacion;
  SELECT count(*) INTO en_grupos FROM "preguntas_evaluacion" WHERE "evaluacion_id" = v_evaluacion AND "grupo_id" IS NOT NULL;
  SELECT count(*) INTO repetidas
    FROM "grupos_azar_evaluacion" g
    JOIN "preguntas_evaluacion" p ON p."evaluacion_id" = g."evaluacion_id" AND p."grupo_id" IS NULL AND p."orden" = g."orden"
    WHERE g."evaluacion_id" = v_evaluacion;
  SELECT count(*) INTO insuficientes
    FROM "grupos_azar_evaluacion" g
    WHERE g."evaluacion_id" = v_evaluacion AND (SELECT count(*) FROM "preguntas_evaluacion" p WHERE p."grupo_id" = g."id") < g."cantidad";
  IF repetidas > 0 OR insuficientes > 0 OR vistas > 100 OR en_grupos > 300 THEN
    RAISE EXCEPTION 'La estructura de la evaluación no es válida (posiciones repetidas, grupos con menos preguntas de las que sortean o demasiadas preguntas).' USING ERRCODE = 'check_violation', HINT = 'estructura-invalida';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
CREATE CONSTRAINT TRIGGER "preguntas_evaluacion_estructura" AFTER INSERT OR UPDATE OR DELETE ON "preguntas_evaluacion" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "evaluacion_estructura_validar"();
CREATE CONSTRAINT TRIGGER "grupos_azar_evaluacion_estructura" AFTER INSERT OR UPDATE OR DELETE ON "grupos_azar_evaluacion" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "evaluacion_estructura_validar"();

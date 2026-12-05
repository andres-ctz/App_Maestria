-- Ajustes de la revisión de la fase C de evaluaciones (§11). No edita la migración anterior: reemplaza dos funciones y un disparador.
--
-- Coste: ambos disparadores de estructura son por fila y diferidos; cada fila tocada recalcula la estructura de su evaluación
-- (unas pocas consultas sobre ≤ 100 elementos y ≤ 300 preguntas de grupo, D-190, D-236). Es aceptable con tan pocas filas por
-- evaluación; si algún día se editan estructuras enormes, habría que pasar a un disparador por sentencia.

-- Estructura: un UPDATE que cambia la evaluación de una fila deja huérfana la estructura de la evaluación de origen: se valida también.
CREATE OR REPLACE FUNCTION "evaluacion_estructura_validar"() RETURNS trigger AS $$
DECLARE
  v_evaluacion text;
  v_evaluaciones text[];
  fijas int;
  vistas int;
  en_grupos int;
  repetidas int;
  insuficientes int;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_evaluaciones := ARRAY[OLD."evaluacion_id"];
  ELSIF TG_OP = 'UPDATE' AND OLD."evaluacion_id" IS DISTINCT FROM NEW."evaluacion_id" THEN
    v_evaluaciones := ARRAY[OLD."evaluacion_id", NEW."evaluacion_id"];
  ELSE
    v_evaluaciones := ARRAY[NEW."evaluacion_id"];
  END IF;
  FOREACH v_evaluacion IN ARRAY v_evaluaciones LOOP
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
  END LOOP;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

-- Pregunta de intento: si sale de un grupo, el grupo es de la evaluación del intento Y esa versión de la pregunta es una de las del
-- grupo. También al cambiar `grupo_azar_id` de una fila existente.
CREATE OR REPLACE FUNCTION "pregunta_intento_validar_grupo"() RETURNS trigger AS $$
BEGIN
  IF NEW."grupo_azar_id" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "grupos_azar_evaluacion" g JOIN "intentos_evaluacion" i ON i."evaluacion_id" = g."evaluacion_id"
    WHERE g."id" = NEW."grupo_azar_id" AND i."id" = NEW."intento_id"
  ) THEN
    RAISE EXCEPTION 'El grupo no es de la evaluación del intento.' USING ERRCODE = 'check_violation', HINT = 'grupo-ajeno';
  END IF;
  IF NEW."grupo_azar_id" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "preguntas_evaluacion" pe
    WHERE pe."grupo_id" = NEW."grupo_azar_id" AND pe."version_pregunta_id" = NEW."version_pregunta_id"
  ) THEN
    RAISE EXCEPTION 'La pregunta no es del grupo.' USING ERRCODE = 'check_violation', HINT = 'pregunta-ajena-al-grupo';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER "preguntas_intento_validar_grupo" ON "preguntas_intento";
CREATE TRIGGER "preguntas_intento_validar_grupo" BEFORE INSERT OR UPDATE OF "grupo_azar_id" ON "preguntas_intento" FOR EACH ROW EXECUTE FUNCTION "pregunta_intento_validar_grupo"();

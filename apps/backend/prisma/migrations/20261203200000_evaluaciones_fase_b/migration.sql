-- CreateEnum
CREATE TYPE "tipo_puntuacion" AS ENUM ('revision', 'ajuste');

-- CreateEnum
CREATE TYPE "tipo_cambio_calificacion_evaluacion" AS ENUM ('calificada', 'intento_cambiado', 'nota_recalculada', 'retroalimentacion', 'no_rendida', 'archivo_agregado', 'archivo_retirado');

-- AlterTable
ALTER TABLE "respuestas_intento" ADD COLUMN     "texto" TEXT;

-- AlterTable
ALTER TABLE "versiones_pregunta" ADD COLUMN     "formatos_adjuntos" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "max_adjuntos" INTEGER,
ADD COLUMN     "permite_adjuntos" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "respuesta_modelo" TEXT,
ADD COLUMN     "tamano_maximo_mb" INTEGER;

-- CreateTable
CREATE TABLE "archivos_respuesta" (
    "id" TEXT NOT NULL,
    "respuesta_intento_id" TEXT NOT NULL,
    "archivo_id" TEXT NOT NULL,
    "vigente" BOOLEAN NOT NULL DEFAULT true,
    "subido_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retirado_en" TIMESTAMPTZ(3),

    CONSTRAINT "archivos_respuesta_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "puntuaciones_pregunta" (
    "id" TEXT NOT NULL,
    "pregunta_intento_id" TEXT NOT NULL,
    "puntos" DECIMAL(6,2) NOT NULL,
    "tipo" "tipo_puntuacion" NOT NULL,
    "comentario" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "revisado_por_id" TEXT NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "puntuaciones_pregunta_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "versiones_puntuacion_pregunta" (
    "id" TEXT NOT NULL,
    "puntuacion_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "tipo" "tipo_puntuacion" NOT NULL,
    "cambiado_por_id" TEXT NOT NULL,
    "cambiado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "motivo" TEXT,
    "antes" JSONB,
    "despues" JSONB NOT NULL,

    CONSTRAINT "versiones_puntuacion_pregunta_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "calificaciones_evaluacion" (
    "id" TEXT NOT NULL,
    "evaluacion_id" TEXT NOT NULL,
    "matricula_id" TEXT NOT NULL,
    "intento_id" TEXT,
    "no_rendida" BOOLEAN NOT NULL DEFAULT false,
    "nota" DECIMAL(5,2) NOT NULL,
    "retroalimentacion" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "calificado_por_id" TEXT NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "calificaciones_evaluacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "versiones_calificacion_evaluacion" (
    "id" TEXT NOT NULL,
    "calificacion_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "tipo" "tipo_cambio_calificacion_evaluacion" NOT NULL,
    "cambiado_por_id" TEXT NOT NULL,
    "cambiado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "motivo" TEXT,
    "antes" JSONB,
    "despues" JSONB NOT NULL,

    CONSTRAINT "versiones_calificacion_evaluacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "archivos_retroalimentacion_evaluacion" (
    "id" TEXT NOT NULL,
    "calificacion_id" TEXT NOT NULL,
    "archivo_id" TEXT NOT NULL,
    "vigente" BOOLEAN NOT NULL DEFAULT true,
    "agregado_por_id" TEXT NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retirado_en" TIMESTAMPTZ(3),

    CONSTRAINT "archivos_retroalimentacion_evaluacion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "archivos_respuesta_archivo_id_key" ON "archivos_respuesta"("archivo_id");

-- CreateIndex
CREATE INDEX "archivos_respuesta_respuesta_intento_id_vigente_idx" ON "archivos_respuesta"("respuesta_intento_id", "vigente");

-- CreateIndex
CREATE UNIQUE INDEX "puntuaciones_pregunta_pregunta_intento_id_key" ON "puntuaciones_pregunta"("pregunta_intento_id");

-- CreateIndex
CREATE INDEX "puntuaciones_pregunta_revisado_por_id_idx" ON "puntuaciones_pregunta"("revisado_por_id");

-- CreateIndex
CREATE INDEX "versiones_puntuacion_pregunta_cambiado_por_id_idx" ON "versiones_puntuacion_pregunta"("cambiado_por_id");

-- CreateIndex
CREATE UNIQUE INDEX "versiones_puntuacion_pregunta_puntuacion_id_version_key" ON "versiones_puntuacion_pregunta"("puntuacion_id", "version");

-- CreateIndex
CREATE INDEX "calificaciones_evaluacion_intento_id_idx" ON "calificaciones_evaluacion"("intento_id");

-- CreateIndex
CREATE INDEX "calificaciones_evaluacion_matricula_id_idx" ON "calificaciones_evaluacion"("matricula_id");

-- CreateIndex
CREATE INDEX "calificaciones_evaluacion_calificado_por_id_idx" ON "calificaciones_evaluacion"("calificado_por_id");

-- CreateIndex
CREATE UNIQUE INDEX "calificaciones_evaluacion_evaluacion_id_matricula_id_key" ON "calificaciones_evaluacion"("evaluacion_id", "matricula_id");

-- CreateIndex
CREATE INDEX "versiones_calificacion_evaluacion_cambiado_por_id_idx" ON "versiones_calificacion_evaluacion"("cambiado_por_id");

-- CreateIndex
CREATE UNIQUE INDEX "versiones_calificacion_evaluacion_calificacion_id_version_key" ON "versiones_calificacion_evaluacion"("calificacion_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "archivos_retroalimentacion_evaluacion_archivo_id_key" ON "archivos_retroalimentacion_evaluacion"("archivo_id");

-- CreateIndex
CREATE INDEX "archivos_retroalimentacion_evaluacion_calificacion_id_vigen_idx" ON "archivos_retroalimentacion_evaluacion"("calificacion_id", "vigente");

-- CreateIndex
CREATE INDEX "archivos_retroalimentacion_evaluacion_agregado_por_id_idx" ON "archivos_retroalimentacion_evaluacion"("agregado_por_id");

-- CreateIndex
CREATE UNIQUE INDEX "intentos_evaluacion_id_evaluacion_id_matricula_id_key" ON "intentos_evaluacion"("id", "evaluacion_id", "matricula_id");

-- AddForeignKey
ALTER TABLE "archivos_respuesta" ADD CONSTRAINT "archivos_respuesta_respuesta_intento_id_fkey" FOREIGN KEY ("respuesta_intento_id") REFERENCES "respuestas_intento"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "archivos_respuesta" ADD CONSTRAINT "archivos_respuesta_archivo_id_fkey" FOREIGN KEY ("archivo_id") REFERENCES "archivos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "puntuaciones_pregunta" ADD CONSTRAINT "puntuaciones_pregunta_pregunta_intento_id_fkey" FOREIGN KEY ("pregunta_intento_id") REFERENCES "preguntas_intento"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "puntuaciones_pregunta" ADD CONSTRAINT "puntuaciones_pregunta_revisado_por_id_fkey" FOREIGN KEY ("revisado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "versiones_puntuacion_pregunta" ADD CONSTRAINT "versiones_puntuacion_pregunta_puntuacion_id_fkey" FOREIGN KEY ("puntuacion_id") REFERENCES "puntuaciones_pregunta"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "versiones_puntuacion_pregunta" ADD CONSTRAINT "versiones_puntuacion_pregunta_cambiado_por_id_fkey" FOREIGN KEY ("cambiado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calificaciones_evaluacion" ADD CONSTRAINT "calificaciones_evaluacion_evaluacion_id_fkey" FOREIGN KEY ("evaluacion_id") REFERENCES "evaluaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calificaciones_evaluacion" ADD CONSTRAINT "calificaciones_evaluacion_matricula_id_fkey" FOREIGN KEY ("matricula_id") REFERENCES "matriculas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calificaciones_evaluacion" ADD CONSTRAINT "calificaciones_evaluacion_intento_id_evaluacion_id_matricu_fkey" FOREIGN KEY ("intento_id", "evaluacion_id", "matricula_id") REFERENCES "intentos_evaluacion"("id", "evaluacion_id", "matricula_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "calificaciones_evaluacion" ADD CONSTRAINT "calificaciones_evaluacion_calificado_por_id_fkey" FOREIGN KEY ("calificado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "versiones_calificacion_evaluacion" ADD CONSTRAINT "versiones_calificacion_evaluacion_calificacion_id_fkey" FOREIGN KEY ("calificacion_id") REFERENCES "calificaciones_evaluacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "versiones_calificacion_evaluacion" ADD CONSTRAINT "versiones_calificacion_evaluacion_cambiado_por_id_fkey" FOREIGN KEY ("cambiado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "archivos_retroalimentacion_evaluacion" ADD CONSTRAINT "archivos_retroalimentacion_evaluacion_calificacion_id_fkey" FOREIGN KEY ("calificacion_id") REFERENCES "calificaciones_evaluacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "archivos_retroalimentacion_evaluacion" ADD CONSTRAINT "archivos_retroalimentacion_evaluacion_archivo_id_fkey" FOREIGN KEY ("archivo_id") REFERENCES "archivos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "archivos_retroalimentacion_evaluacion" ADD CONSTRAINT "archivos_retroalimentacion_evaluacion_agregado_por_id_fkey" FOREIGN KEY ("agregado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- ---------------------------------------------------------------------------------------------------------------
-- Reglas de la base de la fase B de §11: preguntas abiertas, adjuntos, revisión, calificación y publicación
-- (D-194…D-199, D-209…D-218). Las funciones `envio_inmutable` y `envio_sin_borrado` son las de la migración de actividades.
-- ATENCIÓN: `app.limpieza_pruebas` solo debe fijarse en la transacción de las pruebas de integración.
-- ---------------------------------------------------------------------------------------------------------------

-- Adjuntos y respuesta modelo de la versión de una abierta (D-209, D-214): formatos de D-137, de 1 a 20 MB y de 1 a 5 archivos.
ALTER TABLE "versiones_pregunta" ADD CONSTRAINT "versiones_pregunta_adjuntos" CHECK (
  "formatos_adjuntos" <@ ARRAY['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'jpg', 'jpeg', 'png']::text[]
  AND ("permite_adjuntos" = (cardinality("formatos_adjuntos") > 0))
  AND (
    ("permite_adjuntos" AND "tipo" IN ('respuesta_corta', 'respuesta_larga')
      AND "tamano_maximo_mb" IS NOT NULL AND "tamano_maximo_mb" BETWEEN 1 AND 20
      AND "max_adjuntos" IS NOT NULL AND "max_adjuntos" BETWEEN 1 AND 5)
    OR (NOT "permite_adjuntos" AND "tamano_maximo_mb" IS NULL AND "max_adjuntos" IS NULL)
  )
);
ALTER TABLE "versiones_pregunta" ADD CONSTRAINT "versiones_pregunta_respuesta_modelo" CHECK (
  "respuesta_modelo" IS NULL OR ("tipo" IN ('respuesta_corta', 'respuesta_larga') AND char_length("respuesta_modelo") BETWEEN 1 AND 5000)
);

-- Las opciones de una versión: las abiertas no llevan ninguna; el resto, como en la fase A.
CREATE OR REPLACE FUNCTION "version_pregunta_validar_opciones"() RETURNS trigger AS $$
DECLARE
  v_id text;
  v_tipo text;
  total int;
  correctas int;
  fijas boolean;
BEGIN
  IF TG_TABLE_NAME = 'versiones_pregunta' THEN v_id := NEW."id"; ELSE v_id := NEW."version_id"; END IF;
  SELECT "tipo"::text INTO v_tipo FROM "versiones_pregunta" WHERE "id" = v_id;
  IF v_tipo IS NULL THEN RETURN NULL; END IF;
  SELECT count(*), count(*) FILTER (WHERE "correcta"),
         coalesce(bool_and(("orden" = 1 AND "texto" = 'Verdadero') OR ("orden" = 2 AND "texto" = 'Falso')), false)
    INTO total, correctas, fijas
    FROM "opciones_version_pregunta" WHERE "version_id" = v_id;
  IF (v_tipo IN ('respuesta_corta', 'respuesta_larga') AND total <> 0)
     OR (v_tipo = 'seleccion_unica' AND (total < 2 OR correctas <> 1))
     OR (v_tipo = 'seleccion_multiple' AND (total < 2 OR correctas < 1))
     OR (v_tipo = 'verdadero_falso' AND (total <> 2 OR correctas <> 1 OR NOT fijas)) THEN
    RAISE EXCEPTION 'Las opciones de la pregunta no cumplen las reglas de su tipo.' USING ERRCODE = 'check_violation', HINT = 'opciones-invalidas';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

-- Respuesta: solo con el intento en curso. Las abiertas guardan texto (corta ≤ 500, larga ≤ 20 000, D-210) y ninguna opción; las
-- cerradas, solo opciones (de la pregunta del intento, sin repetirse y una sola salvo en la múltiple). Puntos entre 0 y los de la pregunta.
ALTER TABLE "respuestas_intento" ADD CONSTRAINT "respuestas_intento_texto" CHECK ("texto" IS NULL OR char_length("texto") >= 1);
CREATE OR REPLACE FUNCTION "respuesta_intento_validar"() RETURNS trigger AS $$
DECLARE
  p record;
  estado_intento text;
  maximo int;
BEGIN
  SELECT pi."orden_opciones", pi."puntos", pi."intento_id", vp."tipo"::text AS tipo INTO p
    FROM "preguntas_intento" pi JOIN "versiones_pregunta" vp ON vp."id" = pi."version_pregunta_id"
    WHERE pi."id" = NEW."pregunta_intento_id";
  SELECT "estado"::text INTO estado_intento FROM "intentos_evaluacion" WHERE "id" = p."intento_id";
  IF estado_intento IS DISTINCT FROM 'en_curso' THEN
    RAISE EXCEPTION 'El intento ya finalizó: no se escriben respuestas.' USING ERRCODE = 'check_violation', HINT = 'intento-finalizado';
  END IF;
  IF p.tipo IN ('respuesta_corta', 'respuesta_larga') THEN
    IF cardinality(NEW."opciones_elegidas") <> 0 THEN
      RAISE EXCEPTION 'Una pregunta abierta no lleva opciones elegidas.' USING ERRCODE = 'check_violation', HINT = 'opciones-invalidas';
    END IF;
    maximo := 20000;
    IF p.tipo = 'respuesta_corta' THEN maximo := 500; END IF;
    IF NEW."texto" IS NOT NULL AND char_length(NEW."texto") > maximo THEN
      RAISE EXCEPTION 'El texto de la respuesta supera el máximo de la pregunta.' USING ERRCODE = 'check_violation', HINT = 'texto-invalido';
    END IF;
  ELSE
    IF NEW."texto" IS NOT NULL THEN
      RAISE EXCEPTION 'Una pregunta cerrada no lleva texto.' USING ERRCODE = 'check_violation', HINT = 'texto-invalido';
    END IF;
    IF NOT (NEW."opciones_elegidas" <@ p."orden_opciones")
       OR cardinality(NEW."opciones_elegidas") <> (SELECT count(DISTINCT x) FROM unnest(NEW."opciones_elegidas") AS x)
       OR (p.tipo <> 'seleccion_multiple' AND cardinality(NEW."opciones_elegidas") > 1) THEN
      RAISE EXCEPTION 'Las opciones elegidas no son válidas para la pregunta.' USING ERRCODE = 'check_violation', HINT = 'opciones-invalidas';
    END IF;
  END IF;
  IF NEW."puntos_obtenidos" IS NOT NULL AND NEW."puntos_obtenidos" > p."puntos" THEN
    RAISE EXCEPTION 'Los puntos obtenidos superan los de la pregunta.' USING ERRCODE = 'check_violation', HINT = 'opciones-invalidas';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Adjuntos de la respuesta (D-200, D-217): solo con el intento en curso, en una pregunta que los permite y sin pasar del máximo de
-- vigentes. Retirar solo cambia `vigente` y `retirado_en`; nada se borra.
ALTER TABLE "archivos_respuesta" ADD CONSTRAINT "archivos_respuesta_vigente" CHECK ("vigente" = ("retirado_en" IS NULL));
CREATE FUNCTION "archivo_respuesta_insertar"() RETURNS trigger AS $$
DECLARE
  r record;
  vigentes int;
BEGIN
  SELECT i."estado"::text AS estado, vp."permite_adjuntos", vp."max_adjuntos" INTO r
    FROM "respuestas_intento" ri
    JOIN "preguntas_intento" pi ON pi."id" = ri."pregunta_intento_id"
    JOIN "intentos_evaluacion" i ON i."id" = pi."intento_id"
    JOIN "versiones_pregunta" vp ON vp."id" = pi."version_pregunta_id"
    WHERE ri."id" = NEW."respuesta_intento_id";
  IF r.estado IS DISTINCT FROM 'en_curso' THEN
    RAISE EXCEPTION 'El intento ya finalizó: no se agregan adjuntos.' USING ERRCODE = 'check_violation', HINT = 'intento-finalizado';
  END IF;
  IF r."permite_adjuntos" IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'La pregunta no admite adjuntos.' USING ERRCODE = 'check_violation', HINT = 'adjuntos-no-permitidos';
  END IF;
  IF NOT NEW."vigente" THEN
    RAISE EXCEPTION 'Un adjunto nuevo nace vigente.' USING ERRCODE = 'check_violation', HINT = 'envio-inmutable';
  END IF;
  SELECT count(*) INTO vigentes FROM "archivos_respuesta" WHERE "respuesta_intento_id" = NEW."respuesta_intento_id" AND "vigente";
  IF vigentes >= r."max_adjuntos" THEN
    RAISE EXCEPTION 'La respuesta ya tiene el máximo de adjuntos.' USING ERRCODE = 'check_violation', HINT = 'demasiados-adjuntos';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "archivos_respuesta_insertar" BEFORE INSERT ON "archivos_respuesta" FOR EACH ROW EXECUTE FUNCTION "archivo_respuesta_insertar"();

CREATE FUNCTION "archivo_respuesta_actualizar"() RETURNS trigger AS $$
DECLARE
  estado_intento text;
BEGIN
  IF NEW."respuesta_intento_id" IS DISTINCT FROM OLD."respuesta_intento_id" OR NEW."archivo_id" IS DISTINCT FROM OLD."archivo_id"
     OR NEW."subido_en" IS DISTINCT FROM OLD."subido_en" OR NOT OLD."vigente" OR NEW."vigente" THEN
    RAISE EXCEPTION 'Un adjunto solo se retira (pasa de vigente a retirado).' USING ERRCODE = 'check_violation', HINT = 'envio-inmutable';
  END IF;
  SELECT i."estado"::text INTO estado_intento
    FROM "respuestas_intento" ri JOIN "preguntas_intento" pi ON pi."id" = ri."pregunta_intento_id" JOIN "intentos_evaluacion" i ON i."id" = pi."intento_id"
    WHERE ri."id" = NEW."respuesta_intento_id";
  IF estado_intento IS DISTINCT FROM 'en_curso' THEN
    RAISE EXCEPTION 'El intento ya finalizó: no se retiran adjuntos.' USING ERRCODE = 'check_violation', HINT = 'intento-finalizado';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "archivos_respuesta_actualizar" BEFORE UPDATE ON "archivos_respuesta" FOR EACH ROW EXECUTE FUNCTION "archivo_respuesta_actualizar"();
CREATE TRIGGER "archivos_respuesta_sin_borrado" BEFORE DELETE ON "archivos_respuesta" FOR EACH ROW EXECUTE FUNCTION "envio_sin_borrado"();

-- Puntuación manual (D-194, D-199): de un intento FINALIZADO, entre 0 y los puntos de la pregunta; `revision` en las abiertas y
-- `ajuste` en las cerradas. La pregunta del intento no cambia. Nada se borra.
ALTER TABLE "puntuaciones_pregunta" ADD CONSTRAINT "puntuaciones_pregunta_puntos" CHECK ("puntos" >= 0);
ALTER TABLE "puntuaciones_pregunta" ADD CONSTRAINT "puntuaciones_pregunta_comentario" CHECK ("comentario" IS NULL OR char_length("comentario") BETWEEN 1 AND 2000);
ALTER TABLE "puntuaciones_pregunta" ADD CONSTRAINT "puntuaciones_pregunta_version" CHECK ("version" >= 1);
CREATE FUNCTION "puntuacion_pregunta_validar"() RETURNS trigger AS $$
DECLARE
  p record;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW."pregunta_intento_id" IS DISTINCT FROM OLD."pregunta_intento_id" THEN
    RAISE EXCEPTION 'La puntuación no cambia de pregunta.' USING ERRCODE = 'check_violation', HINT = 'envio-inmutable';
  END IF;
  SELECT pi."puntos", i."estado"::text AS estado, vp."tipo"::text AS tipo INTO p
    FROM "preguntas_intento" pi JOIN "intentos_evaluacion" i ON i."id" = pi."intento_id" JOIN "versiones_pregunta" vp ON vp."id" = pi."version_pregunta_id"
    WHERE pi."id" = NEW."pregunta_intento_id";
  IF p.estado IS DISTINCT FROM 'finalizado' THEN
    RAISE EXCEPTION 'Solo se puntúa un intento finalizado.' USING ERRCODE = 'check_violation', HINT = 'intento-en-curso';
  END IF;
  IF NEW."puntos" > p."puntos" THEN
    RAISE EXCEPTION 'Los puntos superan los de la pregunta.' USING ERRCODE = 'check_violation', HINT = 'puntos-fuera-de-rango';
  END IF;
  IF (p.tipo IN ('respuesta_corta', 'respuesta_larga')) <> (NEW."tipo" = 'revision') THEN
    RAISE EXCEPTION 'El tipo de puntuación no corresponde al tipo de pregunta.' USING ERRCODE = 'check_violation', HINT = 'tipo-incoherente';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "puntuaciones_pregunta_validar" BEFORE INSERT OR UPDATE ON "puntuaciones_pregunta" FOR EACH ROW EXECUTE FUNCTION "puntuacion_pregunta_validar"();
CREATE TRIGGER "puntuaciones_pregunta_sin_borrado" BEFORE DELETE ON "puntuaciones_pregunta" FOR EACH ROW EXECUTE FUNCTION "envio_sin_borrado"();

-- Historial de la puntuación: inmutable; un ajuste (D-199) siempre lleva motivo.
ALTER TABLE "versiones_puntuacion_pregunta" ADD CONSTRAINT "versiones_puntuacion_pregunta_version" CHECK ("version" >= 1);
ALTER TABLE "versiones_puntuacion_pregunta" ADD CONSTRAINT "versiones_puntuacion_pregunta_motivo" CHECK (
  ("motivo" IS NULL OR char_length("motivo") <= 500) AND ("tipo" <> 'ajuste' OR ("motivo" IS NOT NULL AND char_length("motivo") >= 3))
);
CREATE TRIGGER "versiones_puntuacion_pregunta_inmutable" BEFORE UPDATE ON "versiones_puntuacion_pregunta" FOR EACH ROW EXECUTE FUNCTION "envio_inmutable"();
CREATE TRIGGER "versiones_puntuacion_pregunta_sin_borrado" BEFORE DELETE ON "versiones_puntuacion_pregunta" FOR EACH ROW EXECUTE FUNCTION "envio_sin_borrado"();

-- Calificación de la evaluación (D-195, D-198, D-216): nota de 0 a 100; «No rendida» ⇔ sin intento, con nota 0 y sin comentario.
ALTER TABLE "calificaciones_evaluacion" ADD CONSTRAINT "calificaciones_evaluacion_notas" CHECK (
  "nota" BETWEEN 0 AND 100 AND ("no_rendida" = ("intento_id" IS NULL)) AND (NOT "no_rendida" OR ("nota" = 0 AND "retroalimentacion" IS NULL))
);
ALTER TABLE "calificaciones_evaluacion" ADD CONSTRAINT "calificaciones_evaluacion_retroalimentacion" CHECK ("retroalimentacion" IS NULL OR char_length("retroalimentacion") BETWEEN 1 AND 5000);
ALTER TABLE "calificaciones_evaluacion" ADD CONSTRAINT "calificaciones_evaluacion_version" CHECK ("version" >= 1);
CREATE FUNCTION "calificacion_evaluacion_validar"() RETURNS trigger AS $$
DECLARE
  conv_evaluacion text;
  conv_matricula text;
  estado_intento text;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW."evaluacion_id" IS DISTINCT FROM OLD."evaluacion_id" OR NEW."matricula_id" IS DISTINCT FROM OLD."matricula_id" OR NEW."no_rendida" IS DISTINCT FROM OLD."no_rendida") THEN
    RAISE EXCEPTION 'Una calificación no cambia de evaluación, de estudiante ni de naturaleza.' USING ERRCODE = 'check_violation', HINT = 'envio-inmutable';
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT c."convocatoria_id" INTO conv_evaluacion
      FROM "evaluaciones" ev JOIN "asignaturas" a ON a."id" = ev."asignatura_id" JOIN "cursos" c ON c."id" = a."curso_id"
      WHERE ev."id" = NEW."evaluacion_id";
    SELECT m."convocatoria_id" INTO conv_matricula FROM "matriculas" m WHERE m."id" = NEW."matricula_id";
    IF conv_evaluacion IS DISTINCT FROM conv_matricula THEN
      RAISE EXCEPTION 'La matrícula no es del curso de la evaluación.' USING ERRCODE = 'check_violation', HINT = 'matricula-ajena';
    END IF;
    IF NEW."no_rendida" AND EXISTS (SELECT 1 FROM "intentos_evaluacion" WHERE "evaluacion_id" = NEW."evaluacion_id" AND "matricula_id" = NEW."matricula_id") THEN
      RAISE EXCEPTION 'Quien tiene intentos no puede quedar como No rendida.' USING ERRCODE = 'check_violation', HINT = 'ya-rindio';
    END IF;
  END IF;
  IF NEW."intento_id" IS NOT NULL THEN
    SELECT "estado"::text INTO estado_intento FROM "intentos_evaluacion" WHERE "id" = NEW."intento_id";
    IF estado_intento IS DISTINCT FROM 'finalizado' THEN
      RAISE EXCEPTION 'Solo cuenta un intento finalizado.' USING ERRCODE = 'check_violation', HINT = 'intento-en-curso';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "calificaciones_evaluacion_validar" BEFORE INSERT OR UPDATE ON "calificaciones_evaluacion" FOR EACH ROW EXECUTE FUNCTION "calificacion_evaluacion_validar"();
CREATE TRIGGER "calificaciones_evaluacion_sin_borrado" BEFORE DELETE ON "calificaciones_evaluacion" FOR EACH ROW EXECUTE FUNCTION "envio_sin_borrado"();

ALTER TABLE "versiones_calificacion_evaluacion" ADD CONSTRAINT "versiones_calificacion_evaluacion_version" CHECK ("version" >= 1);
ALTER TABLE "versiones_calificacion_evaluacion" ADD CONSTRAINT "versiones_calificacion_evaluacion_motivo" CHECK ("motivo" IS NULL OR char_length("motivo") <= 500);
CREATE TRIGGER "versiones_calificacion_evaluacion_inmutable" BEFORE UPDATE ON "versiones_calificacion_evaluacion" FOR EACH ROW EXECUTE FUNCTION "envio_inmutable"();
CREATE TRIGGER "versiones_calificacion_evaluacion_sin_borrado" BEFORE DELETE ON "versiones_calificacion_evaluacion" FOR EACH ROW EXECUTE FUNCTION "envio_sin_borrado"();

-- Archivos de la retroalimentación (D-215): como los de las calificaciones de actividades; solo en calificaciones con intento.
ALTER TABLE "archivos_retroalimentacion_evaluacion" ADD CONSTRAINT "archivos_retroalimentacion_evaluacion_vigente" CHECK ("vigente" = ("retirado_en" IS NULL));
CREATE FUNCTION "archivo_retroalimentacion_evaluacion_validar"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."calificacion_id" IS DISTINCT FROM OLD."calificacion_id" OR NEW."archivo_id" IS DISTINCT FROM OLD."archivo_id" THEN
      RAISE EXCEPTION 'Un archivo de retroalimentación no cambia de calificación ni de archivo.' USING ERRCODE = 'check_violation', HINT = 'envio-inmutable';
    END IF;
  ELSIF EXISTS (SELECT 1 FROM "calificaciones_evaluacion" WHERE "id" = NEW."calificacion_id" AND "no_rendida") THEN
    RAISE EXCEPTION 'Una calificación «No rendida» no lleva archivos.' USING ERRCODE = 'check_violation', HINT = 'envio-inmutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "archivos_retroalimentacion_evaluacion_validar" BEFORE INSERT OR UPDATE ON "archivos_retroalimentacion_evaluacion" FOR EACH ROW EXECUTE FUNCTION "archivo_retroalimentacion_evaluacion_validar"();
CREATE TRIGGER "archivos_retroalimentacion_evaluacion_sin_borrado" BEFORE DELETE ON "archivos_retroalimentacion_evaluacion" FOR EACH ROW EXECUTE FUNCTION "envio_sin_borrado"();

-- CreateEnum
CREATE TYPE "tipo_pregunta" AS ENUM ('seleccion_unica', 'seleccion_multiple', 'verdadero_falso');

-- CreateEnum
CREATE TYPE "estado_evaluacion" AS ENUM ('borrador', 'publicada');

-- CreateEnum
CREATE TYPE "navegacion_evaluacion" AS ENUM ('libre', 'secuencial');

-- CreateEnum
CREATE TYPE "momento_revision" AS ENUM ('al_enviar', 'al_cierre', 'al_publicar', 'nunca');

-- CreateEnum
CREATE TYPE "estado_intento_evaluacion" AS ENUM ('en_curso', 'finalizado');

-- CreateEnum
CREATE TYPE "origen_fin_intento" AS ENUM ('estudiante', 'tiempo', 'cierre_general');

-- CreateTable
CREATE TABLE "temas_pregunta" (
    "id" TEXT NOT NULL,
    "asignatura_id" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "temas_pregunta_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "preguntas" (
    "id" TEXT NOT NULL,
    "asignatura_id" TEXT NOT NULL,
    "tema_id" TEXT,
    "tipo" "tipo_pregunta" NOT NULL,
    "version_actual" INTEGER NOT NULL DEFAULT 1,
    "archivada_en" TIMESTAMPTZ(3),
    "creado_por_id" TEXT NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "preguntas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "versiones_pregunta" (
    "id" TEXT NOT NULL,
    "pregunta_id" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "enunciado" TEXT NOT NULL,
    "tipo" "tipo_pregunta" NOT NULL,
    "motivo" TEXT,
    "autor_id" TEXT NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "versiones_pregunta_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "opciones_version_pregunta" (
    "id" TEXT NOT NULL,
    "version_id" TEXT NOT NULL,
    "orden" INTEGER NOT NULL,
    "texto" TEXT NOT NULL,
    "correcta" BOOLEAN NOT NULL,

    CONSTRAINT "opciones_version_pregunta_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evaluaciones" (
    "id" TEXT NOT NULL,
    "asignatura_id" TEXT NOT NULL,
    "titulo" TEXT NOT NULL,
    "instrucciones" TEXT,
    "estado" "estado_evaluacion" NOT NULL DEFAULT 'borrador',
    "fecha_publicacion" TIMESTAMPTZ(3) NOT NULL,
    "fecha_apertura" TIMESTAMPTZ(3) NOT NULL,
    "fecha_cierre" TIMESTAMPTZ(3) NOT NULL,
    "cierre_vigente" TIMESTAMPTZ(3) NOT NULL,
    "duracion_minutos" INTEGER NOT NULL,
    "intentos_maximos" INTEGER NOT NULL,
    "navegacion" "navegacion_evaluacion" NOT NULL DEFAULT 'libre',
    "orden_aleatorio_preguntas" BOOLEAN NOT NULL DEFAULT false,
    "orden_aleatorio_opciones" BOOLEAN NOT NULL DEFAULT false,
    "ver_respuestas" "momento_revision" NOT NULL DEFAULT 'al_publicar',
    "ver_aciertos" "momento_revision" NOT NULL DEFAULT 'al_publicar',
    "ver_correctas" "momento_revision" NOT NULL DEFAULT 'al_publicar',
    "version" INTEGER NOT NULL DEFAULT 1,
    "creado_por_id" TEXT NOT NULL,
    "calificaciones_publicadas_en" TIMESTAMPTZ(3),
    "calificaciones_publicadas_por_id" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "evaluaciones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "versiones_evaluacion" (
    "id" TEXT NOT NULL,
    "evaluacion_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "cambiado_por_id" TEXT NOT NULL,
    "cambiado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "motivo" TEXT,
    "antes" JSONB,
    "despues" JSONB NOT NULL,

    CONSTRAINT "versiones_evaluacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cambios_disponibilidad_evaluacion" (
    "id" TEXT NOT NULL,
    "evaluacion_id" TEXT NOT NULL,
    "tipo" "tipo_cambio_disponibilidad" NOT NULL,
    "ciclo" INTEGER NOT NULL DEFAULT 1,
    "efectivo_en" TIMESTAMPTZ(3) NOT NULL,
    "registrado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "origen" "origen_cambio_disponibilidad" NOT NULL,
    "actor_id" TEXT,
    "motivo" TEXT,

    CONSTRAINT "cambios_disponibilidad_evaluacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "preguntas_evaluacion" (
    "id" TEXT NOT NULL,
    "evaluacion_id" TEXT NOT NULL,
    "pregunta_id" TEXT NOT NULL,
    "version_pregunta_id" TEXT NOT NULL,
    "orden" INTEGER NOT NULL,
    "puntos" DECIMAL(6,2) NOT NULL,
    "obligatoria" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "preguntas_evaluacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "intentos_evaluacion" (
    "id" TEXT NOT NULL,
    "evaluacion_id" TEXT NOT NULL,
    "matricula_id" TEXT NOT NULL,
    "estudiante_id" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "iniciado_en" TIMESTAMPTZ(3) NOT NULL,
    "limite_en" TIMESTAMPTZ(3) NOT NULL,
    "estado" "estado_intento_evaluacion" NOT NULL DEFAULT 'en_curso',
    "pregunta_actual" INTEGER NOT NULL DEFAULT 1,
    "finalizado_en" TIMESTAMPTZ(3),
    "origen_fin" "origen_fin_intento",
    "puntos_obtenidos" DECIMAL(8,2),
    "puntos_posibles" DECIMAL(8,2) NOT NULL,
    "nota_automatica" DECIMAL(5,2),
    "pendiente_revision" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "intentos_evaluacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "preguntas_intento" (
    "id" TEXT NOT NULL,
    "intento_id" TEXT NOT NULL,
    "version_pregunta_id" TEXT NOT NULL,
    "orden_mostrado" INTEGER NOT NULL,
    "puntos" DECIMAL(6,2) NOT NULL,
    "obligatoria" BOOLEAN NOT NULL,
    "orden_opciones" TEXT[],

    CONSTRAINT "preguntas_intento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "respuestas_intento" (
    "id" TEXT NOT NULL,
    "pregunta_intento_id" TEXT NOT NULL,
    "opciones_elegidas" TEXT[],
    "guardado_en" TIMESTAMPTZ(3) NOT NULL,
    "puntos_obtenidos" DECIMAL(6,2),
    "correcta" BOOLEAN,

    CONSTRAINT "respuestas_intento_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "temas_pregunta_asignatura_id_idx" ON "temas_pregunta"("asignatura_id");

-- CreateIndex
CREATE UNIQUE INDEX "temas_pregunta_id_asignatura_id_key" ON "temas_pregunta"("id", "asignatura_id");

-- CreateIndex
CREATE INDEX "preguntas_asignatura_id_archivada_en_idx" ON "preguntas"("asignatura_id", "archivada_en");

-- CreateIndex
CREATE INDEX "preguntas_tema_id_idx" ON "preguntas"("tema_id");

-- CreateIndex
CREATE INDEX "preguntas_creado_por_id_idx" ON "preguntas"("creado_por_id");

-- CreateIndex
CREATE UNIQUE INDEX "preguntas_id_asignatura_id_key" ON "preguntas"("id", "asignatura_id");

-- CreateIndex
CREATE UNIQUE INDEX "preguntas_id_tipo_key" ON "preguntas"("id", "tipo");

-- CreateIndex
CREATE INDEX "versiones_pregunta_autor_id_idx" ON "versiones_pregunta"("autor_id");

-- CreateIndex
CREATE UNIQUE INDEX "versiones_pregunta_pregunta_id_numero_key" ON "versiones_pregunta"("pregunta_id", "numero");

-- CreateIndex
CREATE UNIQUE INDEX "versiones_pregunta_id_pregunta_id_key" ON "versiones_pregunta"("id", "pregunta_id");

-- CreateIndex
CREATE UNIQUE INDEX "opciones_version_pregunta_version_id_orden_key" ON "opciones_version_pregunta"("version_id", "orden");

-- CreateIndex
CREATE INDEX "evaluaciones_asignatura_id_estado_idx" ON "evaluaciones"("asignatura_id", "estado");

-- CreateIndex
CREATE INDEX "evaluaciones_creado_por_id_idx" ON "evaluaciones"("creado_por_id");

-- CreateIndex
CREATE INDEX "evaluaciones_calificaciones_publicadas_por_id_idx" ON "evaluaciones"("calificaciones_publicadas_por_id");

-- CreateIndex
CREATE INDEX "versiones_evaluacion_cambiado_por_id_idx" ON "versiones_evaluacion"("cambiado_por_id");

-- CreateIndex
CREATE UNIQUE INDEX "versiones_evaluacion_evaluacion_id_version_key" ON "versiones_evaluacion"("evaluacion_id", "version");

-- CreateIndex
CREATE INDEX "cambios_disponibilidad_evaluacion_evaluacion_id_idx" ON "cambios_disponibilidad_evaluacion"("evaluacion_id");

-- CreateIndex
CREATE INDEX "cambios_disponibilidad_evaluacion_actor_id_idx" ON "cambios_disponibilidad_evaluacion"("actor_id");

-- CreateIndex
CREATE INDEX "preguntas_evaluacion_version_pregunta_id_idx" ON "preguntas_evaluacion"("version_pregunta_id");

-- CreateIndex
CREATE UNIQUE INDEX "preguntas_evaluacion_evaluacion_id_orden_key" ON "preguntas_evaluacion"("evaluacion_id", "orden");

-- CreateIndex
CREATE UNIQUE INDEX "preguntas_evaluacion_evaluacion_id_pregunta_id_key" ON "preguntas_evaluacion"("evaluacion_id", "pregunta_id");

-- CreateIndex
CREATE INDEX "intentos_evaluacion_matricula_id_idx" ON "intentos_evaluacion"("matricula_id");

-- CreateIndex
CREATE INDEX "intentos_evaluacion_estudiante_id_idx" ON "intentos_evaluacion"("estudiante_id");

-- CreateIndex
CREATE INDEX "intentos_evaluacion_estado_limite_en_idx" ON "intentos_evaluacion"("estado", "limite_en");

-- CreateIndex
CREATE UNIQUE INDEX "intentos_evaluacion_evaluacion_id_matricula_id_numero_key" ON "intentos_evaluacion"("evaluacion_id", "matricula_id", "numero");

-- CreateIndex
CREATE INDEX "preguntas_intento_version_pregunta_id_idx" ON "preguntas_intento"("version_pregunta_id");

-- CreateIndex
CREATE UNIQUE INDEX "preguntas_intento_intento_id_orden_mostrado_key" ON "preguntas_intento"("intento_id", "orden_mostrado");

-- CreateIndex
CREATE UNIQUE INDEX "preguntas_intento_intento_id_version_pregunta_id_key" ON "preguntas_intento"("intento_id", "version_pregunta_id");

-- CreateIndex
CREATE UNIQUE INDEX "respuestas_intento_pregunta_intento_id_key" ON "respuestas_intento"("pregunta_intento_id");

-- AddForeignKey
ALTER TABLE "temas_pregunta" ADD CONSTRAINT "temas_pregunta_asignatura_id_fkey" FOREIGN KEY ("asignatura_id") REFERENCES "asignaturas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "preguntas" ADD CONSTRAINT "preguntas_asignatura_id_fkey" FOREIGN KEY ("asignatura_id") REFERENCES "asignaturas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "preguntas" ADD CONSTRAINT "preguntas_tema_id_asignatura_id_fkey" FOREIGN KEY ("tema_id", "asignatura_id") REFERENCES "temas_pregunta"("id", "asignatura_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "preguntas" ADD CONSTRAINT "preguntas_creado_por_id_fkey" FOREIGN KEY ("creado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "versiones_pregunta" ADD CONSTRAINT "versiones_pregunta_pregunta_id_tipo_fkey" FOREIGN KEY ("pregunta_id", "tipo") REFERENCES "preguntas"("id", "tipo") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "versiones_pregunta" ADD CONSTRAINT "versiones_pregunta_autor_id_fkey" FOREIGN KEY ("autor_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "opciones_version_pregunta" ADD CONSTRAINT "opciones_version_pregunta_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "versiones_pregunta"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluaciones" ADD CONSTRAINT "evaluaciones_asignatura_id_fkey" FOREIGN KEY ("asignatura_id") REFERENCES "asignaturas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluaciones" ADD CONSTRAINT "evaluaciones_creado_por_id_fkey" FOREIGN KEY ("creado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evaluaciones" ADD CONSTRAINT "evaluaciones_calificaciones_publicadas_por_id_fkey" FOREIGN KEY ("calificaciones_publicadas_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "versiones_evaluacion" ADD CONSTRAINT "versiones_evaluacion_evaluacion_id_fkey" FOREIGN KEY ("evaluacion_id") REFERENCES "evaluaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "versiones_evaluacion" ADD CONSTRAINT "versiones_evaluacion_cambiado_por_id_fkey" FOREIGN KEY ("cambiado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cambios_disponibilidad_evaluacion" ADD CONSTRAINT "cambios_disponibilidad_evaluacion_evaluacion_id_fkey" FOREIGN KEY ("evaluacion_id") REFERENCES "evaluaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cambios_disponibilidad_evaluacion" ADD CONSTRAINT "cambios_disponibilidad_evaluacion_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "preguntas_evaluacion" ADD CONSTRAINT "preguntas_evaluacion_evaluacion_id_fkey" FOREIGN KEY ("evaluacion_id") REFERENCES "evaluaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "preguntas_evaluacion" ADD CONSTRAINT "preguntas_evaluacion_version_pregunta_id_pregunta_id_fkey" FOREIGN KEY ("version_pregunta_id", "pregunta_id") REFERENCES "versiones_pregunta"("id", "pregunta_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "intentos_evaluacion" ADD CONSTRAINT "intentos_evaluacion_evaluacion_id_fkey" FOREIGN KEY ("evaluacion_id") REFERENCES "evaluaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intentos_evaluacion" ADD CONSTRAINT "intentos_evaluacion_matricula_id_estudiante_id_fkey" FOREIGN KEY ("matricula_id", "estudiante_id") REFERENCES "matriculas"("id", "estudiante_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "intentos_evaluacion" ADD CONSTRAINT "intentos_evaluacion_estudiante_id_fkey" FOREIGN KEY ("estudiante_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "preguntas_intento" ADD CONSTRAINT "preguntas_intento_intento_id_fkey" FOREIGN KEY ("intento_id") REFERENCES "intentos_evaluacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "preguntas_intento" ADD CONSTRAINT "preguntas_intento_version_pregunta_id_fkey" FOREIGN KEY ("version_pregunta_id") REFERENCES "versiones_pregunta"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "respuestas_intento" ADD CONSTRAINT "respuestas_intento_pregunta_intento_id_fkey" FOREIGN KEY ("pregunta_intento_id") REFERENCES "preguntas_intento"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------------------------------------------
-- Reglas de la base de las evaluaciones en línea (§11, fase A, D-181…D-204).
-- Las funciones `envio_inmutable` y `envio_sin_borrado` son las de la migración de actividades y entregas.
-- ATENCIÓN: `app.limpieza_pruebas` solo debe fijarse en la transacción de las pruebas de integración (ver esa migración).
-- ---------------------------------------------------------------------------------------------------------------

-- D-186: el nombre del tema es único por asignatura sin distinguir mayúsculas.
CREATE UNIQUE INDEX "temas_pregunta_asignatura_nombre_minusculas" ON "temas_pregunta" ("asignatura_id", lower("nombre"));
ALTER TABLE "temas_pregunta" ADD CONSTRAINT "temas_pregunta_nombre" CHECK (char_length("nombre") BETWEEN 1 AND 100);

-- Banco: versión desde 1, enunciado y opciones acotados.
ALTER TABLE "preguntas" ADD CONSTRAINT "preguntas_version" CHECK ("version_actual" >= 1);
ALTER TABLE "versiones_pregunta" ADD CONSTRAINT "versiones_pregunta_numero" CHECK ("numero" >= 1);
ALTER TABLE "versiones_pregunta" ADD CONSTRAINT "versiones_pregunta_enunciado" CHECK (char_length("enunciado") BETWEEN 1 AND 5000);
ALTER TABLE "versiones_pregunta" ADD CONSTRAINT "versiones_pregunta_motivo" CHECK ("motivo" IS NULL OR char_length("motivo") <= 500);
ALTER TABLE "opciones_version_pregunta" ADD CONSTRAINT "opciones_version_pregunta_orden" CHECK ("orden" BETWEEN 1 AND 10);
ALTER TABLE "opciones_version_pregunta" ADD CONSTRAINT "opciones_version_pregunta_texto" CHECK (char_length("texto") BETWEEN 1 AND 1000);

-- Versiones y opciones no se modifican ni se borran (D-187); la pregunta no cambia de asignatura ni de tipo.
CREATE TRIGGER "versiones_pregunta_inmutable" BEFORE UPDATE ON "versiones_pregunta" FOR EACH ROW EXECUTE FUNCTION "envio_inmutable"();
CREATE TRIGGER "opciones_version_pregunta_inmutable" BEFORE UPDATE ON "opciones_version_pregunta" FOR EACH ROW EXECUTE FUNCTION "envio_inmutable"();
CREATE TRIGGER "versiones_pregunta_sin_borrado" BEFORE DELETE ON "versiones_pregunta" FOR EACH ROW EXECUTE FUNCTION "envio_sin_borrado"();
CREATE TRIGGER "opciones_version_pregunta_sin_borrado" BEFORE DELETE ON "opciones_version_pregunta" FOR EACH ROW EXECUTE FUNCTION "envio_sin_borrado"();

CREATE FUNCTION "pregunta_inmutable"() RETURNS trigger AS $$
BEGIN
  IF NEW."asignatura_id" IS DISTINCT FROM OLD."asignatura_id" OR NEW."tipo" IS DISTINCT FROM OLD."tipo" OR NEW."creado_por_id" IS DISTINCT FROM OLD."creado_por_id" THEN
    RAISE EXCEPTION 'Una pregunta no cambia de asignatura, de tipo ni de autor.' USING ERRCODE = 'check_violation', HINT = 'envio-inmutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "preguntas_inmutable" BEFORE UPDATE ON "preguntas" FOR EACH ROW EXECUTE FUNCTION "pregunta_inmutable"();

-- Reglas de las opciones de una versión (diferido: se comprueban al confirmar, con la versión y sus opciones ya insertadas).
--   selección única: ≥ 2 opciones y exactamente 1 correcta; selección múltiple: ≥ 2 opciones y ≥ 1 correcta;
--   verdadero/falso: exactamente 2 opciones fijas («Verdadero» y «Falso», en ese orden) y 1 correcta.
CREATE FUNCTION "version_pregunta_validar_opciones"() RETURNS trigger AS $$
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
  IF (v_tipo = 'seleccion_unica' AND (total < 2 OR correctas <> 1))
     OR (v_tipo = 'seleccion_multiple' AND (total < 2 OR correctas < 1))
     OR (v_tipo = 'verdadero_falso' AND (total <> 2 OR correctas <> 1 OR NOT fijas)) THEN
    RAISE EXCEPTION 'Las opciones de la pregunta no cumplen las reglas de su tipo.' USING ERRCODE = 'check_violation', HINT = 'opciones-invalidas';
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
CREATE CONSTRAINT TRIGGER "versiones_pregunta_opciones" AFTER INSERT ON "versiones_pregunta" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "version_pregunta_validar_opciones"();
CREATE CONSTRAINT TRIGGER "opciones_version_pregunta_validar" AFTER INSERT ON "opciones_version_pregunta" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "version_pregunta_validar_opciones"();

-- Evaluación: textos, fechas (publicación ≤ apertura < cierre), cierre vigente ≥ cierre original, duración 1–480 e intentos 1–10 (D-190).
ALTER TABLE "evaluaciones" ADD CONSTRAINT "evaluaciones_textos" CHECK (
  char_length("titulo") BETWEEN 1 AND 200 AND ("instrucciones" IS NULL OR char_length("instrucciones") <= 10000)
);
ALTER TABLE "evaluaciones" ADD CONSTRAINT "evaluaciones_fechas" CHECK ("fecha_publicacion" <= "fecha_apertura" AND "fecha_apertura" < "fecha_cierre");
ALTER TABLE "evaluaciones" ADD CONSTRAINT "evaluaciones_cierre_vigente" CHECK ("cierre_vigente" >= "fecha_cierre");
ALTER TABLE "evaluaciones" ADD CONSTRAINT "evaluaciones_duracion" CHECK ("duracion_minutos" BETWEEN 1 AND 480);
ALTER TABLE "evaluaciones" ADD CONSTRAINT "evaluaciones_intentos" CHECK ("intentos_maximos" BETWEEN 1 AND 10);
ALTER TABLE "evaluaciones" ADD CONSTRAINT "evaluaciones_version" CHECK ("version" >= 1);
ALTER TABLE "evaluaciones" ADD CONSTRAINT "evaluaciones_calificaciones_publicadas" CHECK (("calificaciones_publicadas_en" IS NULL) = ("calificaciones_publicadas_por_id" IS NULL));
ALTER TABLE "versiones_evaluacion" ADD CONSTRAINT "versiones_evaluacion_version" CHECK ("version" >= 1);
ALTER TABLE "cambios_disponibilidad_evaluacion" ADD CONSTRAINT "cambios_disponibilidad_evaluacion_ciclo" CHECK ("ciclo" >= 1);
ALTER TABLE "cambios_disponibilidad_evaluacion" ADD CONSTRAINT "cambios_disponibilidad_evaluacion_origen" CHECK (("origen" = 'sistema') = ("actor_id" IS NULL));
CREATE UNIQUE INDEX "cambios_disponibilidad_evaluacion_ciclo_tipo" ON "cambios_disponibilidad_evaluacion" ("evaluacion_id", "ciclo", "tipo");
CREATE TRIGGER "versiones_evaluacion_inmutable" BEFORE UPDATE ON "versiones_evaluacion" FOR EACH ROW EXECUTE FUNCTION "envio_inmutable"();
CREATE TRIGGER "cambios_disponibilidad_evaluacion_inmutable" BEFORE UPDATE ON "cambios_disponibilidad_evaluacion" FOR EACH ROW EXECUTE FUNCTION "envio_inmutable"();
CREATE TRIGGER "cambios_disponibilidad_evaluacion_sin_borrado" BEFORE DELETE ON "cambios_disponibilidad_evaluacion" FOR EACH ROW EXECUTE FUNCTION "envio_sin_borrado"();

-- Preguntas de la evaluación: hasta 100 (orden 1…100 y único), puntos > 0 con 2 decimales, y la pregunta es de la misma asignatura.
ALTER TABLE "preguntas_evaluacion" ADD CONSTRAINT "preguntas_evaluacion_orden" CHECK ("orden" BETWEEN 1 AND 100);
ALTER TABLE "preguntas_evaluacion" ADD CONSTRAINT "preguntas_evaluacion_puntos" CHECK ("puntos" > 0);
CREATE FUNCTION "pregunta_evaluacion_validar"() RETURNS trigger AS $$
DECLARE
  asig_evaluacion text;
  asig_pregunta text;
BEGIN
  SELECT "asignatura_id" INTO asig_evaluacion FROM "evaluaciones" WHERE "id" = NEW."evaluacion_id";
  SELECT "asignatura_id" INTO asig_pregunta FROM "preguntas" WHERE "id" = NEW."pregunta_id";
  IF asig_evaluacion IS DISTINCT FROM asig_pregunta THEN
    RAISE EXCEPTION 'La pregunta no es de la asignatura de la evaluación.' USING ERRCODE = 'check_violation', HINT = 'pregunta-ajena';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "preguntas_evaluacion_validar" BEFORE INSERT OR UPDATE ON "preguntas_evaluacion" FOR EACH ROW EXECUTE FUNCTION "pregunta_evaluacion_validar"();

-- Intentos: un solo intento en curso por (evaluación, matrícula) y reglas de coherencia.
CREATE UNIQUE INDEX "intentos_evaluacion_un_en_curso" ON "intentos_evaluacion" ("evaluacion_id", "matricula_id") WHERE "estado" = 'en_curso';
ALTER TABLE "intentos_evaluacion" ADD CONSTRAINT "intentos_evaluacion_numero" CHECK ("numero" >= 1);
ALTER TABLE "intentos_evaluacion" ADD CONSTRAINT "intentos_evaluacion_limite" CHECK ("limite_en" > "iniciado_en");
ALTER TABLE "intentos_evaluacion" ADD CONSTRAINT "intentos_evaluacion_pregunta_actual" CHECK ("pregunta_actual" >= 1);
ALTER TABLE "intentos_evaluacion" ADD CONSTRAINT "intentos_evaluacion_finalizacion" CHECK (
  (("estado" = 'finalizado') = ("finalizado_en" IS NOT NULL))
  AND (("estado" = 'finalizado') = ("origen_fin" IS NOT NULL))
  AND (("estado" = 'finalizado') = ("puntos_obtenidos" IS NOT NULL))
  AND (("estado" = 'finalizado') = ("nota_automatica" IS NOT NULL))
);
ALTER TABLE "intentos_evaluacion" ADD CONSTRAINT "intentos_evaluacion_finalizado_antes_del_limite" CHECK ("finalizado_en" IS NULL OR ("finalizado_en" >= "iniciado_en" AND "finalizado_en" <= "limite_en"));
ALTER TABLE "intentos_evaluacion" ADD CONSTRAINT "intentos_evaluacion_puntos" CHECK ("puntos_posibles" > 0 AND ("puntos_obtenidos" IS NULL OR ("puntos_obtenidos" >= 0 AND "puntos_obtenidos" <= "puntos_posibles")));
ALTER TABLE "intentos_evaluacion" ADD CONSTRAINT "intentos_evaluacion_nota" CHECK ("nota_automatica" IS NULL OR "nota_automatica" BETWEEN 0 AND 100);

CREATE FUNCTION "intento_evaluacion_actualizar"() RETURNS trigger AS $$
BEGIN
  IF OLD."estado" = 'finalizado' THEN
    RAISE EXCEPTION 'Un intento finalizado no se modifica.' USING ERRCODE = 'check_violation', HINT = 'envio-inmutable';
  END IF;
  IF NEW."evaluacion_id" IS DISTINCT FROM OLD."evaluacion_id" OR NEW."matricula_id" IS DISTINCT FROM OLD."matricula_id"
     OR NEW."estudiante_id" IS DISTINCT FROM OLD."estudiante_id" OR NEW."numero" IS DISTINCT FROM OLD."numero"
     OR NEW."iniciado_en" IS DISTINCT FROM OLD."iniciado_en" OR NEW."limite_en" IS DISTINCT FROM OLD."limite_en"
     OR NEW."puntos_posibles" IS DISTINCT FROM OLD."puntos_posibles" THEN
    RAISE EXCEPTION 'Un intento no cambia de evaluación, de estudiante, de número ni de límite.' USING ERRCODE = 'check_violation', HINT = 'envio-inmutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "intentos_evaluacion_actualizar" BEFORE UPDATE ON "intentos_evaluacion" FOR EACH ROW EXECUTE FUNCTION "intento_evaluacion_actualizar"();

-- Al crear un intento: lo inicia una matrícula VIGENTE del curso de la evaluación, y la evaluación está publicada.
CREATE FUNCTION "intento_evaluacion_validar_insercion"() RETURNS trigger AS $$
DECLARE
  conv_evaluacion text;
  estado_evaluacion text;
  conv_matricula text;
  estado_matricula text;
BEGIN
  SELECT c."convocatoria_id", ev."estado"::text INTO conv_evaluacion, estado_evaluacion
    FROM "evaluaciones" ev JOIN "asignaturas" a ON a."id" = ev."asignatura_id" JOIN "cursos" c ON c."id" = a."curso_id"
    WHERE ev."id" = NEW."evaluacion_id";
  SELECT m."convocatoria_id", m."estado"::text INTO conv_matricula, estado_matricula
    FROM "matriculas" m WHERE m."id" = NEW."matricula_id" FOR SHARE;
  IF conv_evaluacion IS DISTINCT FROM conv_matricula THEN
    RAISE EXCEPTION 'La matrícula no es del curso de la evaluación.' USING ERRCODE = 'check_violation', HINT = 'matricula-ajena';
  END IF;
  IF estado_matricula IS DISTINCT FROM 'vigente' THEN
    RAISE EXCEPTION 'La matrícula no está vigente.' USING ERRCODE = 'check_violation', HINT = 'matricula-no-vigente';
  END IF;
  IF estado_evaluacion IS DISTINCT FROM 'publicada' THEN
    RAISE EXCEPTION 'La evaluación no está publicada.' USING ERRCODE = 'check_violation', HINT = 'evaluacion-no-publicada';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "intentos_evaluacion_validar_insercion" BEFORE INSERT ON "intentos_evaluacion" FOR EACH ROW EXECUTE FUNCTION "intento_evaluacion_validar_insercion"();

-- La fotografía del intento no se modifica; ni los intentos ni sus preguntas y respuestas se borran.
ALTER TABLE "preguntas_intento" ADD CONSTRAINT "preguntas_intento_orden" CHECK ("orden_mostrado" BETWEEN 1 AND 100);
ALTER TABLE "preguntas_intento" ADD CONSTRAINT "preguntas_intento_puntos" CHECK ("puntos" > 0);
CREATE TRIGGER "preguntas_intento_inmutable" BEFORE UPDATE ON "preguntas_intento" FOR EACH ROW EXECUTE FUNCTION "envio_inmutable"();
CREATE TRIGGER "preguntas_intento_sin_borrado" BEFORE DELETE ON "preguntas_intento" FOR EACH ROW EXECUTE FUNCTION "envio_sin_borrado"();
CREATE TRIGGER "intentos_evaluacion_sin_borrado" BEFORE DELETE ON "intentos_evaluacion" FOR EACH ROW EXECUTE FUNCTION "envio_sin_borrado"();
CREATE TRIGGER "respuestas_intento_sin_borrado" BEFORE DELETE ON "respuestas_intento" FOR EACH ROW EXECUTE FUNCTION "envio_sin_borrado"();

-- Respuesta: solo mientras el intento está en curso; las opciones elegidas son opciones de la pregunta del intento, sin repetirse, y
-- una sola si la pregunta es de selección única o verdadero/falso. Puntos entre 0 y los de la pregunta.
ALTER TABLE "respuestas_intento" ADD CONSTRAINT "respuestas_intento_puntos" CHECK ("puntos_obtenidos" IS NULL OR "puntos_obtenidos" >= 0);
CREATE FUNCTION "respuesta_intento_validar"() RETURNS trigger AS $$
DECLARE
  p record;
  estado_intento text;
BEGIN
  SELECT pi."orden_opciones", pi."puntos", pi."intento_id", vp."tipo"::text AS tipo INTO p
    FROM "preguntas_intento" pi JOIN "versiones_pregunta" vp ON vp."id" = pi."version_pregunta_id"
    WHERE pi."id" = NEW."pregunta_intento_id";
  SELECT "estado"::text INTO estado_intento FROM "intentos_evaluacion" WHERE "id" = p."intento_id";
  IF estado_intento IS DISTINCT FROM 'en_curso' THEN
    RAISE EXCEPTION 'El intento ya finalizó: no se escriben respuestas.' USING ERRCODE = 'check_violation', HINT = 'intento-finalizado';
  END IF;
  IF NOT (NEW."opciones_elegidas" <@ p."orden_opciones")
     OR cardinality(NEW."opciones_elegidas") <> (SELECT count(DISTINCT x) FROM unnest(NEW."opciones_elegidas") AS x)
     OR (p.tipo <> 'seleccion_multiple' AND cardinality(NEW."opciones_elegidas") > 1) THEN
    RAISE EXCEPTION 'Las opciones elegidas no son válidas para la pregunta.' USING ERRCODE = 'check_violation', HINT = 'opciones-invalidas';
  END IF;
  IF NEW."puntos_obtenidos" IS NOT NULL AND NEW."puntos_obtenidos" > p."puntos" THEN
    RAISE EXCEPTION 'Los puntos obtenidos superan los de la pregunta.' USING ERRCODE = 'check_violation', HINT = 'opciones-invalidas';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "respuestas_intento_validar" BEFORE INSERT OR UPDATE ON "respuestas_intento" FOR EACH ROW EXECUTE FUNCTION "respuesta_intento_validar"();

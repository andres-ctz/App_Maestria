-- CreateEnum
CREATE TYPE "tipo_cambio_calificacion" AS ENUM ('calificada', 'nota_modificada', 'intento_cambiado', 'retroalimentacion', 'penalizacion', 'ajuste_individual', 'sin_entrega', 'archivo_agregado', 'archivo_retirado');

-- AlterTable
ALTER TABLE "actividades" ADD COLUMN     "calificaciones_publicadas_en" TIMESTAMPTZ(3),
ADD COLUMN     "calificaciones_publicadas_por_id" TEXT;

-- CreateTable
CREATE TABLE "calificaciones" (
    "id" TEXT NOT NULL,
    "entrega_id" TEXT NOT NULL,
    "intento_id" TEXT,
    "sin_entrega" BOOLEAN NOT NULL DEFAULT false,
    "nota_original" DECIMAL(5,2) NOT NULL,
    "penalizacion" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "motivo_penalizacion" TEXT,
    "nota" DECIMAL(5,2) NOT NULL,
    "retroalimentacion" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "calificado_por_id" TEXT NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "calificaciones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integrantes_calificacion" (
    "id" TEXT NOT NULL,
    "calificacion_id" TEXT NOT NULL,
    "matricula_id" TEXT NOT NULL,
    "nota_ajustada" DECIMAL(5,2),
    "justificacion" TEXT,

    CONSTRAINT "integrantes_calificacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "versiones_calificacion" (
    "id" TEXT NOT NULL,
    "calificacion_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "tipo" "tipo_cambio_calificacion" NOT NULL,
    "cambiado_por_id" TEXT NOT NULL,
    "cambiado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "motivo" TEXT,
    "antes" JSONB,
    "despues" JSONB NOT NULL,

    CONSTRAINT "versiones_calificacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "archivos_retroalimentacion" (
    "id" TEXT NOT NULL,
    "calificacion_id" TEXT NOT NULL,
    "archivo_id" TEXT NOT NULL,
    "vigente" BOOLEAN NOT NULL DEFAULT true,
    "agregado_por_id" TEXT NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retirado_en" TIMESTAMPTZ(3),

    CONSTRAINT "archivos_retroalimentacion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "calificaciones_entrega_id_key" ON "calificaciones"("entrega_id");

-- CreateIndex
CREATE INDEX "calificaciones_intento_id_idx" ON "calificaciones"("intento_id");

-- CreateIndex
CREATE INDEX "calificaciones_calificado_por_id_idx" ON "calificaciones"("calificado_por_id");

-- CreateIndex
CREATE INDEX "integrantes_calificacion_matricula_id_idx" ON "integrantes_calificacion"("matricula_id");

-- CreateIndex
CREATE UNIQUE INDEX "integrantes_calificacion_calificacion_id_matricula_id_key" ON "integrantes_calificacion"("calificacion_id", "matricula_id");

-- CreateIndex
CREATE INDEX "versiones_calificacion_cambiado_por_id_idx" ON "versiones_calificacion"("cambiado_por_id");

-- CreateIndex
CREATE UNIQUE INDEX "versiones_calificacion_calificacion_id_version_key" ON "versiones_calificacion"("calificacion_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "archivos_retroalimentacion_archivo_id_key" ON "archivos_retroalimentacion"("archivo_id");

-- CreateIndex
CREATE INDEX "archivos_retroalimentacion_calificacion_id_vigente_idx" ON "archivos_retroalimentacion"("calificacion_id", "vigente");

-- CreateIndex
CREATE INDEX "archivos_retroalimentacion_agregado_por_id_idx" ON "archivos_retroalimentacion"("agregado_por_id");

-- CreateIndex
CREATE UNIQUE INDEX "intentos_entrega_id_entrega_id_key" ON "intentos_entrega"("id", "entrega_id");

-- AddForeignKey
ALTER TABLE "actividades" ADD CONSTRAINT "actividades_calificaciones_publicadas_por_id_fkey" FOREIGN KEY ("calificaciones_publicadas_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calificaciones" ADD CONSTRAINT "calificaciones_entrega_id_fkey" FOREIGN KEY ("entrega_id") REFERENCES "entregas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calificaciones" ADD CONSTRAINT "calificaciones_intento_id_entrega_id_fkey" FOREIGN KEY ("intento_id", "entrega_id") REFERENCES "intentos_entrega"("id", "entrega_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "calificaciones" ADD CONSTRAINT "calificaciones_calificado_por_id_fkey" FOREIGN KEY ("calificado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integrantes_calificacion" ADD CONSTRAINT "integrantes_calificacion_calificacion_id_fkey" FOREIGN KEY ("calificacion_id") REFERENCES "calificaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integrantes_calificacion" ADD CONSTRAINT "integrantes_calificacion_matricula_id_fkey" FOREIGN KEY ("matricula_id") REFERENCES "matriculas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "versiones_calificacion" ADD CONSTRAINT "versiones_calificacion_calificacion_id_fkey" FOREIGN KEY ("calificacion_id") REFERENCES "calificaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "versiones_calificacion" ADD CONSTRAINT "versiones_calificacion_cambiado_por_id_fkey" FOREIGN KEY ("cambiado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "archivos_retroalimentacion" ADD CONSTRAINT "archivos_retroalimentacion_calificacion_id_fkey" FOREIGN KEY ("calificacion_id") REFERENCES "calificaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "archivos_retroalimentacion" ADD CONSTRAINT "archivos_retroalimentacion_archivo_id_fkey" FOREIGN KEY ("archivo_id") REFERENCES "archivos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "archivos_retroalimentacion" ADD CONSTRAINT "archivos_retroalimentacion_agregado_por_id_fkey" FOREIGN KEY ("agregado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- ---------------------------------------------------------------------------------------------------------------
-- Reglas de la calificación (§10.6, §10.7, §10.8, D-160…D-167).
-- ---------------------------------------------------------------------------------------------------------------

-- D-161: publicadas ⇔ se sabe quién publicó.
ALTER TABLE "actividades" ADD CONSTRAINT "actividades_calificaciones_publicadas" CHECK (("calificaciones_publicadas_en" IS NULL) = ("calificaciones_publicadas_por_id" IS NULL));

-- D-163: notas de 0 a 100; la penalización resta puntos, lleva motivo y la nota resultante nunca baja de 0.
ALTER TABLE "calificaciones" ADD CONSTRAINT "calificaciones_notas" CHECK (
  "nota_original" BETWEEN 0 AND 100 AND "penalizacion" BETWEEN 0 AND 100 AND "nota" = GREATEST("nota_original" - "penalizacion", 0)
);
ALTER TABLE "calificaciones" ADD CONSTRAINT "calificaciones_motivo_penalizacion" CHECK (("penalizacion" > 0) = ("motivo_penalizacion" IS NOT NULL));
-- D-162: «Sin entrega» ⇔ sin intento, con nota 0 y sin penalización.
ALTER TABLE "calificaciones" ADD CONSTRAINT "calificaciones_sin_entrega" CHECK (
  ("sin_entrega" = ("intento_id" IS NULL)) AND (NOT "sin_entrega" OR ("nota_original" = 0 AND "penalizacion" = 0))
);
-- D-165: comentario de hasta 5000 caracteres.
ALTER TABLE "calificaciones" ADD CONSTRAINT "calificaciones_retroalimentacion" CHECK ("retroalimentacion" IS NULL OR char_length("retroalimentacion") <= 5000);
ALTER TABLE "calificaciones" ADD CONSTRAINT "calificaciones_version" CHECK ("version" >= 1);

-- D-167: el ajuste individual va siempre con su justificación.
ALTER TABLE "integrantes_calificacion" ADD CONSTRAINT "integrantes_calificacion_ajuste" CHECK (
  ("nota_ajustada" IS NULL) = ("justificacion" IS NULL) AND ("nota_ajustada" IS NULL OR "nota_ajustada" BETWEEN 0 AND 100)
);

ALTER TABLE "versiones_calificacion" ADD CONSTRAINT "versiones_calificacion_version" CHECK ("version" >= 1);
ALTER TABLE "archivos_retroalimentacion" ADD CONSTRAINT "archivos_retroalimentacion_vigente" CHECK (("vigente") = ("retirado_en" IS NULL));

-- La calificación no cambia de entrega; el historial no se modifica; nada de esto se borra (solo las pruebas, ver `envio_sin_borrado`).
CREATE FUNCTION "calificacion_inmutable"() RETURNS trigger AS $$
BEGIN
  IF NEW."entrega_id" IS DISTINCT FROM OLD."entrega_id" THEN
    RAISE EXCEPTION 'Una calificación no cambia de entrega.' USING ERRCODE = 'check_violation', HINT = 'envio-inmutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "calificaciones_inmutable" BEFORE UPDATE ON "calificaciones" FOR EACH ROW EXECUTE FUNCTION "calificacion_inmutable"();
CREATE TRIGGER "calificaciones_sin_borrado" BEFORE DELETE ON "calificaciones" FOR EACH ROW EXECUTE FUNCTION "envio_sin_borrado"();
CREATE TRIGGER "versiones_calificacion_inmutable" BEFORE UPDATE ON "versiones_calificacion" FOR EACH ROW EXECUTE FUNCTION "envio_inmutable"();
CREATE TRIGGER "versiones_calificacion_sin_borrado" BEFORE DELETE ON "versiones_calificacion" FOR EACH ROW EXECUTE FUNCTION "envio_sin_borrado"();
CREATE TRIGGER "archivos_retroalimentacion_sin_borrado" BEFORE DELETE ON "archivos_retroalimentacion" FOR EACH ROW EXECUTE FUNCTION "envio_sin_borrado"();

-- Un archivo de retroalimentación no cambia de calificación ni de archivo (retirarlo solo cambia `vigente` y `retirado_en`).
CREATE FUNCTION "archivo_retroalimentacion_inmutable"() RETURNS trigger AS $$
BEGIN
  IF NEW."calificacion_id" IS DISTINCT FROM OLD."calificacion_id" OR NEW."archivo_id" IS DISTINCT FROM OLD."archivo_id" THEN
    RAISE EXCEPTION 'Un archivo de retroalimentación no cambia de calificación ni de archivo.' USING ERRCODE = 'check_violation', HINT = 'envio-inmutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "archivos_retroalimentacion_inmutable" BEFORE UPDATE ON "archivos_retroalimentacion" FOR EACH ROW EXECUTE FUNCTION "archivo_retroalimentacion_inmutable"();

-- El integrante es la matrícula de la entrega individual, o una matrícula de la convocatoria de la actividad en la grupal.
CREATE FUNCTION "integrante_calificacion_validar"() RETURNS trigger AS $$
DECLARE
  e record;
  conv_actividad text;
  conv_matricula text;
BEGIN
  SELECT en."modalidad", en."matricula_id", en."actividad_id" INTO e
    FROM "calificaciones" c JOIN "entregas" en ON en."id" = c."entrega_id" WHERE c."id" = NEW."calificacion_id";
  IF e."modalidad" = 'individual' THEN
    IF NEW."matricula_id" IS DISTINCT FROM e."matricula_id" OR NEW."nota_ajustada" IS NOT NULL THEN
      RAISE EXCEPTION 'En una entrega individual el integrante es la propia matrícula, sin ajustes.' USING ERRCODE = 'check_violation', HINT = 'matricula-ajena';
    END IF;
    RETURN NEW;
  END IF;
  SELECT cu."convocatoria_id" INTO conv_actividad
    FROM "actividades" ac JOIN "asignaturas" a ON a."id" = ac."asignatura_id" JOIN "cursos" cu ON cu."id" = a."curso_id"
    WHERE ac."id" = e."actividad_id";
  SELECT m."convocatoria_id" INTO conv_matricula FROM "matriculas" m WHERE m."id" = NEW."matricula_id";
  IF conv_actividad IS DISTINCT FROM conv_matricula THEN
    RAISE EXCEPTION 'La matrícula no es del curso de la actividad.' USING ERRCODE = 'check_violation', HINT = 'matricula-ajena';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "integrantes_calificacion_validar" BEFORE INSERT OR UPDATE ON "integrantes_calificacion" FOR EACH ROW EXECUTE FUNCTION "integrante_calificacion_validar"();

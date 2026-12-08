-- CreateEnum
CREATE TYPE "tipo_cambio_ponderacion" AS ENUM ('creada', 'modificada', 'retirada');

-- CreateTable
CREATE TABLE "planes_calificacion" (
    "id" TEXT NOT NULL,
    "asignatura_id" TEXT NOT NULL,
    "plantilla_id" TEXT NOT NULL,
    "version_plantilla" INTEGER NOT NULL,
    "creado_por_id" TEXT NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "planes_calificacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "categorias_plan" (
    "id" TEXT NOT NULL,
    "plan_id" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "puntos" DECIMAL(5,2) NOT NULL,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "categorias_plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ponderaciones" (
    "id" TEXT NOT NULL,
    "plan_id" TEXT NOT NULL,
    "categoria_plan_id" TEXT NOT NULL,
    "actividad_id" TEXT,
    "evaluacion_id" TEXT,
    "puntos" DECIMAL(5,2) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "creado_por_id" TEXT NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,
    "retirada_en" TIMESTAMPTZ(3),
    "retirada_por_id" TEXT,
    "motivo_retiro" TEXT,

    CONSTRAINT "ponderaciones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "versiones_ponderacion" (
    "id" TEXT NOT NULL,
    "ponderacion_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "tipo" "tipo_cambio_ponderacion" NOT NULL,
    "cambiado_por_id" TEXT NOT NULL,
    "cambiado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "motivo" TEXT,
    "antes" JSONB,
    "despues" JSONB NOT NULL,

    CONSTRAINT "versiones_ponderacion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "planes_calificacion_asignatura_id_key" ON "planes_calificacion"("asignatura_id");

-- CreateIndex
CREATE INDEX "planes_calificacion_plantilla_id_idx" ON "planes_calificacion"("plantilla_id");

-- CreateIndex
CREATE INDEX "planes_calificacion_creado_por_id_idx" ON "planes_calificacion"("creado_por_id");

-- CreateIndex
CREATE INDEX "categorias_plan_plan_id_orden_idx" ON "categorias_plan"("plan_id", "orden");

-- CreateIndex
CREATE UNIQUE INDEX "categorias_plan_id_plan_id_key" ON "categorias_plan"("id", "plan_id");

-- CreateIndex
CREATE INDEX "ponderaciones_plan_id_retirada_en_idx" ON "ponderaciones"("plan_id", "retirada_en");

-- CreateIndex
CREATE INDEX "ponderaciones_categoria_plan_id_idx" ON "ponderaciones"("categoria_plan_id");

-- CreateIndex
CREATE INDEX "ponderaciones_actividad_id_idx" ON "ponderaciones"("actividad_id");

-- CreateIndex
CREATE INDEX "ponderaciones_evaluacion_id_idx" ON "ponderaciones"("evaluacion_id");

-- CreateIndex
CREATE INDEX "ponderaciones_creado_por_id_idx" ON "ponderaciones"("creado_por_id");

-- CreateIndex
CREATE INDEX "ponderaciones_retirada_por_id_idx" ON "ponderaciones"("retirada_por_id");

-- CreateIndex
CREATE INDEX "versiones_ponderacion_cambiado_por_id_idx" ON "versiones_ponderacion"("cambiado_por_id");

-- CreateIndex
CREATE UNIQUE INDEX "versiones_ponderacion_ponderacion_id_version_key" ON "versiones_ponderacion"("ponderacion_id", "version");

-- AddForeignKey
ALTER TABLE "planes_calificacion" ADD CONSTRAINT "planes_calificacion_asignatura_id_fkey" FOREIGN KEY ("asignatura_id") REFERENCES "asignaturas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "planes_calificacion" ADD CONSTRAINT "planes_calificacion_plantilla_id_fkey" FOREIGN KEY ("plantilla_id") REFERENCES "plantillas_calificacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "planes_calificacion" ADD CONSTRAINT "planes_calificacion_creado_por_id_fkey" FOREIGN KEY ("creado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "categorias_plan" ADD CONSTRAINT "categorias_plan_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "planes_calificacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ponderaciones" ADD CONSTRAINT "ponderaciones_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "planes_calificacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ponderaciones" ADD CONSTRAINT "ponderaciones_categoria_plan_id_plan_id_fkey" FOREIGN KEY ("categoria_plan_id", "plan_id") REFERENCES "categorias_plan"("id", "plan_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ponderaciones" ADD CONSTRAINT "ponderaciones_actividad_id_fkey" FOREIGN KEY ("actividad_id") REFERENCES "actividades"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ponderaciones" ADD CONSTRAINT "ponderaciones_evaluacion_id_fkey" FOREIGN KEY ("evaluacion_id") REFERENCES "evaluaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ponderaciones" ADD CONSTRAINT "ponderaciones_creado_por_id_fkey" FOREIGN KEY ("creado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ponderaciones" ADD CONSTRAINT "ponderaciones_retirada_por_id_fkey" FOREIGN KEY ("retirada_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "versiones_ponderacion" ADD CONSTRAINT "versiones_ponderacion_ponderacion_id_fkey" FOREIGN KEY ("ponderacion_id") REFERENCES "ponderaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "versiones_ponderacion" ADD CONSTRAINT "versiones_ponderacion_cambiado_por_id_fkey" FOREIGN KEY ("cambiado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Reglas (§12.2, §19 punto 7). Puntos con dos decimales y mayores que 0; versión desde 1; categorías con nombre de 1 a 100 caracteres.
ALTER TABLE "planes_calificacion" ADD CONSTRAINT "planes_calificacion_version" CHECK ("version_plantilla" >= 1);
ALTER TABLE "categorias_plan" ADD CONSTRAINT "categorias_plan_nombre" CHECK (char_length("nombre") BETWEEN 1 AND 100);
ALTER TABLE "categorias_plan" ADD CONSTRAINT "categorias_plan_puntos" CHECK ("puntos" > 0 AND "puntos" <= 100);
ALTER TABLE "categorias_plan" ADD CONSTRAINT "categorias_plan_orden" CHECK ("orden" >= 0);
ALTER TABLE "ponderaciones" ADD CONSTRAINT "ponderaciones_puntos" CHECK ("puntos" > 0 AND "puntos" <= 100);
ALTER TABLE "ponderaciones" ADD CONSTRAINT "ponderaciones_version" CHECK ("version" >= 1);
-- Una ponderación apunta a una actividad O a una evaluación, nunca a ambas ni a ninguna.
ALTER TABLE "ponderaciones" ADD CONSTRAINT "ponderaciones_un_elemento" CHECK (num_nonnulls("actividad_id", "evaluacion_id") = 1);
-- Retirar: fecha, responsable y (opcional) motivo van juntos; sin retiro no hay responsable ni motivo.
ALTER TABLE "ponderaciones" ADD CONSTRAINT "ponderaciones_retiro_coherente" CHECK (
  ("retirada_en" IS NULL AND "retirada_por_id" IS NULL AND "motivo_retiro" IS NULL)
  OR ("retirada_en" IS NOT NULL AND "retirada_por_id" IS NOT NULL)
);

-- Un elemento se pondera una sola vez entre las ponderaciones vigentes (las retiradas quedan de historial).
CREATE UNIQUE INDEX "ponderaciones_actividad_vigente" ON "ponderaciones" ("actividad_id") WHERE "actividad_id" IS NOT NULL AND "retirada_en" IS NULL;
CREATE UNIQUE INDEX "ponderaciones_evaluacion_vigente" ON "ponderaciones" ("evaluacion_id") WHERE "evaluacion_id" IS NOT NULL AND "retirada_en" IS NULL;

-- El elemento ponderado es de la misma asignatura que el plan; el plan, el elemento y la creación no cambian después.
CREATE FUNCTION "ponderacion_elemento_valido"() RETURNS trigger AS $$
DECLARE
  asignatura_plan TEXT;
  asignatura_elemento TEXT;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW."plan_id" IS DISTINCT FROM OLD."plan_id" OR NEW."actividad_id" IS DISTINCT FROM OLD."actividad_id"
     OR NEW."evaluacion_id" IS DISTINCT FROM OLD."evaluacion_id" OR NEW."creado_por_id" IS DISTINCT FROM OLD."creado_por_id") THEN
    RAISE EXCEPTION 'Una ponderación no cambia de plan ni de elemento.' USING ERRCODE = 'check_violation', HINT = 'ponderacion-inmutable';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD."retirada_en" IS NOT NULL THEN
    RAISE EXCEPTION 'Una ponderación retirada no se modifica.' USING ERRCODE = 'check_violation', HINT = 'ponderacion-inmutable';
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT p."asignatura_id" INTO asignatura_plan FROM "planes_calificacion" p WHERE p."id" = NEW."plan_id";
    IF NEW."actividad_id" IS NOT NULL THEN
      SELECT a."asignatura_id" INTO asignatura_elemento FROM "actividades" a WHERE a."id" = NEW."actividad_id";
    ELSE
      SELECT e."asignatura_id" INTO asignatura_elemento FROM "evaluaciones" e WHERE e."id" = NEW."evaluacion_id";
    END IF;
    IF asignatura_plan IS DISTINCT FROM asignatura_elemento THEN
      RAISE EXCEPTION 'El elemento ponderado no es de la asignatura del plan.' USING ERRCODE = 'check_violation', HINT = 'elemento-ajeno';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "ponderaciones_elemento_valido" BEFORE INSERT OR UPDATE ON "ponderaciones" FOR EACH ROW EXECUTE FUNCTION "ponderacion_elemento_valido"();

-- Historial solo de inserciones. Los borrados únicamente en las pruebas de integración (`app.limpieza_pruebas`, ver la migración
-- 20261203120000). ATENCIÓN: esa variable solo debe fijarse en la transacción de las pruebas.
CREATE TRIGGER "versiones_ponderacion_inmutable" BEFORE UPDATE ON "versiones_ponderacion" FOR EACH ROW EXECUTE FUNCTION "envio_inmutable"();
CREATE TRIGGER "versiones_ponderacion_sin_borrado" BEFORE DELETE ON "versiones_ponderacion" FOR EACH ROW EXECUTE FUNCTION "envio_sin_borrado"();

-- CreateEnum
CREATE TYPE "estado_matricula" AS ENUM ('vigente', 'finalizada', 'retirada');

-- CreateTable
CREATE TABLE "matriculas" (
    "id" TEXT NOT NULL,
    "codigo" TEXT NOT NULL,
    "postulacion_id" TEXT NOT NULL,
    "convocatoria_id" TEXT NOT NULL,
    "estudiante_id" TEXT NOT NULL,
    "asignacion_cupo_id" TEXT NOT NULL,
    "estado" "estado_matricula" NOT NULL DEFAULT 'vigente',
    "matriculada_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "responsable_id" TEXT NOT NULL,
    "comprobante_id" TEXT NOT NULL,
    "retirada_en" TIMESTAMPTZ(3),
    "motivo_retiro" TEXT,
    "retirada_por_id" TEXT,
    "finalizada_en" TIMESTAMPTZ(3),
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "matriculas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "historial_matriculas" (
    "id" TEXT NOT NULL,
    "matricula_id" TEXT NOT NULL,
    "estado_anterior" "estado_matricula",
    "estado_nuevo" "estado_matricula" NOT NULL,
    "actor_id" TEXT,
    "motivo" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "historial_matriculas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "matriculas_codigo_key" ON "matriculas"("codigo");

-- CreateIndex
CREATE UNIQUE INDEX "matriculas_postulacion_id_key" ON "matriculas"("postulacion_id");

-- CreateIndex
CREATE UNIQUE INDEX "matriculas_asignacion_cupo_id_key" ON "matriculas"("asignacion_cupo_id");

-- CreateIndex
CREATE UNIQUE INDEX "matriculas_comprobante_id_key" ON "matriculas"("comprobante_id");

-- CreateIndex
CREATE INDEX "matriculas_convocatoria_id_estado_idx" ON "matriculas"("convocatoria_id", "estado");

-- CreateIndex
CREATE INDEX "matriculas_estudiante_id_estado_idx" ON "matriculas"("estudiante_id", "estado");

-- CreateIndex
CREATE INDEX "matriculas_responsable_id_idx" ON "matriculas"("responsable_id");

-- CreateIndex
CREATE INDEX "matriculas_retirada_por_id_idx" ON "matriculas"("retirada_por_id");

-- CreateIndex
CREATE UNIQUE INDEX "matriculas_postulacion_id_convocatoria_id_estudiante_id_key" ON "matriculas"("postulacion_id", "convocatoria_id", "estudiante_id");

-- CreateIndex
CREATE INDEX "historial_matriculas_matricula_id_creado_en_idx" ON "historial_matriculas"("matricula_id", "creado_en");

-- CreateIndex
CREATE INDEX "historial_matriculas_actor_id_idx" ON "historial_matriculas"("actor_id");

-- CreateIndex
CREATE UNIQUE INDEX "postulaciones_id_convocatoria_id_postulante_id_key" ON "postulaciones"("id", "convocatoria_id", "postulante_id");

-- AddForeignKey
ALTER TABLE "matriculas" ADD CONSTRAINT "matriculas_postulacion_id_convocatoria_id_estudiante_id_fkey" FOREIGN KEY ("postulacion_id", "convocatoria_id", "estudiante_id") REFERENCES "postulaciones"("id", "convocatoria_id", "postulante_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matriculas" ADD CONSTRAINT "matriculas_convocatoria_id_fkey" FOREIGN KEY ("convocatoria_id") REFERENCES "convocatorias"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matriculas" ADD CONSTRAINT "matriculas_estudiante_id_fkey" FOREIGN KEY ("estudiante_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matriculas" ADD CONSTRAINT "matriculas_asignacion_cupo_id_fkey" FOREIGN KEY ("asignacion_cupo_id") REFERENCES "asignaciones_cupo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matriculas" ADD CONSTRAINT "matriculas_responsable_id_fkey" FOREIGN KEY ("responsable_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matriculas" ADD CONSTRAINT "matriculas_comprobante_id_fkey" FOREIGN KEY ("comprobante_id") REFERENCES "archivos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matriculas" ADD CONSTRAINT "matriculas_retirada_por_id_fkey" FOREIGN KEY ("retirada_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historial_matriculas" ADD CONSTRAINT "historial_matriculas_matricula_id_fkey" FOREIGN KEY ("matricula_id") REFERENCES "matriculas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historial_matriculas" ADD CONSTRAINT "historial_matriculas_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- Restricciones que Prisma no expresa.

-- Una retirada exige motivo y fecha; una finalizada, su fecha (D-065, D-073).
ALTER TABLE "matriculas" ADD CONSTRAINT "matriculas_retiro" CHECK ("estado" <> 'retirada' OR ("motivo_retiro" IS NOT NULL AND "retirada_en" IS NOT NULL));
ALTER TABLE "matriculas" ADD CONSTRAINT "matriculas_finalizacion" CHECK ("estado" <> 'finalizada' OR "finalizada_en" IS NOT NULL);

-- Finalizada y retirada son definitivas (D-065); el código, la postulación y la fecha de matrícula no cambian.
CREATE FUNCTION matricula_inmutable() RETURNS trigger AS $$
BEGIN
  IF OLD."estado" <> 'vigente' AND NEW."estado" IS DISTINCT FROM OLD."estado" THEN
    RAISE EXCEPTION 'Una matrícula finalizada o retirada no cambia de estado';
  END IF;
  IF NEW."codigo" IS DISTINCT FROM OLD."codigo"
    OR NEW."postulacion_id" IS DISTINCT FROM OLD."postulacion_id"
    OR NEW."matriculada_en" IS DISTINCT FROM OLD."matriculada_en" THEN
    RAISE EXCEPTION 'El código, la postulación y la fecha de matrícula no se modifican';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER matriculas_inmutable BEFORE UPDATE ON "matriculas"
  FOR EACH ROW EXECUTE FUNCTION matricula_inmutable();

-- El historial de la matrícula solo se inserta.
CREATE TRIGGER historial_matriculas_inalterable BEFORE UPDATE ON "historial_matriculas"
  FOR EACH ROW EXECUTE FUNCTION historial_inalterable();

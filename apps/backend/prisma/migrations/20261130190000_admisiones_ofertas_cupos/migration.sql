-- CreateEnum
CREATE TYPE "resultado_admision" AS ENUM ('admitida', 'no_admitida', 'lista_espera');

-- CreateEnum
CREATE TYPE "estado_oferta" AS ENUM ('pendiente', 'aceptada', 'rechazada', 'vencida', 'anulada');

-- AlterTable
ALTER TABLE "postulaciones" ADD COLUMN     "validada_en" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "decisiones_admision" (
    "id" TEXT NOT NULL,
    "postulacion_id" TEXT NOT NULL,
    "resultado" "resultado_admision" NOT NULL,
    "responsable_id" TEXT NOT NULL,
    "observaciones" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "decisiones_admision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ofertas_vacante" (
    "id" TEXT NOT NULL,
    "postulacion_id" TEXT NOT NULL,
    "convocatoria_id" TEXT NOT NULL,
    "creada_por_id" TEXT NOT NULL,
    "enviada_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fecha_limite" TIMESTAMPTZ(3) NOT NULL,
    "estado" "estado_oferta" NOT NULL DEFAULT 'pendiente',
    "respondida_en" TIMESTAMPTZ(3),
    "motivo_anulacion" TEXT,
    "anulada_por_id" TEXT,
    "motivo_salto" TEXT,

    CONSTRAINT "ofertas_vacante_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asignaciones_cupo" (
    "id" TEXT NOT NULL,
    "convocatoria_id" TEXT NOT NULL,
    "postulacion_id" TEXT NOT NULL,
    "oferta_id" TEXT,
    "asignado_por_id" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "liberada_en" TIMESTAMPTZ(3),
    "motivo_liberacion" TEXT,

    CONSTRAINT "asignaciones_cupo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "decisiones_admision_postulacion_id_creado_en_idx" ON "decisiones_admision"("postulacion_id", "creado_en");

-- CreateIndex
CREATE INDEX "decisiones_admision_responsable_id_idx" ON "decisiones_admision"("responsable_id");

-- CreateIndex
CREATE INDEX "ofertas_vacante_convocatoria_id_estado_idx" ON "ofertas_vacante"("convocatoria_id", "estado");

-- CreateIndex
CREATE INDEX "ofertas_vacante_postulacion_id_idx" ON "ofertas_vacante"("postulacion_id");

-- CreateIndex
CREATE INDEX "ofertas_vacante_creada_por_id_idx" ON "ofertas_vacante"("creada_por_id");

-- CreateIndex
CREATE INDEX "ofertas_vacante_anulada_por_id_idx" ON "ofertas_vacante"("anulada_por_id");

-- CreateIndex
CREATE UNIQUE INDEX "asignaciones_cupo_oferta_id_key" ON "asignaciones_cupo"("oferta_id");

-- CreateIndex
CREATE INDEX "asignaciones_cupo_convocatoria_id_liberada_en_idx" ON "asignaciones_cupo"("convocatoria_id", "liberada_en");

-- CreateIndex
CREATE INDEX "asignaciones_cupo_postulacion_id_idx" ON "asignaciones_cupo"("postulacion_id");

-- CreateIndex
CREATE INDEX "asignaciones_cupo_asignado_por_id_idx" ON "asignaciones_cupo"("asignado_por_id");

-- CreateIndex
CREATE INDEX "postulaciones_convocatoria_id_estado_validada_en_idx" ON "postulaciones"("convocatoria_id", "estado", "validada_en");

-- CreateIndex
CREATE UNIQUE INDEX "postulaciones_id_convocatoria_id_key" ON "postulaciones"("id", "convocatoria_id");

-- AddForeignKey
ALTER TABLE "decisiones_admision" ADD CONSTRAINT "decisiones_admision_postulacion_id_fkey" FOREIGN KEY ("postulacion_id") REFERENCES "postulaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "decisiones_admision" ADD CONSTRAINT "decisiones_admision_responsable_id_fkey" FOREIGN KEY ("responsable_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ofertas_vacante" ADD CONSTRAINT "ofertas_vacante_postulacion_id_convocatoria_id_fkey" FOREIGN KEY ("postulacion_id", "convocatoria_id") REFERENCES "postulaciones"("id", "convocatoria_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ofertas_vacante" ADD CONSTRAINT "ofertas_vacante_creada_por_id_fkey" FOREIGN KEY ("creada_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ofertas_vacante" ADD CONSTRAINT "ofertas_vacante_anulada_por_id_fkey" FOREIGN KEY ("anulada_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asignaciones_cupo" ADD CONSTRAINT "asignaciones_cupo_postulacion_id_convocatoria_id_fkey" FOREIGN KEY ("postulacion_id", "convocatoria_id") REFERENCES "postulaciones"("id", "convocatoria_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asignaciones_cupo" ADD CONSTRAINT "asignaciones_cupo_oferta_id_fkey" FOREIGN KEY ("oferta_id") REFERENCES "ofertas_vacante"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asignaciones_cupo" ADD CONSTRAINT "asignaciones_cupo_asignado_por_id_fkey" FOREIGN KEY ("asignado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Restricciones que Prisma no expresa.

-- Cuándo se validó cada postulación (D-053). Las que ya pasaron por «Validada» la toman del historial.
UPDATE "postulaciones" p SET "validada_en" = COALESCE(
  (SELECT max(h."creado_en") FROM "historial_postulaciones" h WHERE h."postulacion_id" = p."id" AND h."estado_nuevo" = 'validada'),
  p."actualizado_en"
) WHERE p."estado" IN ('validada', 'admitida', 'lista_espera');
UPDATE "postulaciones" p SET "validada_en" = (
  SELECT max(h."creado_en") FROM "historial_postulaciones" h WHERE h."postulacion_id" = p."id" AND h."estado_nuevo" = 'validada'
) WHERE p."estado" = 'no_admitida';

ALTER TABLE "postulaciones" ADD CONSTRAINT "postulaciones_validada" CHECK (
  "estado" NOT IN ('validada', 'admitida', 'lista_espera') OR "validada_en" IS NOT NULL
);

-- La fecha de validación se fija una sola vez.
CREATE FUNCTION postulacion_validada_en_fija() RETURNS trigger AS $$
BEGIN
  IF OLD."validada_en" IS NOT NULL AND NEW."validada_en" IS DISTINCT FROM OLD."validada_en" THEN
    RAISE EXCEPTION 'La fecha de validación no se modifica';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER postulaciones_validada_en_fija BEFORE UPDATE ON "postulaciones"
  FOR EACH ROW EXECUTE FUNCTION postulacion_validada_en_fija();

-- Las decisiones de admisión no se modifican (§7.1, D-056).
CREATE TRIGGER decisiones_admision_inalterable BEFORE UPDATE ON "decisiones_admision"
  FOR EACH ROW EXECUTE FUNCTION historial_inalterable();

-- Una sola oferta pendiente por postulación y un solo cupo vigente por postulación (D-032).
CREATE UNIQUE INDEX "ofertas_vacante_una_pendiente" ON "ofertas_vacante"("postulacion_id") WHERE "estado" = 'pendiente';
CREATE UNIQUE INDEX "asignaciones_cupo_una_vigente" ON "asignaciones_cupo"("postulacion_id") WHERE "liberada_en" IS NULL;

ALTER TABLE "ofertas_vacante" ADD CONSTRAINT "ofertas_vacante_anulacion" CHECK (("estado" = 'anulada') = ("motivo_anulacion" IS NOT NULL));
ALTER TABLE "ofertas_vacante" ADD CONSTRAINT "ofertas_vacante_respuesta" CHECK (("estado" IN ('aceptada', 'rechazada')) = ("respondida_en" IS NOT NULL));
ALTER TABLE "ofertas_vacante" ADD CONSTRAINT "ofertas_vacante_plazo" CHECK ("fecha_limite" > "enviada_en");
ALTER TABLE "asignaciones_cupo" ADD CONSTRAINT "asignaciones_cupo_liberacion" CHECK (("liberada_en" IS NULL) = ("motivo_liberacion" IS NULL));

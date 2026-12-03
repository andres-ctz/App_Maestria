-- CreateEnum
CREATE TYPE "tipo_solicitud_plazo" AS ENUM ('extension', 'reapertura');

-- CreateEnum
CREATE TYPE "alcance_solicitud_plazo" AS ENUM ('todos', 'seleccionados');

-- CreateEnum
CREATE TYPE "estado_solicitud_plazo" AS ENUM ('pendiente', 'aprobada', 'rechazada', 'cancelada');

-- CreateEnum
CREATE TYPE "origen_cancelacion_plazo" AS ENUM ('usuario', 'sistema');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "tipo_cambio_disponibilidad" ADD VALUE 'reabierta';
ALTER TYPE "tipo_cambio_disponibilidad" ADD VALUE 'extendida';

-- DropIndex (se sustituye abajo por un índice único parcial: `extendida` puede repetirse dentro de un ciclo)
DROP INDEX "cambios_disponibilidad_actividad_actividad_id_ciclo_tipo_key";

-- AlterTable
-- El plazo vigente nace igual que el vencimiento original: se rellena para las actividades que ya existen.
ALTER TABLE "actividades" ADD COLUMN     "vencimiento_vigente" TIMESTAMPTZ(3);
UPDATE "actividades" SET "vencimiento_vigente" = "fecha_vencimiento";
ALTER TABLE "actividades" ALTER COLUMN "vencimiento_vigente" SET NOT NULL;

-- CreateTable
CREATE TABLE "solicitudes_plazo" (
    "id" TEXT NOT NULL,
    "actividad_id" TEXT NOT NULL,
    "tipo" "tipo_solicitud_plazo" NOT NULL,
    "alcance" "alcance_solicitud_plazo" NOT NULL,
    "nueva_fecha" TIMESTAMPTZ(3) NOT NULL,
    "motivo" TEXT NOT NULL,
    "directa" BOOLEAN NOT NULL DEFAULT false,
    "solicitado_por_id" TEXT NOT NULL,
    "solicitado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "estado" "estado_solicitud_plazo" NOT NULL DEFAULT 'pendiente',
    "resuelto_por_id" TEXT,
    "resuelto_en" TIMESTAMPTZ(3),
    "motivo_resolucion" TEXT,
    "vencimiento_anterior" TIMESTAMPTZ(3),
    "cancelado_por_id" TEXT,
    "origen_cancelacion" "origen_cancelacion_plazo",
    "cancelado_en" TIMESTAMPTZ(3),

    CONSTRAINT "solicitudes_plazo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "destinatarios_plazo" (
    "id" TEXT NOT NULL,
    "solicitud_id" TEXT NOT NULL,
    "actividad_id" TEXT NOT NULL,
    "modalidad" "modalidad_actividad" NOT NULL,
    "matricula_id" TEXT,
    "grupo_id" TEXT,
    "conjunto_id" TEXT,

    CONSTRAINT "destinatarios_plazo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "solicitudes_plazo_actividad_id_estado_idx" ON "solicitudes_plazo"("actividad_id", "estado");

-- CreateIndex
CREATE INDEX "solicitudes_plazo_estado_solicitado_en_idx" ON "solicitudes_plazo"("estado", "solicitado_en");

-- CreateIndex
CREATE INDEX "solicitudes_plazo_solicitado_por_id_idx" ON "solicitudes_plazo"("solicitado_por_id");

-- CreateIndex
CREATE INDEX "solicitudes_plazo_resuelto_por_id_idx" ON "solicitudes_plazo"("resuelto_por_id");

-- CreateIndex
CREATE INDEX "solicitudes_plazo_cancelado_por_id_idx" ON "solicitudes_plazo"("cancelado_por_id");

-- CreateIndex
CREATE UNIQUE INDEX "solicitudes_plazo_id_actividad_id_key" ON "solicitudes_plazo"("id", "actividad_id");

-- CreateIndex
CREATE INDEX "destinatarios_plazo_actividad_id_matricula_id_idx" ON "destinatarios_plazo"("actividad_id", "matricula_id");

-- CreateIndex
CREATE INDEX "destinatarios_plazo_actividad_id_grupo_id_idx" ON "destinatarios_plazo"("actividad_id", "grupo_id");

-- CreateIndex
CREATE INDEX "destinatarios_plazo_matricula_id_idx" ON "destinatarios_plazo"("matricula_id");

-- CreateIndex
CREATE INDEX "destinatarios_plazo_grupo_id_idx" ON "destinatarios_plazo"("grupo_id");

-- CreateIndex
CREATE INDEX "destinatarios_plazo_conjunto_id_idx" ON "destinatarios_plazo"("conjunto_id");

-- CreateIndex
CREATE UNIQUE INDEX "destinatarios_plazo_solicitud_id_matricula_id_key" ON "destinatarios_plazo"("solicitud_id", "matricula_id");

-- CreateIndex
CREATE UNIQUE INDEX "destinatarios_plazo_solicitud_id_grupo_id_key" ON "destinatarios_plazo"("solicitud_id", "grupo_id");

-- AddForeignKey
ALTER TABLE "solicitudes_plazo" ADD CONSTRAINT "solicitudes_plazo_actividad_id_fkey" FOREIGN KEY ("actividad_id") REFERENCES "actividades"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "solicitudes_plazo" ADD CONSTRAINT "solicitudes_plazo_solicitado_por_id_fkey" FOREIGN KEY ("solicitado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "solicitudes_plazo" ADD CONSTRAINT "solicitudes_plazo_resuelto_por_id_fkey" FOREIGN KEY ("resuelto_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "solicitudes_plazo" ADD CONSTRAINT "solicitudes_plazo_cancelado_por_id_fkey" FOREIGN KEY ("cancelado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "destinatarios_plazo" ADD CONSTRAINT "destinatarios_plazo_solicitud_id_actividad_id_fkey" FOREIGN KEY ("solicitud_id", "actividad_id") REFERENCES "solicitudes_plazo"("id", "actividad_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "destinatarios_plazo" ADD CONSTRAINT "destinatarios_plazo_actividad_id_modalidad_fkey" FOREIGN KEY ("actividad_id", "modalidad") REFERENCES "actividades"("id", "modalidad") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "destinatarios_plazo" ADD CONSTRAINT "destinatarios_plazo_actividad_id_conjunto_id_fkey" FOREIGN KEY ("actividad_id", "conjunto_id") REFERENCES "actividades"("id", "conjunto_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "destinatarios_plazo" ADD CONSTRAINT "destinatarios_plazo_matricula_id_fkey" FOREIGN KEY ("matricula_id") REFERENCES "matriculas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "destinatarios_plazo" ADD CONSTRAINT "destinatarios_plazo_grupo_id_conjunto_id_fkey" FOREIGN KEY ("grupo_id", "conjunto_id") REFERENCES "grupos"("id", "conjunto_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "destinatarios_plazo" ADD CONSTRAINT "destinatarios_plazo_conjunto_id_fkey" FOREIGN KEY ("conjunto_id") REFERENCES "conjuntos_grupos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------------------------------------------
-- Reglas de los plazos: extensiones y reaperturas (§10.4, §10.5, D-168…D-178).
-- Los valores nuevos de `tipo_cambio_disponibilidad` (reabierta, extendida) no se usan en esta migración.
-- ---------------------------------------------------------------------------------------------------------------

-- El plazo general vigente nunca queda por debajo del original (nada se acorta ni se revoca, D-174).
ALTER TABLE "actividades" ADD CONSTRAINT "actividades_vencimiento_vigente" CHECK ("vencimiento_vigente" >= "fecha_vencimiento");

-- Un registro de disponibilidad por actividad, ciclo y tipo, salvo `extendida` (el plazo puede alargarse varias veces con la
-- actividad abierta). Los registros automáticos usan `ON CONFLICT DO NOTHING` sin destino, así que el índice parcial les sirve.
CREATE UNIQUE INDEX "cambios_disponibilidad_actividad_actividad_id_ciclo_tipo_key" ON "cambios_disponibilidad_actividad"("actividad_id", "ciclo", "tipo") WHERE "tipo" <> 'extendida';

-- Solicitud: motivo de 3 a 2000 caracteres (D-146); la extensión es solo para seleccionados (D-172).
ALTER TABLE "solicitudes_plazo" ADD CONSTRAINT "solicitudes_plazo_motivo" CHECK (char_length("motivo") BETWEEN 3 AND 2000);
ALTER TABLE "solicitudes_plazo" ADD CONSTRAINT "solicitudes_plazo_extension_seleccionados" CHECK ("tipo" <> 'extension' OR "alcance" = 'seleccionados');
-- Pendiente: sin resolución. Aprobada o rechazada: con quién y cuándo; la rechazada, además, con motivo.
ALTER TABLE "solicitudes_plazo" ADD CONSTRAINT "solicitudes_plazo_pendiente" CHECK (
  "estado" <> 'pendiente' OR ("resuelto_por_id" IS NULL AND "resuelto_en" IS NULL AND "motivo_resolucion" IS NULL)
);
ALTER TABLE "solicitudes_plazo" ADD CONSTRAINT "solicitudes_plazo_resuelta" CHECK (
  "estado" NOT IN ('aprobada', 'rechazada') OR ("resuelto_por_id" IS NOT NULL AND "resuelto_en" IS NOT NULL)
);
ALTER TABLE "solicitudes_plazo" ADD CONSTRAINT "solicitudes_plazo_rechazo_con_motivo" CHECK ("estado" <> 'rechazada' OR "motivo_resolucion" IS NOT NULL);
-- El plazo anterior solo se guarda al aprobar.
ALTER TABLE "solicitudes_plazo" ADD CONSTRAINT "solicitudes_plazo_vencimiento_anterior" CHECK ("estado" = 'aprobada' OR "vencimiento_anterior" IS NULL);
-- Cancelada: cuándo y por quién (el sistema no tiene usuario); si no, sin datos de cancelación ni de resolución.
ALTER TABLE "solicitudes_plazo" ADD CONSTRAINT "solicitudes_plazo_cancelada" CHECK (
  ("estado" = 'cancelada' AND "cancelado_en" IS NOT NULL AND "origen_cancelacion" IS NOT NULL AND ("origen_cancelacion" = 'sistema' OR "cancelado_por_id" IS NOT NULL)
    AND "resuelto_por_id" IS NULL AND "resuelto_en" IS NULL)
  OR ("estado" <> 'cancelada' AND "cancelado_en" IS NULL AND "origen_cancelacion" IS NULL AND "cancelado_por_id" IS NULL)
);
-- Concesión directa: nace aprobada y la resuelve quien la pide. D-173: la demás, resuelta por otra persona.
ALTER TABLE "solicitudes_plazo" ADD CONSTRAINT "solicitudes_plazo_directa" CHECK (NOT "directa" OR ("estado" = 'aprobada' AND "resuelto_por_id" = "solicitado_por_id"));
ALTER TABLE "solicitudes_plazo" ADD CONSTRAINT "solicitudes_plazo_sin_autoaprobacion" CHECK (
  "directa" OR "estado" NOT IN ('aprobada', 'rechazada') OR "resuelto_por_id" <> "solicitado_por_id"
);

-- Destinatario: una matrícula (individual) o un grupo con su conjunto (grupal), nunca los dos (D-169).
ALTER TABLE "destinatarios_plazo" ADD CONSTRAINT "destinatarios_plazo_sujeto" CHECK (
  ("modalidad" = 'individual' AND "matricula_id" IS NOT NULL AND "grupo_id" IS NULL AND "conjunto_id" IS NULL)
  OR ("modalidad" = 'grupal' AND "matricula_id" IS NULL AND "grupo_id" IS NOT NULL AND "conjunto_id" IS NOT NULL)
);

-- Lo resuelto o cancelado no cambia; una solicitud pendiente solo cambia de estado (con su resolución), nunca lo que se pidió.
CREATE FUNCTION "solicitud_plazo_inmutable"() RETURNS trigger AS $$
BEGIN
  IF OLD."estado" <> 'pendiente' THEN
    RAISE EXCEPTION 'Una solicitud de plazo resuelta o cancelada no se modifica.' USING ERRCODE = 'check_violation', HINT = 'envio-inmutable';
  END IF;
  IF NEW."actividad_id" IS DISTINCT FROM OLD."actividad_id" OR NEW."tipo" IS DISTINCT FROM OLD."tipo" OR NEW."alcance" IS DISTINCT FROM OLD."alcance"
     OR NEW."nueva_fecha" IS DISTINCT FROM OLD."nueva_fecha" OR NEW."motivo" IS DISTINCT FROM OLD."motivo" OR NEW."directa" IS DISTINCT FROM OLD."directa"
     OR NEW."solicitado_por_id" IS DISTINCT FROM OLD."solicitado_por_id" OR NEW."solicitado_en" IS DISTINCT FROM OLD."solicitado_en" THEN
    RAISE EXCEPTION 'Lo pedido en una solicitud de plazo no se modifica.' USING ERRCODE = 'check_violation', HINT = 'envio-inmutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "solicitudes_plazo_inmutable" BEFORE UPDATE ON "solicitudes_plazo" FOR EACH ROW EXECUTE FUNCTION "solicitud_plazo_inmutable"();
CREATE TRIGGER "solicitudes_plazo_sin_borrado" BEFORE DELETE ON "solicitudes_plazo" FOR EACH ROW EXECUTE FUNCTION "envio_sin_borrado"();
CREATE TRIGGER "destinatarios_plazo_inmutable" BEFORE UPDATE ON "destinatarios_plazo" FOR EACH ROW EXECUTE FUNCTION "envio_inmutable"();
CREATE TRIGGER "destinatarios_plazo_sin_borrado" BEFORE DELETE ON "destinatarios_plazo" FOR EACH ROW EXECUTE FUNCTION "envio_sin_borrado"();

-- Al crear un destinatario: la solicitud es «seleccionados» y la matrícula es de la convocatoria del curso de la actividad.
CREATE FUNCTION "destinatario_plazo_validar"() RETURNS trigger AS $$
DECLARE
  alc text;
  conv_actividad text;
  conv_matricula text;
BEGIN
  SELECT s."alcance"::text INTO alc FROM "solicitudes_plazo" s WHERE s."id" = NEW."solicitud_id";
  IF alc IS DISTINCT FROM 'seleccionados' THEN
    RAISE EXCEPTION 'Solo una solicitud para seleccionados tiene destinatarios.' USING ERRCODE = 'check_violation', HINT = 'destinatario-invalido';
  END IF;
  IF NEW."matricula_id" IS NULL THEN RETURN NEW; END IF;
  SELECT c."convocatoria_id" INTO conv_actividad
    FROM "actividades" ac JOIN "asignaturas" a ON a."id" = ac."asignatura_id" JOIN "cursos" c ON c."id" = a."curso_id"
    WHERE ac."id" = NEW."actividad_id";
  SELECT m."convocatoria_id" INTO conv_matricula FROM "matriculas" m WHERE m."id" = NEW."matricula_id";
  IF conv_actividad IS DISTINCT FROM conv_matricula THEN
    RAISE EXCEPTION 'La matrícula no es del curso de la actividad.' USING ERRCODE = 'check_violation', HINT = 'matricula-ajena';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "destinatarios_plazo_validar" BEFORE INSERT ON "destinatarios_plazo" FOR EACH ROW EXECUTE FUNCTION "destinatario_plazo_validar"();

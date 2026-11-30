-- CreateEnum
CREATE TYPE "EstadoConvocatoria" AS ENUM ('borrador', 'programada', 'abierta', 'preparacion', 'en_curso', 'cerrada', 'suspendida', 'cancelada');

-- CreateTable
CREATE TABLE "tipos_documento" (
    "id" TEXT NOT NULL,
    "codigo" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "descripcion" TEXT,
    "estado" "estado_catalogo" NOT NULL DEFAULT 'activo',
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "tipos_documento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "convocatorias" (
    "id" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "descripcion" TEXT,
    "informacion_publica" TEXT,
    "programa_id" TEXT NOT NULL,
    "periodo_id" TEXT NOT NULL,
    "fecha_inicio" DATE,
    "fecha_fin" DATE,
    "apertura_postulaciones" DATE,
    "cierre_postulaciones" DATE,
    "dias_revision" INTEGER NOT NULL DEFAULT 7,
    "cupos" INTEGER NOT NULL,
    "estado" "EstadoConvocatoria" NOT NULL DEFAULT 'borrador',
    "estado_anterior" "EstadoConvocatoria",
    "motivo_estado" TEXT,
    "cerrada_en" TIMESTAMPTZ(3),
    "origen_id" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "convocatorias_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "requisitos_convocatoria" (
    "id" TEXT NOT NULL,
    "convocatoria_id" TEXT NOT NULL,
    "tipo_documento_id" TEXT NOT NULL,
    "obligatorio" BOOLEAN NOT NULL DEFAULT true,
    "varios_archivos" BOOLEAN NOT NULL DEFAULT false,
    "indicaciones" TEXT,
    "orden" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "requisitos_convocatoria_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tipos_documento_codigo_key" ON "tipos_documento"("codigo");

-- CreateIndex
CREATE INDEX "tipos_documento_estado_idx" ON "tipos_documento"("estado");

-- CreateIndex
CREATE INDEX "convocatorias_programa_id_estado_idx" ON "convocatorias"("programa_id", "estado");

-- CreateIndex
CREATE INDEX "convocatorias_periodo_id_idx" ON "convocatorias"("periodo_id");

-- CreateIndex
CREATE INDEX "convocatorias_estado_apertura_postulaciones_idx" ON "convocatorias"("estado", "apertura_postulaciones");

-- CreateIndex
CREATE INDEX "convocatorias_estado_cierre_postulaciones_idx" ON "convocatorias"("estado", "cierre_postulaciones");

-- CreateIndex
CREATE INDEX "requisitos_convocatoria_tipo_documento_id_idx" ON "requisitos_convocatoria"("tipo_documento_id");

-- CreateIndex
CREATE UNIQUE INDEX "requisitos_convocatoria_convocatoria_id_tipo_documento_id_key" ON "requisitos_convocatoria"("convocatoria_id", "tipo_documento_id");

-- AddForeignKey
ALTER TABLE "convocatorias" ADD CONSTRAINT "convocatorias_programa_id_fkey" FOREIGN KEY ("programa_id") REFERENCES "programas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "convocatorias" ADD CONSTRAINT "convocatorias_periodo_id_fkey" FOREIGN KEY ("periodo_id") REFERENCES "periodos_academicos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "convocatorias" ADD CONSTRAINT "convocatorias_programa_id_periodo_id_fkey" FOREIGN KEY ("programa_id", "periodo_id") REFERENCES "programas_periodos"("programa_id", "periodo_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "convocatorias" ADD CONSTRAINT "convocatorias_origen_id_fkey" FOREIGN KEY ("origen_id") REFERENCES "convocatorias"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requisitos_convocatoria" ADD CONSTRAINT "requisitos_convocatoria_convocatoria_id_fkey" FOREIGN KEY ("convocatoria_id") REFERENCES "convocatorias"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requisitos_convocatoria" ADD CONSTRAINT "requisitos_convocatoria_tipo_documento_id_fkey" FOREIGN KEY ("tipo_documento_id") REFERENCES "tipos_documento"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Restricciones que Prisma no expresa.
ALTER TABLE "tipos_documento" ADD CONSTRAINT "tipos_documento_textos" CHECK (btrim("codigo") = "codigo" AND "codigo" <> '' AND btrim("nombre") <> '');
ALTER TABLE "convocatorias" ADD CONSTRAINT "convocatorias_textos" CHECK (btrim("nombre") <> '');
ALTER TABLE "convocatorias" ADD CONSTRAINT "convocatorias_cupos" CHECK ("cupos" > 0);
-- Período adicional de revisión (D-028): de 0 a 90 días.
ALTER TABLE "convocatorias" ADD CONSTRAINT "convocatorias_dias_revision" CHECK ("dias_revision" BETWEEN 0 AND 90);
-- Fuera de Borrador y Cancelada, las cuatro fechas son obligatorias (D-027: la copia nace sin fechas).
ALTER TABLE "convocatorias" ADD CONSTRAINT "convocatorias_fechas_completas" CHECK (
  "estado" IN ('borrador', 'cancelada')
  OR ("fecha_inicio" IS NOT NULL AND "fecha_fin" IS NOT NULL AND "apertura_postulaciones" IS NOT NULL AND "cierre_postulaciones" IS NOT NULL)
);
-- Orden de las fechas: apertura ≤ cierre ≤ inicio ≤ fin (las que existan).
ALTER TABLE "convocatorias" ADD CONSTRAINT "convocatorias_fechas_orden" CHECK (
  ("apertura_postulaciones" IS NULL OR "cierre_postulaciones" IS NULL OR "apertura_postulaciones" <= "cierre_postulaciones")
  AND ("cierre_postulaciones" IS NULL OR "fecha_inicio" IS NULL OR "cierre_postulaciones" <= "fecha_inicio")
  AND ("fecha_inicio" IS NULL OR "fecha_fin" IS NULL OR "fecha_inicio" <= "fecha_fin")
);
-- Solo una convocatoria suspendida guarda el estado anterior, y nunca es Suspendida ni Cancelada.
ALTER TABLE "convocatorias" ADD CONSTRAINT "convocatorias_estado_anterior" CHECK (
  ("estado" = 'suspendida') = ("estado_anterior" IS NOT NULL)
  AND ("estado_anterior" IS NULL OR "estado_anterior" IN ('programada', 'abierta', 'preparacion', 'en_curso'))
);
-- La fecha de cierre existe exactamente cuando la convocatoria está Cerrada.
ALTER TABLE "convocatorias" ADD CONSTRAINT "convocatorias_cerrada" CHECK (("estado" = 'cerrada') = ("cerrada_en" IS NOT NULL));

-- CreateEnum
CREATE TYPE "estado_plantilla_calificacion" AS ENUM ('activa', 'inactiva');

-- CreateTable
CREATE TABLE "plantillas_calificacion" (
    "id" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "estado" "estado_plantilla_calificacion" NOT NULL DEFAULT 'inactiva',
    "version" INTEGER NOT NULL DEFAULT 1,
    "creado_por_id" TEXT NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "plantillas_calificacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "categorias_plantilla" (
    "id" TEXT NOT NULL,
    "plantilla_id" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "puntos" DECIMAL(5,2) NOT NULL,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "categorias_plantilla_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "plantillas_calificacion_estado_idx" ON "plantillas_calificacion"("estado");

-- CreateIndex
CREATE INDEX "categorias_plantilla_plantilla_id_orden_idx" ON "categorias_plantilla"("plantilla_id", "orden");

-- AddForeignKey
ALTER TABLE "plantillas_calificacion" ADD CONSTRAINT "plantillas_calificacion_creado_por_id_fkey" FOREIGN KEY ("creado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "categorias_plantilla" ADD CONSTRAINT "categorias_plantilla_plantilla_id_fkey" FOREIGN KEY ("plantilla_id") REFERENCES "plantillas_calificacion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Restricciones (§12.1, §12.9): nombres de 1 a 100 caracteres, puntos entre 0,01 y 100,00, orden no negativo, versión desde 1.
ALTER TABLE "plantillas_calificacion" ADD CONSTRAINT "plantillas_calificacion_nombre" CHECK (char_length("nombre") BETWEEN 1 AND 100);
ALTER TABLE "plantillas_calificacion" ADD CONSTRAINT "plantillas_calificacion_version" CHECK ("version" >= 1);
ALTER TABLE "categorias_plantilla" ADD CONSTRAINT "categorias_plantilla_nombre" CHECK (char_length("nombre") BETWEEN 1 AND 100);
ALTER TABLE "categorias_plantilla" ADD CONSTRAINT "categorias_plantilla_puntos" CHECK ("puntos" > 0 AND "puntos" <= 100);
ALTER TABLE "categorias_plantilla" ADD CONSTRAINT "categorias_plantilla_orden" CHECK ("orden" >= 0);

-- Nombre de categoría único por plantilla, sin distinguir mayúsculas.
CREATE UNIQUE INDEX "categorias_plantilla_nombre_minusculas" ON "categorias_plantilla" ("plantilla_id", lower("nombre"));

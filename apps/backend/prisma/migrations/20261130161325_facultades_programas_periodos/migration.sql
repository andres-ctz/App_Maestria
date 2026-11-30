-- CreateEnum
CREATE TYPE "estado_catalogo" AS ENUM ('activo', 'inactivo');

-- CreateEnum
CREATE TYPE "modalidad" AS ENUM ('presencial', 'virtual', 'hibrida');

-- CreateEnum
CREATE TYPE "unidad_duracion" AS ENUM ('meses', 'periodos');

-- CreateEnum
CREATE TYPE "estado_asignacion" AS ENUM ('activa', 'suspendida', 'finalizada');

-- CreateTable
CREATE TABLE "facultades" (
    "id" TEXT NOT NULL,
    "codigo" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "descripcion" TEXT,
    "estado" "estado_catalogo" NOT NULL DEFAULT 'activo',
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "facultades_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "programas" (
    "id" TEXT NOT NULL,
    "codigo" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "facultad_id" TEXT NOT NULL,
    "modalidad" "modalidad" NOT NULL,
    "descripcion" TEXT,
    "informacion_academica" TEXT,
    "duracion_valor" INTEGER,
    "duracion_unidad" "unidad_duracion",
    "estado" "estado_catalogo" NOT NULL DEFAULT 'activo',
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "programas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "periodos_academicos" (
    "id" TEXT NOT NULL,
    "codigo" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "fecha_inicio" DATE NOT NULL,
    "fecha_fin" DATE NOT NULL,
    "estado" "estado_catalogo" NOT NULL DEFAULT 'activo',
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "periodos_academicos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "programas_periodos" (
    "programa_id" TEXT NOT NULL,
    "periodo_id" TEXT NOT NULL,
    "asignado_por_id" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "programas_periodos_pkey" PRIMARY KEY ("programa_id","periodo_id")
);

-- CreateTable
CREATE TABLE "asignaciones_coordinador" (
    "id" TEXT NOT NULL,
    "coordinador_id" TEXT NOT NULL,
    "programa_id" TEXT NOT NULL,
    "estado" "estado_asignacion" NOT NULL DEFAULT 'activa',
    "fecha_inicio" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fecha_fin" TIMESTAMPTZ(3),
    "asignado_por_id" TEXT NOT NULL,
    "motivo" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "asignaciones_coordinador_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "facultades_codigo_key" ON "facultades"("codigo");

-- CreateIndex
CREATE INDEX "facultades_estado_idx" ON "facultades"("estado");

-- CreateIndex
CREATE UNIQUE INDEX "programas_codigo_key" ON "programas"("codigo");

-- CreateIndex
CREATE INDEX "programas_facultad_id_estado_idx" ON "programas"("facultad_id", "estado");

-- CreateIndex
CREATE INDEX "programas_estado_idx" ON "programas"("estado");

-- CreateIndex
CREATE UNIQUE INDEX "periodos_academicos_codigo_key" ON "periodos_academicos"("codigo");

-- CreateIndex
CREATE INDEX "periodos_academicos_estado_fecha_inicio_idx" ON "periodos_academicos"("estado", "fecha_inicio");

-- CreateIndex
CREATE INDEX "programas_periodos_periodo_id_idx" ON "programas_periodos"("periodo_id");

-- CreateIndex
CREATE INDEX "asignaciones_coordinador_coordinador_id_estado_idx" ON "asignaciones_coordinador"("coordinador_id", "estado");

-- CreateIndex
CREATE INDEX "asignaciones_coordinador_programa_id_estado_idx" ON "asignaciones_coordinador"("programa_id", "estado");

-- AddForeignKey
ALTER TABLE "programas" ADD CONSTRAINT "programas_facultad_id_fkey" FOREIGN KEY ("facultad_id") REFERENCES "facultades"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "programas_periodos" ADD CONSTRAINT "programas_periodos_programa_id_fkey" FOREIGN KEY ("programa_id") REFERENCES "programas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "programas_periodos" ADD CONSTRAINT "programas_periodos_periodo_id_fkey" FOREIGN KEY ("periodo_id") REFERENCES "periodos_academicos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asignaciones_coordinador" ADD CONSTRAINT "asignaciones_coordinador_coordinador_id_fkey" FOREIGN KEY ("coordinador_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asignaciones_coordinador" ADD CONSTRAINT "asignaciones_coordinador_asignado_por_id_fkey" FOREIGN KEY ("asignado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asignaciones_coordinador" ADD CONSTRAINT "asignaciones_coordinador_programa_id_fkey" FOREIGN KEY ("programa_id") REFERENCES "programas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Restricciones que Prisma no expresa.
-- Códigos sin espacios a los lados; nombres no vacíos.
ALTER TABLE "facultades" ADD CONSTRAINT "facultades_textos" CHECK (btrim("codigo") = "codigo" AND "codigo" <> '' AND btrim("nombre") <> '');
ALTER TABLE "programas" ADD CONSTRAINT "programas_textos" CHECK (btrim("codigo") = "codigo" AND "codigo" <> '' AND btrim("nombre") <> '');
ALTER TABLE "periodos_academicos" ADD CONSTRAINT "periodos_textos" CHECK (btrim("codigo") = "codigo" AND "codigo" <> '' AND btrim("nombre") <> '');
-- Duración opcional: o no hay, o hay número positivo y unidad (§4.2).
ALTER TABLE "programas" ADD CONSTRAINT "programas_duracion" CHECK (
  ("duracion_valor" IS NULL AND "duracion_unidad" IS NULL) OR ("duracion_valor" > 0 AND "duracion_unidad" IS NOT NULL)
);
-- Fechas coherentes del período (§4.3).
ALTER TABLE "periodos_academicos" ADD CONSTRAINT "periodos_fechas" CHECK ("fecha_fin" > "fecha_inicio");
-- Una asignación finalizada tiene fecha de fin; las vigentes no.
ALTER TABLE "asignaciones_coordinador" ADD CONSTRAINT "asignaciones_fin" CHECK (("estado" = 'finalizada') = ("fecha_fin" IS NOT NULL));
-- Solo una asignación vigente (activa o suspendida) por coordinador y programa.
CREATE UNIQUE INDEX "asignaciones_coordinador_vigente" ON "asignaciones_coordinador" ("coordinador_id", "programa_id") WHERE "estado" <> 'finalizada';

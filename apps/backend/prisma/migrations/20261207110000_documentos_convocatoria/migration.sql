-- CreateEnum
CREATE TYPE "VisibilidadDocumento" AS ENUM ('publico', 'privado');

-- CreateEnum
CREATE TYPE "EstadoDocumentoConvocatoria" AS ENUM ('activo', 'archivado');

-- CreateTable
CREATE TABLE "documentos_convocatoria" (
    "id" TEXT NOT NULL,
    "convocatoria_id" TEXT NOT NULL,
    "titulo" TEXT NOT NULL,
    "descripcion" TEXT,
    "visibilidad" "VisibilidadDocumento" NOT NULL,
    "estado" "EstadoDocumentoConvocatoria" NOT NULL DEFAULT 'activo',
    "orden" INTEGER NOT NULL DEFAULT 0,
    "creado_por_id" TEXT NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archivado_en" TIMESTAMPTZ(3),
    "archivado_por_id" TEXT,
    "motivo_archivo" TEXT,

    CONSTRAINT "documentos_convocatoria_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "versiones_documento_convocatoria" (
    "id" TEXT NOT NULL,
    "documento_id" TEXT NOT NULL,
    "archivo_id" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "vigente" BOOLEAN NOT NULL DEFAULT true,
    "subido_por_id" TEXT NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retirado_en" TIMESTAMPTZ(3),
    "motivo" TEXT,

    CONSTRAINT "versiones_documento_convocatoria_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "documentos_convocatoria_convocatoria_id_estado_visibilidad_idx" ON "documentos_convocatoria"("convocatoria_id", "estado", "visibilidad");

-- CreateIndex
CREATE UNIQUE INDEX "versiones_documento_convocatoria_archivo_id_key" ON "versiones_documento_convocatoria"("archivo_id");

-- CreateIndex
CREATE UNIQUE INDEX "versiones_documento_convocatoria_documento_id_numero_key" ON "versiones_documento_convocatoria"("documento_id", "numero");

-- AddForeignKey
ALTER TABLE "documentos_convocatoria" ADD CONSTRAINT "documentos_convocatoria_convocatoria_id_fkey" FOREIGN KEY ("convocatoria_id") REFERENCES "convocatorias"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documentos_convocatoria" ADD CONSTRAINT "documentos_convocatoria_creado_por_id_fkey" FOREIGN KEY ("creado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documentos_convocatoria" ADD CONSTRAINT "documentos_convocatoria_archivado_por_id_fkey" FOREIGN KEY ("archivado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "versiones_documento_convocatoria" ADD CONSTRAINT "versiones_documento_convocatoria_documento_id_fkey" FOREIGN KEY ("documento_id") REFERENCES "documentos_convocatoria"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "versiones_documento_convocatoria" ADD CONSTRAINT "versiones_documento_convocatoria_archivo_id_fkey" FOREIGN KEY ("archivo_id") REFERENCES "archivos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "versiones_documento_convocatoria" ADD CONSTRAINT "versiones_documento_convocatoria_subido_por_id_fkey" FOREIGN KEY ("subido_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Una sola versión vigente por documento (D-316, §15.5).
CREATE UNIQUE INDEX "versiones_documento_convocatoria_vigente_key" ON "versiones_documento_convocatoria"("documento_id") WHERE "vigente";

-- Longitudes (D-316) y textos sin espacios sobrantes.
ALTER TABLE "documentos_convocatoria" ADD CONSTRAINT "documentos_convocatoria_textos" CHECK (
  btrim("titulo") <> '' AND char_length("titulo") <= 200
  AND ("descripcion" IS NULL OR char_length("descripcion") <= 1000)
  AND ("motivo_archivo" IS NULL OR char_length("motivo_archivo") <= 500)
);
ALTER TABLE "versiones_documento_convocatoria" ADD CONSTRAINT "versiones_documento_convocatoria_motivo" CHECK ("motivo" IS NULL OR char_length("motivo") <= 500);

-- Coherencia del archivado: un documento archivado dice quién, cuándo y por qué.
ALTER TABLE "documentos_convocatoria" ADD CONSTRAINT "documentos_convocatoria_archivado" CHECK (
  "estado" = 'activo' OR ("archivado_en" IS NOT NULL AND "archivado_por_id" IS NOT NULL AND "motivo_archivo" IS NOT NULL)
);

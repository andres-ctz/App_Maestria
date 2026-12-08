-- CreateEnum
CREATE TYPE "EstadoArchivo" AS ENUM ('activo', 'archivado', 'en_cuarentena');

-- CreateEnum
CREATE TYPE "EstadoPostulacion" AS ENUM ('borrador', 'recibida', 'en_revision', 'pendiente_correccion', 'validada', 'admitida', 'no_admitida', 'lista_espera');

-- CreateEnum
CREATE TYPE "EstadoDocumento" AS ENUM ('pendiente', 'aprobado', 'rechazado');

-- CreateTable
CREATE TABLE "archivos" (
    "id" TEXT NOT NULL,
    "clave_almacenamiento" TEXT NOT NULL,
    "nombre_original" TEXT NOT NULL,
    "tamano" INTEGER NOT NULL,
    "formato" TEXT NOT NULL,
    "tipo_mime" TEXT NOT NULL,
    "checksum" TEXT NOT NULL,
    "subido_por_id" TEXT NOT NULL,
    "subido_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "estado" "EstadoArchivo" NOT NULL DEFAULT 'activo',

    CONSTRAINT "archivos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "postulaciones" (
    "id" TEXT NOT NULL,
    "convocatoria_id" TEXT NOT NULL,
    "postulante_id" TEXT NOT NULL,
    "estado" "EstadoPostulacion" NOT NULL DEFAULT 'borrador',
    "datos_enviados" JSONB,
    "enviada_en" TIMESTAMPTZ(3),
    "motivo_correccion" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "postulaciones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "historial_postulaciones" (
    "id" TEXT NOT NULL,
    "postulacion_id" TEXT NOT NULL,
    "estado_anterior" "EstadoPostulacion",
    "estado_nuevo" "EstadoPostulacion" NOT NULL,
    "actor_id" TEXT,
    "motivo" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "historial_postulaciones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "documentos_postulacion" (
    "id" TEXT NOT NULL,
    "postulacion_id" TEXT NOT NULL,
    "requisito_id" TEXT NOT NULL,
    "estado" "EstadoDocumento" NOT NULL DEFAULT 'pendiente',
    "en_correccion" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "documentos_postulacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "archivos_documento" (
    "id" TEXT NOT NULL,
    "documento_id" TEXT NOT NULL,
    "archivo_id" TEXT NOT NULL,
    "vigente" BOOLEAN NOT NULL DEFAULT true,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retirado_en" TIMESTAMPTZ(3),

    CONSTRAINT "archivos_documento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "revisiones_documento" (
    "id" TEXT NOT NULL,
    "documento_id" TEXT NOT NULL,
    "resultado" "EstadoDocumento" NOT NULL,
    "observacion" TEXT,
    "revisor_id" TEXT NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "revisiones_documento_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "archivos_clave_almacenamiento_key" ON "archivos"("clave_almacenamiento");

-- CreateIndex
CREATE INDEX "archivos_subido_por_id_idx" ON "archivos"("subido_por_id");

-- CreateIndex
CREATE INDEX "postulaciones_postulante_id_idx" ON "postulaciones"("postulante_id");

-- CreateIndex
CREATE INDEX "postulaciones_convocatoria_id_estado_idx" ON "postulaciones"("convocatoria_id", "estado");

-- CreateIndex
CREATE UNIQUE INDEX "postulaciones_convocatoria_id_postulante_id_key" ON "postulaciones"("convocatoria_id", "postulante_id");

-- CreateIndex
CREATE INDEX "historial_postulaciones_postulacion_id_creado_en_idx" ON "historial_postulaciones"("postulacion_id", "creado_en");

-- CreateIndex
CREATE UNIQUE INDEX "documentos_postulacion_postulacion_id_requisito_id_key" ON "documentos_postulacion"("postulacion_id", "requisito_id");

-- CreateIndex
CREATE UNIQUE INDEX "archivos_documento_archivo_id_key" ON "archivos_documento"("archivo_id");

-- CreateIndex
CREATE INDEX "archivos_documento_documento_id_vigente_idx" ON "archivos_documento"("documento_id", "vigente");

-- CreateIndex
CREATE INDEX "revisiones_documento_documento_id_creado_en_idx" ON "revisiones_documento"("documento_id", "creado_en");

-- AddForeignKey
ALTER TABLE "archivos" ADD CONSTRAINT "archivos_subido_por_id_fkey" FOREIGN KEY ("subido_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "postulaciones" ADD CONSTRAINT "postulaciones_convocatoria_id_fkey" FOREIGN KEY ("convocatoria_id") REFERENCES "convocatorias"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "postulaciones" ADD CONSTRAINT "postulaciones_postulante_id_fkey" FOREIGN KEY ("postulante_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historial_postulaciones" ADD CONSTRAINT "historial_postulaciones_postulacion_id_fkey" FOREIGN KEY ("postulacion_id") REFERENCES "postulaciones"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "historial_postulaciones" ADD CONSTRAINT "historial_postulaciones_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documentos_postulacion" ADD CONSTRAINT "documentos_postulacion_postulacion_id_fkey" FOREIGN KEY ("postulacion_id") REFERENCES "postulaciones"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documentos_postulacion" ADD CONSTRAINT "documentos_postulacion_requisito_id_fkey" FOREIGN KEY ("requisito_id") REFERENCES "requisitos_convocatoria"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "archivos_documento" ADD CONSTRAINT "archivos_documento_documento_id_fkey" FOREIGN KEY ("documento_id") REFERENCES "documentos_postulacion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "archivos_documento" ADD CONSTRAINT "archivos_documento_archivo_id_fkey" FOREIGN KEY ("archivo_id") REFERENCES "archivos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revisiones_documento" ADD CONSTRAINT "revisiones_documento_documento_id_fkey" FOREIGN KEY ("documento_id") REFERENCES "documentos_postulacion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "revisiones_documento" ADD CONSTRAINT "revisiones_documento_revisor_id_fkey" FOREIGN KEY ("revisor_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Restricciones que Prisma no expresa.
ALTER TABLE "archivos" ADD CONSTRAINT "archivos_metadatos" CHECK (
  "tamano" > 0 AND "checksum" ~ '^[0-9a-f]{64}$' AND btrim("nombre_original") <> '' AND "formato" = lower("formato")
);
-- Fuera de Borrador, la postulación tiene fecha de envío y los datos enviados (§6.4).
ALTER TABLE "postulaciones" ADD CONSTRAINT "postulaciones_envio" CHECK (
  "estado" = 'borrador' OR ("enviada_en" IS NOT NULL AND "datos_enviados" IS NOT NULL)
);
-- Un archivo retirado de un documento guarda cuándo se retiró.
ALTER TABLE "archivos_documento" ADD CONSTRAINT "archivos_documento_retiro" CHECK ("vigente" = ("retirado_en" IS NULL));

-- Solo se elimina una postulación en Borrador (D-030): una enviada no se retira.
CREATE FUNCTION postulacion_solo_borrador_se_elimina() RETURNS trigger AS $$
BEGIN
  IF OLD."estado" <> 'borrador' THEN
    RAISE EXCEPTION 'Una postulación enviada no se elimina (D-030)';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER postulaciones_eliminar_solo_borrador BEFORE DELETE ON "postulaciones"
  FOR EACH ROW EXECUTE FUNCTION postulacion_solo_borrador_se_elimina();

-- El historial de estados y las revisiones no se modifican (§6.3, §6.5).
CREATE FUNCTION historial_inalterable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'El historial no se modifica';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER historial_postulaciones_inalterable BEFORE UPDATE ON "historial_postulaciones"
  FOR EACH ROW EXECUTE FUNCTION historial_inalterable();
CREATE TRIGGER revisiones_documento_inalterable BEFORE UPDATE ON "revisiones_documento"
  FOR EACH ROW EXECUTE FUNCTION historial_inalterable();

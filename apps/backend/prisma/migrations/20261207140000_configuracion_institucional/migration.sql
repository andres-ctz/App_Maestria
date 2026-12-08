-- CreateTable
CREATE TABLE "configuracion_institucional" (
    "id" TEXT NOT NULL DEFAULT 'institucion',
    "version" INTEGER NOT NULL DEFAULT 1,
    "nombre" TEXT NOT NULL,
    "unidad" TEXT,
    "correo_contacto" TEXT,
    "telefono_contacto" TEXT,
    "direccion" TEXT,
    "sitio_web" TEXT,
    "texto_documentos" TEXT,
    "logotipo_id" TEXT,
    "logotipo_original_id" TEXT,
    "logotipo_ancho" INTEGER,
    "logotipo_alto" INTEGER,
    "logotipo_version" INTEGER NOT NULL DEFAULT 0,
    "confirmada_en" TIMESTAMPTZ(3),
    "actualizado_por_id" TEXT,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "configuracion_institucional_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "configuracion_institucional_logotipo_id_key" ON "configuracion_institucional"("logotipo_id");

-- CreateIndex
CREATE UNIQUE INDEX "configuracion_institucional_logotipo_original_id_key" ON "configuracion_institucional"("logotipo_original_id");

-- CreateIndex
CREATE INDEX "configuracion_institucional_actualizado_por_id_idx" ON "configuracion_institucional"("actualizado_por_id");

-- AddForeignKey
ALTER TABLE "configuracion_institucional" ADD CONSTRAINT "configuracion_institucional_logotipo_id_fkey" FOREIGN KEY ("logotipo_id") REFERENCES "archivos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "configuracion_institucional" ADD CONSTRAINT "configuracion_institucional_logotipo_original_id_fkey" FOREIGN KEY ("logotipo_original_id") REFERENCES "archivos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "configuracion_institucional" ADD CONSTRAINT "configuracion_institucional_actualizado_por_id_fkey" FOREIGN KEY ("actualizado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Una sola fila (D-361) y límites de los datos (D-362); el servicio y los DTO validan lo mismo con mensajes en español.
ALTER TABLE "configuracion_institucional" ADD CONSTRAINT "configuracion_institucional_fila_unica_check" CHECK ("id" = 'institucion');
ALTER TABLE "configuracion_institucional" ADD CONSTRAINT "configuracion_institucional_longitudes_check" CHECK (
  char_length("nombre") BETWEEN 2 AND 150
  AND char_length("unidad") <= 150
  AND char_length("correo_contacto") <= 254
  AND char_length("telefono_contacto") <= 20
  AND char_length("direccion") <= 300
  AND char_length("sitio_web") <= 300
  AND ("sitio_web" IS NULL OR "sitio_web" ~ '^https://')
  AND char_length("texto_documentos") <= 300
);
ALTER TABLE "configuracion_institucional" ADD CONSTRAINT "configuracion_institucional_logotipo_check" CHECK (
  ("logotipo_id" IS NULL) = ("logotipo_ancho" IS NULL) AND ("logotipo_id" IS NULL) = ("logotipo_alto" IS NULL)
);

-- Valores predeterminados iguales a apps/frontend/lib/config/institucion.ts; sin contacto ni logotipo y sin confirmar (D-373).
INSERT INTO "configuracion_institucional" ("id", "nombre", "unidad") VALUES ('institucion', 'Precursus', 'Escuela de Posgrado');

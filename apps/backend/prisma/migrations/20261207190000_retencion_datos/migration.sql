-- Retención de datos (D-394, D-400…D-414). Instalar esto no borra nada: la retención nace apagada y sin plazos.

-- Un archivo cuyo contenido se borró por retención conserva su fila (D-404).
ALTER TYPE "EstadoArchivo" ADD VALUE 'eliminado';
ALTER TABLE "archivos" ADD COLUMN "eliminado_en" TIMESTAMPTZ(3);
-- El valor nuevo del tipo no se puede usar en la misma transacción que lo crea: se compara como texto.
ALTER TABLE "archivos" ADD CONSTRAINT "archivos_eliminado_check" CHECK (("estado"::text = 'eliminado') = ("eliminado_en" IS NOT NULL));

-- Cuentas anonimizadas (D-405, D-411).
ALTER TABLE "usuarios" ADD COLUMN "anonimizado_en" TIMESTAMPTZ(3);

-- El plazo de una convocatoria cancelada cuenta desde su cancelación (D-403): se rellena desde la auditoría y, si falta, desde la última actualización.
ALTER TABLE "convocatorias" ADD COLUMN "cancelada_en" TIMESTAMPTZ(3);
UPDATE "convocatorias" c
SET "cancelada_en" = COALESCE(
  (SELECT max(a."creado_en") FROM "auditorias" a WHERE a."recurso" = 'convocatoria' AND a."recurso_id" = c."id" AND a."accion" = 'convocatoria.cancelar'),
  c."actualizado_en"
)
WHERE c."estado" = 'cancelada';

-- CreateTable
CREATE TABLE "configuracion_retencion" (
    "id" TEXT NOT NULL DEFAULT 'retencion',
    "version" INTEGER NOT NULL DEFAULT 1,
    "aplicar" BOOLEAN NOT NULL DEFAULT false,
    "documentos_anios" INTEGER,
    "anonimizacion_anios" INTEGER,
    "auditoria_anios" INTEGER,
    "sesiones_dias" INTEGER,
    "notificaciones_meses" INTEGER,
    "ultimo_dia_ejecutado" DATE,
    "ultima_ejecucion" JSONB,
    "actualizado_por_id" TEXT,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "configuracion_retencion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "configuracion_retencion_actualizado_por_id_idx" ON "configuracion_retencion"("actualizado_por_id");

-- AddForeignKey
ALTER TABLE "configuracion_retencion" ADD CONSTRAINT "configuracion_retencion_actualizado_por_id_fkey" FOREIGN KEY ("actualizado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Una sola fila y los rangos de D-401; el servicio y los DTO validan lo mismo con mensajes en español.
ALTER TABLE "configuracion_retencion" ADD CONSTRAINT "configuracion_retencion_fila_unica_check" CHECK ("id" = 'retencion');
ALTER TABLE "configuracion_retencion" ADD CONSTRAINT "configuracion_retencion_rangos_check" CHECK (
  ("documentos_anios" IS NULL OR "documentos_anios" BETWEEN 1 AND 20)
  AND ("anonimizacion_anios" IS NULL OR "anonimizacion_anios" BETWEEN 1 AND 20)
  AND ("auditoria_anios" IS NULL OR "auditoria_anios" BETWEEN 5 AND 50)
  AND ("sesiones_dias" IS NULL OR "sesiones_dias" BETWEEN 30 AND 3650)
  AND ("notificaciones_meses" IS NULL OR "notificaciones_meses" BETWEEN 1 AND 120)
);
-- La anonimización nunca ocurre antes que el borrado de los documentos (D-401).
ALTER TABLE "configuracion_retencion" ADD CONSTRAINT "configuracion_retencion_anonimizacion_check" CHECK (
  "anonimizacion_anios" IS NULL OR ("documentos_anios" IS NOT NULL AND "anonimizacion_anios" >= "documentos_anios")
);

-- Sin plazos y apagada: no se borra nada hasta que un administrador lo decida (D-401).
INSERT INTO "configuracion_retencion" ("id") VALUES ('retencion');

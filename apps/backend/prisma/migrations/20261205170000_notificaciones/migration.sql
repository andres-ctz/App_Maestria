-- Notificaciones, fase A (módulo 14; D-290…D-305): bandeja de salida (outbox), notificaciones internas, envíos por canal externo (fase C),
-- configuración institucional por categoría y preferencias personales. Sin fila de configuración o preferencia = activa (D-291).
-- CreateEnum
CREATE TYPE "categoria_notificacion" AS ENUM ('postulaciones_nuevas', 'documentos_pendientes', 'solicitudes_correccion', 'cambios_estado_postulacion', 'admisiones', 'matriculas', 'vencimientos', 'actividades_nuevas', 'entregas_pendientes', 'calificaciones', 'publicacion_resultados', 'seguimiento_academico', 'compromisos', 'eventos_relevantes_curso');

-- CreateEnum
CREATE TYPE "tipo_notificacion" AS ENUM ('postulacion_recibida', 'documentos_pendientes', 'correccion_solicitada', 'estado_postulacion_cambiado', 'admision_resuelta', 'matricula_registrada', 'compromiso_vencido', 'recordatorio_plazo', 'actividad_publicada', 'entregas_por_revisar', 'calificacion_publicada', 'resultados_publicados', 'seguimiento_registrado', 'compromiso_asignado', 'evaluacion_invalidada', 'curso_suspendido');

-- CreateEnum
CREATE TYPE "canal_notificacion" AS ENUM ('interna', 'correo');

-- CreateEnum
CREATE TYPE "estado_envio_notificacion" AS ENUM ('pendiente', 'enviado', 'fallido', 'omitido');

-- CreateTable
CREATE TABLE "eventos_notificacion" (
    "id" TEXT NOT NULL,
    "tipo" "tipo_notificacion" NOT NULL,
    "clave_evento" TEXT NOT NULL,
    "recurso" TEXT NOT NULL,
    "recurso_id" TEXT NOT NULL,
    "datos" JSONB NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "procesado_en" TIMESTAMPTZ(3),
    "intentos" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,

    CONSTRAINT "eventos_notificacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notificaciones" (
    "id" TEXT NOT NULL,
    "evento_id" TEXT NOT NULL,
    "usuario_id" TEXT NOT NULL,
    "tipo" "tipo_notificacion" NOT NULL,
    "titulo" TEXT NOT NULL,
    "cuerpo" TEXT NOT NULL,
    "enlace" TEXT,
    "creada_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leida_en" TIMESTAMPTZ(3),

    CONSTRAINT "notificaciones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "envios_notificacion" (
    "id" TEXT NOT NULL,
    "notificacion_id" TEXT NOT NULL,
    "canal" "canal_notificacion" NOT NULL,
    "estado" "estado_envio_notificacion" NOT NULL DEFAULT 'pendiente',
    "intentos" INTEGER NOT NULL DEFAULT 0,
    "ultimo_intento_en" TIMESTAMPTZ(3),
    "siguiente_intento_en" TIMESTAMPTZ(3),
    "error" TEXT,

    CONSTRAINT "envios_notificacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "configuraciones_notificacion" (
    "categoria" "categoria_notificacion" NOT NULL,
    "activo" BOOLEAN NOT NULL,
    "actualizado_por_id" TEXT,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "configuraciones_notificacion_pkey" PRIMARY KEY ("categoria")
);

-- CreateTable
CREATE TABLE "preferencias_notificacion" (
    "usuario_id" TEXT NOT NULL,
    "categoria" "categoria_notificacion" NOT NULL,
    "canal" "canal_notificacion" NOT NULL,
    "activo" BOOLEAN NOT NULL,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "preferencias_notificacion_pkey" PRIMARY KEY ("usuario_id","categoria","canal")
);

-- CreateIndex
CREATE UNIQUE INDEX "eventos_notificacion_clave_evento_key" ON "eventos_notificacion"("clave_evento");

-- CreateIndex
CREATE INDEX "eventos_notificacion_procesado_en_creado_en_idx" ON "eventos_notificacion"("procesado_en", "creado_en");

-- CreateIndex
CREATE INDEX "notificaciones_usuario_id_creada_en_idx" ON "notificaciones"("usuario_id", "creada_en");

-- CreateIndex
CREATE INDEX "notificaciones_usuario_id_leida_en_idx" ON "notificaciones"("usuario_id", "leida_en");

-- CreateIndex
CREATE UNIQUE INDEX "notificaciones_evento_id_usuario_id_tipo_key" ON "notificaciones"("evento_id", "usuario_id", "tipo");

-- CreateIndex
CREATE INDEX "envios_notificacion_estado_siguiente_intento_en_idx" ON "envios_notificacion"("estado", "siguiente_intento_en");

-- CreateIndex
CREATE UNIQUE INDEX "envios_notificacion_notificacion_id_canal_key" ON "envios_notificacion"("notificacion_id", "canal");

-- AddForeignKey
ALTER TABLE "notificaciones" ADD CONSTRAINT "notificaciones_evento_id_fkey" FOREIGN KEY ("evento_id") REFERENCES "eventos_notificacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notificaciones" ADD CONSTRAINT "notificaciones_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "envios_notificacion" ADD CONSTRAINT "envios_notificacion_notificacion_id_fkey" FOREIGN KEY ("notificacion_id") REFERENCES "notificaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "preferencias_notificacion" ADD CONSTRAINT "preferencias_notificacion_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


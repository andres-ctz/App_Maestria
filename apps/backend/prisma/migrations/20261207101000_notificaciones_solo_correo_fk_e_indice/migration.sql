-- Notificaciones (D-317): notificación solo de correo (canal interno apagado), que no aparece en la bandeja ni en el contador.
ALTER TABLE "notificaciones" ADD COLUMN "solo_correo" BOOLEAN NOT NULL DEFAULT false;

-- Orden del historial (creada_en desc, id desc).
CREATE INDEX "notificaciones_creada_en_id_idx" ON "notificaciones"("creada_en", "id");

-- Quien actualizó la configuración debe existir (los usuarios no se borran).
ALTER TABLE "configuraciones_notificacion" ADD CONSTRAINT "configuraciones_notificacion_actualizado_por_id_fkey" FOREIGN KEY ("actualizado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

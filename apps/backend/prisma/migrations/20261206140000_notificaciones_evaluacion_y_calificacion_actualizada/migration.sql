-- Notificaciones, fase E2 (D-299): aviso de evaluación nueva y de nota puesta o cambiada después de publicar.
ALTER TYPE "tipo_notificacion" ADD VALUE 'evaluacion_publicada';
ALTER TYPE "tipo_notificacion" ADD VALUE 'calificacion_actualizada';

-- Notificaciones, fases E3 y E4 (D-288, D-296, D-300): cambio de estado de un compromiso, tutor asignado, cambio de grupo y reanudación o cancelación del curso.
ALTER TYPE "tipo_notificacion" ADD VALUE 'compromiso_estado_cambiado';
ALTER TYPE "tipo_notificacion" ADD VALUE 'tutor_asignado';
ALTER TYPE "tipo_notificacion" ADD VALUE 'grupo_cambiado';
ALTER TYPE "tipo_notificacion" ADD VALUE 'curso_reanudado';
ALTER TYPE "tipo_notificacion" ADD VALUE 'curso_cancelado';

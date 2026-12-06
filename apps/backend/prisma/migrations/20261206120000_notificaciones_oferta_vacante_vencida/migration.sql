-- Notificaciones, fase E1 (D-296): el vencimiento de una oferta de vacante sin aceptar avisa al postulante (categoría «vencimientos»).
ALTER TYPE "tipo_notificacion" ADD VALUE 'oferta_vacante_vencida';

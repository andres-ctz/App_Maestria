-- Notificaciones (D-417): aviso al pasar una asignatura a riesgo alto, al estudiante y al equipo (tutores y coordinación).
-- Va en una migración aparte: un valor nuevo de un enum no se puede usar en la misma transacción que lo añade.
ALTER TYPE "tipo_notificacion" ADD VALUE 'riesgo_alto_estudiante';
ALTER TYPE "tipo_notificacion" ADD VALUE 'riesgo_alto_seguimiento';

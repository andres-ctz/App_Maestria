-- Fase D de §11 (plazos e invalidación), valores nuevos de enums. Van aparte: PostgreSQL no permite usar un valor de enum añadido en
-- la misma transacción, y la migración siguiente los usa en sus restricciones.

-- D-246: «más tiempo» por estudiante es un tipo de solicitud de plazo (con minutos adicionales).
ALTER TYPE "tipo_solicitud_plazo" ADD VALUE 'tiempo';

-- D-251: invalidar la evaluación cierra los intentos en curso con este origen.
ALTER TYPE "origen_fin_intento" ADD VALUE 'invalidacion';

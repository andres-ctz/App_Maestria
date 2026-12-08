-- Archivos de la retroalimentación de las evaluaciones (D-215): un archivo retirado no vuelve a vigente (como `archivos_respuesta`) y
-- cada calificación admite como mucho 5 archivos vigentes, también en la base (MAX_ARCHIVOS_RETROALIMENTACION).
CREATE OR REPLACE FUNCTION "archivo_retroalimentacion_evaluacion_validar"() RETURNS trigger AS $$
DECLARE
  vigentes integer;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."calificacion_id" IS DISTINCT FROM OLD."calificacion_id" OR NEW."archivo_id" IS DISTINCT FROM OLD."archivo_id" THEN
      RAISE EXCEPTION 'Un archivo de retroalimentación no cambia de calificación ni de archivo.' USING ERRCODE = 'check_violation', HINT = 'envio-inmutable';
    END IF;
    IF NOT OLD."vigente" AND NEW."vigente" THEN
      RAISE EXCEPTION 'Un archivo de retroalimentación retirado no vuelve a estar vigente.' USING ERRCODE = 'check_violation', HINT = 'envio-inmutable';
    END IF;
  ELSE
    -- Se bloquea la calificación para que el conteo de vigentes sea exacto aunque dos altas coincidan.
    PERFORM 1 FROM "calificaciones_evaluacion" WHERE "id" = NEW."calificacion_id" FOR UPDATE;
    IF EXISTS (SELECT 1 FROM "calificaciones_evaluacion" WHERE "id" = NEW."calificacion_id" AND "no_rendida") THEN
      RAISE EXCEPTION 'Una calificación «No rendida» no lleva archivos.' USING ERRCODE = 'check_violation', HINT = 'envio-inmutable';
    END IF;
    IF NOT NEW."vigente" THEN
      RAISE EXCEPTION 'Un archivo de retroalimentación nuevo nace vigente.' USING ERRCODE = 'check_violation', HINT = 'envio-inmutable';
    END IF;
    SELECT count(*) INTO vigentes FROM "archivos_retroalimentacion_evaluacion" WHERE "calificacion_id" = NEW."calificacion_id" AND "vigente";
    IF vigentes >= 5 THEN
      RAISE EXCEPTION 'La calificación ya tiene el máximo de archivos de retroalimentación.' USING ERRCODE = 'check_violation', HINT = 'demasiados-archivos';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

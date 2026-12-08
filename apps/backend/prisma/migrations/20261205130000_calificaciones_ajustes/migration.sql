-- Ajustes de la revisión del módulo 12 (calificaciones).

-- El resultado de un cierre es coherente con su nota mínima: aprobado = (nota_final >= nota_minima del cierre). Solo al insertar
-- (los resultados no se modifican después: `envio_inmutable`).
CREATE FUNCTION "resultado_cierre_validar"() RETURNS trigger AS $$
DECLARE
  minima NUMERIC(5,2);
BEGIN
  SELECT c."nota_minima" INTO minima FROM "cierres_calificacion" c WHERE c."id" = NEW."cierre_id";
  IF NEW."aprobado" IS DISTINCT FROM (NEW."nota_final" >= minima) THEN
    RAISE EXCEPTION 'El resultado no coincide con la nota mínima del cierre.' USING ERRCODE = 'check_violation', HINT = 'resultado-incoherente';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "resultados_cierre_validar" BEFORE INSERT ON "resultados_cierre" FOR EACH ROW EXECUTE FUNCTION "resultado_cierre_validar"();

-- No se pondera en una categoría reemplazada (D-264): al crear una ponderación o al moverla a otra categoría, la categoría debe seguir vigente.
-- Retirar una ponderación de una categoría ya reemplazada sigue permitido (no cambia de categoría).
CREATE FUNCTION "ponderacion_categoria_vigente"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW."categoria_plan_id" IS DISTINCT FROM OLD."categoria_plan_id" THEN
    IF EXISTS (SELECT 1 FROM "categorias_plan" c WHERE c."id" = NEW."categoria_plan_id" AND c."reemplazada_en" IS NOT NULL) THEN
      RAISE EXCEPTION 'La categoría ya no pertenece al plan vigente.' USING ERRCODE = 'check_violation', HINT = 'categoria-reemplazada';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "ponderaciones_categoria_vigente" BEFORE INSERT OR UPDATE ON "ponderaciones" FOR EACH ROW EXECUTE FUNCTION "ponderacion_categoria_vigente"();

-- RIESGO (infraestructura de pruebas, sin cambios aquí): `app.limpieza_pruebas = 'si'` levanta la protección contra borrado de lo enviado y
-- de los cierres (`envio_sin_borrado`). Al desplegar debe limitarse a un rol de pruebas: nadie con acceso a una sesión de producción puede
-- poder fijarla (ni por sesión, ni por `ALTER ROLE … SET`, ni en la URL de conexión).

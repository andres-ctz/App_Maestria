
-- DropForeignKey
ALTER TABLE "integrantes_intento" DROP CONSTRAINT "integrantes_intento_pertenencia_id_fkey";

-- CreateIndex
CREATE UNIQUE INDEX "pertenencias_grupo_id_matricula_id_key" ON "pertenencias_grupo"("id", "matricula_id");

-- AddForeignKey
ALTER TABLE "integrantes_intento" ADD CONSTRAINT "integrantes_intento_pertenencia_id_matricula_id_fkey" FOREIGN KEY ("pertenencia_id", "matricula_id") REFERENCES "pertenencias_grupo"("id", "matricula_id") ON DELETE RESTRICT ON UPDATE RESTRICT;


-- ---------------------------------------------------------------------------------------------------------------
-- Endurece las reglas de actividades y entregas (revisión de la fase A).
-- ---------------------------------------------------------------------------------------------------------------

-- ATENCIÓN: `app.limpieza_pruebas` levanta la protección contra borrado de lo enviado (`envio_sin_borrado`). Solo la deben fijar
-- las pruebas de integración dentro de su propia transacción (`set_config(..., true)` / `SET LOCAL`). NUNCA debe fijarse a nivel de
-- sesión, de rol (`ALTER ROLE … SET`), de base ni en la URL de conexión (`options=-c app.limpieza_pruebas=si`). Las pruebas con
-- PRUEBAS_BD=true deberían ejecutarse contra una base aparte, no contra la de desarrollo con datos reales.

-- El registro de disponibilidad tampoco se borra (solo se inserta).
CREATE TRIGGER "cambios_disponibilidad_sin_borrado" BEFORE DELETE ON "cambios_disponibilidad_actividad" FOR EACH ROW EXECUTE FUNCTION "envio_sin_borrado"();

-- Adjuntos del tutor: vigente ⇔ sin fecha de retiro, y el adjunto no cambia de actividad ni de archivo.
ALTER TABLE "archivos_actividad" ADD CONSTRAINT "archivos_actividad_vigente" CHECK (("vigente") = ("retirado_en" IS NULL));
CREATE FUNCTION "adjunto_actividad_inmutable"() RETURNS trigger AS $$
BEGIN
  IF NEW."actividad_id" IS DISTINCT FROM OLD."actividad_id" OR NEW."archivo_id" IS DISTINCT FROM OLD."archivo_id" THEN
    RAISE EXCEPTION 'Un adjunto no cambia de actividad ni de archivo.' USING ERRCODE = 'check_violation', HINT = 'envio-inmutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "archivos_actividad_inmutable" BEFORE UPDATE ON "archivos_actividad" FOR EACH ROW EXECUTE FUNCTION "adjunto_actividad_inmutable"();

-- Fotografía de integrantes: la pertenencia es del grupo de la entrega del intento (la matrícula ya coincide por la clave compuesta).
CREATE FUNCTION "integrante_intento_validar"() RETURNS trigger AS $$
DECLARE
  grupo_entrega text;
  grupo_pertenencia text;
BEGIN
  SELECT en."grupo_id" INTO grupo_entrega FROM "intentos_entrega" i JOIN "entregas" en ON en."id" = i."entrega_id" WHERE i."id" = NEW."intento_id";
  SELECT p."grupo_id" INTO grupo_pertenencia FROM "pertenencias_grupo" p WHERE p."id" = NEW."pertenencia_id";
  IF grupo_entrega IS NULL OR grupo_entrega IS DISTINCT FROM grupo_pertenencia THEN
    RAISE EXCEPTION 'La pertenencia no es del grupo de la entrega.' USING ERRCODE = 'check_violation', HINT = 'pertenencia-ajena';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "integrantes_intento_validar" BEFORE INSERT ON "integrantes_intento" FOR EACH ROW EXECUTE FUNCTION "integrante_intento_validar"();

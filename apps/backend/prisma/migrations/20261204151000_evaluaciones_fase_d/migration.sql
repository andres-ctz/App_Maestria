-- Fase D de §11 (plazos, D-245…D-248, D-257, D-258): las solicitudes de plazo y sus destinatarios apuntan a una actividad O a una
-- evaluación, y «más tiempo» es un tipo de solicitud con minutos. No edita migraciones aplicadas: añade columnas, reemplaza dos
-- funciones de disparador y una restricción. Las filas existentes (todas de actividades) cumplen las restricciones nuevas.

-- ---------------------------------------------------------------------------------------------------------------
-- Solicitudes de plazo
-- ---------------------------------------------------------------------------------------------------------------
ALTER TABLE "solicitudes_plazo" ALTER COLUMN "actividad_id" DROP NOT NULL;
-- «Más tiempo» no lleva fecha: lleva minutos.
ALTER TABLE "solicitudes_plazo" ALTER COLUMN "nueva_fecha" DROP NOT NULL;
ALTER TABLE "solicitudes_plazo" ADD COLUMN "evaluacion_id" TEXT;
ALTER TABLE "solicitudes_plazo" ADD COLUMN "minutos_adicionales" INTEGER;

CREATE INDEX "solicitudes_plazo_evaluacion_id_estado_idx" ON "solicitudes_plazo"("evaluacion_id", "estado");
ALTER TABLE "solicitudes_plazo" ADD CONSTRAINT "solicitudes_plazo_evaluacion_id_fkey" FOREIGN KEY ("evaluacion_id") REFERENCES "evaluaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Exactamente un objeto: una actividad o una evaluación.
ALTER TABLE "solicitudes_plazo" ADD CONSTRAINT "solicitudes_plazo_objeto" CHECK (num_nonnulls("actividad_id", "evaluacion_id") = 1);
-- «Más tiempo» (tiempo) lleva minutos y no fecha; extensión y reapertura llevan fecha y no minutos (D-246).
ALTER TABLE "solicitudes_plazo" ADD CONSTRAINT "solicitudes_plazo_minutos_segun_tipo" CHECK (("tipo" = 'tiempo') = ("minutos_adicionales" IS NOT NULL));
ALTER TABLE "solicitudes_plazo" ADD CONSTRAINT "solicitudes_plazo_fecha_segun_tipo" CHECK (("tipo" <> 'tiempo') = ("nueva_fecha" IS NOT NULL));
ALTER TABLE "solicitudes_plazo" ADD CONSTRAINT "solicitudes_plazo_minutos" CHECK ("minutos_adicionales" IS NULL OR "minutos_adicionales" BETWEEN 1 AND 480);
-- «Más tiempo»: solo en evaluaciones y solo para estudiantes seleccionados (D-246).
ALTER TABLE "solicitudes_plazo" ADD CONSTRAINT "solicitudes_plazo_tiempo_en_evaluacion" CHECK ("tipo" <> 'tiempo' OR ("evaluacion_id" IS NOT NULL AND "alcance" = 'seleccionados'));

-- Lo pedido no cambia: ahora también la evaluación y los minutos.
CREATE OR REPLACE FUNCTION "solicitud_plazo_inmutable"() RETURNS trigger AS $$
BEGIN
  IF OLD."estado" <> 'pendiente' THEN
    RAISE EXCEPTION 'Una solicitud de plazo resuelta o cancelada no se modifica.' USING ERRCODE = 'check_violation', HINT = 'envio-inmutable';
  END IF;
  IF NEW."actividad_id" IS DISTINCT FROM OLD."actividad_id" OR NEW."evaluacion_id" IS DISTINCT FROM OLD."evaluacion_id"
     OR NEW."tipo" IS DISTINCT FROM OLD."tipo" OR NEW."alcance" IS DISTINCT FROM OLD."alcance"
     OR NEW."nueva_fecha" IS DISTINCT FROM OLD."nueva_fecha" OR NEW."minutos_adicionales" IS DISTINCT FROM OLD."minutos_adicionales"
     OR NEW."motivo" IS DISTINCT FROM OLD."motivo" OR NEW."directa" IS DISTINCT FROM OLD."directa"
     OR NEW."solicitado_por_id" IS DISTINCT FROM OLD."solicitado_por_id" OR NEW."solicitado_en" IS DISTINCT FROM OLD."solicitado_en" THEN
    RAISE EXCEPTION 'Lo pedido en una solicitud de plazo no se modifica.' USING ERRCODE = 'check_violation', HINT = 'envio-inmutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ---------------------------------------------------------------------------------------------------------------
-- Destinatarios de plazo
-- ---------------------------------------------------------------------------------------------------------------
ALTER TABLE "destinatarios_plazo" ALTER COLUMN "actividad_id" DROP NOT NULL;
ALTER TABLE "destinatarios_plazo" ALTER COLUMN "modalidad" DROP NOT NULL;
ALTER TABLE "destinatarios_plazo" ADD COLUMN "evaluacion_id" TEXT;

-- La clave compuesta (solicitud, actividad) no sirve con evaluaciones (una columna nula no se comprueba): la solicitud es una sola y
-- que el destinatario sea de la MISMA actividad o evaluación que ella lo comprueba el disparador de inserción (los destinatarios y lo
-- pedido en la solicitud no cambian después).
ALTER TABLE "destinatarios_plazo" DROP CONSTRAINT "destinatarios_plazo_solicitud_id_actividad_id_fkey";
ALTER TABLE "destinatarios_plazo" ADD CONSTRAINT "destinatarios_plazo_solicitud_id_fkey" FOREIGN KEY ("solicitud_id") REFERENCES "solicitudes_plazo"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "destinatarios_plazo" ADD CONSTRAINT "destinatarios_plazo_evaluacion_id_fkey" FOREIGN KEY ("evaluacion_id") REFERENCES "evaluaciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "destinatarios_plazo_evaluacion_id_matricula_id_idx" ON "destinatarios_plazo"("evaluacion_id", "matricula_id");

ALTER TABLE "destinatarios_plazo" ADD CONSTRAINT "destinatarios_plazo_objeto" CHECK (num_nonnulls("actividad_id", "evaluacion_id") = 1);
-- Sujeto: en una actividad, una matrícula (individual) o un grupo con su conjunto (grupal, D-169); en una evaluación, solo una matrícula
-- (D-183). Con IS NOT NULL explícito: un CHECK que da NULL se acepta.
ALTER TABLE "destinatarios_plazo" DROP CONSTRAINT "destinatarios_plazo_sujeto";
ALTER TABLE "destinatarios_plazo" ADD CONSTRAINT "destinatarios_plazo_sujeto" CHECK (
  ("actividad_id" IS NOT NULL AND "evaluacion_id" IS NULL AND "modalidad" IS NOT NULL AND (
    ("modalidad" = 'individual' AND "matricula_id" IS NOT NULL AND "grupo_id" IS NULL AND "conjunto_id" IS NULL)
    OR ("modalidad" = 'grupal' AND "matricula_id" IS NULL AND "grupo_id" IS NOT NULL AND "conjunto_id" IS NOT NULL)))
  OR ("evaluacion_id" IS NOT NULL AND "actividad_id" IS NULL AND "modalidad" IS NULL AND "matricula_id" IS NOT NULL AND "grupo_id" IS NULL AND "conjunto_id" IS NULL)
);

-- Al crear un destinatario: la solicitud es «seleccionados», sigue pendiente (o es una concesión directa de esta misma transacción),
-- el destinatario es de la misma actividad o evaluación que la solicitud y la matrícula es de la convocatoria de ese curso.
CREATE OR REPLACE FUNCTION "destinatario_plazo_validar"() RETURNS trigger AS $$
DECLARE
  alc text;
  est text;
  dir boolean;
  propia boolean;
  s_actividad text;
  s_evaluacion text;
  conv_objeto text;
  conv_matricula text;
BEGIN
  SELECT s."alcance"::text, s."estado"::text, s."directa", (s.xmin = pg_current_xact_id()::xid), s."actividad_id", s."evaluacion_id"
    INTO alc, est, dir, propia, s_actividad, s_evaluacion
    FROM "solicitudes_plazo" s WHERE s."id" = NEW."solicitud_id";
  IF alc IS DISTINCT FROM 'seleccionados' THEN
    RAISE EXCEPTION 'Solo una solicitud para seleccionados tiene destinatarios.' USING ERRCODE = 'check_violation', HINT = 'destinatario-invalido';
  END IF;
  IF NOT (est = 'pendiente' OR (dir AND est = 'aprobada' AND propia)) THEN
    RAISE EXCEPTION 'No se agregan destinatarios a una solicitud de plazo ya resuelta o cancelada.' USING ERRCODE = 'check_violation', HINT = 'destinatario-invalido';
  END IF;
  IF NEW."actividad_id" IS DISTINCT FROM s_actividad OR NEW."evaluacion_id" IS DISTINCT FROM s_evaluacion THEN
    RAISE EXCEPTION 'El destinatario debe ser de la misma actividad o evaluación que la solicitud.' USING ERRCODE = 'check_violation', HINT = 'destinatario-invalido';
  END IF;
  IF NEW."matricula_id" IS NULL THEN RETURN NEW; END IF;
  IF NEW."evaluacion_id" IS NOT NULL THEN
    SELECT c."convocatoria_id" INTO conv_objeto
      FROM "evaluaciones" ev JOIN "asignaturas" a ON a."id" = ev."asignatura_id" JOIN "cursos" c ON c."id" = a."curso_id"
      WHERE ev."id" = NEW."evaluacion_id";
  ELSE
    SELECT c."convocatoria_id" INTO conv_objeto
      FROM "actividades" ac JOIN "asignaturas" a ON a."id" = ac."asignatura_id" JOIN "cursos" c ON c."id" = a."curso_id"
      WHERE ac."id" = NEW."actividad_id";
  END IF;
  SELECT m."convocatoria_id" INTO conv_matricula FROM "matriculas" m WHERE m."id" = NEW."matricula_id";
  IF conv_objeto IS DISTINCT FROM conv_matricula THEN
    RAISE EXCEPTION 'La matrícula no es del curso de la actividad o evaluación.' USING ERRCODE = 'check_violation', HINT = 'matricula-ajena';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ---------------------------------------------------------------------------------------------------------------
-- Intento: D-247. El límite de un intento EN CURSO solo puede SUBIR (una concesión aprobada lo amplía); finalizado, nada cambia.
-- ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION "intento_evaluacion_actualizar"() RETURNS trigger AS $$
BEGIN
  IF OLD."estado" = 'finalizado' THEN
    RAISE EXCEPTION 'Un intento finalizado no se modifica.' USING ERRCODE = 'check_violation', HINT = 'envio-inmutable';
  END IF;
  IF NEW."evaluacion_id" IS DISTINCT FROM OLD."evaluacion_id" OR NEW."matricula_id" IS DISTINCT FROM OLD."matricula_id"
     OR NEW."estudiante_id" IS DISTINCT FROM OLD."estudiante_id" OR NEW."numero" IS DISTINCT FROM OLD."numero"
     OR NEW."iniciado_en" IS DISTINCT FROM OLD."iniciado_en" OR NEW."puntos_posibles" IS DISTINCT FROM OLD."puntos_posibles" THEN
    RAISE EXCEPTION 'Un intento no cambia de evaluación, de estudiante ni de número.' USING ERRCODE = 'check_violation', HINT = 'envio-inmutable';
  END IF;
  IF NEW."limite_en" IS DISTINCT FROM OLD."limite_en" AND NOT (NEW."estado" = 'en_curso' AND NEW."limite_en" > OLD."limite_en") THEN
    RAISE EXCEPTION 'El límite de un intento solo puede ampliarse mientras está en curso.' USING ERRCODE = 'check_violation', HINT = 'envio-inmutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

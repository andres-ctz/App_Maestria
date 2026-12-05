-- Seguimiento académico: registros, compromisos e historial de compromisos (§13.1; D-278…D-284). Solo inserciones y la anulación (D-280).
CREATE TYPE "tipo_registro_seguimiento" AS ENUM ('contacto_tutoria', 'seguimiento', 'observacion');

CREATE TYPE "medio_contacto" AS ENUM ('presencial', 'videollamada', 'llamada', 'correo', 'mensaje');

CREATE TYPE "resultado_contacto" AS ENUM ('contactado', 'no_contesta');

CREATE TYPE "estado_compromiso" AS ENUM ('pendiente', 'cumplido', 'no_cumplido', 'cancelado');

CREATE TABLE "registros_seguimiento" (
    "id" TEXT NOT NULL,
    "matricula_id" TEXT NOT NULL,
    "curso_id" TEXT NOT NULL,
    "asignatura_id" TEXT,
    "autor_id" TEXT NOT NULL,
    "tipo" "tipo_registro_seguimiento" NOT NULL,
    "medio" "medio_contacto",
    "resultado" "resultado_contacto",
    "fecha_contacto" TIMESTAMPTZ(3) NOT NULL,
    "descripcion" TEXT NOT NULL,
    "anulado_por_id" TEXT,
    "anulado_en" TIMESTAMPTZ(3),
    "motivo_anulacion" TEXT,
    "reemplaza_a_id" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "registros_seguimiento_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "compromisos" (
    "id" TEXT NOT NULL,
    "matricula_id" TEXT NOT NULL,
    "registro_id" TEXT,
    "autor_id" TEXT NOT NULL,
    "descripcion" TEXT NOT NULL,
    "fecha_limite" DATE NOT NULL,
    "estado" "estado_compromiso" NOT NULL DEFAULT 'pendiente',
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compromisos_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "historial_compromisos" (
    "id" TEXT NOT NULL,
    "compromiso_id" TEXT NOT NULL,
    "estado_anterior" "estado_compromiso",
    "estado_nuevo" "estado_compromiso" NOT NULL,
    "actor_id" TEXT NOT NULL,
    "motivo" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "historial_compromisos_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "registros_seguimiento_reemplaza_a_id_key" ON "registros_seguimiento"("reemplaza_a_id");

CREATE INDEX "registros_seguimiento_matricula_id_fecha_contacto_idx" ON "registros_seguimiento"("matricula_id", "fecha_contacto");

CREATE INDEX "registros_seguimiento_curso_id_idx" ON "registros_seguimiento"("curso_id");

CREATE INDEX "registros_seguimiento_autor_id_idx" ON "registros_seguimiento"("autor_id");

CREATE INDEX "registros_seguimiento_anulado_por_id_idx" ON "registros_seguimiento"("anulado_por_id");

CREATE INDEX "registros_seguimiento_asignatura_id_curso_id_idx" ON "registros_seguimiento"("asignatura_id", "curso_id");

CREATE UNIQUE INDEX "registros_seguimiento_id_matricula_id_key" ON "registros_seguimiento"("id", "matricula_id");

CREATE INDEX "compromisos_matricula_id_estado_idx" ON "compromisos"("matricula_id", "estado");

CREATE INDEX "compromisos_autor_id_idx" ON "compromisos"("autor_id");

CREATE INDEX "compromisos_registro_id_matricula_id_idx" ON "compromisos"("registro_id", "matricula_id");

CREATE INDEX "historial_compromisos_compromiso_id_creado_en_idx" ON "historial_compromisos"("compromiso_id", "creado_en");

CREATE INDEX "historial_compromisos_actor_id_idx" ON "historial_compromisos"("actor_id");

ALTER TABLE "registros_seguimiento" ADD CONSTRAINT "registros_seguimiento_matricula_id_fkey" FOREIGN KEY ("matricula_id") REFERENCES "matriculas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "registros_seguimiento" ADD CONSTRAINT "registros_seguimiento_curso_id_fkey" FOREIGN KEY ("curso_id") REFERENCES "cursos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "registros_seguimiento" ADD CONSTRAINT "registros_seguimiento_asignatura_id_curso_id_fkey" FOREIGN KEY ("asignatura_id", "curso_id") REFERENCES "asignaturas"("id", "curso_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "registros_seguimiento" ADD CONSTRAINT "registros_seguimiento_autor_id_fkey" FOREIGN KEY ("autor_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "registros_seguimiento" ADD CONSTRAINT "registros_seguimiento_anulado_por_id_fkey" FOREIGN KEY ("anulado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "registros_seguimiento" ADD CONSTRAINT "registros_seguimiento_reemplaza_a_id_fkey" FOREIGN KEY ("reemplaza_a_id") REFERENCES "registros_seguimiento"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "compromisos" ADD CONSTRAINT "compromisos_matricula_id_fkey" FOREIGN KEY ("matricula_id") REFERENCES "matriculas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "compromisos" ADD CONSTRAINT "compromisos_registro_id_matricula_id_fkey" FOREIGN KEY ("registro_id", "matricula_id") REFERENCES "registros_seguimiento"("id", "matricula_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "compromisos" ADD CONSTRAINT "compromisos_autor_id_fkey" FOREIGN KEY ("autor_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "historial_compromisos" ADD CONSTRAINT "historial_compromisos_compromiso_id_fkey" FOREIGN KEY ("compromiso_id") REFERENCES "compromisos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "historial_compromisos" ADD CONSTRAINT "historial_compromisos_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Reglas del registro. El contacto de tutoría lleva medio y resultado; los demás tipos no (D-279). Descripción de 1 a 2000 caracteres.
-- La anulación es todo o nada y lleva motivo de 3 a 2000 caracteres (D-280). Un registro no se reemplaza a sí mismo.
ALTER TABLE "registros_seguimiento" ADD CONSTRAINT "registros_seguimiento_descripcion" CHECK (char_length("descripcion") BETWEEN 1 AND 2000);
ALTER TABLE "registros_seguimiento" ADD CONSTRAINT "registros_seguimiento_contacto" CHECK (
  ("tipo" = 'contacto_tutoria' AND "medio" IS NOT NULL AND "resultado" IS NOT NULL)
  OR ("tipo" <> 'contacto_tutoria' AND "medio" IS NULL AND "resultado" IS NULL)
);
ALTER TABLE "registros_seguimiento" ADD CONSTRAINT "registros_seguimiento_anulacion" CHECK (
  ("anulado_por_id" IS NULL AND "anulado_en" IS NULL AND "motivo_anulacion" IS NULL)
  OR ("anulado_por_id" IS NOT NULL AND "anulado_en" IS NOT NULL AND "motivo_anulacion" IS NOT NULL AND char_length("motivo_anulacion") BETWEEN 3 AND 2000)
);
ALTER TABLE "registros_seguimiento" ADD CONSTRAINT "registros_seguimiento_reemplazo" CHECK ("reemplaza_a_id" IS NULL OR "reemplaza_a_id" <> "id");

-- Reglas del compromiso (D-281): descripción de 1 a 2000 caracteres.
ALTER TABLE "compromisos" ADD CONSTRAINT "compromisos_descripcion" CHECK (char_length("descripcion") BETWEEN 1 AND 2000);

-- Historial: el cambio es real y «No cumplido» y «Cancelado» llevan motivo de 3 a 2000 caracteres (D-281).
ALTER TABLE "historial_compromisos" ADD CONSTRAINT "historial_compromisos_cambio" CHECK ("estado_anterior" IS DISTINCT FROM "estado_nuevo");
ALTER TABLE "historial_compromisos" ADD CONSTRAINT "historial_compromisos_motivo" CHECK (
  ("estado_nuevo" IN ('no_cumplido', 'cancelado') AND "motivo" IS NOT NULL AND char_length("motivo") BETWEEN 3 AND 2000)
  OR ("estado_nuevo" NOT IN ('no_cumplido', 'cancelado') AND ("motivo" IS NULL OR char_length("motivo") BETWEEN 1 AND 2000))
);

-- Alta de un registro: la matrícula y el curso corresponden (el curso es el de la convocatoria de la matrícula); nace sin anulación; la fecha
-- del contacto no es futura (un minuto de margen por el reloj); y la corrección enlaza un registro anulado de la misma matrícula.
CREATE FUNCTION "registro_seguimiento_alta"() RETURNS trigger AS $$
DECLARE
  coincide boolean;
  previo record;
BEGIN
  SELECT EXISTS (SELECT 1 FROM "matriculas" m JOIN "cursos" c ON c."convocatoria_id" = m."convocatoria_id" WHERE m."id" = NEW."matricula_id" AND c."id" = NEW."curso_id") INTO coincide;
  IF NOT coincide THEN
    RAISE EXCEPTION 'La matrícula no corresponde al curso del registro.' USING ERRCODE = 'check_violation', HINT = 'seguimiento-incoherente';
  END IF;
  IF NEW."anulado_en" IS NOT NULL THEN
    RAISE EXCEPTION 'Un registro de seguimiento nace sin anulación.' USING ERRCODE = 'check_violation', HINT = 'seguimiento-incoherente';
  END IF;
  IF NEW."fecha_contacto" > now() + interval '1 minute' THEN
    RAISE EXCEPTION 'La fecha del contacto no puede ser futura.' USING ERRCODE = 'check_violation', HINT = 'seguimiento-incoherente';
  END IF;
  IF NEW."reemplaza_a_id" IS NOT NULL THEN
    SELECT "matricula_id", "anulado_en" INTO previo FROM "registros_seguimiento" WHERE "id" = NEW."reemplaza_a_id";
    IF NOT FOUND OR previo."matricula_id" <> NEW."matricula_id" OR previo."anulado_en" IS NULL THEN
      RAISE EXCEPTION 'La corrección debe reemplazar un registro anulado de la misma matrícula.' USING ERRCODE = 'check_violation', HINT = 'seguimiento-incoherente';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "registros_seguimiento_alta" BEFORE INSERT ON "registros_seguimiento" FOR EACH ROW EXECUTE FUNCTION "registro_seguimiento_alta"();

-- Un registro solo admite el UPDATE que lo anula, una vez: lo demás no cambia (D-280). Nunca se borra.
CREATE FUNCTION "registro_seguimiento_anular"() RETURNS trigger AS $$
BEGIN
  IF OLD."anulado_en" IS NOT NULL OR NEW."anulado_en" IS NULL THEN
    RAISE EXCEPTION 'Un registro de seguimiento solo se anula, una vez.' USING ERRCODE = 'check_violation', HINT = 'seguimiento-inmutable';
  END IF;
  IF NEW."id" IS DISTINCT FROM OLD."id" OR NEW."matricula_id" IS DISTINCT FROM OLD."matricula_id" OR NEW."curso_id" IS DISTINCT FROM OLD."curso_id"
     OR NEW."asignatura_id" IS DISTINCT FROM OLD."asignatura_id" OR NEW."autor_id" IS DISTINCT FROM OLD."autor_id" OR NEW."tipo" IS DISTINCT FROM OLD."tipo"
     OR NEW."medio" IS DISTINCT FROM OLD."medio" OR NEW."resultado" IS DISTINCT FROM OLD."resultado" OR NEW."fecha_contacto" IS DISTINCT FROM OLD."fecha_contacto"
     OR NEW."descripcion" IS DISTINCT FROM OLD."descripcion" OR NEW."reemplaza_a_id" IS DISTINCT FROM OLD."reemplaza_a_id" OR NEW."creado_en" IS DISTINCT FROM OLD."creado_en" THEN
    RAISE EXCEPTION 'Lo registrado en el seguimiento no se modifica.' USING ERRCODE = 'check_violation', HINT = 'seguimiento-inmutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "registros_seguimiento_anular" BEFORE UPDATE ON "registros_seguimiento" FOR EACH ROW EXECUTE FUNCTION "registro_seguimiento_anular"();

-- Un compromiso nace pendiente; después solo cambia su estado, desde «pendiente» y una vez (D-281). Nunca se borra.
CREATE FUNCTION "compromiso_alta"() RETURNS trigger AS $$
BEGIN
  IF NEW."estado" <> 'pendiente' THEN
    RAISE EXCEPTION 'Un compromiso nace pendiente.' USING ERRCODE = 'check_violation', HINT = 'seguimiento-incoherente';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "compromisos_alta" BEFORE INSERT ON "compromisos" FOR EACH ROW EXECUTE FUNCTION "compromiso_alta"();

CREATE FUNCTION "compromiso_cambiar_estado"() RETURNS trigger AS $$
BEGIN
  IF NEW."id" IS DISTINCT FROM OLD."id" OR NEW."matricula_id" IS DISTINCT FROM OLD."matricula_id" OR NEW."registro_id" IS DISTINCT FROM OLD."registro_id"
     OR NEW."autor_id" IS DISTINCT FROM OLD."autor_id" OR NEW."descripcion" IS DISTINCT FROM OLD."descripcion" OR NEW."fecha_limite" IS DISTINCT FROM OLD."fecha_limite"
     OR NEW."creado_en" IS DISTINCT FROM OLD."creado_en" THEN
    RAISE EXCEPTION 'De un compromiso solo cambia el estado.' USING ERRCODE = 'check_violation', HINT = 'seguimiento-inmutable';
  END IF;
  IF OLD."estado" <> 'pendiente' OR NEW."estado" = 'pendiente' THEN
    RAISE EXCEPTION 'Un compromiso solo cambia desde pendiente.' USING ERRCODE = 'check_violation', HINT = 'seguimiento-inmutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "compromisos_cambiar_estado" BEFORE UPDATE ON "compromisos" FOR EACH ROW EXECUTE FUNCTION "compromiso_cambiar_estado"();

-- Nada se borra y el historial no se modifica. Los borrados solo en las pruebas de integración (`app.limpieza_pruebas`, ver 20261203120000).
-- ATENCIÓN: esa variable solo debe fijarse en la transacción de las pruebas.
CREATE TRIGGER "registros_seguimiento_sin_borrado" BEFORE DELETE ON "registros_seguimiento" FOR EACH ROW EXECUTE FUNCTION "envio_sin_borrado"();
CREATE TRIGGER "compromisos_sin_borrado" BEFORE DELETE ON "compromisos" FOR EACH ROW EXECUTE FUNCTION "envio_sin_borrado"();
CREATE TRIGGER "historial_compromisos_inmutable" BEFORE UPDATE ON "historial_compromisos" FOR EACH ROW EXECUTE FUNCTION "envio_inmutable"();
CREATE TRIGGER "historial_compromisos_sin_borrado" BEFORE DELETE ON "historial_compromisos" FOR EACH ROW EXECUTE FUNCTION "envio_sin_borrado"();

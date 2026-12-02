-- CreateEnum
CREATE TYPE "modalidad_actividad" AS ENUM ('individual', 'grupal');

-- CreateEnum
CREATE TYPE "estado_actividad" AS ENUM ('borrador', 'publicada');

-- CreateEnum
CREATE TYPE "tipo_cambio_disponibilidad" AS ENUM ('publicada', 'abierta', 'cerrada', 'publicacion_retirada');

-- CreateEnum
CREATE TYPE "origen_cambio_disponibilidad" AS ENUM ('sistema', 'usuario');

-- CreateEnum
CREATE TYPE "estado_intento" AS ENUM ('enviado');

-- CreateTable
CREATE TABLE "actividades" (
    "id" TEXT NOT NULL,
    "asignatura_id" TEXT NOT NULL,
    "titulo" TEXT NOT NULL,
    "descripcion" TEXT,
    "instrucciones" TEXT,
    "fecha_publicacion" TIMESTAMPTZ(3) NOT NULL,
    "fecha_vencimiento" TIMESTAMPTZ(3) NOT NULL,
    "intentos_maximos" INTEGER NOT NULL,
    "modalidad" "modalidad_actividad" NOT NULL,
    "conjunto_id" TEXT,
    "estado" "estado_actividad" NOT NULL DEFAULT 'borrador',
    "creado_por_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "actividades_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "versiones_actividad" (
    "id" TEXT NOT NULL,
    "actividad_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "cambiado_por_id" TEXT NOT NULL,
    "cambiado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "motivo" TEXT,
    "antes" JSONB,
    "despues" JSONB NOT NULL,

    CONSTRAINT "versiones_actividad_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "archivos_actividad" (
    "id" TEXT NOT NULL,
    "actividad_id" TEXT NOT NULL,
    "archivo_id" TEXT NOT NULL,
    "vigente" BOOLEAN NOT NULL DEFAULT true,
    "agregado_por_id" TEXT NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retirado_en" TIMESTAMPTZ(3),

    CONSTRAINT "archivos_actividad_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cambios_disponibilidad_actividad" (
    "id" TEXT NOT NULL,
    "actividad_id" TEXT NOT NULL,
    "tipo" "tipo_cambio_disponibilidad" NOT NULL,
    "ciclo" INTEGER NOT NULL DEFAULT 1,
    "efectivo_en" TIMESTAMPTZ(3) NOT NULL,
    "registrado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "origen" "origen_cambio_disponibilidad" NOT NULL,
    "actor_id" TEXT,
    "motivo" TEXT,

    CONSTRAINT "cambios_disponibilidad_actividad_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "entregas" (
    "id" TEXT NOT NULL,
    "actividad_id" TEXT NOT NULL,
    "modalidad" "modalidad_actividad" NOT NULL,
    "matricula_id" TEXT,
    "grupo_id" TEXT,
    "conjunto_id" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "entregas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "intentos_entrega" (
    "id" TEXT NOT NULL,
    "entrega_id" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "enviado_en" TIMESTAMPTZ(3) NOT NULL,
    "enviado_por_id" TEXT NOT NULL,
    "matricula_envia_id" TEXT NOT NULL,
    "comentario" TEXT,
    "plazo_aplicado" TIMESTAMPTZ(3) NOT NULL,
    "estado" "estado_intento" NOT NULL DEFAULT 'enviado',

    CONSTRAINT "intentos_entrega_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "archivos_intento" (
    "id" TEXT NOT NULL,
    "intento_id" TEXT NOT NULL,
    "archivo_id" TEXT NOT NULL,
    "orden" INTEGER NOT NULL,

    CONSTRAINT "archivos_intento_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integrantes_intento" (
    "id" TEXT NOT NULL,
    "intento_id" TEXT NOT NULL,
    "pertenencia_id" TEXT NOT NULL,
    "matricula_id" TEXT NOT NULL,
    "estudiante_id" TEXT NOT NULL,

    CONSTRAINT "integrantes_intento_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "actividades_asignatura_id_estado_idx" ON "actividades"("asignatura_id", "estado");

-- CreateIndex
CREATE INDEX "actividades_conjunto_id_idx" ON "actividades"("conjunto_id");

-- CreateIndex
CREATE UNIQUE INDEX "actividades_id_modalidad_key" ON "actividades"("id", "modalidad");

-- CreateIndex
CREATE UNIQUE INDEX "actividades_id_conjunto_id_key" ON "actividades"("id", "conjunto_id");

-- CreateIndex
CREATE INDEX "versiones_actividad_cambiado_por_id_idx" ON "versiones_actividad"("cambiado_por_id");

-- CreateIndex
CREATE UNIQUE INDEX "versiones_actividad_actividad_id_version_key" ON "versiones_actividad"("actividad_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "archivos_actividad_archivo_id_key" ON "archivos_actividad"("archivo_id");

-- CreateIndex
CREATE INDEX "archivos_actividad_actividad_id_vigente_idx" ON "archivos_actividad"("actividad_id", "vigente");

-- CreateIndex
CREATE INDEX "archivos_actividad_agregado_por_id_idx" ON "archivos_actividad"("agregado_por_id");

-- CreateIndex
CREATE INDEX "cambios_disponibilidad_actividad_actor_id_idx" ON "cambios_disponibilidad_actividad"("actor_id");

-- CreateIndex
CREATE UNIQUE INDEX "cambios_disponibilidad_actividad_actividad_id_ciclo_tipo_key" ON "cambios_disponibilidad_actividad"("actividad_id", "ciclo", "tipo");

-- CreateIndex
CREATE INDEX "entregas_matricula_id_idx" ON "entregas"("matricula_id");

-- CreateIndex
CREATE INDEX "entregas_grupo_id_idx" ON "entregas"("grupo_id");

-- CreateIndex
CREATE UNIQUE INDEX "entregas_actividad_id_matricula_id_key" ON "entregas"("actividad_id", "matricula_id");

-- CreateIndex
CREATE UNIQUE INDEX "entregas_actividad_id_grupo_id_key" ON "entregas"("actividad_id", "grupo_id");

-- CreateIndex
CREATE INDEX "intentos_entrega_enviado_por_id_idx" ON "intentos_entrega"("enviado_por_id");

-- CreateIndex
CREATE INDEX "intentos_entrega_matricula_envia_id_idx" ON "intentos_entrega"("matricula_envia_id");

-- CreateIndex
CREATE UNIQUE INDEX "intentos_entrega_entrega_id_numero_key" ON "intentos_entrega"("entrega_id", "numero");

-- CreateIndex
CREATE UNIQUE INDEX "archivos_intento_archivo_id_key" ON "archivos_intento"("archivo_id");

-- CreateIndex
CREATE UNIQUE INDEX "archivos_intento_intento_id_orden_key" ON "archivos_intento"("intento_id", "orden");

-- CreateIndex
CREATE INDEX "integrantes_intento_pertenencia_id_idx" ON "integrantes_intento"("pertenencia_id");

-- CreateIndex
CREATE INDEX "integrantes_intento_matricula_id_idx" ON "integrantes_intento"("matricula_id");

-- CreateIndex
CREATE UNIQUE INDEX "integrantes_intento_intento_id_pertenencia_id_key" ON "integrantes_intento"("intento_id", "pertenencia_id");

-- CreateIndex
CREATE UNIQUE INDEX "conjuntos_grupos_id_asignatura_id_key" ON "conjuntos_grupos"("id", "asignatura_id");

-- AddForeignKey
ALTER TABLE "actividades" ADD CONSTRAINT "actividades_asignatura_id_fkey" FOREIGN KEY ("asignatura_id") REFERENCES "asignaturas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "actividades" ADD CONSTRAINT "actividades_conjunto_id_asignatura_id_fkey" FOREIGN KEY ("conjunto_id", "asignatura_id") REFERENCES "conjuntos_grupos"("id", "asignatura_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "actividades" ADD CONSTRAINT "actividades_creado_por_id_fkey" FOREIGN KEY ("creado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "versiones_actividad" ADD CONSTRAINT "versiones_actividad_actividad_id_fkey" FOREIGN KEY ("actividad_id") REFERENCES "actividades"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "versiones_actividad" ADD CONSTRAINT "versiones_actividad_cambiado_por_id_fkey" FOREIGN KEY ("cambiado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "archivos_actividad" ADD CONSTRAINT "archivos_actividad_actividad_id_fkey" FOREIGN KEY ("actividad_id") REFERENCES "actividades"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "archivos_actividad" ADD CONSTRAINT "archivos_actividad_archivo_id_fkey" FOREIGN KEY ("archivo_id") REFERENCES "archivos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "archivos_actividad" ADD CONSTRAINT "archivos_actividad_agregado_por_id_fkey" FOREIGN KEY ("agregado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cambios_disponibilidad_actividad" ADD CONSTRAINT "cambios_disponibilidad_actividad_actividad_id_fkey" FOREIGN KEY ("actividad_id") REFERENCES "actividades"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cambios_disponibilidad_actividad" ADD CONSTRAINT "cambios_disponibilidad_actividad_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entregas" ADD CONSTRAINT "entregas_actividad_id_modalidad_fkey" FOREIGN KEY ("actividad_id", "modalidad") REFERENCES "actividades"("id", "modalidad") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "entregas" ADD CONSTRAINT "entregas_actividad_id_conjunto_id_fkey" FOREIGN KEY ("actividad_id", "conjunto_id") REFERENCES "actividades"("id", "conjunto_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "entregas" ADD CONSTRAINT "entregas_matricula_id_fkey" FOREIGN KEY ("matricula_id") REFERENCES "matriculas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entregas" ADD CONSTRAINT "entregas_grupo_id_conjunto_id_fkey" FOREIGN KEY ("grupo_id", "conjunto_id") REFERENCES "grupos"("id", "conjunto_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "entregas" ADD CONSTRAINT "entregas_conjunto_id_fkey" FOREIGN KEY ("conjunto_id") REFERENCES "conjuntos_grupos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intentos_entrega" ADD CONSTRAINT "intentos_entrega_entrega_id_fkey" FOREIGN KEY ("entrega_id") REFERENCES "entregas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intentos_entrega" ADD CONSTRAINT "intentos_entrega_enviado_por_id_fkey" FOREIGN KEY ("enviado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intentos_entrega" ADD CONSTRAINT "intentos_entrega_matricula_envia_id_enviado_por_id_fkey" FOREIGN KEY ("matricula_envia_id", "enviado_por_id") REFERENCES "matriculas"("id", "estudiante_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "archivos_intento" ADD CONSTRAINT "archivos_intento_intento_id_fkey" FOREIGN KEY ("intento_id") REFERENCES "intentos_entrega"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "archivos_intento" ADD CONSTRAINT "archivos_intento_archivo_id_fkey" FOREIGN KEY ("archivo_id") REFERENCES "archivos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integrantes_intento" ADD CONSTRAINT "integrantes_intento_intento_id_fkey" FOREIGN KEY ("intento_id") REFERENCES "intentos_entrega"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integrantes_intento" ADD CONSTRAINT "integrantes_intento_pertenencia_id_fkey" FOREIGN KEY ("pertenencia_id") REFERENCES "pertenencias_grupo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integrantes_intento" ADD CONSTRAINT "integrantes_intento_matricula_id_estudiante_id_fkey" FOREIGN KEY ("matricula_id", "estudiante_id") REFERENCES "matriculas"("id", "estudiante_id") ON DELETE RESTRICT ON UPDATE RESTRICT;


-- ---------------------------------------------------------------------------------------------------------------
-- Reglas que Prisma no modela (actividades y entregas, §10, D-131…D-155).
-- ---------------------------------------------------------------------------------------------------------------

-- Actividad: el plazo termina después de la publicación; de 1 a 10 intentos (D-146); la modalidad grupal exige un conjunto de
-- grupos de la misma asignatura (clave compuesta) y la individual no lo admite (§10.8); límites de texto (D-146).
ALTER TABLE "actividades" ADD CONSTRAINT "actividades_fechas" CHECK ("fecha_vencimiento" > "fecha_publicacion");
ALTER TABLE "actividades" ADD CONSTRAINT "actividades_intentos" CHECK ("intentos_maximos" BETWEEN 1 AND 10);
ALTER TABLE "actividades" ADD CONSTRAINT "actividades_modalidad_conjunto" CHECK (("modalidad" = 'grupal') = ("conjunto_id" IS NOT NULL));
ALTER TABLE "actividades" ADD CONSTRAINT "actividades_textos" CHECK (
  char_length("titulo") BETWEEN 1 AND 200
  AND ("descripcion" IS NULL OR char_length("descripcion") <= 2000)
  AND ("instrucciones" IS NULL OR char_length("instrucciones") <= 10000)
);
ALTER TABLE "actividades" ADD CONSTRAINT "actividades_version" CHECK ("version" >= 1);

ALTER TABLE "versiones_actividad" ADD CONSTRAINT "versiones_actividad_version" CHECK ("version" >= 1);
ALTER TABLE "cambios_disponibilidad_actividad" ADD CONSTRAINT "cambios_disponibilidad_ciclo" CHECK ("ciclo" >= 1);
-- Lo que hace el sistema no tiene actor; lo que hace una persona, sí.
ALTER TABLE "cambios_disponibilidad_actividad" ADD CONSTRAINT "cambios_disponibilidad_origen" CHECK (("origen" = 'sistema') = ("actor_id" IS NULL));

-- Entrega: exactamente los campos de su modalidad (§10.8).
ALTER TABLE "entregas" ADD CONSTRAINT "entregas_sujeto" CHECK (
  ("modalidad" = 'individual' AND "matricula_id" IS NOT NULL AND "grupo_id" IS NULL AND "conjunto_id" IS NULL)
  OR ("modalidad" = 'grupal' AND "matricula_id" IS NULL AND "grupo_id" IS NOT NULL AND "conjunto_id" IS NOT NULL)
);

-- Intento: número desde 1, comentario de hasta 2000 caracteres (D-146) y enviado SIEMPRE antes del plazo aplicado (D-135).
ALTER TABLE "intentos_entrega" ADD CONSTRAINT "intentos_entrega_numero" CHECK ("numero" >= 1);
ALTER TABLE "intentos_entrega" ADD CONSTRAINT "intentos_entrega_comentario" CHECK ("comentario" IS NULL OR char_length("comentario") <= 2000);
ALTER TABLE "intentos_entrega" ADD CONSTRAINT "intentos_entrega_en_plazo" CHECK ("enviado_en" < "plazo_aplicado");
-- Hasta 5 archivos por intento (D-137): el orden va de 1 a 5 y no se repite en el intento (índice único).
ALTER TABLE "archivos_intento" ADD CONSTRAINT "archivos_intento_orden" CHECK ("orden" BETWEEN 1 AND 5);

-- Solo se actualiza lo que sigue vivo: lo enviado no se modifica (D-136, §10.3).
CREATE FUNCTION "envio_inmutable"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Lo enviado no se modifica (%).', TG_TABLE_NAME USING ERRCODE = 'check_violation', HINT = 'envio-inmutable';
END;
$$ LANGUAGE plpgsql;

-- Los borrados solo se permiten en las pruebas de integración, que fijan `app.limpieza_pruebas = 'si'` en su transacción.
CREATE FUNCTION "envio_sin_borrado"() RETURNS trigger AS $$
BEGIN
  IF current_setting('app.limpieza_pruebas', true) IS DISTINCT FROM 'si' THEN
    RAISE EXCEPTION 'Lo enviado no se borra (%).', TG_TABLE_NAME USING ERRCODE = 'check_violation', HINT = 'envio-inmutable';
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "intentos_entrega_inmutable" BEFORE UPDATE ON "intentos_entrega" FOR EACH ROW EXECUTE FUNCTION "envio_inmutable"();
CREATE TRIGGER "archivos_intento_inmutable" BEFORE UPDATE ON "archivos_intento" FOR EACH ROW EXECUTE FUNCTION "envio_inmutable"();
CREATE TRIGGER "integrantes_intento_inmutable" BEFORE UPDATE ON "integrantes_intento" FOR EACH ROW EXECUTE FUNCTION "envio_inmutable"();
CREATE TRIGGER "versiones_actividad_inmutable" BEFORE UPDATE ON "versiones_actividad" FOR EACH ROW EXECUTE FUNCTION "envio_inmutable"();
CREATE TRIGGER "cambios_disponibilidad_inmutable" BEFORE UPDATE ON "cambios_disponibilidad_actividad" FOR EACH ROW EXECUTE FUNCTION "envio_inmutable"();
CREATE TRIGGER "intentos_entrega_sin_borrado" BEFORE DELETE ON "intentos_entrega" FOR EACH ROW EXECUTE FUNCTION "envio_sin_borrado"();
CREATE TRIGGER "archivos_intento_sin_borrado" BEFORE DELETE ON "archivos_intento" FOR EACH ROW EXECUTE FUNCTION "envio_sin_borrado"();
CREATE TRIGGER "integrantes_intento_sin_borrado" BEFORE DELETE ON "integrantes_intento" FOR EACH ROW EXECUTE FUNCTION "envio_sin_borrado"();
CREATE TRIGGER "entregas_sin_borrado" BEFORE DELETE ON "entregas" FOR EACH ROW EXECUTE FUNCTION "envio_sin_borrado"();

-- Una entrega no cambia de sujeto, de actividad ni de modalidad.
CREATE FUNCTION "entrega_inmutable"() RETURNS trigger AS $$
BEGIN
  IF NEW."actividad_id" IS DISTINCT FROM OLD."actividad_id" OR NEW."modalidad" IS DISTINCT FROM OLD."modalidad"
     OR NEW."matricula_id" IS DISTINCT FROM OLD."matricula_id" OR NEW."grupo_id" IS DISTINCT FROM OLD."grupo_id"
     OR NEW."conjunto_id" IS DISTINCT FROM OLD."conjunto_id" THEN
    RAISE EXCEPTION 'Una entrega no cambia de sujeto.' USING ERRCODE = 'check_violation', HINT = 'envio-inmutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "entregas_inmutable" BEFORE UPDATE ON "entregas" FOR EACH ROW EXECUTE FUNCTION "entrega_inmutable"();

-- Al crear una entrega individual: la matrícula es de la misma convocatoria que el curso de la actividad.
CREATE FUNCTION "entrega_validar_insercion"() RETURNS trigger AS $$
DECLARE
  conv_actividad text;
  conv_matricula text;
BEGIN
  IF NEW."matricula_id" IS NULL THEN RETURN NEW; END IF;
  SELECT c."convocatoria_id" INTO conv_actividad
    FROM "actividades" ac JOIN "asignaturas" a ON a."id" = ac."asignatura_id" JOIN "cursos" c ON c."id" = a."curso_id"
    WHERE ac."id" = NEW."actividad_id";
  SELECT m."convocatoria_id" INTO conv_matricula FROM "matriculas" m WHERE m."id" = NEW."matricula_id";
  IF conv_actividad IS DISTINCT FROM conv_matricula THEN
    RAISE EXCEPTION 'La matrícula no es del curso de la actividad.' USING ERRCODE = 'check_violation', HINT = 'matricula-ajena';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "entregas_validar_insercion" BEFORE INSERT ON "entregas" FOR EACH ROW EXECUTE FUNCTION "entrega_validar_insercion"();

-- Al crear un intento: lo envía una matrícula VIGENTE (se bloquea con FOR SHARE: un retiro espera o falla limpio), del curso de la
-- actividad y, en una entrega individual, la propia matrícula de la entrega.
CREATE FUNCTION "intento_validar_insercion"() RETURNS trigger AS $$
DECLARE
  e record;
  conv_actividad text;
  conv_matricula text;
  estado_matricula text;
BEGIN
  SELECT en."actividad_id", en."modalidad", en."matricula_id" INTO e FROM "entregas" en WHERE en."id" = NEW."entrega_id";
  SELECT c."convocatoria_id" INTO conv_actividad
    FROM "actividades" ac JOIN "asignaturas" a ON a."id" = ac."asignatura_id" JOIN "cursos" c ON c."id" = a."curso_id"
    WHERE ac."id" = e."actividad_id";
  SELECT m."convocatoria_id", m."estado"::text INTO conv_matricula, estado_matricula
    FROM "matriculas" m WHERE m."id" = NEW."matricula_envia_id" FOR SHARE;
  IF conv_actividad IS DISTINCT FROM conv_matricula THEN
    RAISE EXCEPTION 'La matrícula no es del curso de la actividad.' USING ERRCODE = 'check_violation', HINT = 'matricula-ajena';
  END IF;
  IF estado_matricula IS DISTINCT FROM 'vigente' THEN
    RAISE EXCEPTION 'La matrícula no está vigente.' USING ERRCODE = 'check_violation', HINT = 'matricula-no-vigente';
  END IF;
  IF e."modalidad" = 'individual' AND e."matricula_id" IS DISTINCT FROM NEW."matricula_envia_id" THEN
    RAISE EXCEPTION 'Solo la propia matrícula entrega una actividad individual.' USING ERRCODE = 'check_violation', HINT = 'matricula-ajena';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "intentos_entrega_validar_insercion" BEFORE INSERT ON "intentos_entrega" FOR EACH ROW EXECUTE FUNCTION "intento_validar_insercion"();

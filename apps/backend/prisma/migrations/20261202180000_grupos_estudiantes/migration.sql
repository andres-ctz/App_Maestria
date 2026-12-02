-- CreateEnum
CREATE TYPE "modo_conjunto" AS ENUM ('manual', 'inscripcion');

-- CreateEnum
CREATE TYPE "origen_pertenencia" AS ENUM ('inscripcion', 'tutor', 'reparto');

-- CreateEnum
CREATE TYPE "causa_fin_pertenencia" AS ENUM ('movido', 'retiro_matricula', 'quitado');

-- CreateTable
CREATE TABLE "conjuntos_grupos" (
    "id" TEXT NOT NULL,
    "asignatura_id" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "descripcion" TEXT,
    "modo" "modo_conjunto" NOT NULL,
    "inscripcion_abierta" BOOLEAN NOT NULL DEFAULT false,
    "fecha_limite_inscripcion" DATE,
    "creado_por_id" TEXT NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "conjuntos_grupos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "grupos" (
    "id" TEXT NOT NULL,
    "conjunto_id" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "capacidad_maxima" INTEGER NOT NULL,
    "capacidad_minima" INTEGER,
    "integrantes" INTEGER NOT NULL DEFAULT 0,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "grupos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pertenencias_grupo" (
    "id" TEXT NOT NULL,
    "grupo_id" TEXT NOT NULL,
    "conjunto_id" TEXT NOT NULL,
    "matricula_id" TEXT NOT NULL,
    "estudiante_id" TEXT NOT NULL,
    "fecha_inicio" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fecha_fin" TIMESTAMPTZ(3),
    "origen" "origen_pertenencia" NOT NULL,
    "causa_fin" "causa_fin_pertenencia",
    "motivo_inicio" TEXT,
    "motivo_fin" TEXT,
    "registrado_por_id" TEXT NOT NULL,
    "finalizado_por_id" TEXT,

    CONSTRAINT "pertenencias_grupo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "conjuntos_grupos_asignatura_id_idx" ON "conjuntos_grupos"("asignatura_id");

-- CreateIndex
CREATE INDEX "grupos_conjunto_id_orden_idx" ON "grupos"("conjunto_id", "orden");

-- CreateIndex
CREATE UNIQUE INDEX "grupos_id_conjunto_id_key" ON "grupos"("id", "conjunto_id");

-- CreateIndex
CREATE INDEX "pertenencias_grupo_grupo_id_fecha_fin_idx" ON "pertenencias_grupo"("grupo_id", "fecha_fin");

-- CreateIndex
CREATE INDEX "pertenencias_grupo_matricula_id_idx" ON "pertenencias_grupo"("matricula_id");

-- CreateIndex
CREATE INDEX "pertenencias_grupo_conjunto_id_fecha_fin_idx" ON "pertenencias_grupo"("conjunto_id", "fecha_fin");

-- CreateIndex
CREATE UNIQUE INDEX "matriculas_id_estudiante_id_key" ON "matriculas"("id", "estudiante_id");

-- AddForeignKey
ALTER TABLE "conjuntos_grupos" ADD CONSTRAINT "conjuntos_grupos_asignatura_id_fkey" FOREIGN KEY ("asignatura_id") REFERENCES "asignaturas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conjuntos_grupos" ADD CONSTRAINT "conjuntos_grupos_creado_por_id_fkey" FOREIGN KEY ("creado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grupos" ADD CONSTRAINT "grupos_conjunto_id_fkey" FOREIGN KEY ("conjunto_id") REFERENCES "conjuntos_grupos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pertenencias_grupo" ADD CONSTRAINT "pertenencias_grupo_grupo_id_conjunto_id_fkey" FOREIGN KEY ("grupo_id", "conjunto_id") REFERENCES "grupos"("id", "conjunto_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "pertenencias_grupo" ADD CONSTRAINT "pertenencias_grupo_conjunto_id_fkey" FOREIGN KEY ("conjunto_id") REFERENCES "conjuntos_grupos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pertenencias_grupo" ADD CONSTRAINT "pertenencias_grupo_matricula_id_estudiante_id_fkey" FOREIGN KEY ("matricula_id", "estudiante_id") REFERENCES "matriculas"("id", "estudiante_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "pertenencias_grupo" ADD CONSTRAINT "pertenencias_grupo_estudiante_id_fkey" FOREIGN KEY ("estudiante_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pertenencias_grupo" ADD CONSTRAINT "pertenencias_grupo_registrado_por_id_fkey" FOREIGN KEY ("registrado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pertenencias_grupo" ADD CONSTRAINT "pertenencias_grupo_finalizado_por_id_fkey" FOREIGN KEY ("finalizado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- ---------------------------------------------------------------------------------------------------------------
-- Reglas que Prisma no modela (grupos de estudiantes, §9.4, D-102…D-122).
-- ---------------------------------------------------------------------------------------------------------------

-- D-120: el nombre es único sin distinguir mayúsculas: el del conjunto dentro de la asignatura y el del grupo dentro del conjunto.
CREATE UNIQUE INDEX "conjuntos_grupos_asignatura_id_nombre_key" ON "conjuntos_grupos" ("asignatura_id", lower("nombre"));
CREATE UNIQUE INDEX "grupos_conjunto_id_nombre_key" ON "grupos" ("conjunto_id", lower("nombre"));

-- D-116: solo un conjunto por inscripción puede tener la inscripción abierta (y la fecha límite solo tiene sentido en él).
ALTER TABLE "conjuntos_grupos" ADD CONSTRAINT "conjuntos_grupos_inscripcion"
  CHECK (("modo" = 'inscripcion') OR ("inscripcion_abierta" = false AND "fecha_limite_inscripcion" IS NULL));

-- D-106, D-113: capacidad máxima de 1 o más; la mínima, si existe, entre 1 y la máxima; los integrantes nunca superan la máxima
-- (tampoco al bajar la máxima por debajo de los integrantes actuales ni con un INSERT directo).
ALTER TABLE "grupos" ADD CONSTRAINT "grupos_capacidad_maxima" CHECK ("capacidad_maxima" >= 1);
ALTER TABLE "grupos" ADD CONSTRAINT "grupos_capacidad_minima" CHECK ("capacidad_minima" IS NULL OR ("capacidad_minima" >= 1 AND "capacidad_minima" <= "capacidad_maxima"));
ALTER TABLE "grupos" ADD CONSTRAINT "grupos_integrantes" CHECK ("integrantes" >= 0 AND "integrantes" <= "capacidad_maxima");

-- D-107: una matrícula está como mucho en un grupo de cada conjunto (la vigente: sin fecha de fin).
CREATE UNIQUE INDEX "pertenencias_grupo_conjunto_matricula_vigente" ON "pertenencias_grupo" ("conjunto_id", "matricula_id") WHERE "fecha_fin" IS NULL;

-- D-108: una pertenencia terminada tiene fecha y causa; una vigente, ninguna de las dos ni motivo ni responsable de cierre.
ALTER TABLE "pertenencias_grupo" ADD CONSTRAINT "pertenencias_grupo_fin" CHECK (("fecha_fin" IS NULL) = ("causa_fin" IS NULL));
ALTER TABLE "pertenencias_grupo" ADD CONSTRAINT "pertenencias_grupo_fin_fecha" CHECK ("fecha_fin" IS NULL OR "fecha_fin" >= "fecha_inicio");
ALTER TABLE "pertenencias_grupo" ADD CONSTRAINT "pertenencias_grupo_vigente_sin_cierre" CHECK ("fecha_fin" IS NOT NULL OR ("motivo_fin" IS NULL AND "finalizado_por_id" IS NULL));

-- Al crear una pertenencia vigente: la matrícula es de la misma convocatoria que el curso del conjunto y está Vigente.
-- Bloquea la matrícula con FOR SHARE: el retiro (UPDATE) espera a que esta transacción termine, o viceversa.
CREATE FUNCTION "pertenencia_validar_insercion"() RETURNS trigger AS $$
DECLARE
  conv_matricula text;
  estado_matricula text;
  conv_curso text;
BEGIN
  SELECT m."convocatoria_id", m."estado"::text INTO conv_matricula, estado_matricula
    FROM "matriculas" m WHERE m."id" = NEW."matricula_id" FOR SHARE;
  SELECT c."convocatoria_id" INTO conv_curso
    FROM "conjuntos_grupos" cg
    JOIN "asignaturas" a ON a."id" = cg."asignatura_id"
    JOIN "cursos" c ON c."id" = a."curso_id"
    WHERE cg."id" = NEW."conjunto_id";
  IF conv_matricula IS DISTINCT FROM conv_curso THEN
    RAISE EXCEPTION 'La matrícula no es de la convocatoria del curso de este conjunto de grupos' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."fecha_fin" IS NULL AND estado_matricula IS DISTINCT FROM 'vigente' THEN
    -- El servicio reconoce el HINT y lo traduce a 409 «matricula-no-vigente».
    RAISE EXCEPTION 'Solo una matrícula vigente puede estar en un grupo' USING ERRCODE = 'P0001', HINT = 'matricula-no-vigente';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "pertenencias_grupo_validar_insercion" BEFORE INSERT ON "pertenencias_grupo"
  FOR EACH ROW EXECUTE FUNCTION "pertenencia_validar_insercion"();

-- Límite conocido: el historial está protegido contra UPDATE (disparador inferior) pero no contra un DELETE directo en la base;
-- la aplicación nunca borra pertenencias. Un DELETE de una vigente sí mantiene bien el contador de integrantes.
-- Una pertenencia solo se cierra: el grupo, el conjunto, la matrícula, la persona, la fecha de inicio y el origen no cambian,
-- y una cerrada no se modifica ni se reabre (D-108).
CREATE FUNCTION "pertenencia_inmutable"() RETURNS trigger AS $$
BEGIN
  IF OLD."fecha_fin" IS NOT NULL THEN
    RAISE EXCEPTION 'Una pertenencia terminada no se modifica';
  END IF;
  IF NEW."grupo_id" IS DISTINCT FROM OLD."grupo_id"
    OR NEW."conjunto_id" IS DISTINCT FROM OLD."conjunto_id"
    OR NEW."matricula_id" IS DISTINCT FROM OLD."matricula_id"
    OR NEW."estudiante_id" IS DISTINCT FROM OLD."estudiante_id"
    OR NEW."fecha_inicio" IS DISTINCT FROM OLD."fecha_inicio"
    OR NEW."origen" IS DISTINCT FROM OLD."origen"
    OR NEW."registrado_por_id" IS DISTINCT FROM OLD."registrado_por_id" THEN
    RAISE EXCEPTION 'Una pertenencia solo se cierra: no se cambia de grupo, de matrícula ni de origen';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "pertenencias_grupo_inmutable" BEFORE UPDATE ON "pertenencias_grupo"
  FOR EACH ROW EXECUTE FUNCTION "pertenencia_inmutable"();

-- Mantiene grupos.integrantes = pertenencias vigentes del grupo. El UPDATE bloquea la fila del grupo hasta el final de la
-- transacción y el CHECK «integrantes <= capacidad_maxima» rechaza (23514) una incorporación a un grupo lleno.
CREATE FUNCTION "grupos_contar_integrantes"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."fecha_fin" IS NULL THEN
      UPDATE "grupos" SET "integrantes" = "integrantes" + 1 WHERE "id" = NEW."grupo_id";
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD."fecha_fin" IS NULL AND NEW."fecha_fin" IS NOT NULL THEN
      UPDATE "grupos" SET "integrantes" = "integrantes" - 1 WHERE "id" = OLD."grupo_id";
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    IF OLD."fecha_fin" IS NULL THEN
      UPDATE "grupos" SET "integrantes" = "integrantes" - 1 WHERE "id" = OLD."grupo_id";
    END IF;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "pertenencias_grupo_contar" AFTER INSERT OR UPDATE OF "fecha_fin" OR DELETE ON "pertenencias_grupo"
  FOR EACH ROW EXECUTE FUNCTION "grupos_contar_integrantes"();

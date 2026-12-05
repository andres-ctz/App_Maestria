-- Cierre de calificaciones por asignatura, con versiones (§12.5, §12.7; D-262, D-269). La publicación (fase E) aún no se usa.

-- CreateEnum
CREATE TYPE "estado_cierre_calificacion" AS ENUM ('cerrado', 'reabierto', 'publicado');

-- CreateTable
CREATE TABLE "cierres_calificacion" (
    "id" TEXT NOT NULL,
    "asignatura_id" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "estado" "estado_cierre_calificacion" NOT NULL DEFAULT 'cerrado',
    "cerrado_por_id" TEXT NOT NULL,
    "cerrado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reabierto_por_id" TEXT,
    "reabierto_en" TIMESTAMPTZ(3),
    "motivo_reapertura" TEXT,
    "publicado_por_id" TEXT,
    "publicado_en" TIMESTAMPTZ(3),
    "nota_minima" DECIMAL(5,2) NOT NULL,
    "foto" JSONB NOT NULL,

    CONSTRAINT "cierres_calificacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resultados_cierre" (
    "id" TEXT NOT NULL,
    "cierre_id" TEXT NOT NULL,
    "matricula_id" TEXT NOT NULL,
    "nota_final" DECIMAL(5,2) NOT NULL,
    "aprobado" BOOLEAN NOT NULL,
    "detalle" JSONB NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "resultados_cierre_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cierres_calificacion_asignatura_id_numero_key" ON "cierres_calificacion"("asignatura_id", "numero");
CREATE INDEX "cierres_calificacion_cerrado_por_id_idx" ON "cierres_calificacion"("cerrado_por_id");
CREATE INDEX "cierres_calificacion_reabierto_por_id_idx" ON "cierres_calificacion"("reabierto_por_id");
CREATE INDEX "cierres_calificacion_publicado_por_id_idx" ON "cierres_calificacion"("publicado_por_id");
CREATE UNIQUE INDEX "resultados_cierre_cierre_id_matricula_id_key" ON "resultados_cierre"("cierre_id", "matricula_id");
CREATE INDEX "resultados_cierre_matricula_id_idx" ON "resultados_cierre"("matricula_id");

-- AddForeignKey
ALTER TABLE "cierres_calificacion" ADD CONSTRAINT "cierres_calificacion_asignatura_id_fkey" FOREIGN KEY ("asignatura_id") REFERENCES "asignaturas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cierres_calificacion" ADD CONSTRAINT "cierres_calificacion_cerrado_por_id_fkey" FOREIGN KEY ("cerrado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cierres_calificacion" ADD CONSTRAINT "cierres_calificacion_reabierto_por_id_fkey" FOREIGN KEY ("reabierto_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "cierres_calificacion" ADD CONSTRAINT "cierres_calificacion_publicado_por_id_fkey" FOREIGN KEY ("publicado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "resultados_cierre" ADD CONSTRAINT "resultados_cierre_cierre_id_fkey" FOREIGN KEY ("cierre_id") REFERENCES "cierres_calificacion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "resultados_cierre" ADD CONSTRAINT "resultados_cierre_matricula_id_fkey" FOREIGN KEY ("matricula_id") REFERENCES "matriculas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Reglas. Escala 0–100 (§12.9); versión desde 1; motivo de reapertura de 3 a 2000 caracteres y todo o nada con el estado reabierto.
ALTER TABLE "cierres_calificacion" ADD CONSTRAINT "cierres_calificacion_numero" CHECK ("numero" >= 1);
ALTER TABLE "cierres_calificacion" ADD CONSTRAINT "cierres_calificacion_nota_minima" CHECK ("nota_minima" >= 0 AND "nota_minima" <= 100);
ALTER TABLE "cierres_calificacion" ADD CONSTRAINT "cierres_calificacion_reapertura" CHECK (
  ("estado" = 'reabierto' AND "reabierto_por_id" IS NOT NULL AND "reabierto_en" IS NOT NULL AND "motivo_reapertura" IS NOT NULL AND char_length("motivo_reapertura") BETWEEN 3 AND 2000)
  OR ("estado" <> 'reabierto' AND "reabierto_por_id" IS NULL AND "reabierto_en" IS NULL AND "motivo_reapertura" IS NULL)
);
ALTER TABLE "cierres_calificacion" ADD CONSTRAINT "cierres_calificacion_publicacion" CHECK (
  ("estado" = 'publicado' AND "publicado_por_id" IS NOT NULL AND "publicado_en" IS NOT NULL)
  OR ("estado" <> 'publicado' AND "publicado_por_id" IS NULL AND "publicado_en" IS NULL)
);
ALTER TABLE "resultados_cierre" ADD CONSTRAINT "resultados_cierre_nota" CHECK ("nota_final" >= 0 AND "nota_final" <= 100);

-- Como máximo un cierre vigente (cerrado o publicado) por asignatura: lo que congela las calificaciones (D-166).
CREATE UNIQUE INDEX "cierres_calificacion_uno_vigente" ON "cierres_calificacion"("asignatura_id") WHERE "estado" IN ('cerrado', 'publicado');

-- Un cierre solo cambia al reabrirse o publicarse desde «cerrado» (el resto de sus datos nunca cambia); uno publicado o reabierto no se
-- modifica más. Los borrados solo en las pruebas de integración (`app.limpieza_pruebas`, ver la migración 20261203120000).
-- ATENCIÓN: esa variable solo debe fijarse en la transacción de las pruebas.
CREATE FUNCTION "cierre_calificacion_validar"() RETURNS trigger AS $$
BEGIN
  IF OLD."estado" <> 'cerrado' THEN
    RAISE EXCEPTION 'Un cierre % no se modifica.', OLD."estado" USING ERRCODE = 'check_violation', HINT = 'cierre-inmutable';
  END IF;
  IF NEW."estado" = 'cerrado' THEN
    RAISE EXCEPTION 'Un cierre solo cambia al reabrirse o publicarse.' USING ERRCODE = 'check_violation', HINT = 'cierre-inmutable';
  END IF;
  IF NEW."asignatura_id" IS DISTINCT FROM OLD."asignatura_id" OR NEW."numero" IS DISTINCT FROM OLD."numero"
     OR NEW."cerrado_por_id" IS DISTINCT FROM OLD."cerrado_por_id" OR NEW."cerrado_en" IS DISTINCT FROM OLD."cerrado_en"
     OR NEW."nota_minima" IS DISTINCT FROM OLD."nota_minima" OR NEW."foto" IS DISTINCT FROM OLD."foto" THEN
    RAISE EXCEPTION 'Lo cerrado en un cierre no se modifica.' USING ERRCODE = 'check_violation', HINT = 'cierre-inmutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "cierres_calificacion_validar" BEFORE UPDATE ON "cierres_calificacion" FOR EACH ROW EXECUTE FUNCTION "cierre_calificacion_validar"();
CREATE TRIGGER "cierres_calificacion_sin_borrado" BEFORE DELETE ON "cierres_calificacion" FOR EACH ROW EXECUTE FUNCTION "envio_sin_borrado"();
CREATE TRIGGER "resultados_cierre_inmutable" BEFORE UPDATE ON "resultados_cierre" FOR EACH ROW EXECUTE FUNCTION "envio_inmutable"();
CREATE TRIGGER "resultados_cierre_sin_borrado" BEFORE DELETE ON "resultados_cierre" FOR EACH ROW EXECUTE FUNCTION "envio_sin_borrado"();

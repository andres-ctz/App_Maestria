-- CreateTable
CREATE TABLE "cursos" (
    "id" TEXT NOT NULL,
    "convocatoria_id" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "descripcion" TEXT,
    "origen_id" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "cursos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "modulos_curso" (
    "id" TEXT NOT NULL,
    "curso_id" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "descripcion" TEXT,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "modulos_curso_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asignaturas" (
    "id" TEXT NOT NULL,
    "curso_id" TEXT NOT NULL,
    "modulo_id" TEXT,
    "nombre" TEXT NOT NULL,
    "descripcion" TEXT,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "asignaturas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cursos_convocatoria_id_key" ON "cursos"("convocatoria_id");

-- CreateIndex
CREATE INDEX "cursos_origen_id_idx" ON "cursos"("origen_id");

-- CreateIndex
CREATE INDEX "modulos_curso_curso_id_orden_idx" ON "modulos_curso"("curso_id", "orden");

-- CreateIndex
CREATE UNIQUE INDEX "modulos_curso_id_curso_id_key" ON "modulos_curso"("id", "curso_id");

-- CreateIndex
CREATE UNIQUE INDEX "modulos_curso_curso_id_nombre_key" ON "modulos_curso"("curso_id", "nombre");

-- CreateIndex
CREATE INDEX "asignaturas_curso_id_modulo_id_orden_idx" ON "asignaturas"("curso_id", "modulo_id", "orden");

-- CreateIndex
CREATE UNIQUE INDEX "asignaturas_curso_id_nombre_key" ON "asignaturas"("curso_id", "nombre");

-- AddForeignKey
ALTER TABLE "cursos" ADD CONSTRAINT "cursos_convocatoria_id_fkey" FOREIGN KEY ("convocatoria_id") REFERENCES "convocatorias"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cursos" ADD CONSTRAINT "cursos_origen_id_fkey" FOREIGN KEY ("origen_id") REFERENCES "cursos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "modulos_curso" ADD CONSTRAINT "modulos_curso_curso_id_fkey" FOREIGN KEY ("curso_id") REFERENCES "cursos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asignaturas" ADD CONSTRAINT "asignaturas_curso_id_fkey" FOREIGN KEY ("curso_id") REFERENCES "cursos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asignaturas" ADD CONSTRAINT "asignaturas_modulo_id_curso_id_fkey" FOREIGN KEY ("modulo_id", "curso_id") REFERENCES "modulos_curso"("id", "curso_id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Nombres no vacíos.
ALTER TABLE "cursos" ADD CONSTRAINT "cursos_nombre_no_vacio" CHECK (btrim("nombre") <> '');
ALTER TABLE "modulos_curso" ADD CONSTRAINT "modulos_curso_nombre_no_vacio" CHECK (btrim("nombre") <> '');
ALTER TABLE "asignaturas" ADD CONSTRAINT "asignaturas_nombre_no_vacio" CHECK (btrim("nombre") <> '');

-- D-076: cada convocatoria existente recibe su curso (nombre y descripción copiados de la convocatoria, D-078).
INSERT INTO "cursos" ("id", "convocatoria_id", "nombre", "descripcion", "actualizado_en")
SELECT gen_random_uuid()::text, c."id", c."nombre", c."descripcion", CURRENT_TIMESTAMP
FROM "convocatorias" c
WHERE NOT EXISTS (SELECT 1 FROM "cursos" k WHERE k."convocatoria_id" = c."id");

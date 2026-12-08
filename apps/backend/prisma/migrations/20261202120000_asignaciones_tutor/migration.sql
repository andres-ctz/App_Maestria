-- CreateTable
CREATE TABLE "asignaciones_tutor" (
    "id" TEXT NOT NULL,
    "tutor_id" TEXT NOT NULL,
    "curso_id" TEXT NOT NULL,
    "asignatura_id" TEXT,
    "estado" "estado_asignacion" NOT NULL DEFAULT 'activa',
    "fecha_inicio" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fecha_fin" TIMESTAMPTZ(3),
    "asignado_por_id" TEXT NOT NULL,
    "motivo" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "asignaciones_tutor_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "asignaciones_tutor_curso_id_estado_idx" ON "asignaciones_tutor"("curso_id", "estado");

-- CreateIndex
CREATE INDEX "asignaciones_tutor_tutor_id_estado_idx" ON "asignaciones_tutor"("tutor_id", "estado");

-- CreateIndex
CREATE UNIQUE INDEX "asignaturas_id_curso_id_key" ON "asignaturas"("id", "curso_id");

-- AddForeignKey
ALTER TABLE "asignaciones_tutor" ADD CONSTRAINT "asignaciones_tutor_tutor_id_fkey" FOREIGN KEY ("tutor_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asignaciones_tutor" ADD CONSTRAINT "asignaciones_tutor_asignado_por_id_fkey" FOREIGN KEY ("asignado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asignaciones_tutor" ADD CONSTRAINT "asignaciones_tutor_curso_id_fkey" FOREIGN KEY ("curso_id") REFERENCES "cursos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asignaciones_tutor" ADD CONSTRAINT "asignaciones_tutor_asignatura_id_curso_id_fkey" FOREIGN KEY ("asignatura_id", "curso_id") REFERENCES "asignaturas"("id", "curso_id") ON DELETE RESTRICT ON UPDATE RESTRICT;


-- Una asignación finalizada tiene fecha de fin; las vigentes no (como en asignaciones_coordinador).
ALTER TABLE "asignaciones_tutor" ADD CONSTRAINT "asignaciones_tutor_fin" CHECK (("estado" = 'finalizada') = ("fecha_fin" IS NOT NULL));
-- D-093: una sola asignación vigente (activa o suspendida) por tutor y curso completo...
CREATE UNIQUE INDEX "asignaciones_tutor_curso_vigente" ON "asignaciones_tutor" ("tutor_id", "curso_id") WHERE "asignatura_id" IS NULL AND "estado" <> 'finalizada';
-- ...y por tutor y asignatura. El mismo tutor sí puede tener a la vez la del curso y la de una asignatura.
CREATE UNIQUE INDEX "asignaciones_tutor_asignatura_vigente" ON "asignaciones_tutor" ("tutor_id", "asignatura_id") WHERE "asignatura_id" IS NOT NULL AND "estado" <> 'finalizada';

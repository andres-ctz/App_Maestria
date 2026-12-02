-- AlterTable
ALTER TABLE "conjuntos_grupos" ADD COLUMN     "archivado_en" TIMESTAMPTZ(3),
ADD COLUMN     "archivado_por_id" TEXT;

-- AlterTable
ALTER TABLE "grupos" ADD COLUMN     "archivado_en" TIMESTAMPTZ(3),
ADD COLUMN     "archivado_por_id" TEXT;

-- AddForeignKey
ALTER TABLE "conjuntos_grupos" ADD CONSTRAINT "conjuntos_grupos_archivado_por_id_fkey" FOREIGN KEY ("archivado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "grupos" ADD CONSTRAINT "grupos_archivado_por_id_fkey" FOREIGN KEY ("archivado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- D-127: archivar deja fecha y responsable, o ninguno de los dos. Los índices de nombre único (D-120) no cambian:
-- un grupo o conjunto archivado conserva su nombre y no se reutiliza.
ALTER TABLE "conjuntos_grupos" ADD CONSTRAINT "conjuntos_grupos_archivado" CHECK (("archivado_en" IS NULL) = ("archivado_por_id" IS NULL));
ALTER TABLE "grupos" ADD CONSTRAINT "grupos_archivado" CHECK (("archivado_en" IS NULL) = ("archivado_por_id" IS NULL));

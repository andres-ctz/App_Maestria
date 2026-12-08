-- AlterTable
ALTER TABLE "auditorias" ADD COLUMN     "agente_usuario" TEXT,
ADD COLUMN     "programa_id" TEXT;

-- CreateIndex
CREATE INDEX "auditorias_creado_en_id_idx" ON "auditorias"("creado_en" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "auditorias_programa_id_creado_en_idx" ON "auditorias"("programa_id", "creado_en" DESC);

-- CreateIndex
CREATE INDEX "auditorias_accion_creado_en_idx" ON "auditorias"("accion", "creado_en" DESC);

-- TRUNCATE esquivaría el trigger por fila: se bloquea también (§16, D-037).
CREATE TRIGGER auditorias_sin_truncar
  BEFORE TRUNCATE ON "auditorias"
  FOR EACH STATEMENT EXECUTE FUNCTION auditorias_inalterable();

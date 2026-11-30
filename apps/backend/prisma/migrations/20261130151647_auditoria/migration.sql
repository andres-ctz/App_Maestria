-- CreateTable
CREATE TABLE "auditorias" (
    "id" TEXT NOT NULL,
    "actor_id" TEXT,
    "accion" TEXT NOT NULL,
    "recurso" TEXT NOT NULL,
    "recurso_id" TEXT,
    "valor_anterior" JSONB,
    "valor_nuevo" JSONB,
    "motivo" TEXT,
    "direccion_ip" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "auditorias_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "auditorias_recurso_recurso_id_creado_en_idx" ON "auditorias"("recurso", "recurso_id", "creado_en");

-- CreateIndex
CREATE INDEX "auditorias_actor_id_creado_en_idx" ON "auditorias"("actor_id", "creado_en");

-- AddForeignKey
ALTER TABLE "auditorias" ADD CONSTRAINT "auditorias_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

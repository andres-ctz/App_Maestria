-- Colores institucionales (§3.3, D-368, D-386): opcionales; nulo = tema predeterminado.
ALTER TABLE "configuracion_institucional" ADD COLUMN "color_principal" TEXT;
ALTER TABLE "configuracion_institucional" ADD COLUMN "color_acento" TEXT;

ALTER TABLE "configuracion_institucional" ADD CONSTRAINT "configuracion_institucional_colores_check" CHECK (
  ("color_principal" IS NULL OR "color_principal" ~ '^#[0-9a-f]{6}$')
  AND ("color_acento" IS NULL OR "color_acento" ~ '^#[0-9a-f]{6}$')
);

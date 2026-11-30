-- CreateEnum
CREATE TYPE "rol" AS ENUM ('administrador', 'coordinador', 'tutor', 'postulante');

-- CreateEnum
CREATE TYPE "tipo_identificacion" AS ENUM ('cedula', 'pasaporte');

-- CreateEnum
CREATE TYPE "estado_usuario" AS ENUM ('activo', 'inactivo');

-- CreateEnum
CREATE TYPE "tipo_token_cuenta" AS ENUM ('verificacion_correo', 'recuperacion_contrasena', 'establecer_contrasena');

-- CreateTable
CREATE TABLE "usuarios" (
    "id" TEXT NOT NULL,
    "tipo_identificacion" "tipo_identificacion" NOT NULL,
    "numero_identificacion" TEXT NOT NULL,
    "nombres" TEXT NOT NULL,
    "apellidos" TEXT NOT NULL,
    "correo" TEXT NOT NULL,
    "telefono" TEXT NOT NULL,
    "fecha_nacimiento" DATE,
    "direccion" TEXT,
    "contrasena_hash" TEXT,
    "correo_verificado_en" TIMESTAMPTZ(3),
    "estado" "estado_usuario" NOT NULL DEFAULT 'activo',
    "protegida" BOOLEAN NOT NULL DEFAULT false,
    "ultimo_acceso_en" TIMESTAMPTZ(3),
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "usuarios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usuario_roles" (
    "usuario_id" TEXT NOT NULL,
    "rol" "rol" NOT NULL,
    "asignado_por_id" TEXT,
    "asignado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usuario_roles_pkey" PRIMARY KEY ("usuario_id","rol")
);

-- CreateTable
CREATE TABLE "contactos_emergencia" (
    "id" TEXT NOT NULL,
    "usuario_id" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "parentesco" TEXT,
    "telefono" TEXT NOT NULL,
    "correo" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "contactos_emergencia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sesiones" (
    "id" TEXT NOT NULL,
    "usuario_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "creada_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ultima_actividad_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revocada_en" TIMESTAMPTZ(3),
    "direccion_ip" TEXT,
    "agente_usuario" TEXT,

    CONSTRAINT "sesiones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tokens_cuenta" (
    "id" TEXT NOT NULL,
    "usuario_id" TEXT NOT NULL,
    "tipo" "tipo_token_cuenta" NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expira_en" TIMESTAMPTZ(3) NOT NULL,
    "usado_en" TIMESTAMPTZ(3),
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tokens_cuenta_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "usuarios_correo_key" ON "usuarios"("correo");

-- CreateIndex
CREATE INDEX "usuarios_estado_idx" ON "usuarios"("estado");

-- CreateIndex
CREATE INDEX "usuarios_apellidos_nombres_idx" ON "usuarios"("apellidos", "nombres");

-- CreateIndex
CREATE UNIQUE INDEX "usuarios_tipo_identificacion_numero_identificacion_key" ON "usuarios"("tipo_identificacion", "numero_identificacion");

-- CreateIndex
CREATE INDEX "usuario_roles_rol_idx" ON "usuario_roles"("rol");

-- CreateIndex
CREATE INDEX "usuario_roles_asignado_por_id_idx" ON "usuario_roles"("asignado_por_id");

-- CreateIndex
CREATE INDEX "contactos_emergencia_usuario_id_idx" ON "contactos_emergencia"("usuario_id");

-- CreateIndex
CREATE UNIQUE INDEX "sesiones_token_hash_key" ON "sesiones"("token_hash");

-- CreateIndex
CREATE INDEX "sesiones_usuario_id_revocada_en_idx" ON "sesiones"("usuario_id", "revocada_en");

-- CreateIndex
CREATE UNIQUE INDEX "tokens_cuenta_token_hash_key" ON "tokens_cuenta"("token_hash");

-- CreateIndex
CREATE INDEX "tokens_cuenta_usuario_id_tipo_idx" ON "tokens_cuenta"("usuario_id", "tipo");

-- AddForeignKey
ALTER TABLE "usuario_roles" ADD CONSTRAINT "usuario_roles_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usuario_roles" ADD CONSTRAINT "usuario_roles_asignado_por_id_fkey" FOREIGN KEY ("asignado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contactos_emergencia" ADD CONSTRAINT "contactos_emergencia_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sesiones" ADD CONSTRAINT "sesiones_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tokens_cuenta" ADD CONSTRAINT "tokens_cuenta_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Restricciones que Prisma no expresa en el esquema.
-- El correo es el identificador de acceso (§2.7): se guarda normalizado para que sea único sin distinguir mayúsculas.
ALTER TABLE "usuarios" ADD CONSTRAINT "usuarios_correo_normalizado" CHECK ("correo" = lower(btrim("correo")));
ALTER TABLE "usuarios" ADD CONSTRAINT "usuarios_nombres_no_vacios" CHECK (btrim("nombres") <> '' AND btrim("apellidos") <> '');

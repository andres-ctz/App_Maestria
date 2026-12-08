# Base de datos

Stack confirmado (D-022): **PostgreSQL 16** + **Prisma estable**, levantado en local con `docker-compose.yml`.

## Entorno local (Docker Compose)
La definición de servicios vive en la raíz del repositorio (`docker-compose.yml` y `.env.example`) e incluye **PostgreSQL 16** (`127.0.0.1:5432`) y **Mailpit** (`127.0.0.1:1025` SMTP / `http://localhost:8025` interfaz web) con zona horaria `America/Guayaquil` (D-009).

- Arrancar servicios: `docker compose up -d`
- Verificar salud: `docker compose ps`
- Reiniciar desde base vacía: `docker compose down -v && docker compose up -d`

Detalle completo en [[Informe Entorno Local Docker]].

## Pasos para el esquema y migraciones (Fase 2)
1. Revisar el [[Modelo de datos]].
2. Acordar relaciones y restricciones.
3. Definir índices.
4. Crear migraciones pequeñas.
5. Preparar seed ficticio.
6. Probar desde base vacía.
7. Documentar backup/restore: hecho el 07/12/2026 en el README de la raíz («Respaldo y restauración»), con la base y la carpeta de archivos; probado restaurando en una base aparte.

Los archivos físicos no van en PostgreSQL: solo sus metadatos (D-007). No subir dumps con datos personales ni modificar producción manualmente.

## Zona horaria de la conexión — 02/12/2026
- **Problema:** `@prisma/adapter-pg` envía las fechas como hora UTC sin desfase. Con la sesión de PostgreSQL en America/Guayaquil, los instantes que escribía la aplicación quedaban 5 h adelantados. La aplicación los leía con el mismo error y no lo notaba, pero el SQL directo y `now()` sí.
- **Corrección:** la conexión fija `TimeZone=UTC` (`OPCIONES_SESION_PG` en `src/prisma/prisma.service.ts`, y también en `prisma/seed.ts`). Lo comprueba `prisma.integracion.spec.ts`.
- **Datos locales:** se repararon restando 5 h a las columnas `timestamptz`, salvo `entregas.creado_en`, que pone la base por defecto. El script y la copia previa están en `ProyectoAppMaestria/respaldos/`, fuera del repositorio. Una base nueva no necesita esta reparación.
- **Regla:** toda conexión nueva a la base (scripts, herramientas) debe usar las mismas opciones de sesión.

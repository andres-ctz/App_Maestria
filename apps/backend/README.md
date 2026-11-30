# Backend — App Maestría

API base construida con NestJS, TypeScript y Prisma ORM 7 sobre PostgreSQL 16.

## Requisitos

- Node.js 22.18 o superior.
- pnpm 12.3.4.
- Docker Compose para levantar PostgreSQL desde la raíz del repositorio.

## Preparar el entorno

Desde la raíz del repositorio, copia .env.example a .env si todavía no existe y levanta los servicios:

```bash
docker compose up -d
docker compose ps
```

Después, desde apps/backend:

```bash
pnpm install
pnpm prisma:generate
pnpm start:dev
```

La API escucha en http://localhost:3001 y utiliza DATABASE_URL del .env de la raíz. Las variables adicionales del backend se documentan en .env.example.

## Comprobaciones de salud

- GET /api/v1/health/live: confirma que el proceso está activo; no necesita consultar PostgreSQL.
- GET /api/v1/health/ready: comprueba la conexión con PostgreSQL y devuelve HTTP 503 si no está disponible.

## Comandos

```bash
pnpm build
pnpm test
pnpm test:cov
pnpm prisma:generate
pnpm prisma:migrate:dev -- --name nombre_migracion
pnpm prisma:migrate:deploy
```

## Modelo de datos

Primera migración (`usuarios_roles_sesiones`), basada en el Documento Maestro §2:

| Tabla | Contenido |
|---|---|
| `usuarios` | Identificación (cédula o pasaporte, única), nombres, apellidos, correo único, teléfono, datos opcionales, hash Argon2id, estado, marca de cuenta protegida |
| `usuario_roles` | Roles de cada cuenta (administrador, coordinador, tutor, postulante); quién y cuándo los asignó |
| `contactos_emergencia` | Contactos aparte del perfil |
| `sesiones` | Sesiones del servidor (hash del token, última actividad, revocación) |
| `tokens_cuenta` | Tokens de un solo uso: verificación de correo, recuperación y primera contraseña |

Además, PostgreSQL exige que el correo esté en minúsculas y sin espacios, y que nombres y apellidos no estén vacíos. Las asignaciones académicas (§2.4) llegarán cuando existan programas, cursos y asignaturas. Arrancar la API no modifica la base de datos.

Para preparar una base local nueva:

```bash
pnpm prisma:migrate:deploy   # aplica las migraciones
pnpm prisma:generate         # regenera el cliente (Prisma 7 no lo hace al migrar)
pnpm prisma:seed             # 10 usuarios ficticios, iguales a las cuentas demo del frontend, sin contraseñas
```

Si el puerto 5432 está ocupado por otro PostgreSQL, cambia `POSTGRES_PORT` y el puerto de `DATABASE_URL` en el `.env` de la raíz (por ejemplo, a 5433).

## Seguridad inicial

- Configuración validada al arrancar.
- CORS limitado a los orígenes declarados.
- Cabeceras HTTP con Helmet.
- Validación global de DTOs con whitelist, transform y rechazo de propiedades no declaradas.
- La comprobación de disponibilidad no expone errores internos ni credenciales.

La autenticación, la autorización y la auditoría todavía no están implementadas.

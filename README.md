# App Maestría

Sistema de gestión de cursos preparatorios para programas de maestría. Cubre el proceso completo:
- convocatorias y postulaciones con documentos;
- admisiones, listas de espera, ofertas de vacante y matrículas;
- cursos, grupos, actividades, entregas, evaluaciones en línea y calificaciones;
- seguimiento académico, notificaciones, reportes, auditoría y configuración institucional.

## Estado actual (07/12/2026)
| Parte | Estado |
|---|---|
| Backend (`apps/backend`) | **Los 18 módulos del Documento Maestro (§1.4) construidos.** NestJS 11, Prisma 7 y PostgreSQL 16; 1238 pruebas (76 suites) en verde con la base de datos <!-- RECUENTO --> |
| Frontend (`apps/frontend`) | **Pantallas de los 18 módulos conectadas a la API.** Next.js 16, React 19, Tailwind 4 y shadcn/ui; 729 pruebas en verde <!-- RECUENTO --> |
| Entorno local (`docker-compose.yml`) | PostgreSQL 16, Mailpit (correo simulado) y ClamAV (antivirus de archivos) |
| Riesgo y reporte final | **Riesgo académico** activo (criterios v1 por puntos alcanzables, visible por rol) y **reporte final en PDF** con promedio final del curso (D-387…D-399, D-415…D-424) |
| Retención de datos | Configurable, **apagada por defecto**, con vista previa y anonimización por pedido; la auditoría no se purga en esta versión (D-394, D-400…D-414) |
| Demostración | `pnpm escenario-demo` (en `apps/backend`, tras `pnpm build`) prepara un curso finalizado y otro con riesgo Bajo, Medio y Alto; ver el README del backend |
| Requisitos | Documento Maestro **v0.4.0** y decisiones hasta la D-424 (las D-386, D-388, D-390 y D-395…D-424 son provisionales) |

Lo que sigue pendiente de decisión (reparto de puntos, nota mínima por programa, papel de la coordinación, recuperaciones, indicadores del panel, plazos legales de retención…) está en [Decisiones pendientes](Sistema-Gestion-Maestria-Obsidian/02%20-%20Requisitos/Decisiones%20pendientes.md). Las reglas configurables por institución se aplazaron (sección F de ese documento).

## Instalación limpia
**Requisitos:** Node.js 22.18 o superior, pnpm 12.3.4 y Docker con el plugin `docker compose`.

### 1. Servicios locales
Desde la **raíz del repositorio**:

```bash
cp .env.example .env      # si el puerto 5432 está ocupado, cambia POSTGRES_PORT y el puerto de DATABASE_URL (p. ej. 5433)
docker compose up -d      # PostgreSQL 16, Mailpit y ClamAV
docker compose ps         # espera a que los tres estén «healthy»
```

El primer arranque de ClamAV descarga las firmas y tarda unos minutos. Sin ClamAV se rechazan las subidas de archivos.

| Servicio | Dirección local | Uso |
|---|---|---|
| PostgreSQL 16 | `127.0.0.1:5432` (o el puerto de `POSTGRES_PORT`) | Base de datos |
| Mailpit | http://localhost:8025 (SMTP en `127.0.0.1:1025`) | Bandeja de los correos simulados |
| ClamAV | `127.0.0.1:3310` | Análisis antivirus de cada archivo subido |

### 2. Backend
Desde `apps/backend`:

```bash
cp .env.example .env               # define SEED_CONTRASENA_DEMO (8+ caracteres, mayúsculas, minúsculas y números)
pnpm install
pnpm prisma:migrate:deploy         # aplica las migraciones
pnpm prisma:generate               # Prisma 7 no regenera el cliente al migrar
pnpm prisma:seed                   # cuentas ficticias, estructura académica y una matrícula de ejemplo
pnpm start:dev                     # API en http://localhost:3001
```

### 3. Frontend
Desde `apps/frontend`:

```bash
echo 'AUTH_BACKEND_URL=http://localhost:3001/api/v1' > .env.local
pnpm install
pnpm dev
```

Abre **http://localhost:3000** (usa `localhost`, no la IP: ver `ALLOWED_DEV_ORIGINS` en `apps/frontend/.env.example`). La primera vez, un administrador completa la configuración inicial de la institución.

### Instalación para una institución real
No ejecutes el seed. Tras migrar, crea el primer administrador con `pnpm build && pnpm crear-administrador --correo … --nombres … --apellidos … --identificacion …` (ver `apps/backend/README.md`). Para adaptarla a otra institución o país, ver [Adaptación a otra institución](Sistema-Gestion-Maestria-Obsidian/04%20-%20Desarrollo/Adaptaci%C3%B3n%20a%20otra%20instituci%C3%B3n.md).

### Cuentas del seed
Todas usan la contraseña de `SEED_CONTRASENA_DEMO`. Son ficticias: cédulas `99########`, teléfonos +593 y correos `.example`.

| Rol | Cuenta |
|---|---|
| Administrador | `rsalazar@posgrado.example`, `vandrade@posgrado.example` (cuentas protegidas) |
| Coordinador | `mherrera@posgrado.example`, `frojas@posgrado.example` |
| Tutor y coordinador | `jparedes@posgrado.example` |
| Tutor | `lquishpe@posgrado.example`, `avillacis@posgrado.example` (`cbenitez@posgrado.example` está inactiva) |
| Postulante o estudiante | `valeria.gutierrez@correo.example` (con matrícula de ejemplo), `isabella.chavez@correo.example` |

Sin `AUTH_BACKEND_URL`, el frontend usa el **inicio de sesión de demostración**: entra con un clic, sin contraseña y con datos de ejemplo.

> [!WARNING]
> El inicio de sesión de demostración **no valida contraseñas** y nunca debe desplegarse. Sin `AUTH_BACKEND_URL` ni `AUTH_DEMO=true`, una compilación de producción no permite iniciar sesión.

## Comprobaciones
| Dónde | Comando | Para qué |
|---|---|---|
| `apps/backend` | `pnpm build` | Compila (incluye la comprobación de tipos) |
| `apps/backend` | `pnpm test --runInBand` | Pruebas unitarias; las de integración se saltan |
| `apps/backend` | `pnpm test:bd` | Suite completa contra PostgreSQL, en una base aparte (`DATABASE_URL_PRUEBAS`): migra esa base y ejecuta `PRUEBAS_BD=true … --runInBand` |
| `apps/frontend` | `pnpm typecheck` | Comprobación de tipos |
| `apps/frontend` | `pnpm test` | Pruebas automáticas (Vitest) |
| `apps/frontend` | `pnpm build` | Compilación de producción |

- La suite con BD **nunca escribe en la base de la app**: con `PRUEBAS_BD=true` Jest sustituye `DATABASE_URL` por `DATABASE_URL_PRUEBAS` y se niega a arrancar si falta o es la misma base. Con el backend en marcha contra `app_maestria` ya no interfiere (procesa su propia cola).
- Primera vez: crea la base y siémbrala (la suite necesita el seed: cuentas protegidas, programa MGP, período 2026-II):

  ```bash
  docker exec app-maestria-postgres createdb -U app_maestria app_maestria_pruebas
  # añade DATABASE_URL_PRUEBAS al .env de la raíz (ver .env.example)
  cd apps/backend
  DATABASE_URL="<la URL de DATABASE_URL_PRUEBAS>" pnpm prisma:migrate:deploy
  DATABASE_URL="<la URL de DATABASE_URL_PRUEBAS>" pnpm prisma:seed
  pnpm test:bd            # después, solo esto (migra la base de pruebas y ejecuta la suite)
  ```
- La auditoría es inalterable, así que los eventos de prueba se quedan en la base de pruebas, no en la de la app. Para empezar de cero, elimina y vuelve a crear `app_maestria_pruebas`.

## Respaldo y restauración
Los datos viven en dos sitios: **PostgreSQL** y la carpeta de **archivos subidos** (`apps/backend/storage/`, o la de `ALMACENAMIENTO_DIR`). Un respaldo útil necesita los dos, tomados a la vez y con el backend detenido.

```bash
# Respaldo (desde la raíz)
docker exec app-maestria-postgres pg_dump -U app_maestria -d app_maestria -Fc > respaldo-AAAA-MM-DD.dump
tar czf archivos-AAAA-MM-DD.tar.gz -C apps/backend storage

# Restauración en una base vacía
docker exec app-maestria-postgres createdb -U app_maestria app_maestria_restaurada
docker exec -i app-maestria-postgres pg_restore -U app_maestria -d app_maestria_restaurada --no-owner < respaldo-AAAA-MM-DD.dump
tar xzf archivos-AAAA-MM-DD.tar.gz -C apps/backend
```

Después apunta `DATABASE_URL` a la base restaurada. Probado el 07/12/2026: la base restaurada coincide tabla por tabla con la original (migraciones, disparadores y datos).

- Los respaldos contienen datos personales: guárdalos **fuera del repositorio** y cifrados.
- `pg_restore` sobre una base con datos no sirve: los disparadores protegen la auditoría, los intentos y las entregas contra el borrado. Restaura siempre sobre una base vacía.
- Para empezar de cero en local: `docker compose down -v` borra el volumen de PostgreSQL. Después repite el paso 2.

## Estructura
```
.
├── apps/frontend/                     # Next.js 16, React 19, TypeScript, Tailwind 4 y shadcn/ui
├── apps/backend/                      # NestJS 11, Prisma 7 y PostgreSQL 16
├── docker-compose.yml                 # PostgreSQL, Mailpit y ClamAV para desarrollo local
├── .env.example                       # plantilla de variables locales (no subir .env)
├── Sistema-Gestion-Maestria-Obsidian/ # documentación del proyecto (vault de Obsidian)
│   ├── 02 - Requisitos/               # Documento Maestro, decisiones y pendientes
│   ├── 03 - Arquitectura/             # stack, modelo de datos, matriz de permisos y API
│   ├── 04 - Desarrollo/               # notas de frontend, backend y base de datos
│   ├── 06 - Pruebas y calidad/        # casos de prueba y checklist de entrega
│   └── 07 - Entrega/                  # informes, guion de demostración y manual
├── CLAUDE.md                          # reglas del proyecto para Claude Code
└── .claude/agents/                    # subagentes de exploración, implementación y revisión
```

## Documentos clave
- [Documento Maestro de Requisitos](Sistema-Gestion-Maestria-Obsidian/02%20-%20Requisitos/Documento_Maestro_Requisitos_App_Maestria.md).
- [Registro de decisiones](Sistema-Gestion-Maestria-Obsidian/02%20-%20Requisitos/Registro%20de%20decisiones.md) y [Decisiones pendientes](Sistema-Gestion-Maestria-Obsidian/02%20-%20Requisitos/Decisiones%20pendientes.md).
- [Frontend](Sistema-Gestion-Maestria-Obsidian/04%20-%20Desarrollo/Frontend.md), [Backend](Sistema-Gestion-Maestria-Obsidian/04%20-%20Desarrollo/Backend.md) y [README del backend](apps/backend/README.md).
- [Casos de prueba](Sistema-Gestion-Maestria-Obsidian/06%20-%20Pruebas%20y%20calidad/Casos%20de%20prueba.md) y [Checklist de entrega](Sistema-Gestion-Maestria-Obsidian/06%20-%20Pruebas%20y%20calidad/Checklist%20de%20entrega.md).

## Cómo trabajamos
**Ramas:**

| Rama | Uso |
|---|---|
| `feature/fase-2-backend` | Rama de trabajo actual (backend y frontend de los 18 módulos) |
| `feature/fase-1-cimientos` | Rama de trabajo de la Fase 1 |
| `Revisiones_Reparaciones` | Arreglos de fin de semana; se revisan y pasan a la rama de trabajo (D-021) |
| `main` | Recibe los cambios cuando se aprueban |

**Reglas:**
- Ninguna decisión pendiente se resuelve por suposición; las decisiones nuevas se anotan en el Registro de decisiones.
- Para declarar una entrega lista hacen falta `pnpm typecheck` (o `pnpm build` en el backend), `pnpm test`, `pnpm build` y una prueba en el navegador. Hay que indicar qué no se pudo verificar.
- Código de dominio y documentación en español. Fechas DD/MM/AAAA y zona horaria `America/Guayaquil`.
- Datos ficticios: cédulas `99########`, teléfonos +593 y correos con dominio `.example`.
- No subir contraseñas, claves, archivos `.env` con secretos, respaldos ni bases de datos locales.
- `apps/frontend/next-env.d.ts` no se incluye en commits: Next lo reescribe automáticamente.

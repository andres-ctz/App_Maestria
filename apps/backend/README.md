# Backend — App Maestría

API de App Maestría construida con NestJS, TypeScript y Prisma ORM 7 sobre PostgreSQL 16. Implementa los 18 módulos del Documento Maestro (§1.4); el detalle por módulo está en `Sistema-Gestion-Maestria-Obsidian/04 - Desarrollo/Backend.md`. La instalación limpia, las cuentas del seed y el respaldo están en el README de la raíz.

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

## Autenticación

| Ruta | Qué hace |
|---|---|
| `POST /api/v1/auth/inicio-sesion` | Recibe `{ correo, contrasena }`. Si son correctos, crea la sesión, envía la cookie `am_sesion` y devuelve `{ usuario }` |
| `GET /api/v1/auth/sesion` | Devuelve la cuenta de la sesión actual o 401 |
| `POST /api/v1/auth/cierre-sesion` | Revoca la sesión y borra la cookie (204) |

- Contraseñas con Argon2id (D-005). La API nunca devuelve el hash ni el token.
- La cookie es `HttpOnly` y `SameSite=Lax`, y en producción también `Secure`. El token es aleatorio (32 bytes) y en la base solo se guarda su hash SHA-256.
- La sesión caduca tras 30 minutos sin actividad (D-005). También deja de valer si la cuenta se desactiva.
- Errores: `credenciales` (401, el mismo mensaje si el correo no existe o la contraseña es incorrecta), `desactivada` y `correo-no-verificado` (403, solo si la contraseña es correcta), `sesion-no-valida` y `sesion-expirada` (401).
- Máximo 10 intentos de inicio de sesión por minuto y dirección IP (429).

Archivos y postulaciones (§6, §15): el contenido de los archivos se guarda en `ALMACENAMIENTO_DIR` (por defecto `storage/`, fuera de git) y cada archivo pasa por ClamAV antes de guardarse (D-050). `docker compose up -d` levanta también el contenedor `app-maestria-clamav`; el primer arranque descarga las firmas y tarda unos minutos. Sin ClamAV, las subidas se rechazan. Tamaño máximo: `ARCHIVO_TAMANO_MAXIMO_MB` (20, D-049).

Admisiones y ofertas de vacante (§7): `GET /api/v1/admisiones/convocatorias/:id`, `POST /api/v1/admisiones/postulaciones/:id/decision`, `GET /api/v1/admisiones/postulaciones/:id/decisiones`, `POST /api/v1/admisiones/postulaciones/:id/ofertas` y `POST /api/v1/admisiones/ofertas/:id/anular` (administrador y coordinador de su programa); `GET /api/v1/mis-ofertas`, `POST /api/v1/mis-ofertas/:id/aceptar` y `POST /api/v1/mis-ofertas/:id/rechazar` (postulante). Los cupos se calculan siempre (cupos − asignaciones vigentes − ofertas pendientes) y las operaciones que los ocupan bloquean la convocatoria con `SELECT … FOR UPDATE`. La fecha límite de una oferta vence al terminar ese día, hora de Ecuador, y se revisa cada minuto; debe ser posterior a hoy y no pasar del día anterior al inicio del curso (D-063, 409 `fecha-limite-fuera-de-plazo`). Una oferta solo se acepta con la convocatoria Abierta o en Preparación (D-064). Los correos de ofertas y decisiones van a Mailpit.

La prueba de concurrencia de cupos usa la base local y solo se ejecuta si lo pides: `PRUEBAS_BD=true pnpm test -- admisiones.integracion`. Crea sus propios datos y los borra al terminar; la auditoría es inalterable, así que sus filas permanecen.

Registro público de postulantes (§2.6): `POST /api/v1/auth/registro`, `POST /api/v1/auth/verificar-correo` y `POST /api/v1/auth/reenviar-verificacion`. Los correos van por SMTP a Mailpit; ábrelos en http://localhost:8025. Variables: `SMTP_HOST`, `SMTP_PORT`, `CORREO_REMITENTE` y `URL_FRONTEND` (ver `.env.example`).

Para probarlo en local, define `SEED_CONTRASENA_DEMO` en `apps/backend/.env` (ver `.env.example`) y ejecuta `pnpm prisma:seed`: todas las cuentas ficticias reciben esa contraseña.

## Primer administrador de una instalación nueva

Una base vacía no tiene cuentas y el seed solo es para desarrollo (D-385). Tras migrar (`pnpm prisma:migrate:deploy`), compila y crea el primer administrador:

```bash
pnpm build
pnpm crear-administrador --correo admin@institucion.example --nombres "Nombres" --apellidos "Apellidos" --identificacion 9900000000 [--tipo cedula|pasaporte] [--telefono +593990000000] [--otro]
```

- Crea una cuenta protegida con rol administrador y **sin contraseña**, y envía el correo de activación (enlace de un solo uso, 72 horas, D-041). El enlace solo llega por correo: el comando nunca imprime el token.
- Valida con las mismas reglas que el alta de cuentas (cédula de 10 dígitos o pasaporte, correo en minúsculas, correo e identificación únicos). Se ejecuta compilado (`node dist/cli/crear-administrador.js`), también en producción, y lee `DATABASE_URL`, `SMTP_*` y `URL_FRONTEND` del `.env`.
- Se niega con código de salida 1 si ya existe un administrador activo; `--otro` lo permite. Queda en la auditoría como acción del sistema (sin actor). También se niega si ya hay dos cuentas protegidas (D-428), con o sin `--otro`.
- Si se pierde el acceso a una cuenta protegida: `pnpm restablecer-contrasena-protegida --correo admin@institucion.example` (D-427). En una terminal pide la contraseña sin eco y la repite para confirmarla; sin terminal la lee por la entrada estándar, por ejemplo `read -rs P; printf '%s' "$P" | pnpm restablecer-contrasena-protegida --correo admin@institucion.example; unset P`. Aplica la política de contraseñas, cierra las sesiones de la cuenta, verifica su correo y anula los enlaces pendientes, solo vale para cuentas protegidas y no deja registro interno.

## Escenario de demostración

```bash
pnpm build
pnpm escenario-demo [--recrear]
```

- Prepara en la base local un escenario **reproducible** para mostrar el promedio final (D-387), el reporte final en PDF (D-388, D-420) y el riesgo académico (D-389…D-399), en el programa de Gestión Pública del seed (`pnpm prisma:seed` antes) con la tutora `lquishpe@posgrado.example`.
- Crea los datos a través de los servicios de la aplicación (convocatorias, cursos, admisiones, matrículas, tutores, planes de calificación, publicación y cierres), así que quedan auditados y el riesgo se recalcula. Solo escribe directo con Prisma las cuentas ficticias, las postulaciones ya validadas, el paso de la convocatoria a «En preparación» y las actividades ya vencidas con sus entregas y calificaciones (los servicios exigen fechas futuras o el flujo completo del estudiante).
- **Curso A «Demostración · curso finalizado»** (3 asignaturas, cierres publicados, curso finalizado): `camila.andrade@correo.example` (90, 85, 78: promedio 84,33, Aprobado) y `sebastian.loor@correo.example` (90, 80, 62: promedio 77,33, No aprobado). Ambas pueden descargar el reporte final.
- **Curso B «Demostración · riesgo en curso»** (2 asignaturas, notas publicadas parcialmente): `gabriela.tipan@` Bajo, `mateo.zambrano@` Medio, `paola.cedeno@` Alto (perdió el proyecto de 40 puntos) y `luis.arevalo@` Bajo con pocos datos (todas `@correo.example`).
- Las cuentas usan la contraseña `SEED_CONTRASENA_DEMO` del `.env`; sin ella se crean sin contraseña. Al terminar imprime la tabla de cuentas con lo esperado y lo que la base muestra, y sale con código 1 si no coinciden.
- **Idempotente**: se identifica por el nombre de las dos convocatorias; si ya existen no crea nada. `--recrear` **no borra**: la base impide eliminar la auditoría y el historial, así que solo avisa de que el escenario ya existe. Si una ejecución anterior se interrumpió, avisa de que el escenario quedó incompleto (no se puede reparar).
- Se niega con `NODE_ENV=production`. Genera los avisos normales de las publicaciones y los de riesgo Alto de Paola (son parte de la demo); no envía nada más.
- Prueba de integración: `PRUEBAS_BD=true pnpm test -- escenario-demo.integracion` (usa su propio programa y cuentas y los borra al terminar).

## Simulación para pruebas manuales

`pnpm build && pnpm simulacion` prepara en la base local un escenario **rico** con datos ficticios para recorrer a mano **todos los roles** (después de `pnpm prisma:seed`; es compatible con `pnpm escenario-demo`). Como el escenario de demostración, crea los datos **a través de los servicios de la aplicación** (reglas, auditoría y notificaciones normales). Solo escribe directo con Prisma las cuentas ficticias, el calendario ya vivido de las convocatorias (cierre y paso a «En preparación») y el vencimiento de las actividades que ya tienen entregas y notas.

- **A · «Simulación · Ingeniería de Software (postulaciones abiertas)»** (coordina `frojas@`): convocatoria **abierta**, cierra en 14 días, con 11 postulaciones: 2 borradores (uno con un documento), 2 recibidas, 2 en revisión, 2 pendientes de corrección (una es `isabella.chavez@correo.example`), 2 validadas y 1 no admitida. Los documentos son PDF pequeños generados y se suben por el servicio, así que **necesita ClamAV** (`docker compose up -d`).
- **B · «Simulación · Gestión Pública (admisiones en curso)»** (coordinan `jparedes@` y `mherrera@`): postulaciones cerradas (en «En preparación»), 5 cupos: 4 admitidos, lista de espera ordenada de 3 con una **oferta de vacante vigente** para el primero (vence en 5 días), 1 no admitido y 1 validado sin decisión.
- **C · «Simulación · Gestión Pública (curso en marcha)»**: curso **En curso** con 8 estudiantes (entre ellos `valeria.gutierrez@correo.example`), 2 asignaturas y plan «Tareas 60 / Proyecto 40». «Razonamiento cuantitativo» (`lquishpe@`): Tarea 1 calificada y publicada, Tarea 2 con 5 entregas por revisar, proyecto futuro, **Quiz 1** abierto (dos intentos ya rendidos, uno con pregunta abierta por corregir), 2 grupos de estudio y una **extensión de plazo pendiente** de aprobar. «Escritura académica» (`avillacis@`): Ensayo 1 calificado y publicado, Ensayo 2 con 3 entregas por revisar y ensayo final futuro. Un estudiante queda en riesgo Alto (sin entrega en la Tarea 1) y dos en Medio.
- Las cuentas nuevas son `<nombre.apellido>@correo.example`, cédulas `9905000001…9905000026`, teléfonos `+593…` y la contraseña `SEED_CONTRASENA_DEMO` del `.env` (sin ella se crean sin contraseña). Al terminar imprime la tabla «cuenta → qué probar» (también en `07 - Entrega/Guion de demostracion.md`).
- **Idempotente**: se identifica por el nombre de las tres convocatorias; si ya existen no crea nada. No se puede borrar (la base lo impide): para empezar de cero hay que recrear la base. Si una ejecución anterior se interrumpió, avisa de que quedó incompleta. Se niega con `NODE_ENV=production`. Las fechas son relativas a hoy (`America/Guayaquil`), así que lo creado hoy está vigente esta semana.
- Prueba de integración: `pnpm test:bd -- simulacion.integracion` (contra la base de pruebas; no borra lo que crea, es idempotente).

## Retención de datos

La retención (§15.6, §23; D-394, D-400…D-414) **viene apagada y sin plazos**: instalar la migración no borra nada. Solo un administrador la activa desde la configuración (`/retencion`), con un plazo por tipo de dato; un plazo vacío significa conservar siempre.

| Dato | Rango | Qué hace al vencer |
|---|---|---|
| Documentos de postulaciones no admitidas o desistidas | 1–20 años | Borra el contenido del archivo y conserva su fila (`eliminado`, fecha y nombre `documento-eliminado.ext`); la descarga responde 404 |
| Anonimización de esas personas | 1–20 años, nunca antes que los documentos | Sustituye nombre, correo, identificación, teléfono… (`Persona anonimizada`, `anonimizado-<id>@anonimizado.invalid`, `ANON-<id>`) y desactiva la cuenta |
| Sesiones y tokens de cuenta | 30–3650 días (tokens: usados o vencidos hace más de 90 días) | Borra las filas |
| Notificaciones | 1–120 meses | Borra envíos, notificaciones y eventos ya procesados sin notificaciones, en ese orden |
| Auditoría | 5–50 años | Solo se guarda y se muestra: la auditoría **no se purga** en esta versión (D-409) |

- **Siempre se conservan** las matrículas, notas, entregas, intentos, comprobantes y los documentos de las postulaciones con matrícula. La auditoría y las tablas protegidas por disparadores no se tocan.
- **Qué cuenta como «no admitida o desistida» (D-402):** las `no_admitida` de convocatorias cerradas o canceladas, cualquier postulación de una convocatoria cancelada, las admitidas que nunca llegaron a matrícula y los borradores nunca enviados de convocatorias cerradas. El plazo corre desde la fecha más tardía entre el último cambio de estado y el cierre o la cancelación de la convocatoria (D-403, columna `convocatorias.cancelada_en`). Los archivos sueltos de borradores descartados se borran con el mismo plazo de documentos, contado desde el descarte (se localizan por la auditoría `postulacion.borrador_descartado`).
- **Tarea diaria:** `RetencionTareaService` mira cada hora si toca; corre desde las 03:00 de la zona institucional (`TIME_ZONE`) y una sola vez por día local: una instancia reclama el día con una actualización atómica (`ultimo_dia_ejecutado`). Trabaja en lotes de 200 por transacción, con un tope de 5000 filas por tipo y ejecución (lo que falte sigue al día siguiente), vuelve a leer la configuración antes de cada lote y se detiene si se apaga. No hay temporizador con `NODE_ENV=test`. Cada ejecución guarda su resumen (`ultima_ejecucion`) y queda en la auditoría (`retencion.ejecutada`, con conteos); lo borrado de cada postulación, en `postulacion.documentos_eliminados_retencion`.
- **Vista previa (D-413):** `GET /api/v1/retencion/previsualizacion` cuenta lo que se borraría hoy con los plazos guardados, sin tocar nada y aunque la retención esté apagada. Usa las mismas consultas que la tarea.
- **Pedido de eliminación (D-411):** `GET /api/v1/usuarios/:id/anonimizacion` y `POST /api/v1/usuarios/:id/anonimizar` (administrador; motivo de 1 a 500 caracteres y confirmación escribiendo la identificación). Se niega con cuenta protegida, roles institucionales, matrícula vigente o postulación en curso.
- **Límites (D-412):** anonimizar no alcanza a la auditoría (hasta su purga), a los textos libres inalterables del historial, a las entregas, a los PDF/XLSX ya descargados, a los correos enviados ni a las copias de seguridad. Una cuenta anonimizada no se reactiva y no puede crear postulaciones.
- **Superusuario de PostgreSQL:** un superusuario puede saltarse los disparadores de protección; la retención no cambia eso. Úsalo solo para mantenimiento y no como usuario de la aplicación.
- **Pruebas:** `PRUEBAS_BD=true pnpm test -- retencion.integracion` crea sus propios datos y acota la tarea a ellos (`alcance`), así que no toca el escenario de demostración ni el seed. Guarda y restaura la fila de configuración.

## Comandos

```bash
pnpm build
pnpm test
pnpm test:bd          # suite completa con BD, contra DATABASE_URL_PRUEBAS (ver «Subidas de archivos y pruebas de integración»)
pnpm test:cov
pnpm simulacion       # datos de simulación para probar todos los roles a mano (después de pnpm build)
pnpm prisma:generate
pnpm prisma:migrate:dev -- --name nombre_migracion
pnpm prisma:migrate:deploy
```

## Modelo de datos

Tablas de cuentas (primera migración, `usuarios_roles_sesiones`, Documento Maestro §2):

| Tabla | Contenido |
|---|---|
| `usuarios` | Identificación (cédula o pasaporte, única), nombres, apellidos, correo único, teléfono, datos opcionales, hash Argon2id, estado, marca de cuenta protegida |
| `usuario_roles` | Roles de cada cuenta (administrador, coordinador, tutor, postulante); quién y cuándo los asignó |
| `contactos_emergencia` | Contactos aparte del perfil |
| `sesiones` | Sesiones del servidor (hash del token, última actividad, revocación) |
| `tokens_cuenta` | Tokens de un solo uso: verificación de correo, recuperación y primera contraseña |

Además, PostgreSQL exige que el correo esté en minúsculas y sin espacios, y que nombres y apellidos no estén vacíos. Arrancar la API no modifica la base de datos. El resto del modelo (50 migraciones) se describe en `03 - Arquitectura/Modelo de datos.md`.

Para preparar una base local nueva:

```bash
pnpm prisma:migrate:deploy   # aplica las migraciones
pnpm prisma:generate         # regenera el cliente (Prisma 7 no lo hace al migrar)
pnpm prisma:seed             # 10 cuentas ficticias (contraseña de SEED_CONTRASENA_DEMO), estructura académica y una matrícula de ejemplo
```

Si el puerto 5432 está ocupado por otro PostgreSQL, cambia `POSTGRES_PORT` y el puerto de `DATABASE_URL` en el `.env` de la raíz (por ejemplo, a 5433).

## Seguridad inicial

- Configuración validada al arrancar.
- CORS limitado a los orígenes declarados.
- Cabeceras HTTP con Helmet.
- Validación global de DTOs con whitelist, transform y rechazo de propiedades no declaradas.
- La comprobación de disponibilidad no expone errores internos ni credenciales.

Autorización por rol y asignación en cada ruta, auditoría inalterable (disparadores en la base) y límites de solicitudes: ver `Backend.md`.

## Subidas de archivos y pruebas de integración

- **Cuerpo de las peticiones con archivos:** las subidas de actividades y entregas (hasta 5 archivos de `ARCHIVO_TAMANO_MAXIMO_MB`) se guardan primero en un directorio temporal del sistema y se borran al terminar la petición, también si falla. Multer limita por archivo, no el flujo completo: el proxy inverso debe limitar el cuerpo total (por ejemplo, `client_max_body_size` de nginx en unos 5 × el tamaño máximo + 1 MB).
- **Protección contra borrado de lo enviado:** los intentos, las entregas y el registro de disponibilidad no se borran (disparadores en la base). Solo las pruebas de integración (`PRUEBAS_BD=true`) lo levantan con `app.limpieza_pruebas`, fijado dentro de su propia transacción. Ese parámetro **nunca** debe fijarse a nivel de sesión, de rol (`ALTER ROLE … SET`), de base ni en la URL de conexión. Las pruebas con `PRUEBAS_BD=true` se ejecutan contra una **base aparte**: `pnpm test:bd` aplica las migraciones a `DATABASE_URL_PRUEBAS` (por ejemplo `app_maestria_pruebas`, en el `.env` de la raíz) y corre la suite en serie. `jest.configurar-entorno.cjs` (`setupFiles`) y `jest.limpieza-global.cjs` fijan `DATABASE_URL` a esa base antes de cargar nada y abortan con un mensaje claro si `DATABASE_URL_PRUEBAS` falta o apunta a la misma base que `DATABASE_URL`; ninguna prueba escribe en la base de la app. La base de pruebas necesita el seed (`DATABASE_URL=<la de pruebas> pnpm prisma:seed`); ver el README de la raíz, «Comprobaciones». `pnpm test:bd -- <filtro>` ejecuta solo las suites que coincidan.

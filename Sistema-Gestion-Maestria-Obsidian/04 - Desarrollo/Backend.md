# Backend

Responsabilidad: API, reglas de negocio, validaciones, autorización y persistencia.

Módulos: autenticación, usuarios y roles, asignaciones, gestión institucional, facultades, programas, períodos, convocatorias, postulaciones, admisiones, matrículas, cursos, grupos, actividades, evaluaciones, calificaciones, seguimiento, riesgos, notificaciones, archivos, auditoría, reportes y configuración inicial.

Validar entradas, aplicar permisos por rol y asignación (ver [[Matriz de permisos]]), usar transacciones en operaciones sensibles (por ejemplo, asignación de cupos) y proteger las descargas.

## Estado de implementación — 26/11/2026

La rama `feature/fase-2-backend` incorpora la base técnica inicial en `apps/backend`:

- Aplicación NestJS 11 con configuración por variables de entorno, prefijo `/api/v1`, CORS, Helmet y validación global.
- Prisma ORM 7.10.1 con adaptador PostgreSQL y servicio inyectable.
- Rutas `GET /api/v1/health/live` y `GET /api/v1/health/ready`.
- Tres pruebas unitarias del servicio de salud.
- Verificación local del equipo: PostgreSQL 16 y Mailpit saludables; NestJS inició, la ruta de disponibilidad confirmó consulta a PostgreSQL, las tres pruebas pasaron y `pnpm build` terminó con código 0.

## Estado de implementación — 30/11/2026

- Arreglo: `health.service.ts` tenía las comillas invertidas escapadas y no compilaba.
- **Primera migración** `usuarios_roles_sesiones` (§2.1–2.10): tablas `usuarios`, `usuario_roles`, `contactos_emergencia`, `sesiones` y `tokens_cuenta`. Detalle en `apps/backend/README.md`.
  - Modelos y campos en español; tablas y columnas en snake_case.
  - Restricciones en PostgreSQL: correo en minúsculas y sin espacios; nombres y apellidos no vacíos; identificación única por tipo (cédula o pasaporte).
  - Nada se borra en cascada (`ON DELETE RESTRICT`): los usuarios se desactivan y conservan su historial (§2.10).
  - Sesiones guardadas en el servidor, con hash del token y última actividad, para cumplir los 30 minutos de inactividad (D-005) y revocarlas al desactivar una cuenta (§2.8). Es una decisión técnica: con JWT sin estado no se podría revocar.
- **Seed** con 10 usuarios ficticios, iguales a las cuentas demo del frontend y sin contraseñas.
- Verificado: migración y seed sobre una base vacía, seed idempotente, restricción del correo rechazada en SQL, `pnpm test` (3/3) y `pnpm build`.

**Propuestas que conviene validar:** campos de `contactos_emergencia` (nombre, parentesco, teléfono y correo; el v0.3 no los detalla) y tipos de identificación (cédula y pasaporte, tomados del frontend).

### Inicio de sesión — 30/11/2026
- Rutas `POST /auth/inicio-sesion`, `GET /auth/sesion` y `POST /auth/cierre-sesion` (bajo `/api/v1`).
- Argon2id con `@node-rs/argon2`, que trae binarios ya compilados y no necesita scripts de instalación.
- Cookie `am_sesion` HttpOnly y SameSite=Lax; el token es opaco y en la base solo se guarda su hash.
- Caducidad tras 30 minutos de inactividad (D-005). Una cuenta desactivada no entra y sus sesiones dejan de valer (§2.10). Se exige el correo verificado (§2.6).
- No revela si un correo existe: el mensaje y el tiempo de respuesta son iguales.
- Límite de 10 intentos por minuto y dirección IP.
- El seed asigna la contraseña de `SEED_CONTRASENA_DEMO`, que está en el `.env` local y no se versiona.
- Verificado: 24 pruebas con Jest, `tsc`, `pnpm build` y el flujo completo con curl contra PostgreSQL (login, sesión, cierre, cuenta desactivada, datos inválidos y límite de intentos).
- Conexión con el frontend (patrón BFF): el navegador no llama a la API; lo hace el servidor de Next, cuyas Server Actions ya protegen contra CSRF (ver [[Frontend]]). Por eso CORS y SameSite=Lax quedan como segunda barrera.
- `TRUST_PROXY` (por defecto `loopback`): la IP de `X-Forwarded-For` solo se acepta si la petición llega desde la propia máquina. Así el límite de intentos es por persona y no se puede falsear desde fuera.

### Gestión de usuarios y auditoría — 30/11/2026
- Rutas `GET /usuarios` (búsqueda, rol, estado y paginación), `PUT /usuarios/:id/roles`, `POST /usuarios/:id/desactivar` y `POST /usuarios/:id/reactivar`.
- Solo para cuentas con el rol de administrador: `RolesGuard` y `@RequiereRoles`. Se comprueban los roles de la cuenta, no el rol activo de la interfaz.
- Reglas:
  - las cuentas protegidas no se desactivan (§2.9);
  - **propuesta por confirmar:** las cuentas protegidas conservan siempre el rol de administrador;
  - el administrador no puede desactivarse ni quitarse su propio rol de administrador;
  - una cuenta necesita al menos un rol;
  - desactivar revoca todas sus sesiones (§2.8, §2.10);
  - reactivar no restaura asignaciones (§2.10).
- Tabla `auditorias` (§16): guarda actor, acción, recurso, valores anterior y nuevo (JSON), motivo e IP. Se escribe en la misma transacción que el cambio. Un **trigger de PostgreSQL impide modificarla o borrarla**.
- Pendiente para cuando existan asignaciones: el aviso de «tareas pendientes» al desactivar a un tutor o coordinador (§2.5).
- Verificado: 37 pruebas con Jest y flujo con curl. Un tutor recibe 403; se rechazan roles inválidos o vacíos; las cuentas protegidas están bloqueadas; al desactivar se revocan las sesiones y la cuenta no puede entrar; todo queda en la auditoría.

### Registro público de postulantes y verificación del correo — 30/11/2026
- **Rutas públicas:** `POST /auth/registro`, `POST /auth/verificar-correo` y `POST /auth/reenviar-verificacion`, con límites de 5, 10 y 3 peticiones por minuto e IP.
- **Solo crea postulantes (§2.6):** si alguien envía un campo `roles`, la petición se rechaza.
- **Validación:** la contraseña cumple la política (D-005); la cédula debe tener 10 dígitos y el pasaporte de 5 a 20 letras o números.
- **Sin correo confirmado no se entra:** la cuenta queda activa, pero no puede iniciar sesión hasta confirmar.
- **Correos por SMTP a Mailpit (D-013):** `SMTP_HOST`, `SMTP_PORT`, `CORREO_REMITENTE` y `URL_FRONTEND`. Las plantillas escapan los datos que escribe el usuario.
- **No revela qué correos existen:** si el correo ya tiene cuenta, la pantalla muestra el mismo mensaje y se avisa a su dueño por correo. Si la identificación ya existe con otro correo, sí se avisa, porque si no la persona no podría corregirlo.
- **Enlaces:** el token es aleatorio y en la base solo se guarda su hash. **El enlace vence en 24 horas; es una decisión técnica revisable, porque el v0.3 no lo fija.** Pedir otro enlace invalida los anteriores.
- **Auditoría:** se registran `usuario.registrado` y `usuario.correo_verificado`.
- **Verificado:**
  - 46 pruebas con Jest;
  - curl con Mailpit: registro, bloqueo del login sin verificar, correo recibido, duplicados, contraseña débil, intento de enviar roles, enlace invalidado tras un reenvío, confirmación y login;
  - el flujo completo en Chromium.

### Alta de cuentas institucionales y recuperación de contraseña — 30/11/2026
- **Alta (`POST /usuarios`, solo el administrador):** recibe los datos de §2.7 y los roles.
  - La cuenta nace **sin contraseña**: el administrador no la ve ni la establece (§2.8).
  - Nunca crea cuentas protegidas (§2.9); un campo `protegida` en la petición se rechaza.
  - Rechaza correos o identificaciones ya registrados (409).
  - Se audita como `usuario.creado` y se envía el correo «Activa tu cuenta institucional».
- **`POST /usuarios/:id/reenviar-activacion`:** solo para cuentas activas sin contraseña. El enlace nuevo invalida el anterior.
- **Recuperación (`POST /auth/recuperar-contrasena`, pública, 3 por minuto):**
  - responde siempre el mismo mensaje;
  - no envía nada a cuentas protegidas (§2.9) ni desactivadas.
- **`POST /auth/nueva-contrasena`:** una sola ruta para el enlace de activación y el de recuperación.
  - Aplica la política de contraseñas.
  - En la activación, además, confirma el correo.
  - **Cierra todas las sesiones abiertas.**
  - Se audita como `usuario.contrasena_establecida` o `usuario.contrasena_restablecida`.
- **`TokensCuentaService`:** emite los enlaces de un solo uso. Guarda solo el hash del token e invalida los anteriores del mismo tipo.
- **Vigencias propuestas, pendientes de aprobar:** **72 horas** para la activación y **1 hora** para la recuperación.
- **Verificado:**
  - 55 pruebas con Jest;
  - curl con Mailpit: alta, duplicados, intento de crear una cuenta protegida, bloqueo del login sin contraseña, enlace de un solo uso, recuperación con cierre de sesiones y cuenta protegida sin correo;
  - el flujo completo en Chromium.

### Facultades, programas, períodos y coordinadores — 30/11/2026
- **Migración `facultades_programas_periodos`** con restricciones en SQL:
  - código único sin espacios y nombre no vacío;
  - fechas de período coherentes;
  - duración vacía, o número positivo con su unidad (D-044);
  - **solo una asignación vigente por coordinador y programa** (índice único parcial);
  - una asignación finalizada siempre tiene fecha de fin.
- **Facultades (§4.1, solo el administrador):** el código se guarda en mayúsculas. No se eliminan y no se desactivan si tienen programas activos.
- **Programas (§4.2, D-023, D-024):**
  - solo el administrador los crea, edita, activa y desactiva;
  - modalidad fija;
  - el cambio de código queda auditado como `programa.codigo_cambiado`, con el valor anterior;
  - activarlo exige que la facultad esté activa;
  - no se desactiva con convocatorias en Programada, Abierta, Preparación o En curso (D-029).
- **Períodos (§4.3):** fechas coherentes y fechas reales (rechaza el 30/02). Desactivarlos exige motivo, en cualquier momento (D-043). Un cambio de fechas no puede dejar fuera el inicio o el fin de sus convocatorias (salvo las canceladas). Falta validarlo contra los cursos.
- **Relación programa–período (§4.4):** solo se asocian períodos activos, y no se quita un período en el que el programa tiene convocatorias.
- **Asignaciones coordinador→programa (§2.4):**
  - solo a cuentas activas con el rol de coordinador;
  - estados activa → suspendida ↔ activa, y finalizada (fin, sin vuelta atrás);
  - siempre con motivo, auditado y con historial.
- **Alcance del coordinador:**
  - ve solo los programas con asignación **activa** (una suspendida no da acceso);
  - ve los períodos activos de esos programas;
  - un programa ajeno responde 404;
  - edita los datos de sus programas, sin cambiar el código ni la facultad (D-045).
- **Seed:** 4 facultades, 4 programas (los del frontend), los períodos 2026-I y 2026-II, y asignaciones de ejemplo.
- **Verificado:** 66 pruebas con Jest; curl con 21 escenarios (permisos, duplicados, fechas, reglas de estado, asignaciones, alcance del coordinador y auditoría).

### Convocatorias, requisitos y catálogo público — 30/11/2026
- **Migración `convocatorias`:** tablas `tipos_documento`, `convocatorias` y `requisitos_convocatoria`, con restricciones en SQL:
  - cupos mayores que cero y revisión adicional de 0 a 90 días;
  - fuera de Borrador y Cancelada, las cuatro fechas son obligatorias;
  - orden apertura ≤ cierre ≤ inicio ≤ fin;
  - solo una suspendida guarda el estado anterior, y solo una cerrada tiene fecha de cierre;
  - clave foránea compuesta a `programas_periodos`: una convocatoria exige que el programa y el período estén asociados.
- **Tipos de documento (D-023):** catálogo del administrador; el coordinador lo consulta. No se eliminan. Un tipo inactivo no se puede pedir en convocatorias nuevas.
- **Convocatorias (§5):**
  - el coordinador crea, edita, programa, inicia y cierra las de sus programas; una ajena responde 404;
  - suspender (con motivo, guarda el estado anterior), reanudar, cancelar (con motivo, definitiva) y duplicar son solo del administrador (D-036);
  - duplicar copia la configuración y los requisitos, sin fechas, en Borrador (D-027);
  - lo que se puede editar en cada estado sigue D-046; horario D-047 y orden de fechas D-048;
  - cada cambio de estado se hace solo si nadie la movió entretanto (409 `estado-cambiado`).
- **Cambios automáticos (D-026):** cada minuto, Programada → Abierta el día de apertura y Abierta → Preparación al terminar el día de cierre, en la zona `TIME_ZONE`. Se auditan sin actor. Programar o reanudar con fechas ya alcanzadas la lleva directamente al estado que le toca.
- **Requisitos (§6.2):** tipo de documento, obligatorio u opcional, «admite varios archivos» e indicaciones. Solo se cambian en Borrador o Programada.
- **Catálogo público (§5.4, D-025):** `GET /catalogo/convocatorias` sin sesión y con límite de 60 solicitudes por minuto. Muestra Programada («Próximamente»), Abierta, Preparación, En curso y Cerrada durante 30 días. No expone motivos ni datos internos.
- **Seed:** 5 tipos de documento y 3 convocatorias del período 2026-II (MGP abierta, MIS programada y MES en borrador).
- **Verificado:** 80 pruebas con Jest; curl con 21 escenarios (alcance del coordinador, fechas, transiciones, permisos de D-036, catálogo, D-029, quitar período y cambio de fechas del período).
- **Pendiente:** documentos adjuntos de la convocatoria (§5.3, requieren el módulo de archivos; resuelto en el módulo 15), el cupo frente a las asignaciones (D-031, hecho en admisiones con D-060) y el rechazo automático al final de la revisión (D-034, hecho en postulaciones).

### Postulaciones y archivos — 30/11/2026
- **Migración `postulaciones_archivos`:**
  - tablas `archivos`, `postulaciones`, `historial_postulaciones`, `documentos_postulacion`, `archivos_documento` y `revisiones_documento`;
  - restricciones en SQL: checksum SHA-256 válido, fecha de envío y datos enviados fuera de Borrador, y fecha de retiro solo en archivos no vigentes;
  - disparadores: solo se elimina una postulación en Borrador (D-030), y el historial y las revisiones no se modifican.
- **Archivos (§15, `src/archivos/`):**
  - el contenido va a `ALMACENAMIENTO_DIR` (por defecto `apps/backend/storage/`, ignorado por git), nunca a PostgreSQL (D-007);
  - se valida la extensión, el MIME y la firma real del contenido (un `.docx` debe ser un ZIP con `word/`);
  - tamaño máximo de 20 MB (D-049, `ARCHIVO_TAMANO_MAXIMO_MB`);
  - análisis con ClamAV por TCP (D-050): una amenaza se rechaza y se audita, y si ClamAV no responde la carga se rechaza;
  - no se sobrescribe ni se borra ningún archivo: reemplazar o quitar deja el anterior archivado como versión.
- **Postulante (`/mis-postulaciones`):**
  - una postulación por convocatoria; si ya existe, se devuelve la misma;
  - en Borrador sube archivos por requisito mientras la convocatoria está abierta; si el requisito admite un solo archivo, el nuevo reemplaza al anterior;
  - el envío exige los obligatorios y guarda los datos personales tal como estaban (formulario fijo, D-017);
  - puede descartar el borrador, pero no retirar una enviada (D-030);
  - en Pendiente de corrección solo cambia los documentos habilitados y la reenvía;
  - las postulaciones de convocatorias cerradas o canceladas solo aparecen con `?historicas=true` (§6.6).
- **Revisión (`/postulaciones`, administrador y coordinador de su programa):**
  - no muestra borradores;
  - aprobar o rechazar documentos (rechazar exige observación), con historial de quién, cuándo y qué; la primera revisión pasa la postulación a En revisión;
  - pedir corrección de documentos concretos con motivo;
  - validar de forma manual, solo con los obligatorios aprobados (D-051);
  - no admitir con motivo, que es también la vía de D-030;
  - las descargas de los revisores quedan auditadas.
- **D-034:** cada minuto, las postulaciones pendientes de convocatorias cuya revisión adicional venció pasan a No admitida con el motivo «Revisión no completada al cierre». La notificación llegará con el módulo de notificaciones.
- **Verificado:** 96 pruebas con Jest; curl con 24 escenarios (formato no permitido, contenido disfrazado, EICAR dentro de un ZIP, 21 MB, envío incompleto, edición tras el envío, alcance del coordinador, descarga idéntica, rechazo, corrección, validación e historial).
- **Pendiente:** las notificaciones de §6.6 (el módulo 14 de notificaciones ya está hecho). Admitida y En lista de espera ya están en el módulo de admisiones (§7).

### Admisiones, lista de espera y ofertas de vacante — 30/11/2026
- **Migración `admisiones_ofertas_cupos`:**
  - `postulaciones.validada_en` (fecha de validación, que ordena la lista de espera): se rellena desde el historial, la fija `validar()` una sola vez y un disparador impide cambiarla;
  - tablas `decisiones_admision` (solo inserción), `ofertas_vacante` y `asignaciones_cupo`, con clave foránea compuesta `(postulacion_id, convocatoria_id)` para que la oferta o la asignación sean de la misma convocatoria que la postulación;
  - restricciones en SQL: una sola oferta pendiente y un solo cupo vigente por postulación (índices únicos parciales); anulada ⇔ motivo de anulación; aceptada o rechazada ⇔ fecha de respuesta; fecha límite posterior al envío; liberada ⇔ motivo de liberación.
- **Cupos (D-031, D-032):** nunca se guardan. Disponibles = cupos − asignaciones vigentes − ofertas pendientes. Admitir, ofrecer y aceptar corren en una transacción que primero bloquea la fila de la convocatoria (`SELECT … FOR UPDATE`), luego vence las ofertas caducadas, cuenta y escribe. Orden fijo convocatoria → postulación. Los correos se envían fuera de la transacción.
- **Gestión (`/admisiones`, administrador global y coordinador de sus programas; fuera de alcance, 404):**
  - `GET /admisiones/convocatorias/:id`: cupos, validadas sin decisión, lista de espera con posición, ofertas y admitidas;
  - `POST /admisiones/postulaciones/:id/decision` (`resultado`, `observaciones`): desde Validada, admitir (409 `sin-cupos` si no hay), lista de espera o no admitir (motivo obligatorio);
  - `GET /admisiones/postulaciones/:id/decisiones`: historial de decisiones;
  - `POST /admisiones/postulaciones/:id/ofertas` (`fechaLimite` AAAA-MM-DD, `motivoSalto`): reserva un cupo; ofrecer a quien no es el primero exige motivo (D-053, 409 `motivo-salto-obligatorio`);
  - `POST /admisiones/ofertas/:id/anular` (`motivo`).
- **Postulante (`/mis-ofertas`):** listar, `POST /:id/aceptar` y `POST /:id/rechazar`; una oferta ajena es 404.
- **Reglas:**
  - estados permitidos de la convocatoria: Abierta, Preparación y Cerrada mientras dure la revisión adicional (D-052);
  - solo se acepta una oferta con la convocatoria Abierta o en Preparación (D-064, 409 `convocatoria-no-admite`);
  - la fecha límite debe ser posterior a hoy (400 `fecha-pasada`) y no pasar del día anterior al inicio del curso (D-063, 409 `fecha-limite-fuera-de-plazo`);
  - `POST /postulaciones/:id/no-admitir` solo vale para recibida, en revisión y pendiente de corrección; una validada responde 409 `usar-admisiones` y se decide en Admisiones;
  - al cambiar una decisión ya tomada, el motivo interno no se envía por correo al postulante;
  - aceptar → Admitida con asignación ligada a la oferta; rechazar → No admitida; vencida o anulada → sigue en la lista con su posición (D-054);
  - de la lista de espera nunca se pasa a Admitida sin oferta (D-055);
  - cambiar una decisión ya tomada: solo el administrador, con motivo, y libera el cupo (D-056); la baja de la lista a No admitida también la hace el coordinador (D-057) y anula su oferta pendiente;
  - la fecha límite vence al terminar ese día, hora de Ecuador (D-059): se revisa al consultar, al escribir y cada minuto;
  - al terminar la revisión adicional, las validadas sin decisión y las de la lista de espera pasan a No admitida con motivo (D-058, junto a D-034);
  - no se bajan los cupos de una convocatoria por debajo de los ocupados (D-060, 409 `cupos-ocupados`);
  - correos a Mailpit al enviar una oferta y al registrar una decisión (D-061); un fallo de correo no deshace la operación.
- **Verificado:** 132 pruebas unitarias con Jest (más 4 de integración con `PRUEBAS_BD=true`); la prueba de concurrencia contra PostgreSQL local (`PRUEBAS_BD=true pnpm test -- admisiones.integracion`, D-062) con un cupo y dos operaciones simultáneas deja exactamente una con éxito y una con 409; curl del resumen, permisos y 404.
- **Desviaciones y pendientes:**
  - las que pasan a No admitida automáticamente (D-034, D-058) no generan fila en `decisiones_admision` (no hay responsable): quedan en el historial y la auditoría;
  - una persona de la lista con una oferta pendiente no se pasa a No admitida al terminar la revisión: se espera su respuesta o el vencimiento, y entonces el proceso automático la alcanza;
  - las notificaciones a los afectados por D-034 y D-058 siguen pendientes del módulo de notificaciones (el módulo 14 ya está hecho).

**Mejora opcional (admisiones):** que los rechazos automáticos (D-034, D-058) también queden en `decisiones_admision`, con un `responsable_id` anulable para las decisiones del sistema.

### Matrículas y comprobante verificable — 01/12/2026
- **Migraciones `matriculas_comprobante_historial` y `matriculas_endurecer_inmutabilidad`:**
  - tablas `matriculas` e `historial_matriculas` (enumeración `estado_matricula`: vigente, finalizada, retirada);
  - únicos por postulación, por asignación de cupo, por código y por comprobante; clave foránea compuesta `(postulacion_id, convocatoria_id, estudiante_id)` (índice único nuevo en `postulaciones`);
  - CHECK: retirada exige motivo, fecha y quién retiró; finalizada exige fecha; vigente no puede tener datos de cierre;
  - disparadores: `matriculas_inmutable` (identidad y transiciones) y `historial_matriculas_inalterable` (solo inserción).
- **Vinculación (D-068):** la matrícula pertenece a la convocatoria (programa y período); la relación con el curso llegará con §9.
- **Gestión (`/matriculas`, administrador global y coordinador de sus programas; fuera de alcance, 404):** `GET candidatas`, `POST` (registrar desde una postulación admitida con cupo vigente), `GET` lista y detalle, `POST :id/retirar` (motivo) y `GET :id/comprobante`.
- **Estudiante (`/mi-matricula`, rol postulante):** lista y comprobante propios; lo ajeno es 404.
- **Verificación pública (`GET /verificacion/matriculas/:codigo`):** sin sesión, 20 solicitudes por minuto, sin datos personales (D-066, D-074).
- **Comprobante:** PDF con código aleatorio de 16 caracteres, QR de verificación, acentos correctos y fecha DD/MM/AAAA; se guarda como archivo y se descarga con `Cache-Control: no-store`.
- **Reglas:**
  - solo con la convocatoria en Preparación o En curso (D-072);
  - registrar lo hace una persona (D-067), no es automático;
  - retirar no libera el cupo ni cambia la postulación (D-071) y la fecha es el momento del registro (D-073);
  - al pasar la convocatoria a Cerrada, las vigentes pasan a Finalizada con actor nulo (D-069);
  - al cancelar la convocatoria, las vigentes pasan a Retirada con el motivo «Convocatoria cancelada», en la misma transacción y con auditoría (D-075); al suspenderla siguen vigentes;
  - no se cambia una decisión de admisión con matrícula Vigente o Finalizada; con la Retirada sí, y se conserva su historial (D-070).
- **Verificado:** `pnpm build` correcto y 183 pruebas con Jest ejecutadas con `PRUEBAS_BD=true` (incluyen las de integración contra PostgreSQL local).
- **Pendiente menor:** una ejecución fallida de las pruebas de integración dejó restos en la base local; se limpiaron y la limpieza actual funciona.

### Cursos, módulos y asignaturas (fase A) — 01/12/2026
- **Migraciones `cursos_modulos_asignaturas` y `cursos_nombre_unico_sin_mayusculas`:**
  - tablas `cursos` (1:1 con la convocatoria, D-076), `modulos_curso` y `asignaturas`; todas las claves foráneas con RESTRICT;
  - la migración crea un curso por cada convocatoria existente, con su nombre y descripción (D-078);
  - clave foránea compuesta `(modulo_id, curso_id)` en las asignaturas: el módulo debe ser del mismo curso (§19.6);
  - CHECK de nombre no vacío y nombres únicos dentro del curso sin distinguir mayúsculas, con índices sobre `lower(nombre)` (D-081).
- **Estado derivado (D-077):** no se guarda; sale del estado de la convocatoria. El curso nace con la convocatoria y se duplica con ella (D-079, la copia no lleva fechas, estudiantes ni tutores).
- **Rutas:** `/cursos` (lista, detalle, edición, crear módulos y asignaturas), `/modulos/:id` y `/asignaturas/:id` (editar y quitar) para administrador (global) y coordinador (sus programas; fuera de alcance, 404), y `/mi-curso` para el estudiante con matrícula Vigente (D-082). Detalle en [[API y endpoints]].
- **Reglas de edición (D-080):** libre en Borrador, Programada, Abierta y Preparación; En curso solo permite crear y editar nombre, descripción y orden (no quitar ni mover); Cerrada, Cancelada y Suspendida, solo consulta. Quitar un módulo con asignaturas es 409 (D-081). Cada cambio queda en la auditoría.
- **Mejoras tras la revisión:**
  - bloqueo `FOR SHARE` de la convocatoria al editar la estructura, para que no cambie de estado (`cambiarEstado`) a mitad de la operación;
  - la copia al duplicar no pierde ningún módulo: lee la estructura de origen con una lectura consistente;
  - un nombre en blanco responde 400 (`nombre-vacio`) en lugar de llegar a la base;
  - la unicidad de nombres ya no distingue mayúsculas.
- **Verificado:** `pnpm build` correcto y 249 pruebas con Jest ejecutadas con `PRUEBAS_BD=true` (con las de integración contra PostgreSQL local); el seed es idempotente y no quedan restos en la base.
- **Pendientes de decisión (sección E de [[Decisiones pendientes]]):** estructura con la convocatoria Suspendida, ediciones permitidas con el curso En curso y edición del nombre y descripción según el estado. Provisionalmente se aplicó lo más restrictivo.

**Siguiente módulo (propuesta, por confirmar con el usuario):** fase B, asignaciones de tutores a cursos y asignaturas. Antes hay que decidir los pendientes C y D (quién asigna y reasigna, alcance tutor-curso frente a tutor-asignatura, tutor y estudiante) y los tres nuevos de D-080 y D-078.

**Pendiente:** autorización por asignación de tutores, asignaciones de tutores (requieren cursos y asignaturas), fotografía de perfil (requiere el módulo de archivos), la pantalla de consulta de la auditoría y los módulos de negocio.

## Promedio final, reporte final, riesgo y retención — 07/12/2026
> [!info] Estado de esta nota
> Las secciones de arriba llegan hasta la fase A de cursos (01/12/2026); el resto de los módulos está en el README del backend y en las decisiones. Esta sección recoge lo añadido el 07/12/2026. D-387, D-389, D-391…D-394 las definió el usuario; el resto (D-388, D-390, D-395…D-424) es provisional.

- **Promedio final y reporte final (f9c518e; D-387, D-388, D-418…D-420):** promedio simple de las notas finales publicadas y curso aprobado solo si todas las asignaturas llegan a 70 (`calificaciones/reglas.ts`). `GET /mi-curso/calificaciones/:matriculaId/reporte-final` genera el PDF (`calificaciones/reporte-final.ts`) para el propio estudiante: sin guardarse, `no-store`, 10 por minuto, 404 si la matrícula es ajena o retirada y 409 si aún no está disponible. El reporte «Calificaciones» añade «Resultado del curso» (administración; el tutor ve «No disponible»).
- **Riesgo académico (28ce563, e721717; D-389…D-399, D-415…D-417, D-421…D-424):** módulo `riesgo` (`riesgo/recalcular.ts`, `riesgo/datos.ts`) y lectura en `seguimiento` (`riesgo.ts`, `riesgo-vista.ts`). Criterios «v1-puntos-alcanzables» por asignatura; el curso toma el peor nivel. Se recalcula en la misma transacción que publica o cambia notas; historial de solo inserción (fila nueva solo si cambia el nivel, los indicadores o la versión); `matriculas.riesgo_actual_id` apunta a la evaluación vigente. Avisos de subida a Alto (estudiante, tutores y coordinación) sin repetirse (D-423). Reporte «Riesgos» exportable y recuentos por nivel en el panel. Las rutas que califican o ajustan bloquean las matrículas antes de la entrega para evitar interbloqueos (probado con concurrencia real).
- **Migraciones nuevas:** `notificaciones_riesgo_alto`, `riesgo_v1_puntos_alcanzables`, `matricula_inmutable_riesgo_acotado` (acota el disparador de matrícula inmutable) y `retencion_datos`.
- **Comando `pnpm recalcular-riesgo` (D-422):** carga inicial del riesgo de las matrículas vigentes y finalizadas; repetible y sin enviar avisos. Se ejecuta compilado (`pnpm build` antes). **Orden al desplegar: migrar → `pnpm recalcular-riesgo` → levantar la API**; sin la carga inicial no hay evaluación previa y no se enviarían avisos.
- **Retención (9d96406; D-394, D-400…D-414):** módulo `retencion` con `GET` y `PUT /retencion` (con versión), `GET /retencion/previsualizacion` (sin efectos aunque esté apagada), `GET /retencion/:id/anonimizacion` y `POST /retencion/:id/anonimizar`. Viene apagada y sin plazos. Tarea diaria con reclamo atómico, lotes de 200 y tope de 5000 filas por tipo; borra sesiones, enlaces de cuenta y notificaciones viejas, documentos de postulaciones sin matrícula y archivos sueltos; anonimiza cuentas elegibles (D-405). Se conservan siempre matrícula, notas, entregas, comprobante y auditoría; la auditoría no se purga en v1 (D-409). Acciones de auditoría nuevas: `retencion.configuracion_actualizada`, `retencion.ejecutada`, `postulacion.documentos_eliminados_retencion` y `usuario.anonimizado`.
- **Comando `pnpm escenario-demo` (526c1ec):** crea un escenario reproducible e idempotente (curso «Demostración · curso finalizado» y «Demostración · riesgo en curso») a través de los servicios de la aplicación; se niega en producción. Ver el README del backend.
- **Acceso con el curso Finalizado (890c555):** la situación de la sesión cuenta matrículas vigentes y finalizadas (D-094, D-100).
- **Verificado:** pruebas de integración en `seguimiento.integracion.spec.ts`, `retencion.integracion.spec.ts` y `escenario-demo.integracion.spec.ts`; los conteos de la última suite completa están en los informes de los commits (1316 con base de datos tras el riesgo).

## Ronda de cierre — 08/12/2026
Decisiones D-425…D-432 (confirmadas por el usuario el 08/12/2026). Commits d11715c y dc19286.
- **«Mi perfil» (D-425):** `usuarios/mi-cuenta/`. `GET` y `PUT /mi-cuenta` (teléfono, fecha de nacimiento no futura, dirección) y `/mi-cuenta/contactos-emergencia` (máximo 3, `FOR UPDATE` sobre la cuenta; ajeno → 404). La persona sale siempre de la sesión. Auditoría `usuario.perfil_actualizado` y `usuario.contacto_emergencia_*` con los nombres de los campos, nunca los valores.
- **Aviso al cerrar la convocatoria (D-426):** migración `20261208100000_notificaciones_convocatoria_cerrada`. `convocatorias.service.ts` `sincronizar()` (cada minuto) emite, en la misma transacción del cambio Abierta → Preparación, un aviso por postulación en borrador, recibida, en revisión o pendiente de corrección (`claveEvento` `convocatoria.cerrada:{postulacionId}`). El catálogo admite `cuerpoDe(datos)` para variar el texto.
- **Reasignar coordinador (D-429):** `POST /asignaciones-coordinador/:id/reasignar` (solo administrador), `ReasignarCoordinadorDto` con motivo obligatorio (§2.5). Exige programa activo y asignación vigente; finaliza la anterior con ese motivo y crea la nueva en una transacción; auditoría `programa.coordinador_reasignado`.
- **Cuentas protegidas (D-427, D-428):** `pnpm restablecer-contrasena-protegida --correo …` (compilado). Pide la contraseña sin eco en terminal o la lee por la entrada estándar; aplica la política, guarda con Argon2id, verifica el correo si faltaba, anula los enlaces pendientes y revoca las sesiones, sin registro interno (§2.9). `crear-administrador` se niega con `maximo-cuentas-protegidas` si ya hay dos.
- **Verificado:** suite con BD 1404/1404 (92 suites) y `pnpm build`. Sin probar: el comando en una terminal interactiva real.

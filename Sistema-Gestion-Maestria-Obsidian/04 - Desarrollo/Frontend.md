# Frontend

Responsabilidad: pantallas y flujos en Next.js 16, React 19, TypeScript y Tailwind 4 con shadcn/ui.

Está en `apps/frontend`. Nació del boceto de v0 y conserva su identidad visual. La carpeta del boceto (`Boceto de fronted/`) y su zip se retiraron del repositorio el 24/11/2026 por decisión del equipo; siguen en el historial de git (por ejemplo, en el commit `813d12f`). Detalle de la Fase 1 en [[Informe Fase 1]].

## Comandos
Se ejecutan desde `apps/frontend` con pnpm:

- `pnpm install`: instala las dependencias.
- `pnpm dev`: servidor de desarrollo. Abre la aplicación en **http://localhost:3000** (ver «Si los botones no responden en `pnpm dev`» más abajo).
- `pnpm typecheck`: comprobación de tipos.
- `pnpm test`: pruebas automáticas (Vitest).
- `pnpm build`: compilación de producción.

## Estructura
```
apps/frontend/
├── proxy.ts                  # protección de rutas por sesión y rol
├── app/
│   ├── (auth)/               # login y pantallas de acceso
│   ├── (public)/             # catálogo público
│   ├── (app)/                # aplicación con sesión (sidebar, encabezado)
│   │   └── [...ruta]/        # pantalla provisional de los módulos sin desarrollar
│   └── salir/                # limpia una sesión inválida
├── components/               # shell, paneles, tablas y componentes de UI
└── lib/
    ├── modules.ts            # registro único de rutas, roles y estado
    ├── access.ts             # control de acceso por rol y estado de la cuenta
    ├── navigation.ts         # menú de cada rol
    ├── auth/                 # contrato de autenticación y proveedor de demostración
    ├── config/               # marca institucional y valores de ejemplo
    ├── types.ts              # tipos del dominio (postulaciones y estudiantes separados)
    └── mock-data.ts          # datos de demostración
```

Una ruta nueva se registra en `lib/modules.ts` y, si tiene página propia, se crea su `page.tsx`. Las pruebas fallan si una página queda fuera del registro.

## Autenticación con el backend (Fase 2) — 30/11/2026
Si existe `AUTH_BACKEND_URL` (por ejemplo `http://localhost:3001/api/v1`, en `.env.local`), el inicio de sesión usa la API real y **el modo demostración se desactiva**.

- **Patrón BFF:** el navegador solo habla con Next. Las Server Actions y los componentes de servidor llaman a la API (`lib/auth/backend.ts`). Las Server Actions traen protección CSRF propia y el backend no queda expuesto al navegador.
- **Cookies `httpOnly` y SameSite=Lax:** `am_sesion` guarda el token opaco del backend y `am_rol` el rol activo, que siempre se valida contra los roles de la cuenta.
- **Dos niveles de comprobación:** `proxy.ts` hace solo una comprobación optimista, sin llamar a la API, como recomienda Next 16: que exista el token y que el rol pueda abrir la ruta. El layout `(app)` valida la sesión contra la API en cada petición (`leerSesion`, con `cache` de React). Si la sesión caducó o se revocó, `/salir` borra las cookies y lleva al login.
- **Cierre de sesión:** revoca la sesión en el backend y borra las cookies.
- **Límite de intentos por persona:** Next reenvía la IP del navegador (`X-Forwarded-For`) y el backend solo confía en ella si llega desde la propia máquina (`TRUST_PROXY`).
- **Puente temporal:** ya no existe. Con backend, la identidad, los roles, el estado y la situación vienen del backend (`lib/auth/backend.ts`). Los datos de ejemplo solo se usan en el modo demostración.
- **Para probar:** levanta el backend, ejecuta el seed con `SEED_CONTRASENA_DEMO` y entra con cualquier cuenta del seed y esa contraseña.
- **Verificado en el navegador (Chromium):**
  - contraseña incorrecta, cuenta desactivada y login correcto;
  - cookies no legibles desde JavaScript;
  - cambio de rol de coordinador a tutor, con sus datos;
  - una ruta de otro rol lleva a `/sin-acceso`;
  - una sesión revocada en la base expulsa al login en la siguiente navegación;
  - el cierre de sesión revoca la sesión en la base;
  - la postulante con matrícula entra en `/estudiante`.

## Postulaciones — 30/11/2026
- **`/postulante/postulaciones` (postulante):**
  - sus postulaciones con el estado de cada documento;
  - subir, reemplazar y quitar archivos mientras se puede;
  - enviar con confirmación, descartar el borrador y enviar la corrección;
  - muestra las observaciones del revisor y el historial.
- **`/postulaciones` (administrador y coordinador):**
  - tabla con búsqueda y filtros por estado y convocatoria;
  - panel con los datos enviados, la descarga de cada archivo, aprobar o rechazar con observación, pedir corrección eligiendo los documentos, validar, no admitir y el historial.
- **Catálogo:** «Postular» crea el borrador y lleva a completarlo; sin sesión, pide iniciar sesión.
- **Archivos:** se suben con una Server Action (límite de 21 MB en `next.config.mjs`) y se descargan por `/descargas/postulaciones/[id]/[archivoId]`, que reenvía la sesión al backend. El navegador nunca habla directamente con la API.
- **Con el backend,** «Mis postulaciones» está siempre disponible para el postulante, aunque esté vacía. Se quitó la insignia del menú «Postulaciones», que contaba datos de ejemplo.
- **Verificado en Chromium:**
  - Isabella postula desde el catálogo, sube tres documentos (un PDF falso se rechaza) y envía;
  - Marisol descarga, aprueba, rechaza con observación y pide corrección;
  - Isabella reemplaza el título y reenvía, y la postulación vuelve a En revisión.

## Convocatorias y catálogo público — 30/11/2026
- **`/convocatorias` (administrador y coordinador):**
  - tabla con búsqueda y filtros por estado y por programa;
  - diálogo de alta y edición: programa y período (solo los períodos activos asociados al programa), fechas de postulación y del curso (limitadas al período), cupos, días de revisión, descripción interna e información pública;
  - los campos que el estado ya no permite cambiar aparecen bloqueados;
  - panel lateral con los datos, los botones de estado según el rol (el coordinador no ve suspender ni cancelar) y los requisitos (agregar, marcar como obligatorio o con varios archivos, y quitar).
- **`/tipos-documento` (administrador):** catálogo con alta, edición y activar o desactivar. Ruta nueva registrada en `lib/modules.ts` y en la navegación.
- **`/catalogo` (público):** tarjetas con búsqueda y filtros por facultad, modalidad y estado; diálogo con los documentos que se piden. «Postular» crea el borrador y lleva a completarlo.
- **Código:** `lib/convocatorias/{tipos,api,actions}.ts` y `components/convocatorias/`.
- **Verificado en Chromium:**
  - el catálogo sin sesión;
  - como administrador: editar fechas, agregar un requisito y programar (pasó sola a Abierta porque la apertura ya había llegado);
  - como coordinadora: solo sus convocatorias, sin suspender ni cancelar, «sin acceso» a tipos de documento, y edición de su programa.

## Facultades, programas y períodos — 30/11/2026
- **`/facultades` (administrador):** tabla con búsqueda y filtro por estado, alta y edición, y activar o desactivar con motivo opcional. Si tiene programas activos, el backend lo impide y se muestra su mensaje.
- **`/programas` (administrador y coordinador):**
  - tabla con búsqueda y filtros por estado y por facultad;
  - diálogo de alta y edición con facultad, modalidad y duración (número y unidad);
  - panel lateral con los períodos (asociar o quitar) y la coordinación (asignar; suspender, reactivar o finalizar con motivo obligatorio; historial).
- **`/periodos` (administrador y coordinador):** fechas en DD/MM/AAAA; alta y edición con selector de fecha; desactivar exige motivo (D-043).
- **El coordinador** solo ve sus programas y los períodos activos de esos programas. Puede editar los datos de sus programas, con el código y la facultad bloqueados (D-045). `/periodos` pasó a estar disponible para él, como dice la Matriz de permisos.
- **Organización del código:**
  - `lib/api/servidor.ts`: la llamada común a la API con la sesión;
  - `lib/institucional/tipos.ts`: tipos y etiquetas que pueden usarse en el cliente, porque los componentes de cliente no pueden importar módulos que usan `next/headers`;
  - `lib/institucional/api.ts` y `lib/institucional/actions.ts`.
- **Verificado en Chromium:**
  - alta de facultad y rechazo al desactivar una con programas activos;
  - alta y desactivación de un período con motivo;
  - alta de un programa, asociación de un período, asignación y suspensión;
  - vista de lectura de la coordinadora y «sin acceso» a facultades.

## Cuentas institucionales y contraseñas — 30/11/2026
- **`/usuarios`:**
  - botón «Nueva cuenta» con un diálogo: datos de §2.7 y casillas de roles;
  - insignia «Activación pendiente» y acción «Reenviar activación» para las cuentas sin contraseña.
- **`/recuperar-contrasena`:** pide el correo y muestra siempre el mismo mensaje.
- **`/nueva-contrasena?token=…`:** ruta pública nueva. Crea la contraseña tanto para activar una cuenta como para recuperarla. Sin token, o con un token vencido, ofrece pedir otro enlace.
- **Las dos páginas son dinámicas** (`connection()`). En modo demostración, `/recuperar-contrasena` muestra la pantalla provisional y `/nueva-contrasena` redirige al login.
- **Nota de desarrollo:** al añadir Server Actions a un archivo `"use server"` existente con `pnpm dev` en marcha, Next puede fallar con «reading 'apply'». Se arregla reiniciando `pnpm dev`.
- **Verificado en Chromium:** alta desde el diálogo, correo duplicado, reenvío, activación desde Mailpit, login, «¿Olvidaste tu contraseña?», recuperación y login con la contraseña nueva (la vieja ya no entra).

## Registro de postulantes y verificación del correo — 30/11/2026
- **`/registro`:** formulario con nombres, apellidos, identificación (cédula o pasaporte), correo, teléfono y contraseña con confirmación.
  - Si hay un error se conservan los datos escritos, salvo la contraseña.
  - Al terminar aparece «Revisa tu correo», con la opción de reenviar el correo.
  - Es una página dinámica (`connection()`): el modo backend se decide al ejecutar, no al compilar.
- **`/verificar-correo?token=…`:** la cuenta se confirma con un botón y no al abrir el enlace, porque algunos clientes de correo abren los enlaces solos y gastarían el token. Sin token, o con un token vencido, muestra el formulario para pedir otro enlace.
- **Login:** si la cuenta no confirmó su correo, ofrece «Reenviar el correo de confirmación».
- **Sin backend** (modo demostración), las dos rutas muestran la pantalla provisional.
- **Para probarlo:** regístrate en http://localhost:3000/registro y abre el correo en Mailpit (http://localhost:8025).
- **Verificado:** el flujo completo en Chromium, con datos ficticios (`.example`).

## Usuarios y roles (`/usuarios`) — 30/11/2026
- Pantalla del administrador con datos reales del backend:
  - búsqueda, filtro por estado y por rol, guardados en la URL;
  - paginación;
  - roles e insignias de «Protegida» y «(tú)»;
  - último acceso en DD/MM/AAAA HH:mm, hora de Guayaquil.
- Acciones:
  - «Editar roles», un diálogo con casillas. El rol de administrador queda bloqueado en las cuentas protegidas y en la propia.
  - «Desactivar cuenta», una confirmación con motivo opcional que queda en la auditoría.
  - «Reactivar cuenta».
- La API se llama desde Server Actions (`lib/usuarios/actions.ts` y `lib/usuarios/api.ts`). El backend decide los permisos y la interfaz muestra sus mensajes de error.
- En modo demostración muestra las cuentas de ejemplo en solo lectura.
- Verificado en Chromium:
  - edición de roles;
  - desactivación con motivo;
  - filtro «Desactivadas»;
  - bloqueo de desactivación en una cuenta protegida;
  - reactivación;
  - sin desborde a 390 px.

## Autenticación de demostración (Fase 1)
Se usa cuando `AUTH_BACKEND_URL` no está definida. Era el modo de la Fase 1, sin backend. El inicio de sesión usa un proveedor de demostración detrás de un contrato (`lib/auth/auth-service.ts`), de modo que el proveedor real se pueda cambiar después sin tocar las pantallas.

- Identifica la cuenta por correo y **no valida contraseñas**.
- Solo está activo en desarrollo. Con una compilación de producción local hay que activar `AUTH_DEMO=true` (ver `.env.example`). Sin esa variable no hay sesión posible.
- La cookie de sesión no está firmada: **nunca debe desplegarse**.
- La protección de rutas del frontend es experiencia de usuario. Los permisos reales se validan en el backend en una fase posterior.
- El cambio de rol solo aparece en cuentas con varios roles. Cambiar de **rol** (misma cuenta) no es lo mismo que cambiar de **cuenta**.

### Cambiar de cuenta durante las pruebas locales
Solo existe en el modo de demostración; fuera de él las cuentas de demostración no se listan y la acción no hace nada.

- **Menú de la cuenta (abajo a la izquierda):** «Cambiar de cuenta (demostración)» abre la lista de cuentas activas y entra con un clic, sin borrar cookies ni caché.
- **Pantalla de inicio de sesión:** cada cuenta de demostración tiene un botón para entrar con un clic. Con una sesión activa, `/login` se puede abrir, avisa de quién está dentro y permite continuar, cerrar sesión o elegir otra cuenta.
- **Cerrar sesión:** elimina la cookie de demostración y vuelve a `/login`.

### Otros controles del encabezado
- **Tema claro/oscuro:** el botón de tema también está en las pantallas de acceso. Su nombre accesible indica el tema activo y la acción; el tema elegido se conserva al navegar y al recargar.
- **Notificaciones:** con backend, la campana muestra el contador de no leídas, las cinco más recientes y «Ver todas» (`/notificaciones`). En modo demostración conserva el panel flotante con el título «Notificaciones», la etiqueta «Próximamente» y un mensaje; no cambia de ruta ni muestra contadores, y se cierra al pulsar de nuevo la campana, al pulsar fuera y con Escape.

### Si los botones no responden en `pnpm dev`
Solo ocurre en el servidor de desarrollo y tiene dos causas conocidas:

1. **La dirección con la que abres la aplicación.** Next 16 bloquea sus recursos de desarrollo (`/_next/*`, incluido el canal de recarga en caliente) cuando el origen no es `localhost`. El HTML llega igual, así que la página se ve y los enlaces y formularios funcionan (son HTML normal), pero React no llega a **hidratar** la página: los botones que dependen de JavaScript (tema, campana, menú de la cuenta) no responden. El aviso «Blocked cross-origin request to Next.js dev resource … from "192.168.x.x"» aparece en la **terminal donde corre `pnpm dev`**, no en la consola del navegador.
   - Solución: abre **http://localhost:3000**. `127.0.0.1` ya está permitido.
   - Para otra dirección (la URL «Network», un teléfono o un puerto reenviado) define `ALLOWED_DEV_ORIGINS` antes de arrancar `pnpm dev`, por ejemplo `ALLOWED_DEV_ORIGINS=192.168.*.*` (cada `*` cubre un segmento; el puerto no cuenta). Ver `.env.example`.
   - Comprobado el 24/11/2026 con Chromium: por `192.168.18.76:3000` sin la variable, la página se ve pero el tema y el menú no responden; con `ALLOWED_DEV_ORIGINS=192.168.*.*`, ambos responden.
   - Solo afecta a `pnpm dev`. La compilación de producción no tiene esta restricción.
2. **El indicador de desarrollo de Next** (la «N» flotante) se colocaba abajo a la izquierda y tapaba «Menú de la cuenta», así que el primer clic no lo abría, ni «Cambiar de cuenta» ni «Cerrar sesión». Ahora está abajo a la derecha. Solo existe en `pnpm dev`.

### Si `pnpm dev` o `pnpm build` se detienen con un aviso de seguridad
Next consulta los avisos de seguridad de npm y, si la versión instalada está afectada, detiene el comando (código de salida 1) para recomendar actualizar. Pasaba con 16.4.3. Desde el 24/11/2026 el proyecto usa **Next 16.4.5**, que no tiene avisos propios, y el aviso no ha vuelto a aparecer.
- Si vuelve a aparecer con una versión futura, repetir el comando permite continuar, pero lo correcto es actualizar Next.
- Si tienes un `pnpm dev` abierto desde antes de la actualización, **reinícialo**: sigue sirviendo la versión anterior y da errores 404.

Ver [[Informe para el equipo - Cierre Fase 1 y siguientes pasos]].

### Cuentas de demostración
Los correos usan el dominio reservado `.example`. Todas las cuentas están sin contraseña.

| Correo | Rol | Observación |
|---|---|---|
| rsalazar@posgrado.example | Administrador | Cuenta protegida |
| vandrade@posgrado.example | Administrador | Cuenta protegida |
| mherrera@posgrado.example | Coordinador | |
| frojas@posgrado.example | Coordinador | |
| jparedes@posgrado.example | Tutor y coordinador | Única cuenta con varios roles |
| lquishpe@posgrado.example | Tutor | |
| avillacis@posgrado.example | Tutor | |
| cbenitez@posgrado.example | Tutor | Cuenta desactivada: no puede ingresar |
| valeria.gutierrez@correo.example | Postulante/Estudiante | Con matrícula |
| isabella.chavez@correo.example | Postulante/Estudiante | Postulante sin matrícula |

## Admisiones y lista de espera — 30/11/2026
- **`/admisiones` (administrador y coordinador):**
  - selector de convocatoria del alcance del usuario (`?convocatoria=`) y resumen de cupos: totales, asignados, ofertas pendientes y disponibles;
  - pestañas «Por decidir», «Lista de espera» (posición y fecha de validación), «Ofertas» (estado y plazo) y «Admitidas»; tabla en escritorio y tarjetas en móvil;
  - diálogos para decidir (admitida, lista de espera o no admitida con motivo), ofrecer vacante (fecha límite; motivo de salto si no es el primero, D-053), anular oferta (motivo) y ver el historial de decisiones;
  - cambiar una decisión ya tomada solo se ofrece al administrador (D-056); pasar de la lista de espera a «No admitida» lo ofrece también al coordinador (D-057).
- **`/postulante/postulaciones`:** las ofertas pendientes aparecen arriba con su plazo y los botones «Aceptar vacante» y «Rechazar vacante», con confirmación. El texto avisa de que rechazar equivale a desistir (D-054).
- **Errores:** cada código 409/403 del backend tiene su mensaje en español (`lib/admisiones/tipos.ts`).
- **Código:** `lib/admisiones/{tipos,api,actions}.ts`, `components/admisiones/` y `tests/admisiones.test.ts`.
- **El selector de fecha de la oferta** va de mañana al día anterior al inicio del curso (D-063); el backend envía ese tope en `fechaLimiteMaxima`.
- **La revisión de postulaciones** ya no ofrece «No admitir» en las validadas: muestra un aviso con enlace a Admisiones.
- **Verificado el 30/11/2026:**
  - typecheck, 107 pruebas con Vitest y build;
  - en el navegador (Chromium con Playwright), el flujo completo: lista de espera → oferta → aceptar (Admitida) → cambio de decisión del administrador → nueva oferta → rechazar (No admitida);
  - los correos llegaron a Mailpit;
  - a 320 px, ni la vista del postulante ni `/admisiones` se desbordan a lo ancho;
  - sin errores en consola.
- **Arreglado durante la prueba:** la ficha de «Mis postulaciones» no se actualizaba al aceptar o rechazar una oferta; ahora se vuelve a montar cuando cambia el estado.
- **Sin verificar:**
  - el aviso de «Validada» en la revisión, porque no quedan postulaciones validadas en los datos locales;
  - el vencimiento automático de ofertas cada minuto.
- **Pendientes menores:**
  - al cerrar un diálogo tras una acción, el foco cae en `body`; conviene usar `finalFocus` hacia la pestaña o el encabezado;
  - el título del diálogo del postulante parpadea al cerrarse, porque `setConfirmar(null)` se ejecuta antes de que termine la animación;
  - al iniciar sesión con `next=/admisiones?convocatoria=…` se pierde la convocatoria y se abre la primera;
  - en un navegador en inglés, `<input type="date">` muestra MM/DD/AAAA; el texto de ayuda repite la fecha en DD/MM/AAAA;
  - las server actions comprueban cualquier rol de la cuenta y la página comprueba el rol activo; es el mismo patrón que en postulaciones y quien decide es el backend.

## Matrículas y verificación pública — 01/12/2026
- **`/matriculas` (administrador y coordinador):** registro de la matrícula desde las postulaciones admitidas de una convocatoria, lista con estado, descarga del comprobante PDF y retiro con motivo (diálogo de confirmación).
- **`/estudiante` («Mi matrícula»):** datos reales de la matrícula del estudiante y descarga de su comprobante.
- **`/verificar` y `/verificar/<código>` (públicas):** formulario de código y resultado con validez, estado, programa, convocatoria y fecha, sin datos personales (D-074). Solo es pública la ruta con un código de forma válida (`PREFIJOS_PUBLICOS` en `lib/modules.ts`).
- **Descargas:** `app/descargas/matriculas/[id]` y `app/descargas/mi-matricula/[id]` reenvían el PDF del backend.
- **Código:** `lib/matriculas/{tipos,api,actions}.ts`, `components/matriculas/` y pruebas en `tests/rutas.test.ts` y `tests/auth-backend.test.ts`.
- **Verificado el 01/12/2026:**
  - typecheck, 113 pruebas con Vitest y build;
  - en el navegador: la estudiante Valeria ve «Mi matrícula» con datos reales y descarga el PDF (200, `application/pdf`, `cache-control: private, no-store`; acentos y QR correctos);
  - verificación pública: código válido, «no encontrado» con un código inexistente y estado «Retirada» tras retirar;
  - el administrador registró y retiró una matrícula de prueba desde `/matriculas`;
  - el foco vuelve al botón que abrió el diálogo al cerrarlo;
  - sin desbordes a 320, 360 y 390 px;
  - tema oscuro correcto.
- **Pendientes menores:**
  - el solapamiento a 360 px del icono del menú lateral con «Buscar…» en la barra superior se corrigió el 02/12/2026 (commit 7cdc479).

## Cursos y «Mi curso» (fase A) — 01/12/2026
- **`/cursos` (administrador y coordinador):** lista real de cursos con su estado derivado (D-077).
- **`/cursos/<id>`:** detalle y estructura (módulos y asignaturas) con diálogos para crear, editar, mover y quitar. Los errores 409 (módulo con asignaturas, nombre repetido, estructura de solo lectura o bloqueada) salen traducidos en el diálogo. Con el curso En curso aparece el aviso de edición parcial y Quitar y Mover quedan deshabilitados (D-080).
- **«Mi curso» (`/estudiante`):** estructura real del curso de la matrícula Vigente (D-082), sin «docente» ni «créditos» (D-083).
- **Rutas con parámetro:** `/cursos/<id>` se admite con `RUTAS_CON_PARAMETRO` en `lib/modules.ts`, que solo acepta un segmento con formato de identificador; el acceso es el de la ruta base.
- **Código:** `lib/cursos/{tipos,api,actions}.ts` y pruebas en `tests/`.
- **Verificado en el navegador el 01/12/2026:**
  - el administrador ve la lista real de 4 cursos;
  - en un curso En preparación creó un módulo y una asignatura dentro; el 409 al quitar un módulo con asignaturas y el de nombre repetido con otras mayúsculas salen traducidos en el diálogo; movió la asignatura a directa, la quitó y quitó el módulo;
  - el foco vuelve al botón al cerrar el diálogo y, cuando el botón desaparece, al encabezado «Estructura del curso»;
  - en el curso En curso aparece el aviso de edición parcial y Quitar y Mover están deshabilitados;
  - sin desbordes a 320, 360 y 390 px;
  - el coordinador de otro programa solo ve su curso y recibe 404 en el de Gestión Pública;
  - Valeria ve en «Mi curso» la estructura real (módulo Fundamentos con 2 asignaturas y Estadística Básica directa) junto a su matrícula, y al abrir `/cursos/<id>` la envían a `/sin-acceso`.
- **Pendientes menores (resueltos el 02/12/2026):**
  - **Página 404 propia en español.** Hay dos:
    - `app/(app)/not-found.tsx`, dentro de la aplicación, con menú y cabecera. La usan las rutas desconocidas, porque caen en `(app)/[...ruta]`, y los registros inexistentes, como `/cursos/<id>`;
    - `app/not-found.tsx`, para las páginas públicas y de acceso que llaman a `notFound()`. Se pinta dentro del layout de su grupo y ofrece «Iniciar sesión» o «Volver al inicio», además de «Ver convocatorias».
  - **Cabecera a 360 px.** «Buscar…» usaba `w-full` y se desbordaba sobre el botón del menú lateral. Ahora se encoge (`min-w-0 flex-1`), y el separador vertical se centra y se oculta en móvil.
  - **Botón del menú lateral.** Su nombre accesible pasa de «Toggle Sidebar» a «Mostrar u ocultar el menú lateral».
  - **Aviso que sigue en desarrollo:** en la 404 de los grupos públicos, la consola muestra «Encountered a script tag…». Viene de next-themes y salía igual con la 404 por defecto de Next.

## Asignaciones de tutores (fase B del §9) — 02/12/2026
- **Decisiones:** D-084…D-101.
- **Backend:**
  - tabla `asignaciones_tutor` con CHECK, índices únicos parciales y una clave foránea compuesta asignatura–curso;
  - `src/cursos/{tutores.service,tutores.controller,alcance-tutor}.ts`;
  - finalización automática al cancelar la convocatoria y al quitar el rol de tutor;
  - quitar una asignatura que tiene asignaciones da 409.
- **Frontend:**
  - `components/cursos/tutores-curso.tsx`, dentro de `/cursos/[id]`. El administrador gestiona y el coordinador solo consulta;
  - `/tutor/cursos` y `/tutor/cursos/<id>`, que ahora es la ruta inicial del tutor. `/tutor` queda con un aviso;
  - tutores en «Mi curso»;
  - avisos antes de desactivar una cuenta o de quitarle el rol de tutor;
  - se retiró la figura del «tutor asignado» por estudiante (D-087): ya no está el diálogo, ni la columna, ni la ficha, ni la tarjeta de riesgo;
  - «Close» pasó a «Cerrar» en los diálogos.
- **Verificado en el navegador el 02/12/2026:**
  - el administrador asignó, suspendió, reactivó y finalizó una asignación, con motivo obligatorio. Vio el error de asignación repetida, el aviso de asignatura ya cubierta y el historial;
  - el coordinador solo consulta, sin botones y sin cargar `/usuarios`;
  - Villacís, en «Mis cursos» y en el detalle a 360 px, ve solo Redacción Académica como asignada y la lista de estudiantes. En `/cursos/<id>` lo envían a `/sin-acceso`;
  - Valeria ve a Quishpe como tutora del curso y a Villacís en Redacción Académica, con enlace `mailto`;
  - los avisos de quitar el rol y de desactivar muestran el número de asignaciones.
- **Sin verificar en el navegador:** más de 100 tutores activos, y un curso Finalizado o Suspendido visto por el tutor. Esto último está cubierto por pruebas.

## Grupos de estudiantes (§9.4) — 02/12/2026
- **Decisiones:** D-102…D-126, confirmadas por el usuario el 02/12/2026.
- **Backend:**
  - tablas `conjuntos_grupos`, `grupos` y `pertenencias_grupo`, con historial;
  - la capacidad, la regla de un grupo por conjunto y la matrícula vigente se garantizan en la base de datos;
  - el retiro de una matrícula cierra sus pertenencias;
  - módulo en `src/grupos/`.
- **Frontend:**
  - `/tutor/grupos` y `/tutor/grupos/<asignaturaId>`, con el enlace «Grupos» en cada asignatura de «Mis cursos»;
  - «Mis grupos» en «Mi curso», con la opción de unirse;
  - una sección «Grupos» de solo consulta en `/cursos/[id]`;
  - código en `lib/grupos/*` y `components/grupos/*`;
  - pruebas con respuestas reales del backend en `tests/fixtures/grupos-backend.ts`.
- **Verificado en el navegador el 02/12/2026:**
  - Villacís ve sus conjuntos. Movió a Valeria entre grupos con motivo y el aviso es neutro; borrar un grupo con historial se rechaza con mensaje.
  - Valeria se unió a un grupo del conjunto por inscripción tras la confirmación, a 360 y 390 px.
  - El coordinador ve la sección «Grupos» sin botones.
- **Sin verificar en el navegador:**
  - repartir, crear y borrar conjuntos, y abrir o cerrar la inscripción (cubierto por pruebas);
  - el curso Suspendido o Finalizado;
  - el tema oscuro.
- **Datos locales:** tras la prueba, Valeria quedó en el Grupo 2 del «ensayo final». Las pruebas de integración dejan 9 usuarios `…pruebas-grupos…` inactivos.

## Actividades y entregas, fase A (§10) — 02/12/2026
- **Decisiones:** D-131…D-159, confirmadas el 02/12/2026. La entrega que cuenta tras un cambio de grupo se resolvió con D-160.
- **Backend:**
  - `src/actividades/`: actividades con versiones, adjuntos y registro de disponibilidad;
  - entregas con intentos inmutables y una fotografía del grupo;
  - archivos por uso: PowerPoint sí y ZIP no en las entregas;
  - subida a disco temporal con guardias previas;
  - fecha y hora en America/Guayaquil (`src/comun/zona-horaria.ts`).
- **Frontend:**
  - tutor: `/tutor/actividades`, `/tutor/actividades/<asignatura>` y `/tutor/actividades/<asignatura>/<actividad>`;
  - estudiante: `/estudiante/actividades` y su detalle, y «Próximas entregas» reales en `/estudiante`;
  - administrador y coordinador: sección de consulta en `/cursos/[id]` y `/cursos/[id]/actividades/<actividad>`.
- **Subidas y descargas por manejadores de ruta:**
  - `app/subidas/**` y `app/descargas/**`, con el cuerpo reenviado en flujo;
  - `/subidas/` queda **fuera del proxy** (`proxy.ts`), porque Next recortaba en silencio los cuerpos de más de 10 MB; los manejadores comprueban ellos mismos sesión, rol, `Origin`, ids y tamaño.
- **Arreglo de un fallo que ya existía:** la subida de documentos de postulación pasaba por una acción de servidor y se recortaba a 10 MB. Ahora va por `/subidas/postulaciones/<postulacion>/<requisito>`.
- **Verificado en el navegador el 02/12/2026:**
  - Villacís creó y publicó la actividad grupal «Informe grupal de lectura».
  - Valeria entregó un PDF real desde el diálogo, a 360 px, con fotografía y quién cargó, y descargó el archivo.
  - El coordinador consulta y descarga, sin botones.
  - «Próximas entregas» muestra datos reales; corregido en la prueba, porque Valeria existe también en los datos de ejemplo.
- **Por curl contra el backend real:**
  - 15,7 MB pasan completos y 22 MB dan 413;
  - la subida sin `Origin` da 403;
  - el ZIP se rechaza.
- **Sin verificar:** una subida válida de postulación de unos 15 MB (el seed no tiene postulaciones en borrador), el tema oscuro y el foco con lector de pantalla.
- **Datos locales:** quedan las actividades «Ensayo de prueba HTTP» e «Informe grupal de lectura», con entregas de Valeria.

## Calificación de entregas, fase B (§10.6–§10.8) — 02/12/2026
Decisiones D-160…D-167; D-142…D-159 quedaron confirmadas.
- **Tutor:** en el diálogo de la entrega elige el intento que cuenta, pone la nota (0 a 100, con coma o punto y hasta 2 decimales) y la retroalimentación. También aplica penalizaciones en puntos con motivo, ajusta la nota de un integrante con justificación, sube hasta 5 archivos de retroalimentación y consulta el historial.
- **Lista de entregas:** muestra la nota de cada sujeto, el botón «Publicar calificaciones» y la opción «Sin entrega» (para uno o para todos los que faltan, tras el vencimiento).
- **«Entregas por revisar»** (`/tutor/entregas`) usa datos reales: entregas sin calificar o con un intento posterior al que cuenta. Se borró la bandeja de ejemplo.
- **Estudiante:** la tarjeta «Tu calificación» (nota, penalización, ajuste, retroalimentación y archivos) y la nota en la lista aparecen solo con las calificaciones publicadas.
- **Rutas nuevas:** `/descargas/calificaciones/[calificacionId]/[archivoId]` y `/subidas/entregas/[entregaId]/retroalimentacion`.
- **Verificado en el navegador** con el tutor y el estudiante: calificar, penalizar, subir un archivo (analizado con ClamAV), publicar, la vista del estudiante con su descarga y 360 px sin desbordamiento.
- **Sin verificar en el navegador:** ajustes grupales, «Sin entrega» y la consulta del administrador y del coordinador; están cubiertos por las pruebas de integración.

## Extensiones y reaperturas, fase C (§10.4–§10.5) — 03/12/2026
Decisiones D-168…D-180.
- **Tutor:** sección «Plazos y extensiones» en el detalle de la actividad (vencimiento original, plazo general vigente y solicitudes). Solicita extensión (solo estudiantes o grupos elegidos) o reapertura (para todos o elegidos) con nueva fecha y motivo; cancela sus pendientes. La lista de entregas muestra el plazo de cada sujeto con la marca «Extendido».
- **Coordinador y administrador:** bandeja `/solicitudes-plazo` («Extensiones y reaperturas»), filtrada por estado, para aprobar o rechazar (motivo obligatorio). Concesión directa desde `/cursos/[id]/actividades/[actividadId]`. Los botones dependen de los permisos que devuelve el backend (`puedeCancelar`, `puedeAprobar`, `puedeRechazar`).
- **Estudiante:** «Vence el» muestra su plazo efectivo, con la marca «Plazo extendido» y el vencimiento original; el motivo no se muestra (D-178).
- **Verificado en el navegador** (03/12/2026): solicitud del tutor, aprobación en la bandeja de la coordinadora, concesión directa, vista del estudiante del grupo extendido, validaciones del diálogo y 320 px sin desbordamiento.
- **Sin verificar en el navegador:** rechazo, cancelación, reapertura para todos, curso suspendido o finalizado (D-179) y el aviso de D-177; están cubiertos por las pruebas de integración.

## Evaluaciones en línea, fase A (§11) — 03/12/2026
Decisiones D-181…D-208.
- **Tutor:** `/tutor/evaluaciones` (por asignatura), banco de preguntas por asignatura (`/banco`: temas, preguntas cerradas con versiones, archivar y copiar de otra asignatura) y detalle de la evaluación (configuración, revisión D-196, desordenar D-206, preguntas con orden, puntos y obligatoria, publicar/retirar/borrar, intentos con nota automática provisional y detalle).
- **Estudiante:** `/estudiante/evaluaciones`, detalle con fechas e intentos, y rendición con temporizador sincronizado con el servidor, guardado al cambiar de pregunta, cada 20 s, a 10 s del final y al ocultar la pestaña; navegación libre o secuencial (D-191, D-208) y diálogo de envío. La revisión posterior muestra solo lo configurado (D-196, D-205).
- **Gestión:** `/cursos/[id]/evaluaciones` en solo lectura.
- **Verificado en el navegador** (03/12/2026): banco, creación y publicación, dos intentos de la estudiante (aciertos al enviar, correctas solo al agotar intentos), nota automática, vista del tutor y 390 px sin desbordamiento.
- **Sin verificar en el navegador:** navegación secuencial, cierre por tiempo, copiar preguntas, versiones, retirar y borrar, y la consulta de gestión; están cubiertos por pruebas.

## Evaluaciones en línea, fase B (§11) — 04/12/2026
Decisiones D-209…D-232 (D-224…D-232 confirmadas por el usuario el 07/12/2026).
- **Bandeja «Por revisar»** (`/tutor/por-revisar`, D-220, D-225): actividades y evaluaciones con filtro `?tipo=`; los «sin rendir» se agrupan por evaluación (D-226) y cada tarjeta abre el último intento. `/tutor/entregas` redirige (en `next.config.mjs`).
- **Banco:** preguntas de respuesta corta y larga con adjuntos permitidos (formatos, tamaño, cantidad) y respuesta modelo.
- **Rendición:** texto con contador y guardado 2 s después de escribir (D-228); adjuntos uno por petición por `/subidas/evaluaciones/…` (fuera del proxy de Next), quitar con confirmación (D-229); sin enviar ni navegar con una subida en curso.
- **Tutor:** revisión pregunta por pregunta en la página del intento (puntos con coma o punto, comentario, motivo cuando corresponde D-199/D-223/D-227, historial); sección «Estudiantes y calificaciones» en el detalle de la evaluación (D-224): intento que cuenta, retroalimentación con hasta 5 archivos, «No rendida» y publicación con confirmación (D-230).
- **Gestión:** la misma sección en solo lectura (D-231), sin el historial de cada calificación.
- **Estudiante:** «Tu calificación» con nota, retroalimentación y archivos, y en el intento solo los campos que envía el backend (D-232).
- **Verificado en el navegador** (04/12/2026, Chromium): bandeja y redirección, ajuste de una cerrada con motivo, calificar con retroalimentación y archivo (con ClamAV), publicar, vista y descarga de la estudiante; abierta creada en el banco, rendida con texto (emoji incluido) y PDF adjunto, enviada, revisada por la tutora desde la bandeja con descarga del adjunto; 320 px sin desbordamiento en las 9 pantallas nuevas o cambiadas; tema oscuro.
- **Sin verificar en el navegador:** «No rendida», cambios tras publicar con motivo, quitar archivos, navegación secuencial con abiertas, cierre por tiempo con subida en curso y la vista de gestión; están cubiertos por pruebas o por la revisión del código.

## Evaluaciones en línea, fases C y D (§11) — 05/12/2026
Decisiones D-233…D-261 (confirmadas el 07/12/2026). Con esto §11 queda completo.
- **Fase C:** grupos de preguntas al azar en el editor (por tema o elegidas, mezclados con fijas, nombre editable; «Salen N de M · X pts c/u»); sorteo por intento; sección «Estadísticas» (resumen con aprobados ≥ 70, más errores y más aciertos) para tutor y gestión; etiqueta «Al azar · grupo» en la revisión.
- **Fase D:** sección «Plazos» (reapertura, extensión y «Más tiempo», con el patrón de §10 fase C; aprueba coordinación/administración en /solicitudes-plazo); invalidar con confirmación y motivo, solo lectura posterior y «Crear evaluación sustituta» precargada; el estudiante ve «Plazo extendido», el cierre original, el tiempo adicional y el aviso de invalidación (sin motivos de extensión, D-178).
- **Verificado en el navegador** (05/12/2026): estadísticas de una evaluación publicada; grupo al azar creado, publicado y rendido (2 de 3 preguntas a 5 pts) con la etiqueta en la revisión; extensión pedida por la tutora, aprobada por el administrador, vista por la estudiante y bloqueando la publicación; invalidación (foco al título del diálogo) y sustituta enlazada; aviso de invalidación para la estudiante.
- **Sin verificar en el navegador:** «Más tiempo» con un intento en curso, reapertura para todos, estadísticas de gestión y 320 px de las pantallas de plazos; cubiertos por pruebas y revisión.

## Calificaciones y ponderaciones (módulo 12) — 05/12/2026
Decisiones D-262…D-277 (confirmadas por el usuario el 07/12/2026). Pendientes del Documento sin resolver: redistribución de puntos liberados (P1), promedio final del curso (P2, resuelto el 07/12/2026 con D-387), nota mínima por programa (P3, una sola función `notaMinimaPara`), papel del coordinador (P4: sin acceso) y recuperaciones (P5). El reporte PDF, aplazado entonces (D-270), se hizo el 07/12/2026 (D-420; ver «Promedio final, reporte final, riesgo y retención»).
- **Administración (/calificaciones):** «Plantillas» (editor con suma en vivo; activar solo si suman 100), «Planes por asignatura» (desde /cursos/[id], «Plan de calificación») y «Cierres por curso» (cerrar y publicar en lote). En el plan de cada asignatura: calificaciones provisionales, condiciones para cerrar, cerrar, reabrir con motivo, publicar (irreversible) e historial de versiones.
- **Tutor (/tutor/calificaciones):** plan por asignatura (plantilla, categorías con medidor, ponderar, editar y retirar, propuesta para la sustituta, aviso de puntos liberados), calificaciones provisionales e historial; solo lectura con la asignatura cerrada o publicada (D-166, D-274).
- **Estudiante (/estudiante/calificaciones):** notas finales publicadas con detalle por elemento; asignaturas pendientes de publicación; desde el 07/12/2026, promedio final y reporte PDF (ver abajo).
- **Revisión completa del módulo** (backend y frontend) hecha el 05/12/2026 y sus arreglos aplicados (commits acab350 y 933c371).
- **Verificado en el navegador** (05/12/2026): plantilla creada y activada por el administrador; plantilla asignada por la tutora; ponderación 60/40 con validación de categoría agotada; nota provisional exacta (80,50 × 0,6 + 87,50 × 0,4 = 83,30, «Aprueba»); condiciones de cierre bloqueando por «Por revisar» y plazos abiertos; vista de la estudiante con todo pendiente y el promedio sin calcular. Dos fallos encontrados y corregidos (aviso falso de solo lectura sin plan; categoría propuesta agotada).
- **Sin verificar en el navegador:** cerrar, reabrir y publicar de punta a punta (bloqueados por las condiciones de los datos locales) y el lote por curso; cubiertos por 50+ pruebas de integración (41 puntos del bloqueo D-166, carrera cerrar/calificar).

## Seguimiento académico y riesgos (módulo 13) — 06/12/2026
Decisiones D-278…D-289, D-306, D-307 (confirmadas por el usuario el 07/12/2026). Pendientes del Documento sin resolver: indicadores del panel ejecutivo (Pendientes D) y P2–P5.
- **Tutor (/tutor, «Mis estudiantes»):** lista real con filtros de curso y asignatura, indicadores factuales y «Solo con alertas»; detalle /tutor/estudiantes/[matriculaId] con indicadores, notas provisionales por asignatura, bitácora (contacto, seguimiento, observación; se anula con motivo, opcionalmente con reemplazo) y compromisos con historial y «Vencido».
- **Gestión (/estudiantes):** lista paginada con datos reales e indicadores; ficha de solo lectura; riesgo «Pendiente de definición institucional».
- **Estudiante (/estudiante):** «Mi seguimiento» con sus compromisos, contactos e indicadores; sin observaciones ni riesgo.
- **Panel (/dashboard):** solo conteos reales (matrículas vigentes, postulaciones en proceso, entregas por revisar, compromisos vencidos), recuentos de riesgo por nivel (D-421) y un aviso de que los indicadores institucionales siguen pendientes; sin datos de ejemplo. Búsqueda global limitada a navegación entre módulos. En modo demostración, /dashboard, /estudiantes y /tutor muestran la pantalla provisional.
- **Revisión completa del módulo** (backend y frontend) hecha y sus arreglos aplicados (af697f1, cda770d).
- **Verificado en el navegador** (06/12/2026): lista y detalle del tutor; contacto de tutoría (validación del medio, foco a «Bitácora») y compromiso creados; «Anular» solo en lo propio; «Mi seguimiento» de la estudiante sin autoría ni riesgo; panel con conteos reales. Corregidos dos fallos: los botones-enlace se anunciaban como botón (arreglo general en components/ui/button.tsx, 67 usos) y las notas del seguimiento salían con punto decimal.

## Notificaciones (módulo 14) — 06/12/2026
Decisiones D-290…D-305 (confirmadas por el usuario el 07/12/2026). Pendientes sin resolver: prioridad y «marcar todas» (B), recordatorios previos (C, tipo declarado e inactivo), proveedor de correo (Mailpit en local).
- **Hecho:** núcleo con outbox en la transacción, procesador y canal interno (a291a02); campana con contador por sondeo y bandeja /notificaciones (979ed0c); correo con reintentos e historial para administración, y admisiones migradas al catálogo (467281a).
- **Verificado en el navegador** (06/12/2026): invalidar una evaluación genera la notificación de la estudiante («Notificaciones, 1 sin leer»); al abrirla se marca leída, lleva a la evaluación y el contador vuelve a cero.

- **Hecho después:** configuración institucional y preferencias (fase D), avisos de §14.2 por bloques E1–E4 y revisión completa con sus arreglos (26bfc7e, dad6231; D-308, D-317…D-319).

## Archivos y documentos de convocatoria (módulo 15) — 06/12/2026
Decisiones D-309…D-316 y D-320…D-325 (confirmadas por el usuario el 07/12/2026). Retención y purga resueltas el 07/12/2026 (D-394, D-400…D-414): apagada por defecto. Sin resolver y fuera del módulo: proveedor de almacenamiento en producción (solo `ALMACENAMIENTO_TIPO=local`).
- **Backend:** capa `Almacenamiento` sustituible y descarga central `ArchivosService.abrir` (cuarentena 404, auditoría única D-313) en las 7 descargas (dad6231); documentos de convocatoria con versiones, archivo lógico, restauración y tope de 20 activos; catálogo público con los documentos dentro de la lista (9e80492, 26b45f4).
- **Frontend:** sección «Documentos de la convocatoria» en la ficha de gestión y bloque «Documentos» en el catálogo con descarga pública sin sesión (26b45f4).
- **Verificado en el navegador** (06/12/2026): subir, reemplazar (v2 con motivo, historial con v1), pasar a público con confirmación, archivar con motivo, ver archivados y restaurar; solo lectura en una convocatoria cancelada; catálogo sin sesión a 320 px con descarga de la versión vigente (adjunto, nosniff, no-store). Corregido de paso: la página del catálogo hacía una petición por convocatoria y agotaba el límite de 60/min.

## Auditoría (módulo 16) — 06/12/2026
Decisiones D-326…D-344 (confirmadas por el usuario el 07/12/2026). Retención resuelta el 07/12/2026 (D-394, D-400…D-414), apagada por defecto; la auditoría no se purga (D-409). Pendientes sin resolver: rendimiento (sin cifras), fiabilidad de la IP según el despliegue, coordinación y calificaciones (D-335), configuración §3 que aún no existe.
- **Backend:** cada evento guarda programa (sin FK) y agente de usuario; IP y agente desde el contexto de la petición (solo con actor); catálogo tipado de acciones; saneamiento de claves sensibles; TRUNCATE bloqueado; `admision.cupo_asignado` (4d66b0b). Consulta `GET /auditoria` con filtros y cursor, detalle y catálogo; coordinación limitada a sus programas, sin calificaciones ni IP (1731a24).
- **Frontend:** /auditoria con filtros por GET, tabla que pasa a tarjetas y «Más antiguos»; detalle /auditoria/<id> con tabla Campo | Anterior | Nuevo (b35b66f).
- **Verificado en el navegador** (06/12/2026): administración (todos los eventos, «IP informada», filtro por correo en mayúsculas, detalle con «Cambió»); coordinación (solo su programa, sin IP); `volver` externo ignorado; id inexistente → «No encontramos esta página»; 320 px sin desborde.

## Reportes y exportaciones (módulo 17) — 07/12/2026
Decisiones D-345…D-359 (confirmadas por el usuario el 07/12/2026). El promedio final (P2) y el riesgo se resolvieron después (07/12/2026) y el logotipo en los PDF, en el módulo 18. Siguen abiertos: coordinación en calificaciones (P4), nota mínima por programa (P3) y límites de exportación (§23).
- **Backend:** 15 reportes con alcance por rol (703010a, d3dffcd); exportación a Excel y PDF con identificación, auditoría `reporte.exportado`, límites y 10 por minuto por usuario (3fb651e).
- **Frontend:** /reportes por grupos y /reportes/<tipo> con filtros, tabla, paginación y botones de exportar (1a25083, 3fb651e); el estudiante ve enlaces a su comprobante y calificaciones.
- **Verificado en el navegador** (07/12/2026): administración (reportes con datos y descargas XLSX y PDF), coordinación (solo MES y MGP; calificaciones «No disponible»), tutora (sus estudiantes sin identificación; reportes de gestión 404/403), estudiante (enlaces; reportes de gestión sin acceso).

## Configuración institucional (módulo 18) — 07/12/2026
Decisiones D-360…D-377 (confirmadas por el usuario el 07/12/2026). D-374 = solo aviso. D-368 (colores institucionales, §3.3) decidida por el usuario y construida el 07/12/2026 (D-386, ver más abajo). El reporte final de §12.8 se habilitó el 07/12/2026 (D-388, D-420).
- **Backend:** fila única con versión (409), lectura pública limitada, logotipo PNG/JPG/SVG (ClamAV, firma de bytes, SVG con lista blanca estricta, sharp 0.35.6 con solo los cargadores PNG/JPEG/SVG, PNG ≤512 px), identidad en comprobante y reportes, lista de configuración inicial (808eb73).
- **Frontend:** marca configurable en login, catálogo, menú y título; /configuracion con vista previa del logotipo; /configuracion/inicial y avisos (dac8f8c).
- **Verificado en el navegador** (07/12/2026): validación accesible, guardado con «Última modificación», SVG con script rechazado, SVG válido convertido a PNG 512×512 y visible sin sesión en el login, retirar logotipo (URL vieja 404), configuración inicial completa, coordinación sin acceso. Datos locales restaurados a «Precursus».

### Colores institucionales (D-368, D-386)
- **Backend:** columnas opcionales `color_principal` y `color_acento` (migración `20261207150000_institucion_colores`, CHECK `^#[0-9a-f]{6}$`), `PUT /administracion/institucion/colores` (con `version`; reemplazo completo, nulo = predeterminado), DTO `#rrggbb` guardado en minúsculas, 400 `contraste-insuficiente` si el principal da menos de 4,5:1 con blanco (`contraste.ts`), `colores` en la configuración pública y auditoría `institucion.tema_actualizado` / `institucion.tema_restaurado`.
- **Frontend:** `lib/institucion/tema.ts` (`generarCssTema`, contraste, regex), `components/institucion/estilo-tema.tsx` (un `<style>` en el `<body>` del layout raíz solo si hay colores; sobrescribe `--primary`, `--ring`, `--chart-1`, `--sidebar-primary`, `--sidebar-ring` y, con acento, `--accent` y `--sidebar-accent` en `:root` y `.dark` con `oklch(from …)`), y `seccion-colores.tsx` en `/configuracion` (selector + campo `#rrggbb`, vista previa, aviso de contraste, «Restablecer colores predeterminados»). `globals.css` no se modifica; `--primary-foreground` queda como está. El valor se valida por regex antes de entrar en el CSS.
- **Verificado en el navegador** (07/12/2026, ver más abajo).

## Promedio final, reporte final, riesgo y retención — 07/12/2026
Decisiones D-387, D-388, D-418…D-420 (promedio y reporte), D-389…D-399, D-415…D-417, D-421…D-424 (riesgo) y D-394, D-400…D-414 (retención). Solo D-387, D-389, D-391…D-394 las definió el usuario; el resto es provisional. Commits f9c518e, c515f10, e721717, 890c555, 4e3c3be.
- **Calificaciones del estudiante (/estudiante/calificaciones):** promedio final con dos decimales y «Aprobado» o «No aprobado» cuando todas las asignaturas tienen su cierre publicado; antes, «Disponible cuando se publiquen todas las asignaturas (n de m)». Botón de descarga del reporte final en PDF (ruta `app/descargas/mi-curso/[matriculaId]/reporte-final/route.ts`, que reenvía al backend).
- **Riesgo por rol** (`components/seguimiento/riesgo.tsx`, `lib/seguimiento/tipos.ts`): el estudiante ve su progreso en %, su nivel y un texto orientador, con el detalle por asignatura (D-392, D-416); gestión y tutor ven la columna y el filtro de nivel, la ficha y el detalle por asignatura (en «Mis estudiantes» y en /estudiantes). La coordinación ve el nivel con una explicación genérica y sin puntos (D-415, D-424). Ya no aparece «Pendiente de definición institucional» para el riesgo.
- **Panel (/dashboard):** recuentos por nivel de riesgo y enlace al reporte «Riesgos» (D-421). Las notificaciones incluyen el aviso de riesgo Alto.
- **Retención (/configuracion/retencion, solo administrador):** plazos por tipo de dato con la opción «Conservar» y valores sugeridos, interruptor de aplicación apagado por defecto con confirmación explícita al activarlo, vista previa de lo que se borraría hoy, resumen de la última ejecución y los límites de la anonimización (D-412). Errores 400 y 409 en español. Enlace desde /configuracion.
- **Anonimización por pedido (/usuarios):** diálogo «Anonimizar por pedido» con los impedimentos, el motivo y la confirmación escribiendo la identificación; insignia «Anonimizada» y sin opción de reactivar. En postulaciones se muestran los datos anonimizados y «Eliminado por la política de retención».
- **Acceso con el curso Finalizado (890c555):** el estudiante conserva «Mi curso» y «Calificaciones» cuando su matrícula pasa a Finalizada (D-094, D-100); se corrigió en el backend (`auth.service.ts`).
- **Demostración:** `pnpm escenario-demo` en el backend prepara los datos para ver todo lo anterior (ver [[Backend]] y [[Guion de demostracion]]).
- **Verificado en el navegador** (07/12/2026, con el escenario de demostración): Sebastián (90/80/62) con 77,33 No aprobado y PDF descargado; Paola Alto; la tutora filtra por Alto; la coordinación sin puntos; panel 1/1/3. Retención y anonimización: **verificación parcial** en el navegador; cubiertas por pruebas de integración y de frontend.
- **Pruebas:** frontend 753 en verde tras el riesgo (el último conteo de la retención está en el informe del commit 4e3c3be). <!-- RECUENTO -->

## Siguiente paso
Arreglos de la revisión completa del módulo 18. Con él quedan construidos los 18 módulos de §1.4; queda pendiente lo que depende de decisiones institucionales (ver «Decisiones pendientes») y lo que decide el usuario (push y merge a main).

## Producto reutilizable (marca blanca) — 07/12/2026
Decisiones D-378…D-385 (confirmadas el 07/12/2026). Ver [[Adaptación a otra institución]].
- **Región:** `lib/config/region.ts` (`NEXT_PUBLIC_ZONA_HORARIA`, `NEXT_PUBLIC_LOCALE`, `NEXT_PUBLIC_ETIQUETA_ZONA_HORARIA`); una prueba impide volver a escribir `America/Guayaquil` o `es-EC` fuera de ese archivo.
- **Backend:** zona única y validada (`TIME_ZONE`, `ETIQUETA_ZONA_HORARIA`), correos con la marca de la configuración institucional y `pnpm crear-administrador` para instalaciones nuevas.
- **Sesión con backend:** conserva el id del backend; `lib/mock-data` solo se usa en modo demostración.
- **Verificado en el navegador** (07/12/2026, backend real): inicio de sesión de la tutora, cursos y actividades cargados, «(hora de Ecuador)» en el formulario de actividad, título «· Precursus»; correo de recuperación en Mailpit con el pie de la unidad configurada. Suite backend 1266/1266 con BD; frontend 734/734, typecheck y build. <!-- RECUENTO -->
- **Sin verificar en el navegador:** cambiar de verdad la zona o la región (cubierto por pruebas con America/Bogota y Europe/Madrid) y la exportación PDF/XLSX con la etiqueta nueva (cubierta por `exportar.spec.ts`).

- **Colores verificados en el navegador** (07/12/2026, administrador): sin colores no se inyecta nada; un amarillo claro muestra «Contraste insuficiente» y no deja guardar; un verde (#1b5e20 con acento #a5d6a7) se guarda y se aplica en el tema claro y en el oscuro (botón verde claro con texto oscuro legible); «Restablecer» vuelve al tema predeterminado; la auditoría registra `institucion.tema_actualizado` y `institucion.tema_restaurado`; a 320 px sin desborde. Pulido tras la prueba: las muestras y la vista previa enseñan el tema predeterminado cuando no hay color y los botones ocupan el ancho en móvil.

## Ronda de cierre — 08/12/2026
Decisiones D-425…D-432 (confirmadas por el usuario el 08/12/2026). Commits d11715c y dc19286.
- **`/perfil` (todos los roles):** datos personales de solo lectura (nombres, identificación, correo) y formulario de teléfono, fecha de nacimiento y dirección; contactos de emergencia (hasta 3). El formulario no se remonta al guardar: conserva el foco y «Datos guardados.».
- **`/tutores` (administración y coordinación):** consulta de solo lectura sobre el reporte «Tutores» (D-430); las asignaciones se gestionan en el curso.
- **Reasignar coordinador:** botón en el panel del programa, solo con el programa activo; motivo obligatorio. Los botones del panel llevan el nombre del coordinador en su nombre accesible.
- **Notificaciones:** tipo «Cierre de la convocatoria»; «Documentos pendientes» se muestra sin interruptor (D-431).
- `next-env.d.ts` fuera del repositorio (D-432).
- **Verificado:** typecheck, 808/808 pruebas y build. **Navegador:** probado por el usuario el 08/12/2026.

## Rediseño «Mercurio líquido» — 09/12/2026

Rediseño visual completo pedido por el usuario (neofuturismo y liquid glass), con la skill impeccable y el trabajo repartido entre agentes. Rama `worktree-rediseno-neofuturismo`; decisiones D-433…D-442; sistema de diseño en `DESIGN.md` (raíz) y `.impeccable/design.json`; contrato y capturas en `.impeccable/`.

- **Base** (`app/globals.css`, `app/layout.tsx`): fondo perla / tinta azul profunda; cáusticas fijas derivadas de `--primary` y aguamarina; utilidades `vidrio` (solo capas superiores: banda «Lo siguiente», menús, diálogos), `esmerilado` (barra, tarjetas, campos) y `caustica`; radios `rounded-capa/tarjeta/capsula`; sombras con desplazamiento; Onest, Unbounded (cifras grandes y titulares públicos) y Geist Mono (códigos). Con `prefers-reduced-transparency` todo pasa a opaco.
- **Gota** (`components/ui/gota.tsx`): la selección fluye entre opciones (barra lateral, pestañas con `Tabs.Indicator`, segmentados, filtros en la URL con `components/filtros/segmentado-enlaces.tsx`); sin animar la primera medida; con `prefers-reduced-motion` salta.
- **Shell**: barra lateral flotante esmerilada, cabecera fija translúcida con cápsulas; migas sin ids crudos (`lib/migas.ts`).
- **Componentes**: toda la familia `components/ui`, `status-badge` y `stat-card`.
- **Pantallas**: banda «Lo siguiente» por rol (`components/siguiente/`, D-438), bandejas, configuración, cursos, rendición y páginas públicas (catálogo como tablero de convocatorias, D-440).
- **Verificación**: typecheck, Vitest (827/827) y capturas por fase en claro y oscuro a 1440 y 390 px.
- **Pendiente**: selector de fecha propio para garantizar DD/MM/AAAA (D-442); confirmar D-433…D-442.

## Portada pública — 10/12/2026
- **`/` sin sesión** muestra la portada (`app/(portada)/`); con sesión, `proxy.ts` sigue redirigiendo al panel del rol (D-443).
- **Secciones:** barra propia con la gota en la sección visible; portada con tarjetas de vidrio flotantes de las convocatorias reales; cifras animadas reales; institución con carrusel de programas; carrusel de convocatorias («Postular» y «Ver requisitos» del catálogo); recorrido interactivo de 7 pasos (clic, botones, teclado y scroll); testimonios con pausa; preguntas frecuentes; cierre y pie.
- **Contenido de muestra:** `lib/portada/contenido.ts` (sustituir al personalizar la institución). Lógica pura en `lib/portada/*` y `lib/convocatorias/plazo.ts` (compartido con el catálogo); componentes en `components/portada/`.
- **Accesibilidad:** carruseles con teclado y `aria-roledescription`, sin movimiento con `prefers-reduced-motion`, opaco con `prefers-reduced-transparency`, sin desbordes a 320 px.
- **Verificado:** typecheck, build, 858 pruebas (29 de la portada) y capturas en `.impeccable/review/portada/`.
- **Pendiente:** campos de presentación pública en la configuración institucional para reemplazar el contenido de muestra.

## Pantallas por módulo
Desde el 07/12/2026 todas las pantallas de los 18 módulos están desarrolladas y conectadas a la API. La pantalla provisional solo aparece en el modo demostración (sin backend) y en lo que sigue pendiente de decisión institucional (ver «Decisiones pendientes»). <!-- PENDIENTE-PERFIL-TUTORES -->

- Acceso: login, registro de postulantes, recuperación de contraseña y verificación de correo.
- Catálogo público de convocatorias.
- Administración institucional: datos, tema, facultades, programas, períodos y usuarios.
- Convocatorias, postulaciones y revisión documental.
- Admisiones y lista de espera.
- Matrículas y verificación pública del comprobante.
- Cursos, módulos, asignaturas y grupos.
- Actividades, entregas y evaluaciones en línea, con banco de preguntas.
- Calificaciones: planes, cierre y publicación.
- Notificaciones y preferencias.
- Reportes y auditoría.
- Riesgo académico por rol, promedio y reporte final del estudiante, retención de datos y anonimización.

Mantener estados de carga, error y vacío, tema claro y oscuro, y diseño adaptable. Reutilizar el sistema visual. Ocultar botones no sustituye la autorización en el backend.

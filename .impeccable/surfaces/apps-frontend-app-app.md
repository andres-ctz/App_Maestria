---
version: 1
slug: "apps-frontend-app-app"
primary_target: "apps/frontend/app/(app)"
related_targets: ["apps/frontend/components"]
---

# App autenticada (shell y pantallas por rol)

**Alcance y modo:** Operate. Las 57 pantallas de `app/(app)` para Administrador, Coordinador, Tutor y Postulante/Estudiante, más su shell (barra lateral, cabecera, menú de usuario). Las páginas públicas y de acceso tienen su propio brief (Persuade).

**Audiencia y tarea:** personal en computadora en jornadas largas (revisión documental, admisiones, calificación); postulantes y estudiantes en el celular (postular, corregir, entregar, rendir, ver notas). Cada pantalla deja claro qué falta y cuál es la siguiente acción.

**Restricciones:** color institucional configurable (D-386) manda sobre acentos, gota y acciones principales; contraste 4,5:1 también sobre vidrio; `prefers-reduced-transparency` → superficies opacas; `prefers-reduced-motion` → la gota salta sin estirarse; temas claro y oscuro; controles estándar de shadcn/base-ui.

**Momento memorable:** la gota de vidrio líquido que fluye hacia la sección, pestaña o filtro elegido.

## Direction contract

THESIS: La selección es una gota de vidrio líquido que fluye y se estira hacia el elemento elegido. Rechaza el panel de tarjetas blancas planas y el tablero oscuro de neón.

OWN-WORLD: Fondo perla (oscuro: tinta azul profunda) con cáusticas difusas teñidas del color institucional y aguamarina. Solo la capa superior es vidrio claro (desenfoque, saturación, borde especular); las inferiores son esmerilado casi opaco. Acciones, gota y foco en el color institucional con brillo especular. Estados en pastillas cápsula. Onest para todo el texto; Unbounded solo para cifras grandes; numerales tabulares.

STORY: Cada rol entra, lee «Lo siguiente» con su plazo, actúa con un clic y continúa en tablas densas y legibles.

FIRST VIEWPORT: Barra lateral esmerilada de 264 px con la gota en la sección activa; cabecera con búsqueda, tema, campana y avatar; banda «Lo siguiente» en vidrio claro con el plazo en Unbounded 64 px y la acción principal a la derecha; fila de cuatro indicadores; tabla densa con filtro segmentado y su gota.

FORM: Mercurio líquido, posición 5 de 7 en la lista propia. seed:28a29c62aee8f372. Interacción firma: la gota se estira y fluye entre elementos de navegación, pestañas y filtros segmentados en unos 240 ms con resorte suave. Gramática de movimiento: 150–250 ms, solo para cambios de estado; sin secuencias de carga.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

Raises: profundidad con rango (acetato); «Lo siguiente» con plazo a escala de número de puerta (señalética); cifras tabulares exactas (campo de datos); densidad real en tablas del personal (alta densidad).

**Composición elegida:** `.impeccable/mocks/decision/assigned.html`.

**Pendiente:** qué muestra «Lo siguiente» en cada rol y pantalla (se define por pantalla con datos reales; si no hay nada pendiente, la banda no se muestra).

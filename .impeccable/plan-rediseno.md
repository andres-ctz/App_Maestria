# Plan del rediseño «Mercurio líquido» (09/12/2026)

Rama `worktree-rediseno-neofuturismo` (desde `main`). Contrato: `.impeccable/surfaces/apps-frontend-app-app.md`. Boceto elegido: `.impeccable/mocks/decision/assigned.html`. Decisiones D-433…D-439 (provisionales).

## Reglas para todas las fases
- Sin «eyebrow» (texto pequeño sobre un título): «Lo siguiente» va dentro del propio título.
- Iconos lucide, nunca emojis.
- Vidrio claro solo en la capa superior (banda «Lo siguiente», dialog, sheet, popover, dropdown, select, tooltip, command); el resto, esmerilado casi opaco.
- Movimiento de 150–250 ms solo para cambios de estado; nada se anima al cargar.
- Un commit por paso; nunca `next-env.d.ts`.
- Cada paso lo cierra el `evaluador`: `pnpm typecheck`, `pnpm test`, `pnpm build` y `impeccable shot` en claro y oscuro a 1440 y 390/320 px.

## Fases
0. **Preparación** — línea base (typecheck OK, 808/808), PRODUCT.md, contrato y decisiones. ✔
1. **Base visual** — 1.1 tipografía (Onest, Unbounded, Geist Mono solo códigos); 1.2 tokens del mundo en `globals.css` (perla / tinta azul, superficies, bordes especulares, sombras con desplazamiento, radios, cáusticas desde `--primary`, superficies del navegador); 1.3 utilidades `vidrio`, `esmerilado`, `caustica` y variantes reduced-transparency / reduced-motion; 1.4 investigación de la técnica de la gota; 1.5 `components/ui/gota.tsx` con pruebas; 1.6 revisión.
2. **Shell** — barra lateral esmerilada flotante con la gota; cabecera en cápsulas; layout con cáusticas; page-header; revisión (teclado, Sheet móvil, modo icono, AUTH_DEMO intacto).
3. **Componentes ui** — acciones y estados (button, badge, toggle, toggle-group con gota, tabs con gota, switch, checkbox, progress); campos; superficies (card sin anidar, table densa, empty, skeleton, alert, chart); capas flotantes en vidrio; status-badge y stat-card; revisión.
4. **Pantallas por rol en lotes** — A paneles de inicio + banda «Lo siguiente» (D-438); B bandejas con tablas y filtros; C configuración y estructura; D cursos y aprendizaje; E recorrido del estudiante en el celular; F sistema (sin acceso, provisional, vacíos y carga). Revisión por lote.
5. **Páginas públicas (Persuade)** — brief y dirección propios dentro del mismo mundo, con aprobación del usuario; catálogo, login, registro y demás de `(auth)` y `(public)`.
6. **Cierre** — pulido (make-interfaces-feel-better, polish, harden); revisión final de impeccable (finish reviewer); DESIGN.md; Frontend.md, checklist y casos QA; CLAUDE.md (identidad visual).

## Riesgos
`backdrop-filter` en capas grandes con scroll en móviles; contraste del texto blanco sobre la gota con un color institucional al límite; pruebas de `tema.ts` (`tests/institucion.test.ts`); `sidebar.tsx` (Sheet móvil y modo icono); tarjetas anidadas en ~61 archivos; Unbounded ancha a 320 px.

# Fase 4 — pantallas por rol (instrucciones comunes)

Worktree: `/home/andres/Documents/ProyectoAppMaestria/App_Maestria/.claude/worktrees/rediseno-neofuturismo` (rama `worktree-rediseno-neofuturismo`). Frontend en `apps/frontend`.

## Lee antes de tocar nada
- Contrato: `.impeccable/surfaces/apps-frontend-app-app.md`; boceto elegido: `.impeccable/mocks/decision/assigned.html`; plan: `.impeccable/plan-rediseno.md`.
- Mínimo de calidad: `/home/andres/.claude/plugins/cache/impeccable/impeccable/4.13.1/skills/impeccable/reference/craft-floor.md` y `operate.md` (misma carpeta).
- Pulido: `/home/andres/.claude/plugins/synced/cd4cae91-7ab2-4abf-bea0-8b2b3e5f3565_3f5f154e-5518-4426-8c65-b120d9440c7f/ecc/skills/make-interfaces-feel-better/SKILL.md`.
- Lo ya hecho (fases 1–3, commits ba766ab, 7fd3987, 8ff2156): `app/globals.css` (tokens, `vidrio`, `esmerilado`, `caustica`, `rounded-capa/tarjeta/capsula`, `shadow-1/2/3`, `font-display`, `cifras`, variantes `sin-transparencia:` y `sin-movimiento:`), `components/ui/*` rediseñados (button, card, table, tabs y toggle-group con gota, campos, capas flotantes en vidrio), `components/status/status-badge.tsx`, `components/stat-card.tsx`, shell en `components/app-shell/*`.

## Qué hacer en cada pantalla de tu lote
- Que la pantalla use la familia ui rediseñada y los tokens: quita clases sueltas que contradigan el mundo (colores grises fijos, `bg-white`, `rounded-md` sueltos, sombras planas, bordes de un solo lado, tarjetas dentro de tarjetas, iconos en recuadros decorativos, emojis).
- Jerarquía Operate: título de página con `PageHeader`; datos primero; tablas densas; filtros con el segmentado (ToggleGroup con gota) cuando son pocas opciones excluyentes.
- Cifras con `cifras`/tabular; fechas DD/MM/AAAA (no cambies la lógica de formato, solo la presentación).
- Estados: vacío que enseña qué hacer, carga con esqueleto, error que dice qué pasó y cómo seguir.
- 320–390 px sin desbordes (tablas con scroll horizontal o lista apilada).
- No cambies textos funcionales, permisos, llamadas a la API ni lógica: solo presentación. Si ves un fallo funcional, anótalo y no lo arregles.

## Reglas de convivencia (hay tres implementadores a la vez en el mismo worktree)
- Toca SOLO los archivos de tu lote (sus `page.tsx`, `loading.tsx` y los componentes de dominio que usan esas páginas). Si un componente de dominio lo usan también páginas de otro lote, edítalo solo si figura en tu lote; si no, anótalo en tu informe.
- NO toques `app/globals.css`, `components/ui/*`, `components/app-shell/*`, `components/status/*`, `components/stat-card.tsx`, `lib/**`, `proxy.ts` ni pruebas ajenas. Si necesitas algo ahí, dilo en el informe.
- Los `<input type="date">` se arreglan después en una tarea aparte: no los toques.
- No hagas commits. No pares `pnpm dev` (:3000) ni el backend (:3001). No ejecutes `pnpm build` en `apps/frontend`.
- Verifica con `pnpm typecheck` y `pnpm test` en `apps/frontend` (había 814/814). Si una prueba falla por un archivo de otro lote, dilo y no lo toques.

## Capturas
- Lee `/home/andres/.claude/skills/playwright-cli/SKILL.md` y usa playwright-cli con `--browser=chromium` y una sesión con nombre PROPIO (`-s=<tu lote>`).
- Inicia sesión en http://localhost:3000/login con la contraseña de `SEED_CONTRASENA_DEMO` de `apps/backend/.env` (léela del archivo; NUNCA la escribas en respuestas ni archivos).
- Cuentas: `rsalazar@posgrado.example` (administrador), `mherrera@posgrado.example` (coordinadora), `lquishpe@posgrado.example` (tutora), `valeria.gutierrez@correo.example` (estudiante), `isabella.chavez@correo.example` (postulante).
- Captura cada pantalla de tu lote en claro y oscuro a 1440×900 y 390×844 en `.impeccable/review/fase4-<lote>/`. Mira las capturas (Read) y corrige lo que se vea mal antes de terminar.

## Informe
Archivos tocados, pantallas cubiertas, resultados exactos de typecheck/test, rutas de capturas, fallos funcionales vistos (sin arreglar) y lo que no pudiste verificar.

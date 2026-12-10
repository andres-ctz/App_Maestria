# Técnica de la gota (investigación, 09/12/2026)

**Recomendación:** CSS propio, sin GSAP ni View Transitions. Un componente `components/ui/gota.tsx`.

- **Tabs:** `Tabs.Indicator` de base-ui 1.5 (span con `--active-tab-left/right/top/bottom/width/height`, `data-activation-direction` left/right/up/down/none, `renderBeforeHydration` evita el parpadeo en SSR, ResizeObserver incluido). Darle la clase `gota` y mapear `--g-l: var(--active-tab-left)` etc. Quitar `data-active:bg-background` y la línea `after:` del trigger.
- **ToggleGroup y barra lateral:** base-ui no tiene indicador. `ContenedorGota` (position:relative, isolation:isolate) con un hook `useGota` que mide el activo (`offsetLeft/Top/Width/Height`) y escribe `--g-l/--g-r/--g-t/--g-b` y `data-dir` (fwd/back); ResizeObserver + MutationObserver sobre `data-active`, `aria-pressed`, `data-pressed`, `data-state`. Verificar en 1.5.0 qué atributo marca el Toggle pulsado.
- **Barra lateral:** `ContenedorGota` sobre `SidebarMenu` con selector `[data-active=true]`; quitar `data-active:bg-sidebar-accent` de `SidebarMenuButton`. Debe vivir en el layout persistente (si se remonta no hay transición). En el Sheet móvil, medir al abrir y no animar la primera medida.
- **Primera pintura:** no animar la primera medida (`data-listo` + `transition:none`); o script en línea como el de base-ui.

```css
.gota { position:absolute; left:var(--g-l); right:var(--g-r); top:var(--g-t); bottom:var(--g-b);
  border-radius:9999px; pointer-events:none; contain:layout paint;
  --resorte: cubic-bezier(.3,1.4,.5,1); --resorte: linear(0,.55 12%,.93 28%,1.04 42%,1.01 60%,1 100%);
  --d-rapido:120ms; --d-lento:240ms; }
.gota[data-dir=fwd]  { transition: right var(--d-rapido) var(--resorte), left var(--d-lento) var(--resorte); }
.gota[data-dir=back] { transition: left var(--d-rapido) var(--resorte), right var(--d-lento) var(--resorte); }
/* vertical: lo mismo con top/bottom */
@media (prefers-reduced-motion: reduce) { .gota { transition: opacity 120ms linear !important; } }
```

**Riesgos:** animar left/right provoca layout (acotar con `contain`, listas cortas); contraste del texto sobre `--primary` en oscuro; desactivar también el resorte con reduced-motion.

Fuentes: https://base-ui.com/react/components/tabs · https://developer.mozilla.org/en-US/docs/Web/CSS/easing-function/linear · `node_modules/@base-ui/react/tabs/indicator/`.

---
name: App Maestría
description: Gestión de cursos preparatorios de maestría en marca blanca, en el mundo «Mercurio líquido»: perla, vidrio y una gota de color institucional.
colors:
  primary: "oklch(0.38 0.12 262)"
  primary-foreground: "oklch(1 0 0)"
  ring: "oklch(0.55 0.12 262)"
  gota-fin: "oklch(0.28 0.12 262)"
  agua: "oklch(0.829 0.094 186)"
  accent: "oklch(0.925 0.025 258)"
  accent-foreground: "oklch(0.28 0.08 262)"
  background: "oklch(0.96 0.009 258)"
  foreground: "oklch(0.222 0.052 263)"
  card: "oklch(0.975 0.007 258)"
  muted: "oklch(0.935 0.012 258)"
  muted-foreground: "oklch(0.431 0.054 264)"
  secondary: "oklch(0.935 0.014 258)"
  border: "oklch(0.222 0.052 263 / 0.1)"
  input: "oklch(0.222 0.052 263 / 0.18)"
  superficie-vidrio: "oklch(1 0 0 / 0.58)"
  superficie-esmerilada: "oklch(0.95 0.014 258 / 0.92)"
  superficie-opaca: "oklch(0.975 0.007 258)"
  borde-especular: "oklch(1 0 0 / 0.85)"
  success: "oklch(0.56 0.13 155)"
  warning: "oklch(0.7 0.15 70)"
  destructive: "oklch(0.56 0.21 25)"
  tono-info-fondo: "#E3E9FA"
  tono-info-texto: "#23408E"
  tono-agua-fondo: "#E1F5F2"
  tono-agua-texto: "#0F6B61"
  tono-aviso-fondo: "#FCEBD6"
  tono-aviso-texto: "#8A4B0B"
  tono-exito-fondo: "#E2F3E6"
  tono-exito-texto: "#1E6B34"
  tono-peligro-fondo: "#FBE4E1"
  tono-peligro-texto: "#9B2A22"
typography:
  cifra-puerta:
    fontFamily: "Unbounded, Onest, ui-sans-serif, system-ui, sans-serif"
    fontSize: "4rem"
    fontWeight: 500
    lineHeight: 1
    fontFeature: "tnum"
  titular-vitrina:
    fontFamily: "Unbounded, Onest, ui-sans-serif, system-ui, sans-serif"
    fontSize: "3rem"
    fontWeight: 600
    lineHeight: 1.08
    letterSpacing: "-0.025em"
  cifra-indicador:
    fontFamily: "Unbounded, Onest, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 500
    lineHeight: 1
    fontFeature: "tnum"
  titulo-pagina:
    fontFamily: "Onest, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.375rem"
    fontWeight: 600
    lineHeight: "1.75rem"
    letterSpacing: "-0.01em"
  titulo-tarjeta:
    fontFamily: "Onest, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1.375
  cuerpo:
    fontFamily: "Onest, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.43
  etiqueta:
    fontFamily: "Onest, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    letterSpacing: "0.025em"
  codigo:
    fontFamily: "Geist Mono, ui-monospace, monospace"
    fontSize: "0.8125rem"
    fontWeight: 400
rounded:
  base: "12px"
  tarjeta: "22px"
  capa: "28px"
  capsula: "9999px"
spacing:
  campo-interno: "14px"
  tarjeta-sm: "16px"
  tarjeta: "20px"
  seccion: "24px"
  banda: "28px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    rounded: "{rounded.capsula}"
    padding: "0 16px"
    height: "36px"
  button-outline:
    backgroundColor: "{colors.superficie-esmerilada}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.capsula}"
    padding: "0 16px"
    height: "36px"
  button-outline-hover:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-foreground}"
  button-ghost-hover:
    backgroundColor: "{colors.muted}"
    textColor: "{colors.foreground}"
  input:
    backgroundColor: "{colors.superficie-esmerilada}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.capsula}"
    padding: "4px 14px"
    height: "36px"
  card:
    backgroundColor: "{colors.superficie-esmerilada}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.tarjeta}"
    padding: "{spacing.tarjeta}"
  banda-siguiente:
    backgroundColor: "{colors.superficie-vidrio}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.capa}"
    padding: "24px 28px"
  pastilla-estado-info:
    backgroundColor: "{colors.tono-info-fondo}"
    textColor: "{colors.tono-info-texto}"
    rounded: "{rounded.capsula}"
    padding: "2px 10px"
    height: "24px"
  segmentado:
    backgroundColor: "{colors.muted}"
    textColor: "{colors.muted-foreground}"
    rounded: "{rounded.capsula}"
    padding: "3px"
    height: "42px"
  gota:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    rounded: "{rounded.capsula}"
---

# Design System: App Maestría

## Overview

**Creative North Star: "Mercurio líquido"**

La selección es una gota de vidrio líquido que fluye y se estira hacia el elemento elegido. Todo lo demás se ordena alrededor de esa gota: un fondo perla (en oscuro, tinta azul profunda) con cáusticas difusas teñidas del color institucional y de aguamarina; superficies de trabajo esmeriladas, casi opacas; y una sola capa de vidrio claro por pantalla, reservada para lo que el usuario tiene que hacer a continuación. El resultado es un neofuturismo sereno: luminoso y con profundidad, pero legible durante jornadas largas de bandejas y tablas.

El sistema es de marca blanca. El color principal no es del producto, es de la institución: `lib/institucion/tema.ts` sobrescribe `--primary`, `--ring`, `--chart-1`, `--sidebar-primary`, `--sidebar-ring` y, si hay acento, `--accent` y `--sidebar-accent`. Por eso la gota, las acciones, el foco, la selección de texto, la primera y la tercera cáustica y la sombra de vidrio se definen como derivados relativos de `--primary` (`oklch(from var(--primary) …)`), nunca como valores fijos. El azul tinta que aparece en este documento es solo el valor por defecto («Precursus»).

Las páginas públicas (catálogo, acceso, registro, verificación) son la vitrina: el mismo mundo con más intensidad (cáusticas amplias, titular en Unbounded). Dentro de la app el mundo baja la voz para trabajar: esmerilado, tablas densas, cifras tabulares. Se rechazan el panel de tarjetas blancas planas y el tablero oscuro de neón.

**Key Characteristics:**
- Una gota líquida en el color institucional marca la selección en la barra lateral, las pestañas y los filtros segmentados.
- Tres materiales con rango: fondo con cáusticas, esmerilado casi opaco para trabajar, vidrio claro solo en la capa superior.
- Todo es cápsula o esquina muy redondeada: botones, campos, pastillas y gota a 9999 px; tarjetas a 22 px; capas a 28 px.
- Onest para todo el texto; Unbounded solo para cifras grandes y titulares de vitrina; numerales tabulares en cifras y tablas.
- Alternativa opaca y sin movimiento para `prefers-reduced-transparency` y `prefers-reduced-motion`.

## Colors

Perla fría y tinta azul, con un único color con voz (el institucional) y un aguamarina que solo aparece como luz.

### Primary
- **Tinta institucional** (`primary`; por defecto oklch(0.38 0.12 262), en oscuro oklch(0.72 0.12 262)): acciones principales, gota, casillas e interruptores, `accent-color` y cursor de texto. Configurable por institución con contraste mínimo 4,5:1 frente al texto blanco de los botones. En oscuro, `tema.ts` conserva el tono institucional y fija la claridad en 0.72.
- **Foco** (`ring`; derivado: claridad 0.55 en claro, 0.65 en oscuro, mismo tono y croma que `primary`): contorno de 2 px con 2 px de separación en todo elemento enfocable, y anillo de 3 px al 50 % en botones y campos.
- **Fondo de la gota** (`gota-fin`; derivado `oklch(from var(--primary) calc(l - 0.1) c h)`): la gota y el botón principal son un degradado vertical de `primary` a este tono más oscuro, para que el texto claro nunca quede sobre un tono más claro. En oscuro la gota líquida se profundiza (`l - 0.17` a `l - 0.25`) con texto casi blanco, y los botones suben (`l + 0.05`) con texto oscuro.

### Secondary
- **Aguamarina** (`agua`, oklch(0.829 0.094 186)): nunca es relleno de interfaz. Es luz: la segunda cáustica del fondo, el reflejo interior en la base de la gota, la serie 2 de los gráficos y el tono «agua» de las pastillas de estado («En revisión»).

### Neutral
- **Perla** (`background`, oklch(0.96 0.009 258); oscuro oklch(0.185 0.039 265)): fondo del cuerpo, bajo las cáusticas fijas.
- **Tinta** (`foreground`, oklch(0.222 0.052 263)): texto principal; todos los bordes y sombras del tema claro se tiñen de esta tinta, no de negro.
- **Tinta suave** (`muted-foreground`, oklch(0.431 0.054 264)): descripciones, encabezados de tabla, etiquetas de indicadores.
- **Esmerilado** (`superficie-esmerilada`, perla al 92 %): tarjetas, barra lateral, campos, botón de contorno, disparadores de la cabecera.
- **Vidrio** (`superficie-vidrio`, blanco al 58 %; oscuro tinta al 50 %): solo la capa superior (banda «Lo siguiente», diálogos, menús, popovers, tooltips, panel de acceso).
- **Opaca** (`superficie-opaca`): sustituto de vidrio y esmerilado cuando se pide menos transparencia o no hay `backdrop-filter`.
- **Borde especular** (blanco al 85 %; oscuro al 16 %): el filo de luz de 1 px de toda superficie de material, con un brillo interior de 1 px arriba.
- **Bordes de datos** (`border`, tinta al 10 %; `input`, tinta al 18 %): separadores de filas y contornos de campos.

### Semánticos y estados
- **Éxito / Aviso / Peligro** (`success`, `warning`, `destructive`, con `risk-low/medium/high` y `chart-3…5` alineados): texto de tendencia y riesgo. Sobre fondos claros el texto se oscurece mezclándolo con negro (22–28 %) para llegar a 4,5:1.
- **Pastillas de estado** (pares fondo/texto fijos `tono-*`): seis tonos (info, agua, aviso, éxito, peligro, neutro) medidos a ≥4,5:1 en claro y en oscuro. Son fijos a propósito: el significado de un estado no cambia con la marca de la institución.

### Named Rules
**The Institutional Voice Rule.** El color institucional manda sobre acentos, brillos y acciones principales. Todo lo que debe seguir a la marca se escribe relativo a `--primary`; un valor de color fijo en la gota, el foco, el botón principal o una cáustica es un error.

**The Water Is Light Rule.** El aguamarina nunca rellena un control ni un bloque de texto. Solo ilumina: cáustica, reflejo de la gota, serie de gráfico, pastilla «agua».

**The Fixed Meaning Rule.** Los estados (pastillas, riesgo, éxito, aviso, peligro) no derivan del color institucional y siempre llevan su etiqueta escrita; el color solo refuerza.

## Typography

**Display Font:** Unbounded (500, 600), con Onest y la pila sans del sistema de respaldo
**Body Font:** Onest (400, 500, 600), con ui-sans-serif y system-ui
**Label/Mono Font:** Geist Mono, solo para códigos e identificadores

**Character:** Onest es una grotesca cálida y muy legible que sostiene las tablas y los formularios; Unbounded, ancha y redonda, es la voz futurista y aparece solo donde una cifra tiene que leerse desde lejos.

### Hierarchy
- **Cifra de puerta** (Unbounded 500, 2.5rem en móvil, 2.75rem desde 420 px, 4rem en escritorio, interlineado 1, tabular): el plazo de la banda «Lo siguiente» y del tablero de convocatorias. Debajo, la unidad en 11 px, 500, mayúsculas con tracking amplio, máximo 10 rem de ancho.
- **Titular de vitrina** (Unbounded 600, 3rem a 3.75rem en escritorio, 1.08, tracking ajustado): solo páginas públicas (panel de acceso, catálogo, verificación).
- **Cifra de indicador** (Unbounded 500, 1.5rem, 1, tabular): el valor de cada tarjeta de indicador.
- **Título de página** (Onest 600, 1.375rem/1.75rem, −0.01em, `text-balance`): un `h1` por pantalla de la app, con descripción en 0.875rem tinta suave a un máximo de 42 rem.
- **Título de tarjeta** (Onest 600, 1rem; 0.875rem en tarjeta pequeña).
- **Cuerpo** (Onest 400, 0.875rem; 1rem en campos en móvil para evitar el zoom del sistema).
- **Etiqueta** (Onest 500, 0.75rem, tracking 0.025em): encabezados de tabla, en tinta suave, sin mayúsculas.
- **Código** (Geist Mono): cédulas, códigos de verificación, identificadores.

### Named Rules
**The Gate Number Rule.** Unbounded es para cifras que se leen como un número de puerta y para el titular de la vitrina. Nunca para títulos de página, de tarjeta ni para texto corrido dentro de la app.

**The Exact Figures Rule.** Toda cifra que se compara lleva numerales tabulares: celdas y encabezados de tabla los tienen por defecto, y la utilidad `cifras` los aplica fuera de ellas.

## Layout

La app es una barra lateral flotante más un lienzo. La barra lateral mide 18.5 rem (296 px; 18 rem en la hoja móvil; 3 rem colapsada a iconos) y flota esmerilada con esquinas de capa. La cabecera es pegajosa: un velo de fondo al 70 % con desenfoque que se desvanece hacia abajo por máscara, y a la derecha búsqueda en cápsula, campana, tema y avatar en disparadores redondos esmerilados de 40 px (44 px en móvil). Las migas aparecen desde `lg`.

El contenido principal es una columna con separación de 24 px entre bloques y relleno de 16 px (24 px a la derecha y abajo en escritorio). Orden canónico de una pantalla de inicio: encabezado de página con acciones a la derecha, banda «Lo siguiente» (si hay algo pendiente), fila de cuatro indicadores, y luego tablas o tarjetas. Las tarjetas tienen 20 px de relleno (16 px en tamaño pequeño). La banda «Lo siguiente» tiene 20 px de relleno en móvil y 28 × 24 px en escritorio, y reorganiza su rejilla: cifra y tarea en una fila desde 360 px; cifra, tarea y acción en tres columnas desde `md`; la acción ocupa todo el ancho en móvil con altura mínima de 44 px.

Las tablas del personal son densas: encabezado de 36 px, celdas de 12 × 8 px, sin saltos de línea, con desplazamiento horizontal propio. Las acciones táctiles en móvil llegan a 44 px. Todo funciona desde 320 px.

## Elevation & Depth

Sistema híbrido con rango: la profundidad se construye con material (transparencia, desenfoque y borde especular) y una escala corta de sombras teñidas de tinta, nunca negras.

1. **Fondo**: perla con tres elipses radiales fijas (cáusticas) en un pseudo-elemento sin filtro ni animación, para no repintar al desplazar. Las públicas usan cuatro elipses más amplias e intensas.
2. **Esmerilado** (capas inferiores): superficie al 92 %, borde especular de 1 px, brillo interior arriba, `sombra-1`.
3. **Vidrio** (capa superior): superficie al 58 %, `backdrop-filter: blur(22px) saturate(1.6)`, borde especular, brillo interior y `sombra-3` teñida del color institucional.

### Shadow Vocabulary
- **Sombra 1** (`0 1px 2px oklch(0.222 0.052 263 / 0.08), 0 4px 10px -6px oklch(0.222 0.052 263 / 0.18)`): esmerilado, botón de contorno y secundario.
- **Sombra 2** (`0 8px 22px -12px oklch(0.222 0.052 263 / 0.3)`): elevación intermedia.
- **Sombra 3** (`0 30px 60px -35px oklch(from var(--primary) 0.3 c h / 0.55)`): bajo el vidrio; lejana, difusa y del color institucional.
- **Sombra de acción** (`inset 0 1px 0 oklch(1 0 0 / 0.4), 0 8px 16px -10px oklch(from var(--primary) 0.3 c h / 0.85)`): botón principal; la gota usa la misma idea con un reflejo aguamarina interior en su base.

### Named Rules
**The One Glass Rule.** Solo la capa superior es vidrio claro. En una pantalla de trabajo, eso significa la banda «Lo siguiente» y lo que flota sobre ella (diálogos, menús, popovers). Tarjetas, tablas, barra lateral y campos son esmerilado.

**The Opaque Fallback Rule.** Con `prefers-reduced-transparency` o sin soporte de `backdrop-filter`, vidrio y esmerilado pasan a `superficie-opaca`. El contraste de 4,5:1 se cumple también sobre el material translúcido.

## Shapes

Lenguaje de cápsula y esquina amplia, en tres radios con nombre: **cápsula** (9999 px) para todo lo que se pulsa o se escribe (botones, campos, pastillas, segmentados, pestañas, elementos de la barra lateral, la gota); **tarjeta** (22 px) para tarjetas y sus imágenes; **capa** (28 px) para las superficies grandes (barra lateral, banda «Lo siguiente», hojas). El radio base de shadcn (12 px) queda para piezas menores heredadas. Los bordes son siempre de 1 px: especulares en el material, de tinta al 10 % entre filas. No hay esquinas rectas en superficies visibles salvo la variante de pestañas en línea.

## Components

### Buttons
Líquidos y confiados: la acción principal es una gota pequeña.
- **Shape:** cápsula (9999 px); 36 px de alto, 16 px de relleno horizontal; tamaños 24, 32 y 40 px; iconos de 16 px.
- **Primary:** degradado vertical de `primary` a `gota-fin` con texto `primary-foreground`, brillo interior y sombra de acción. Hover: `brightness(1.1)`; activo: `brightness(0.95)` y escala 0.97 (sin escala con movimiento reducido). Transición de 150 ms.
- **Outline:** esmerilado con borde `input` y `sombra-1`; hover en `accent`.
- **Secondary / Ghost / Destructive / Link:** secundario sobre `secondary` con sombra-1; fantasma sin fondo hasta el hover (`muted`); destructivo como velo rojo al 10 % con texto oscurecido; enlace subrayado al hover.
- **Focus:** borde `ring` más anillo de 3 px al 50 %.
- Un enlace con aspecto de botón sigue siendo enlace (no recibe `role="button"`).

### Chips (pastillas de estado)
- **Style:** cápsula de 24 px de alto, 10 px de relleno, 0.75rem en 600, sin borde visible; pares fondo/texto fijos por tono.
- **State:** seis tonos con significado fijo. Postulación: Borrador (neutro), Recibida (info), En revisión (agua), Pendiente de corrección y En lista de espera (aviso), Validada y Admitida (éxito), No admitida (peligro).

### Cards / Containers
- **Corner Style:** 22 px.
- **Background:** esmerilado con borde especular y brillo interior.
- **Shadow Strategy:** sombra 1 (ver Elevation & Depth).
- **Internal Padding:** 20 px (16 px en tamaño pequeño); el pie de tarjeta es continuo con el cuerpo, sin franja de color.
- **Tarjeta de indicador:** etiqueta de 13 px en tinta suave con icono de 16 px a la derecha, cifra en Unbounded, una línea de contexto de 12 px; tendencia en verde o rojo oscurecidos. Todo alineado a la izquierda, en filas de cuatro.

### Inputs / Fields
- **Style:** cápsula de 36 px, esmerilado, borde `input`, sombra interior leve, 14 px de relleno horizontal.
- **Focus:** borde `ring` y anillo de 3 px al 50 %.
- **Error / Disabled:** borde `destructive` con anillo rojo al 20 %; deshabilitado al 50 % de opacidad.

### Navigation
- **Barra lateral:** flotante, esmerilada, esquina de capa. Grupos con etiqueta pequeña en tinta suave; elementos en cápsula de 14 px de texto con icono de 16 px. Hover en `sidebar-accent`; el activo no tiene fondo propio: lo marca **una sola gota** que recorre todos los grupos en eje vertical, con texto en `gota-texto`. El emblema por defecto es una esfera radial derivada de `primary` (o el logotipo de la institución).
- **Pestañas y filtros segmentados:** riel en cápsula con fondo de tinta al 6 % y 3 px de relleno; opciones de 36 px en 0.875rem 500, tinta suave, que pasan a `gota-texto` cuando la gota está debajo. Los filtros que viven en la URL son enlaces reales con `aria-current="page"`.
- **Móvil:** la barra lateral pasa a una hoja esmerilada de 18 rem.

### La gota (componente firma)
Un elemento absoluto en cápsula, bajo el contenido de su contenedor, con un degradado vertical de `gota-liquido-inicio` a `gota-liquido-fin`, brillo especular arriba (una franja de 6 px que no toca el texto), reflejo aguamarina interior en la base y sombra teñida del color institucional. Se mide con las variables `--g-l/--g-r/--g-t/--g-b` (márgenes a cada borde del contenedor). Al moverse, el borde delantero llega en 120 ms y el trasero en 240 ms con un resorte suave (`linear(0, 0.55 12%, 0.93 28%, 1.04 42%, 1.01 60%, 1)`): así se estira y luego se recoge. La primera medida no se anima. Con movimiento reducido, salta sin estirarse.

### Banda «Lo siguiente»
La única capa de vidrio de la pantalla de inicio: esquina de capa, cifra de puerta con su unidad, la tarea en 1.25rem 500 y la acción principal con flecha. Si no hay nada pendiente, no se muestra.

## Do's and Don'ts

### Do:
- **Do** escribir todo color que deba seguir a la marca como relativo a `--primary` (`oklch(from var(--primary) …)`), incluidos gota, foco, sombra de vidrio, cáusticas 1 y 3 y selección de texto.
- **Do** usar esmerilado para tarjetas, tablas, campos y navegación, y reservar el vidrio claro para la capa superior.
- **Do** marcar la selección de navegación, pestañas y filtros segmentados con la gota (`ContenedorGota` o la clase de la gota en `Tabs.Indicator`), no con un fondo propio por elemento.
- **Do** dar a botones, campos, pastillas y controles de selección la forma de cápsula (9999 px); 22 px a las tarjetas y 28 px a las capas.
- **Do** poner numerales tabulares en toda cifra comparable y Unbounded solo en cifras grandes y en el titular de la vitrina.
- **Do** mantener las transiciones de estado entre 120 y 250 ms y ofrecer la versión opaca y sin movimiento.
- **Do** oscurecer el texto semántico sobre fondo claro (mezcla con negro 22–28 %) hasta llegar a 4,5:1.

### Don't:
- **Don't** fijar en el código un color de marca ni un derivado del azul por defecto: rompe la marca blanca de cada institución.
- **Don't** usar el aguamarina como relleno de botón, fondo de tarjeta o color de texto corrido.
- **Don't** apilar vidrio sobre vidrio en el lienzo ni convertir las tarjetas en vidrio claro.
- **Don't** construir el panel de tarjetas blancas planas ni el tablero oscuro de neón.
- **Don't** usar sombras negras: las sombras se tiñen de tinta o del color institucional.
- **Don't** añadir secuencias de carga ni animaciones de entrada; el movimiento es solo para cambios de estado.
- **Don't** derivar los colores de las pastillas de estado del color institucional ni dejar un estado solo en color.

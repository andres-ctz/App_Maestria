# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
- **Postulantes y estudiantes** (usuarios externos; una misma cuenta postula y luego estudia): entran sobre todo desde el celular para ver el catálogo de convocatorias, postular y subir documentos, corregir lo que les piden, entregar actividades, rendir evaluaciones en línea con tiempo controlado y consultar sus notas.
- **Tutores** (función docente): desde la computadora revisan entregas, califican, gestionan grupos y siguen el riesgo de sus estudiantes.
- **Coordinadores**: desde la computadora gestionan los programas que tienen asignados: revisión documental, admisiones y listas de espera, cursos, solicitudes de más plazo y reportes.
- **Administradores** (dos cuentas protegidas como mínimo): configuración institucional, usuarios, estructura académica, auditoría, retención de datos y reportes.

Uso confirmado por el usuario (09/12/2026): mixto. Celular para postulantes y estudiantes; computadora para administración, coordinación y tutores. Las dos experiencias tienen que salir bien.

## Product Purpose
App Maestría centraliza la gestión de los cursos preparatorios de programas de maestría: convocatorias, postulaciones con revisión documental, admisiones y listas de espera, matrículas, cursos, actividades y entregas, evaluaciones en línea, calificaciones (escala de 0 a 100, nota mínima de 70), seguimiento académico con riesgo, notificaciones, reportes y auditoría. El éxito es que cada rol termine su tarea sin dudas y que la información sea trazable y segura.

## Positioning
Es una base reutilizable y vendible (marca blanca, D-378): cada institución pone su nombre, logotipo y colores sin tocar el código. El flujo completo, desde la convocatoria pública hasta el reporte final del estudiante, vive en un solo producto con permisos por rol validados en el backend.

## Operating Context
- Fuente de verdad funcional: `Sistema-Gestion-Maestria-Obsidian/02 - Requisitos/Documento_Maestro_Requisitos_App_Maestria.md` (v0.4.0) y el Registro de decisiones.
- Sesiones de trabajo largas para el personal (bandejas, tablas, revisión documental); sesiones cortas y frecuentes desde el teléfono para postulantes y estudiantes; evaluaciones cronometradas donde la claridad y la calma importan.
- Documentos PDF descargables (comprobantes de matrícula, reporte final) con la identidad institucional.

## Capabilities and Constraints
- Next.js 16 (App Router) + shadcn/ui sobre `@base-ui/react` + Tailwind 4; temas claro y oscuro (`next-themes`); iconos lucide.
- Todo en **español**, sin selector de idioma; fechas DD/MM/AAAA y zona `America/Guayaquil` (configurable por región).
- Cuatro roles fijos: Administrador, Coordinador, Tutor, Postulante/Estudiante. Las rutas nuevas se registran en `lib/modules.ts`.
- Terminología fija: «Entrega» (no «Evidencia»); `Postulacion` y `Estudiante` son cosas distintas; los ocho estados confirmados de postulación.
- Colores institucionales configurables por el administrador (color principal y acento opcional, contraste mínimo 4,5:1, D-368, D-386): **el color institucional manda** sobre acentos, brillos y acciones principales del estilo (confirmado 09/12/2026).
- La protección de rutas del frontend es experiencia de usuario; los permisos reales están en el backend.
- Modo de demostración sin backend solo en desarrollo.

## Brand Commitments
- Nombre por defecto: «Precursus · Escuela de Posgrado» (configurable; ninguna marca de institución va fija en el código).
- Estilo visual pedido por el usuario (09/12/2026): **neofuturismo y liquid glass** en toda la app. Las páginas públicas (catálogo, inicio de sesión, registro) llevan el estilo con más fuerza, como vitrina; dentro de la app, el mismo estilo más sobrio para trabajar muchas horas.

## Evidence on Hand
- Datos ficticios ecuatorianos para demostración (`pnpm prisma:seed`, `pnpm escenario-demo`, `pnpm simulacion`): cédulas `99########`, teléfonos +593, correos `.example`. No hay testimonios, clientes ni cifras reales: no se inventan.
- Logotipo: lo sube cada institución (PNG, JPG, SVG); no hay logotipo propio del producto.

## Product Principles
- La tarea primero: cada pantalla deja claro qué hay pendiente y cuál es la siguiente acción.
- Confianza y trazabilidad: estados, plazos y notas se leen sin ambigüedad; nada importante cambia sin dejar rastro.
- La marca es de la institución: el producto se adapta a su nombre y colores sin perder legibilidad.
- Igual de bien en el teléfono del postulante que en la pantalla del coordinador.

## Accessibility & Inclusion
- Contraste mínimo 4,5:1 en texto (también sobre superficies translúcidas), foco visible, navegación por teclado y etiquetas en todos los campos.
- Respetar `prefers-reduced-motion` y `prefers-reduced-transparency` (el efecto glass necesita una alternativa opaca).
- Adaptable de 320 px a pantallas grandes.

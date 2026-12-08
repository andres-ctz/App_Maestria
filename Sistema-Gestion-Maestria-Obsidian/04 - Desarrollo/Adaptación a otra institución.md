# Adaptación a otra institución

App Maestría es un **producto reutilizable** (D-378): se puede instalar para otra universidad o escuela de posgrado sin tocar el código. Los valores de Ecuador y de la institución actual son **valores por defecto**. Esta nota reúne todo lo que se cambia y dónde.

## 1. Datos de la institución (sin reiniciar nada)
El administrador los configura desde la aplicación: **Administración → Configuración institucional** (asistente de configuración inicial la primera vez; módulo 18, D-360…D-377).

| Dato | Dónde se ve |
|---|---|
| Nombre y unidad (p. ej. «Escuela de Posgrado») | Cabecera, título de la pestaña, pie de los correos (D-382), comprobantes, PDF y Excel |
| Logotipo (PNG, JPEG o SVG) | Cabecera, inicio de sesión, comprobantes y reportes PDF |
| Color principal y color de acento (opcional, `#rrggbb`; D-386) | Botones, enlaces, menú activo, foco, primer color de los gráficos y fondos suaves de resaltado, en el tema claro y el oscuro. Sin colores se usa el tema por defecto. El color principal debe tener contraste ≥ 4,5:1 con el texto blanco de los botones; hay vista previa y botón «Restablecer colores predeterminados» |
| Correo, teléfono, dirección y sitio web | Pie de los documentos y página pública |
| Texto de los documentos | Pie de los comprobantes y reportes |

## 2. Variables de entorno (requieren reiniciar o recompilar)
**Backend** (`apps/backend/.env`; se leen al arrancar):

| Variable | Por defecto | Para qué |
|---|---|---|
| `TIME_ZONE` | `America/Guayaquil` | Zona horaria de todos los plazos, vencimientos, reportes y consultas (D-379). Se valida al arrancar: una zona que no existe impide iniciar |
| `ETIQUETA_ZONA_HORARIA` | `hora de Ecuador` | Texto de la zona en mensajes, PDF y Excel (D-380) |
| `CORREO_REMITENTE` | `App Maestría <no-responder@posgrado.example>` | Remitente de los correos |
| `URL_FRONTEND` | `http://localhost:3000` | Enlaces de los correos y del código de verificación de matrícula |
| `SMTP_HOST`, `SMTP_PORT` | Mailpit local | Servidor de correo real de la institución |

**Frontend** (`apps/frontend/.env.local`; se fijan **al compilar**, así que hay que repetir `pnpm build`):

| Variable | Por defecto | Para qué |
|---|---|---|
| `NEXT_PUBLIC_ZONA_HORARIA` | `America/Guayaquil` | Zona en que se muestran las fechas. **Debe coincidir con `TIME_ZONE`** |
| `NEXT_PUBLIC_ETIQUETA_ZONA_HORARIA` | `hora de Ecuador` | Texto de la zona en pantalla. Debe coincidir con `ETIQUETA_ZONA_HORARIA` |
| `NEXT_PUBLIC_LOCALE` | `es-EC` | Formato de números (separador decimal) con `Intl` (D-381) |
| `AUTH_BACKEND_URL` | — | URL de la API; obligatoria en una instalación real |

Ejemplo para Colombia: `TIME_ZONE=America/Bogota`, `ETIQUETA_ZONA_HORARIA=hora de Colombia`, `NEXT_PUBLIC_ZONA_HORARIA=America/Bogota`, `NEXT_PUBLIC_ETIQUETA_ZONA_HORARIA=hora de Colombia`, `NEXT_PUBLIC_LOCALE=es-CO`.

## 3. Puntos de adaptación en el código
No son configurables a propósito (D-383): cambian poco y dependen de la normativa de cada país.

- **Documento de identidad:** hoy se acepta la cédula ecuatoriana de 10 dígitos o un pasaporte. La regla está en una sola función, `normalizarIdentificacion` (`apps/backend/src/auth/registro/`), con sus mensajes en una constante junto a ella. En el frontend, la ayuda del formulario de registro (`components/auth/registro-form.tsx`).
- **Teléfono:** los ejemplos «+593 …» de los formularios de registro, alta de cuentas y datos de la institución. La validación del backend es genérica.
- **Textos del producto:** título y descripción por defecto en `apps/frontend/lib/config/institucion.ts` y subtítulo del comprobante de matrícula («Curso preparatorio para maestría») en `apps/backend/src/matriculas/comprobante.ts`.

## 4. Lo que no se adapta
- **Escala de 0 a 100 y nota mínima de 70:** reglas del Documento Maestro. La nota mínima está en una sola función (`notaMinimaPara`) por si un programa la cambia (P3, pendiente).
- **Formato de fecha DD/MM/AAAA** (D-381).
- **Tipografías y estructura del tema:** solo cambian los colores (D-386); `globals.css` no se modifica.
- **Idioma:** la aplicación está solo en español.

## 5. Datos y puesta en marcha
- Instalación limpia, cuentas del seed y respaldo: README de la raíz.
- El seed solo crea datos ficticios de prueba y no se ejecuta en producción. Una institución real empieza con la base vacía, ejecuta las migraciones (`pnpm prisma:migrate:deploy`) y crea su primer administrador desde `apps/backend` con `pnpm build` y `pnpm crear-administrador --correo … --nombres … --apellidos … --identificacion …` (D-385). La cuenta queda protegida y sin contraseña, y llega un correo de activación válido 72 horas. Una segunda ejecución se niega si ya hay un administrador activo, salvo con `--otro`, y nunca si ya hay dos cuentas protegidas (D-428). Si se pierde el acceso a una cuenta protegida, `pnpm restablecer-contrasena-protegida --correo …` fija una contraseña nueva (D-427): en terminal la pide sin eco y la repite; sin terminal, `read -rs P; printf '%s' "$P" | pnpm restablecer-contrasena-protegida --correo …; unset P`. Ese administrador completa la configuración inicial y da de alta al resto de cuentas.
- Si la institución trae datos de otro sistema, la migración se prepara aparte (formato, limpieza y correspondencia de estados) y se prueba primero en una copia.
- Lo que la institución debe decidir antes de usarla en serio está en [[Decisiones pendientes]]: nota mínima por programa (P3), reparto de puntos (P1), papel de la coordinación (P4), recuperaciones (P5), indicadores del panel y los plazos legales de retención. Los valores provisionales de riesgo y retención están en D-390, D-395…D-399 y D-400…D-414. El promedio y los colores ya están construidos (D-387, D-386).

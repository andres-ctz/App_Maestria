# Matriz de permisos

> [!warning] Borrador derivado del v0.3
> Resume lo que el [[Documento_Maestro_Requisitos_App_Maestria]] dice por rol. **—** = sin acceso previsto en el v0.3. **Por definir** = el v0.3 no lo especifica (ver [[Decisiones pendientes]]). No sustituye la aprobación del cliente.

El alcance lo delimitan las asignaciones: el coordinador ve **sus programas**; el tutor, **sus cursos y asignaturas**; el estudiante, **lo propio**.

| Módulo / acción | Administrador | Coordinador | Tutor | Postulante / Estudiante | Fuente |
|---|---|---|---|---|---|
| Cuentas, roles y asignaciones | Gestiona (global) | — | — | Gestiona sus datos personales | §2.2, §2.6, §2.7 |
| Reasignar programas, cursos y asignaturas | Sí | Cursos y asignaturas: no (D-084); programas: por definir | — | — | §2.5, D-084 |
| Asignar y seguir tutores | Asigna, suspende, reactiva, finaliza y reasigna (único, D-084) | Consulta las de sus programas con historial y motivos (D-095) | — | Ve los tutores activos de su curso (D-088) | §2.3, §2.4, D-084…D-101 |
| Datos institucionales, logotipo y tema | Gestiona | — | — | — | §3 |
| Catálogo de tipos de documento | Gestiona (D-023) | — | — | — | D-023 |
| Facultades y períodos | Gestiona | Consulta períodos activos de sus programas | — | — | §4.1, §4.3–4.4 |
| Programas | Gestiona; único que crea, activa y desactiva (D-024); único que edita el código | Sus programas (no crea, activa ni desactiva: D-024) | — | Los ve en el catálogo público | §4.2 |
| Convocatorias | Gestiona | Sus programas | — | Catálogo público (según estado, D-025) | §2.3, §5 |
| Convocatorias: cambios manuales de estado | Sí | Sus programas | — | — | D-026 |
| Convocatorias: suspender, reanudar y cancelar | Sí (único) | No | — | — | D-036 |
| Convocatorias: cambiar el período adicional de revisión | Sí | Sus programas | — | — | D-028 |
| Duplicar convocatorias y cursos | Sí (único) | No | — | — | D-027, D-036 |
| Postulación: enviar y corregir | — | — | — | Las propias; corrige solo lo habilitado | §6.1, §6.4 |
| Postulación: revisar documentos y pedir correcciones | Global | Sus programas | — | — | §6.5 |
| Decisiones de admisión y cupos | Global | Sus programas | — | — | §2.3, §7 |
| Ofertas de vacante | Global (D-037) | Gestiona, fija el plazo y anula con motivo (sus programas) | — | Acepta o rechaza las propias | §7.4, D-019, D-032 |
| Matrículas: registrar, consultar y descargar comprobante | Global | Sus programas (D-067) | — | Consulta y descarga solo las propias (lo ajeno es 404) | §2.3, §8, D-067 |
| Retiro de matrícula | Global | Sus programas | — | — | D-033, D-035 |
| Verificación pública del comprobante | Público, sin sesión | Ídem | Ídem | Ídem | D-066, D-074 |
| Cursos, módulos y asignaturas | Global: lista, edita y crea estructura | Sus programas (lo de fuera es 404) | Los cursos que alcanza con una asignación activa: estructura y estudiantes (D-085, D-086, D-094); solo lectura con el curso Finalizado o Suspendido (D-089, D-098) | Solo su curso, con la matrícula Vigente (D-082) | §2.3, §9, D-082 |
| Grupos de estudiantes | Consulta (D-103) | Consulta los de sus programas, con historial (D-103, D-122) | Gestiona los de las asignaturas que alcanza; único que asigna, mueve y quita (D-103, D-114) | Ve su grupo y compañeros; se une si la inscripción está abierta (D-104, D-110) | §9.4, D-102…D-126 |
| Actividades y entregas | Consulta y descarga, también con el curso Cancelado (D-133, D-147, D-159) | Consulta y descarga las de sus programas; reabrir llega en la fase C | Crea, edita, publica y ve las entregas de las asignaturas que alcanza; calificar llega en la fase B (D-133, D-141) | Ve las publicadas de su curso y entrega dentro del plazo; en grupales, por su grupo (D-138, D-139) | §10, D-131…D-159 |
| Evaluaciones en línea | Global | Sus programas | Crea y califica las de sus asignaturas | Realiza las disponibles | §11 |
| Plantillas de calificación | Gestiona | Por definir | — | — | §12.1 |
| Plan de calificación del curso | Global | Por definir | Ajusta actividades dentro de la plantilla | — | §12.2 |
| Cerrar, reabrir y publicar calificaciones | Gestiona (único mencionado) | Por definir | Consulta el historial de sus asignaturas | Consulta las publicadas | §12.5–12.7 |
| Seguimiento académico y riesgo | Institucional | Sus programas | Sus estudiantes asignados | Su propio seguimiento (nivel de riesgo: por definir) | §2.3, §13 |
| Notificaciones | Activa o desactiva los tipos | Sus preferencias | Sus preferencias | Sus preferencias | §14.3–14.4 |
| Auditoría | Global | Su ámbito | — | — | §2.3, §16 |
| Reportes y exportaciones | Institucional | Sus programas | Sus cursos y asignaturas | Su información autorizada | §17.2 |
| Descarga de archivos | Permiso validado en el servidor según módulo y asignación | Ídem | Ídem | Ídem | §15.6 |

## Reglas transversales
- Los permisos se validan en el servidor, además de la interfaz (§2.2).
- El tutor no ve comparaciones con otros tutores, asignaturas o grupos fuera de su responsabilidad (§2.3).
- El estudiante no accede a información de otros estudiantes (§2.3).
- Revocar una asignación quita el acceso actual y conserva el historial (§2.4).
- Hay dos cuentas administrativas protegidas, que no se pueden eliminar ni desactivar (§2.9).
- La verificación pública de matrículas no muestra datos personales (solo validez, estado, programa, convocatoria y fecha: D-074) y admite 20 solicitudes por minuto.
- El administrador no puede ver ni fijar la contraseña de otro usuario (§2.8).

# Checklist de entrega

Basado en los criterios de aceptación del v0.3 §22. Estado al 07/12/2026; la evidencia de cada punto está en [[Casos de prueba]].

- [x] Instalación limpia siguiendo el README (QA-23).
- [x] Cuentas demo para los cuatro roles (`prisma:seed`; listadas en el README).
- [x] Los roles y asignaciones delimitan el acceso; el backend bloquea lo no autorizado (QA-03, QA-04, QA-05).
- [x] El administrador gestiona la estructura institucional.
- [x] El coordinador administra solo sus programas (QA-04).
- [x] Las convocatorias se publican y consultan según su estado.
- [x] El postulante completa y envía su postulación con documentos.
- [x] Los documentos se revisan y conservan sus versiones (QA-09).
- [x] Admisiones y lista de espera respetan cupos y orden (QA-10, QA-11).
- [x] Las matrículas relacionan estudiantes y cursos (QA-12).
- [x] Las actividades se publican, entregan, revisan y califican.
- [x] Las entregas grupales conservan los integrantes históricos.
- [x] Las evaluaciones controlan tiempo e intentos y conservan las preguntas usadas (QA-14, QA-15).
- [x] Las ponderaciones respetan las categorías institucionales (QA-16).
- [x] Las calificaciones se cierran y publican por separado; lo publicado no cambia (QA-17; las notas de cada actividad cambian solo con motivo, D-161).
- [x] El seguimiento académico conserva su historial.
- [x] Las notificaciones respetan preferencias y no se duplican (QA-18, QA-19).
- [x] Correos simulados visibles en la herramienta local (Mailpit, verificado a mano).
- [x] Los archivos se validan y no se descargan sin autorización (QA-07, QA-08).
- [x] Los reportes respetan el alcance y coinciden con los datos guardados (QA-22).
- [x] Las operaciones importantes quedan auditadas (QA-21).
- [x] Interfaz adaptable a escritorio y móvil (verificada a 320 px en el navegador).
- [x] Respaldo y restauración documentados (README, «Respaldo y restauración»; probado el 07/12/2026).
- [x] Las ofertas de vacante vencen y la lista de espera conserva su orden (QA-24).
- [x] Las calificaciones respetan la escala de 0 a 100 y la nota mínima de 70 puntos (QA-26).
- [x] La postulación solo usa los ocho estados confirmados (QA-27).

## Resuelto el 07/12/2026
- Riesgo académico (QA-20; D-389…D-399, D-415…D-417, D-421…D-424), promedio final del curso y reporte final en PDF (P2; D-387, D-388, D-418…D-420, QA-28), colores institucionales (D-386) y retención de datos, apagada por defecto (D-394, D-400…D-414, QA-29 y QA-30).
- El detalle de varias de estas decisiones sigue provisional a la espera del usuario (ver [[Registro de decisiones]]).

## Resuelto el 08/12/2026
- Auditoría de cierre: «Mi perfil» (QA-31), aviso al cerrar la convocatoria (QA-32), reasignación del coordinador (QA-33), cuentas protegidas (QA-34), consulta `/tutores` y «Documentos pendientes» sin interruptor (D-425…D-432, confirmadas por el usuario).
- Prueba en el navegador de esta ronda: hecha por el usuario el 08/12/2026, sin incidencias.

## Bloqueado por decisiones institucionales
No se puede marcar hasta que la institución decida (ver [[Decisiones pendientes]]):
- Reparto de puntos liberados (P1), nota mínima por programa (P3), papel de la coordinación (P4) y recuperaciones (P5); su configuración por institución se aplazó (sección F).
- Indicadores del panel ejecutivo.
- Plazos legales definitivos de retención antes de activarla, rendimiento, despliegue e integraciones externas.

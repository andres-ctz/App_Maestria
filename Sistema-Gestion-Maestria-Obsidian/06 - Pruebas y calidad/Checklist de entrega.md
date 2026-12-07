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
- [ ] La postulación solo usa los ocho estados confirmados (QA-27: falta la prueba del backend).

## Bloqueado por decisiones institucionales
No se puede marcar hasta que la institución decida (ver [[Decisiones pendientes]]):
- Riesgo académico: umbrales, criterios y frecuencia (§23, QA-20).
- Promedio final del curso y reporte final en PDF (P2, §12.8, D-270).
- Colores institucionales (D-368).

---
aliases: [Plan de pruebas]
---
# Casos de prueba

Cubren las áreas que pide el v0.3 §21.5. Las reglas críticas tienen pruebas automatizadas. Las rutas son relativas a `apps/backend/src/` salvo las que empiezan por `frontend/`.

**Última ejecución (08/12/2026):** backend 1404 de 1404 pruebas en verde con PostgreSQL (`PRUEBAS_BD=true pnpm test --runInBand`, 92 suites); frontend 808 de 808 (`pnpm test`); `pnpm build` y `pnpm typecheck` sin errores en los dos.

| ID | Escenario | Resultado esperado | Prueba automatizada | Estado |
|---|---|---|---|---|
| QA-01 | Login válido | Acceso según roles | `auth/auth.service.spec.ts`, `auth/roles.guard.spec.ts`, `frontend/tests/auth-backend.test.ts` | Superado |
| QA-02 | Login inválido | Acceso rechazado | `auth/auth.service.spec.ts` (mismo mensaje si el correo no existe), `frontend/tests/auth.test.ts` | Superado |
| QA-03 | Tutor consulta curso o estudiante no asignado | Acceso denegado | `cursos/tutores.integracion.spec.ts`, `actividades/actividades.integracion.spec.ts`, `grupos/grupos.integracion.spec.ts`, `calificaciones/planes.integracion.spec.ts` | Superado |
| QA-04 | Coordinador consulta un programa no asignado | Acceso denegado | `institucional/institucional.spec.ts`, `admisiones/admisiones.spec.ts`, `matriculas/matriculas.spec.ts`, `reportes/reportes.controller.spec.ts` | Superado |
| QA-05 | Estudiante consulta datos de otro | Acceso denegado | `postulaciones/postulaciones.spec.ts`, `matriculas/matriculas.spec.ts`, `seguimiento/seguimiento.integracion.spec.ts`, `notificaciones/notificaciones.integracion.spec.ts` | Superado |
| QA-06 | Segunda postulación a la misma convocatoria | Rechazada | `postulaciones/postulaciones.spec.ts` | Superado |
| QA-07 | Archivo con extensión, MIME o firma no válidos | Rechazado o en cuarentena | `archivos/validacion.spec.ts`, `convocatorias/documentos.spec.ts` (ClamAV), `convocatorias/documentos.integracion.spec.ts` (cuarentena) | Superado |
| QA-08 | Descarga de archivo sin permiso | Denegada | `archivos/archivos.service.spec.ts`, `actividades/actividades.integracion.spec.ts`, `postulaciones/postulaciones.spec.ts` | Superado |
| QA-09 | Corrección de un documento de postulación | Versión anterior conservada | `postulaciones/postulaciones.spec.ts`, `convocatorias/documentos.integracion.spec.ts` | Superado |
| QA-10 | Dos procesos asignan el último cupo a la vez | Se asigna un solo cupo | `admisiones/admisiones.integracion.spec.ts` (concurrencia real en PostgreSQL) | Superado |
| QA-11 | Orden de la lista de espera | Por fecha y hora de validación de requisitos | `admisiones/admisiones.spec.ts` | Superado |
| QA-12 | Segunda matrícula válida para el mismo proceso de admisión | Rechazada | `matriculas/matriculas.integracion.spec.ts`, `matriculas/matriculas.spec.ts` (misma postulación: 409) | Superado |
| QA-13 | Entrega antes de la publicación o después del vencimiento | Rechazada | `actividades/reglas.spec.ts` (regla), `actividades/actividades.integracion.spec.ts` («QA-13»: sin publicar → 404; vencida sin concesiones → `actividad-cerrada`) | Superado |
| QA-14 | Evaluación: tiempo efectivo y cierre general | Rige el menor; el intento se cierra con lo registrado | `evaluaciones/reglas.spec.ts`, `evaluaciones/evaluaciones.integracion.spec.ts` | Superado |
| QA-15 | Modificar el banco de preguntas tras un intento | El intento conserva la versión usada | `evaluaciones/evaluaciones.integracion.spec.ts`, `evaluaciones/evaluaciones-fase-c.integracion.spec.ts` | Superado |
| QA-16 | Plan de calificación que no suma 100 | No permite cerrar | `calificaciones/reglas.spec.ts`, `calificaciones/plantillas.integracion.spec.ts`, `calificaciones/cierres.integracion.spec.ts` | Superado |
| QA-17 | Modificar una calificación publicada (cierre de la asignatura, D-006) | Rechazado | `calificaciones/cierres.integracion.spec.ts` (un cierre publicado no se reabre ni cambia) | Superado |
| QA-18 | Mismo evento, destinatario y tipo de notificación | Una sola notificación | `notificaciones/correo.integracion.spec.ts`, `notificaciones/eventos-admisiones.integracion.spec.ts` | Superado |
| QA-19 | Preferencia que habilita un tipo desactivado por el administrador | No permitido | `notificaciones/preferencias.integracion.spec.ts`, `frontend/tests/notificaciones-fase-d.test.ts` | Superado |
| QA-20 | Cambio de nivel de riesgo | Historial con indicadores y criterios | `seguimiento/seguimiento.integracion.spec.ts`, `seguimiento/riesgo.spec.ts`; navegador (07/12/2026, escenario de demostración): Paola en Alto, la tutora filtra por Alto, la coordinación sin puntos y el panel con 1/1/3 (Alto/Medio/Bajo) | Superado |
| QA-21 | Operación auditable (por ejemplo, reasignar un tutor) | Registro con usuario, acción y valores | `cursos/tutores.integracion.spec.ts`, `auditoria/auditoria.integracion.spec.ts` | Superado |
| QA-22 | Exportación PDF/Excel | Datos coinciden con la BD y respetan el alcance | `reportes/exportar/exportar.spec.ts`, `reportes/reportes.integracion.spec.ts`, `frontend/tests/reportes-exportar.test.ts` | Superado |
| QA-23 | Instalación limpia | Arranque según README | Manual: base vacía → `prisma:migrate:deploy` (55 migraciones en `apps/backend/prisma/migrations`) → `prisma:seed` (10 cuentas y matrícula de ejemplo), 07/12/2026 | Superado |
| QA-24 | Una oferta de vacante vence sin respuesta | Pasa a vencida y el coordinador continúa con la siguiente persona sin alterar el orden de la lista | `admisiones/admisiones.spec.ts`, `notificaciones/eventos-admisiones.integracion.spec.ts` | Superado |
| QA-25 | El postulante acepta o rechaza una oferta vigente | Se registra la respuesta | `admisiones/admisiones.spec.ts` (servicio; el backend no tiene pruebas de controladores para esta ruta) | Superado |
| QA-26 | Calificaciones de 69 y de 70 puntos en la escala de 0 a 100 | 69 no alcanza la nota mínima y 70 sí | `calificaciones/reglas.spec.ts`, `seguimiento/reglas.spec.ts`, `frontend/tests/decisiones.test.ts` | Superado |
| QA-27 | Estados de una postulación | Solo existen los ocho estados confirmados (no «En nivelación» ni «Retirada») | `postulaciones/estados.spec.ts` (enum del backend), `frontend/tests/decisiones.test.ts` | Superado |
| QA-28 | Promedio final y reporte final: Sebastián con 90, 80 y 62 en sus tres asignaturas | Promedio 77,33 y «No aprobado» (una asignatura bajo 70); el PDF se descarga solo con todos los cierres publicados y solo el propio estudiante | `calificaciones/reglas.spec.ts`, `calificaciones/reporte-final.spec.ts`, `calificaciones/mis-calificaciones.controller.spec.ts`, `calificaciones/cierres.integracion.spec.ts`, `frontend/tests/reporte-final.test.ts`; navegador (07/12/2026): PDF descargado con el escenario de demostración | Superado |
| QA-29 | Retención de datos: instalación nueva | Apagada y sin plazos por defecto; la vista previa cuenta lo que se borraría sin tocar nada | `retencion/reglas.spec.ts`, `retencion/retencion.integracion.spec.ts`, `frontend/tests/retencion.test.ts` | Pruebas de integración superadas; navegador parcial |
| QA-30 | Anonimización por pedido | Se niega con cuenta protegida, rol institucional, matrícula vigente o postulación en curso; si procede, anonimiza y conserva matrícula, notas y entregas | `retencion/retencion.integracion.spec.ts`, `frontend/tests/retencion.test.ts` | Pruebas de integración superadas; navegador parcial |
| QA-31 | «Mi perfil»: la persona edita sus datos de contacto (D-425) | Cambia teléfono, fecha de nacimiento y dirección y hasta 3 contactos de emergencia; nombres, identificación y correo no se editan; el contacto ajeno da 404; la auditoría no guarda valores | `usuarios/mi-cuenta/mi-cuenta.dto.spec.ts`, `usuarios/mi-cuenta/mi-cuenta.integracion.spec.ts`, `frontend/tests/perfil.test.ts` | Pruebas superadas; navegador pendiente (usuario) |
| QA-32 | Cierre de la convocatoria (D-426) | Al pasar de Abierta a Preparación avisa una sola vez a cada postulación enviada y a cada borrador, con textos distintos; la postulación validada no recibe aviso | `notificaciones/eventos-convocatoria-cerrada.integracion.spec.ts`, `convocatorias/convocatorias.spec.ts`, `frontend/tests/notificaciones-revision.test.ts` | Pruebas superadas; navegador pendiente (usuario) |
| QA-33 | Reasignar el coordinador de un programa (D-429) | Solo el administrador; motivo obligatorio; programa activo; finaliza la asignación vigente y crea la nueva en una transacción con auditoría | `institucional/reasignar.integracion.spec.ts`, `institucional/institucional.spec.ts`, `frontend/tests/cierre-final.test.ts` | Pruebas superadas; navegador pendiente (usuario) |
| QA-34 | Cuentas protegidas (D-427, D-428) | Como máximo dos; el comando de restablecer solo actúa sobre cuentas protegidas, verifica el correo, anula los enlaces pendientes, revoca las sesiones y no deja registro | `cli/restablecer-contrasena-protegida.spec.ts`, `cli/crear-administrador.integracion.spec.ts`, `usuarios/usuarios.service.spec.ts` | Pruebas superadas; terminal interactiva sin probar |

## Notas
- **QA-12:** «mismo proceso de admisión» se interpreta como la misma postulación: una postulación admitida genera como máximo una matrícula vigente.
- **QA-17:** D-006 se aplica a la calificación final publicada con el cierre de la asignatura, que no cambia. Las notas de cada actividad o evaluación, una vez publicadas, solo cambian con motivo y quedan en el historial y la auditoría (D-161, D-197, decididas por el usuario). Lo prueban `actividades/actividades.integracion.spec.ts` y `evaluaciones/evaluaciones-fase-b.integracion.spec.ts`.
- **QA-20:** el riesgo académico está activo con los criterios v1 por puntos alcanzables (D-389…D-399; el detalle es provisional hasta que el usuario lo confirme). El historial es de solo inserción (D-399).
- **QA-28:** el escenario se prepara con `pnpm escenario-demo` (curso «Demostración · curso finalizado»).
- **QA-29 y QA-30:** sin verificar de punta a punta en el navegador: falta activar la retención y comprobar la anonimización real (la demostración solo abre el diálogo y cancela). Lo cubren las pruebas de integración, que usan sus propios datos. La auditoría no se purga en v1 (D-409).
- **Sin automatizar:** diseño adaptable (verificado en el navegador a 320 px en cada módulo) y correos en Mailpit (verificados a mano en http://localhost:8025).

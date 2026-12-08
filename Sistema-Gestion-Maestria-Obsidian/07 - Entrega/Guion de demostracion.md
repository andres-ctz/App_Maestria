# Guion de demostración

> [!info] Borrador
> Ajustar cuando se cierren las [[Decisiones pendientes]].

1. El administrador completa el asistente de configuración inicial; el coordinador crea y publica una convocatoria.
2. Un postulante de prueba se registra, verifica su correo y envía su postulación con documentos.
3. El coordinador revisa, solicita una corrección, valida los requisitos, registra la admisión y asigna el cupo; se genera la matrícula.
4. El tutor crea una actividad y una evaluación en línea; el estudiante entrega y rinde la evaluación.
5. El tutor califica; el administrador cierra y publica las calificaciones; el estudiante consulta sus notas publicadas. Con `camila.andrade@correo.example` (promedio 84,33, Aprobado) y `sebastian.loor@correo.example` (promedio 77,33, No aprobado: una asignatura bajo 70) se muestra el promedio final (D-387) y se descarga el reporte final en PDF (D-388, D-420); ambas están en el curso «Demostración · curso finalizado».
6. Se muestran las notificaciones en la aplicación y los correos simulados en Mailpit (http://localhost:8025). El riesgo académico se muestra en el curso «Demostración · riesgo en curso»: `gabriela.tipan@` Bajo, `mateo.zambrano@` Medio, `paola.cedeno@` Alto (perdió el proyecto de 40 puntos; genera avisos de riesgo alto al tutor y a la coordinación) y `luis.arevalo@` Bajo con pocos datos (criterios D-389…D-399).
7. El coordinador consulta la auditoría y exporta reportes en PDF y Excel.
8. El administrador abre `/configuracion/retencion` y muestra que la retención está **apagada y sin plazos** (D-394) y la vista previa de lo que se borraría hoy, sin activarla. En `/usuarios` abre el diálogo «Anonimizar por pedido» de una cuenta de prueba, muestra los impedimentos y **cancela** (no anonimiza nada).

## Preparación
- [x] Cuentas demo (README, «Cuentas del seed»).
- [x] Datos seed (`pnpm prisma:seed`).
- [ ] Archivos ficticios.
- [x] Escenario reproducible de promedio final, reporte final y riesgo: `cd apps/backend && pnpm build && pnpm escenario-demo` (idempotente; tutora `lquishpe@posgrado.example`, cuentas `@correo.example` con la contraseña `SEED_CONTRASENA_DEMO`; ver README del backend).
- [x] Simulación para probar todos los roles a mano: `cd apps/backend && pnpm build && pnpm simulacion` (idempotente, requiere el seed y ClamAV; ver «Simulación para pruebas manuales» más abajo y el README del backend).
- [x] Reportes probados (07/12/2026, en el navegador con los cuatro roles).
- [x] Aplicación local funcionando (instalación limpia probada el 07/12/2026).

No editar manualmente la base durante la demostración.

## Simulación para pruebas manuales (`pnpm simulacion`)
Tres convocatorias «Simulación ·» con fechas relativas a hoy: **A** Ingeniería de Software abierta (11 postulaciones en todos los estados), **B** Gestión Pública en admisión (admitidos, lista de espera y una oferta de vacante vigente) y **C** curso de Gestión Pública en marcha (8 estudiantes, 2 asignaturas, quiz abierto, extensión de plazo pendiente, riesgo). Contraseña de todas las cuentas: `SEED_CONTRASENA_DEMO`.

| Cuenta | Rol | Qué probar |
|---|---|---|
| `rsalazar@` / `vandrade@posgrado.example` | Administración | Ver las tres convocatorias; aprobar o rechazar la extensión de plazo pendiente; auditoría y notificaciones generadas; reasignar coordinación o tutores |
| `jparedes@posgrado.example` | Coordinación (MGP, MSP) y tutor | Admisiones de B: decidir al validado sin decisión, lista de espera y oferta vigente; aprobar la extensión del curso C; reportes |
| `mherrera@posgrado.example` | Coordinación (MGP, MES) | Lo mismo sobre Gestión Pública: curso en marcha (grupos, actividades, riesgo, cierres) y la extensión pendiente |
| `frojas@posgrado.example` | Coordinación (MIS) | Revisar la convocatoria abierta A: aprobar o rechazar documentos, pedir corrección, validar, no admitir |
| `lquishpe@posgrado.example` | Tutora de «Razonamiento cuantitativo» | «Por revisar» (5 entregas de la Tarea 2 y el quiz con pregunta abierta), calificar, su extensión pendiente, grupos, quiz y riesgo |
| `avillacis@posgrado.example` | Tutor de «Escritura académica» | 3 entregas del Ensayo 2 por revisar, Ensayo 1 publicado, ensayo final futuro |
| `valeria.gutierrez@correo.example` | Estudiante | Notas publicadas (88 y 90), rendir el Quiz 1, entregas de la Tarea 2 y del Ensayo 2, su grupo (además de su curso del seed) |
| `isabella.chavez@correo.example` | Postulante | Postulación a Ingeniería de Software «Pendiente de corrección»: ver el motivo, volver a subir el título y reenviar |
| `paul.arboleda@`, `karina.delgado@correo.example` | Estudiantes | Quiz 1 ya rendido y notas (Tarea 1: 92 y 75) |
| `silvana.bastidas@`, `wilson.toapanta@correo.example` | Estudiantes | No han entregado la Tarea 2: su plazo depende de la extensión pendiente; Silvana en riesgo Medio |
| `tamara.vallejo@correo.example` | Estudiante en riesgo | «Sin entrega» en la Tarea 1 (40 puntos): riesgo Alto con avisos; `henry.maldonado@` en riesgo Medio |
| `tatiana.moreira@` … `jessica.rivadeneira@correo.example` | Postulantes de B | Primera de la lista de espera con oferta vigente (aceptar o rechazar), admitidos, lista de espera, una no admitida |
| `carolina.mena@` … `rodrigo.cobos@correo.example` | Postulantes de A | Borradores, recibidas, en revisión, con corrección solicitada, validadas y una no admitida: iniciar sesión y ver cada estado |

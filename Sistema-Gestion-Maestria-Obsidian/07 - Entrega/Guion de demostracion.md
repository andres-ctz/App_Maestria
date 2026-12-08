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
- [x] Reportes probados (07/12/2026, en el navegador con los cuatro roles).
- [x] Aplicación local funcionando (instalación limpia probada el 07/12/2026).

No editar manualmente la base durante la demostración.

# Decisiones pendientes

> [!warning] No resolver por suposición
> Mientras no exista una decisión formal, el sistema debe evitar asumir valores definitivos (v0.3 §23). Cada decisión cerrada se pasa a [[Registro de decisiones]]. Que el v0.3 no mencione algo no significa que se excluya.

> [!info] Ya confirmadas (15/11/2026) y retiradas de esta lista
> Correo simulado en el desarrollo local (D-013), escala de 0 a 100 (D-014), nota mínima de 70 puntos (D-015), los ocho estados de postulación (D-016), formularios de estructura fija (D-017), nivelación fuera de la primera versión (D-018) y ofertas de vacantes con plazo (D-019). El detalle está en [[Registro de decisiones]].

> [!info] Ya decididas (24/11/2026) y retiradas de esta lista
> Aprobación de D-001 a D-008, stack (D-022), catálogos (D-023), programas (D-024), visibilidad de convocatorias en el catálogo (D-025), flujo, suspensión y cancelación de convocatorias (D-026), duplicación (D-027), período adicional de revisión (D-028), convocatorias solo de programas activos (D-029), retiro de la postulación (D-030), cálculo de cupos (D-031), ofertas de vacante (D-032), comprobante y retiro de matrícula (D-033), rechazo automático al cierre (D-034) quién registra el retiro de matrícula (D-035), quién suspende, cancela y duplica (D-036) y el acceso global del administrador (D-037).

Ninguno de los pendientes de abajo bloquea el desarrollo actual: se resuelven cuando se implementa el módulo que indica la última columna.

## A. Pendientes declarados en el v0.3 (§23)
| Tema | Pendiente | Se resuelve en |
|---|---|---|
| Nota mínima de aprobación | El valor de 70 puntos está confirmado (D-015). Falta saber si puede variar por programa o asignatura | Módulo 12, Calificaciones |
| Redistribución de ponderaciones | Detalle matemático de la distribución dinámica dentro de cada categoría | Módulo 12, Calificaciones |
| Tamaño máximo de archivos | Límite técnico institucional | Módulo 15, Archivos |
| Riesgo académico | Umbrales, criterios y frecuencia de cálculo | Módulo 13, Seguimiento y riesgos |
| Retención de información | Políticas legales e institucionales de conservación y eliminación | Antes del despliegue |
| Rendimiento | Objetivos cuantitativos de respuesta y capacidad | Antes del despliegue |
| Despliegue | Infraestructura y proveedor, tras validar el sistema local | Después de validar el sistema local |
| Integraciones externas | Si se requieren conexiones con plataformas existentes | Con el cliente |

## B. Discrepancias entre v0.2 y v0.3 por confirmar
Detectadas al comparar ambos documentos. «No lo menciona» significa que el v0.3 no dice nada, no que lo descarte.

| Tema | v0.2 | v0.3 | Acción | Se resuelve en |
|---|---|---|---|---|
| Recuperaciones y cierre de curso | §8.5 y §13 | No los menciona (sí reapertura y cierre de calificaciones) | ¿Se mantienen? | Módulos 10 a 12 |
| Prioridad y lectura de notificaciones | §10.3: prioridades y marcado automático como leída | No lo menciona | ¿Se mantiene? | Módulo 14, Notificaciones |

## C. Vacíos detectados en el v0.3
- **Asignación de tutores:** §2.3 da al coordinador la «asignación y seguimiento de tutores» y §2.5 deja las reasignaciones al administrador. Falta delimitar quién asigna y quién reasigna. *(Módulo 9)*
- **Recordatorios:** §14 no define anticipación ni frecuencia. *(Módulo 14)*
- **Horario de envío de recordatorios:** sin definir. La zona horaria ya está definida (D-009). *(Módulo 14)*
- **Nivel de riesgo para el estudiante:** el v0.3 no dice si lo ve. *(Módulo 13)*
- **Cierre y publicación de calificaciones:** §12 solo menciona al administrador; falta definir el papel del coordinador. *(Módulo 12)*

## E. Detectadas durante la Fase 2 (backend)
| Tema | Qué se encontró | Qué se hizo | Acción | Se resuelve en |
|---|---|---|---|---|
| Edición por estado de la convocatoria | §5 no dice qué se puede cambiar en cada estado | Propuesta aplicada: Borrador, todo. Programada, todo salvo programa y período. Abierta, además, ni la apertura ni los requisitos (el cierre se puede mover, pero no a una fecha pasada). Preparación, además, ni el cierre. En curso y Suspendida, además, ni la fecha de inicio. Cerrada y Cancelada no se editan, tampoco el administrador | Aprobar o ajustar | Módulo 4 |
| Hora de apertura y cierre de postulaciones | D-026 habla de «la fecha» de apertura y de cierre, sin hora | Propuesta aplicada: abren a las 00:00 del día de apertura y cierran al terminar el día de cierre, hora de Ecuador (D-009). El cambio automático se revisa cada minuto | Aprobar o ajustar | Módulo 4 |
| Orden de las fechas de la convocatoria | §5.1 no fija relaciones entre fechas | Propuesta aplicada: apertura ≤ cierre ≤ inicio ≤ fin; el inicio y el fin dentro del período (la apertura puede ser anterior al período). Programar exige las cuatro fechas y un cierre que no haya pasado | Aprobar o ajustar | Módulo 4 |
| Documentos adjuntos de la convocatoria (§5.3) | Públicos y privados, con versiones y archivo lógico | No se implementaron: dependen del módulo de archivos y del tamaño máximo (sección A) | Implementar con el módulo de archivos | Módulos 4 y 15 |

## D. Detectadas durante la Fase 1 (frontend)
Surgieron al construir la navegación y las pantallas. No se resolvieron: el frontend las dejó pendientes o marcadas como ejemplo.

| Tema | Qué se encontró | Qué hizo el frontend | Acción | Se resuelve en |
|---|---|---|---|---|
| Calificaciones del coordinador | La matriz de permisos dice «Por definir» para plantillas, planes, cierre y publicación | La ruta `/calificaciones` solo se habilita al administrador | Definir su papel | Módulo 12 |
| Grupos | La matriz dice «Por definir» para el coordinador (el administrador tiene acceso global, D-037) | `/tutor/grupos` solo para el tutor | Definir | Módulo 9 |
| Reasignaciones | Quién reasigna programas, cursos y asignaturas: «Por definir» para el coordinador | No hay pantalla | Definir | Módulo 9 |
| Indicadores del panel ejecutivo | El v0.3 no los define | El panel muestra datos de demostración | Definir indicadores y fórmulas | Módulo 13 |
| Recordatorios | No hay anticipación definida | Se quitó del código la secuencia 15·10·5·3·1 | Definir | Módulo 14 |
| Reglas de riesgo, tamaño y tipos de archivo | Siguen pendientes (§23) | Se muestran marcados como «Ejemplo · pendiente de definición institucional» | Definir | Módulos 13 y 15 |
| Nivel de riesgo visible para el estudiante | El v0.3 no lo dice | «Mi curso» no lo muestra | Decidir | Módulo 13 |
| Alcance del coordinador por programa | La demostración no filtra por programas asignados | El coordinador ve todos los estudiantes | Definir el modelo de asignación | Módulos 1 y 9 |
| Centro de notificaciones | Pertenece a una fase posterior | El botón de notificaciones indica «Próximamente» y no muestra avisos | Conectarlo con los tipos y preferencias del v0.3 | Módulo 14 |

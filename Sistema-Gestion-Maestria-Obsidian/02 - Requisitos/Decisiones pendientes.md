# Decisiones pendientes

> [!warning] No resolver por suposición
> Mientras no exista una decisión formal, el sistema debe evitar asumir valores definitivos (Documento Maestro v0.4.0, §23). Cada decisión cerrada se pasa a [[Registro de decisiones]]. Que el v0.3 no mencione algo no significa que se excluya.

> [!info] Ya confirmadas (15/11/2026) y retiradas de esta lista
> Correo simulado en el desarrollo local (D-013), escala de 0 a 100 (D-014), nota mínima de 70 puntos (D-015), los ocho estados de postulación (D-016), formularios de estructura fija (D-017), nivelación fuera de la primera versión (D-018) y ofertas de vacantes con plazo (D-019). El detalle está en [[Registro de decisiones]].

> [!info] Ya decididas (24/11/2026) y retiradas de esta lista
> Aprobación de D-001 a D-008, stack (D-022), catálogos (D-023), programas (D-024), visibilidad de convocatorias en el catálogo (D-025), flujo, suspensión y cancelación de convocatorias (D-026), duplicación (D-027), período adicional de revisión (D-028), convocatorias solo de programas activos (D-029), retiro de la postulación (D-030), cálculo de cupos (D-031), ofertas de vacante (D-032), comprobante y retiro de matrícula (D-033), rechazo automático al cierre (D-034) quién registra el retiro de matrícula (D-035), quién suspende, cancela y duplica (D-036) y el acceso global del administrador (D-037).

Los 18 módulos están construidos. Ninguno de los pendientes de abajo bloquea lo hecho: la última columna («Se resuelve en») indica dónde se aplicaría la decisión.

## A. Pendientes declarados en el v0.3 (§23)
| Tema | Pendiente | Se resuelve en |
|---|---|---|
| Nota mínima de aprobación | El valor de 70 puntos está confirmado (D-015). Falta saber si puede variar por programa o asignatura (P3). Sigue abierto | Módulo 12, Calificaciones |
| Redistribución de ponderaciones (P1) | Detalle matemático de la distribución dinámica dentro de cada categoría. Sigue abierto | Módulo 12, Calificaciones |
| ~~Riesgo académico~~ | Resuelto el 07/12/2026: criterios v1 por puntos alcanzables, recálculo al publicar o cambiar notas, historial y avisos (D-389…D-399, D-415…D-417, D-421…D-424). Detalle provisional (D-390, D-395…D-399, D-415…D-424) a la espera del usuario | — |
| ~~Retención de información~~ | Resuelto el 07/12/2026 para esta versión: configurable, apagada por defecto, con plazos sugeridos y sin purga de auditoría (D-394, D-400…D-414). Los plazos legales definitivos los valida la institución antes de activarla; D-400…D-414 son provisionales | — |
| Rendimiento | Objetivos cuantitativos de respuesta y capacidad | Antes del despliegue |
| Despliegue | Infraestructura y proveedor, tras validar el sistema local | Después de validar el sistema local |
| Integraciones externas | Si se requieren conexiones con plataformas existentes | Con el cliente |

## B. Discrepancias entre v0.2 y v0.3 por confirmar
Detectadas al comparar ambos documentos. «No lo menciona» significa que el v0.3 no dice nada, no que lo descarte.

| Tema | v0.2 | v0.3 | Acción | Se resuelve en |
|---|---|---|---|---|
| Recuperaciones y cierre de curso | §8.5 y §13 | No los menciona (sí reapertura y cierre de calificaciones) | Aplazado (sección F, P5). Hoy no existen recuperaciones (D-424) | Módulos 10 a 12 |
| Prioridad y lectura de notificaciones | §10.3: prioridades y marcado automático como leída | No lo menciona | ¿Se mantiene? | Módulo 14, Notificaciones |

## C. Vacíos detectados en el v0.3
- ~~**Asignación de tutores:**~~ resuelto con D-084 (02/12/2026): asigna y reasigna el administrador; el coordinador hace el seguimiento.
- **Recordatorios:** §14 no define anticipación ni frecuencia. *(Módulo 14)*
- **Horario de envío de recordatorios:** sin definir. La zona horaria ya está definida (D-009). *(Módulo 14)*
- ~~**Nivel de riesgo para el estudiante:**~~ resuelto el 07/12/2026 con D-392: el estudiante ve su progreso, su nivel y sus notas. Visibilidad por rol en D-415 y D-424 (provisionales); el alcance de la coordinación sigue abierto (P4).
- **Cierre y publicación de calificaciones:** §12 solo menciona al administrador; falta definir el papel del coordinador. *(Módulo 12)*

## E. Detectadas durante la Fase 2 (backend)
> [!info] Resuelto el 02/12/2026
> D-142…D-159 (actividades, fase A) quedaron confirmadas. La entrega que cuenta cuando un estudiante cambió de grupo se resolvió con D-160.

Los tres pendientes del curso (Suspendida, ediciones En curso y nombre según el estado) se resolvieron con D-128…D-130 (02/12/2026).

| Tema | Qué se encontró | Qué se hizo | Acción | Se resuelve en |
|---|---|---|---|---|
| ~~Documentos adjuntos de la convocatoria (§5.3)~~ | Resuelto el 06/12/2026 en el módulo 15 (D-309…D-316, D-320…D-325): públicos y privados, con versiones y archivo lógico | — | — | — |
| ~~Promedio final del curso (§12.8, P2)~~ | Resuelto el 07/12/2026: promedio simple de las notas finales publicadas; el curso se aprueba solo si todas las asignaturas llegan a 70 (D-387). Reporte final en PDF: D-388, D-418…D-420 (provisionales) | — | — | — |
| Puntos liberados por una invalidación (§12.3) | Mientras no se defina la redistribución (sección A), ¿qué pasa con los puntos que libera una evaluación invalidada? | Sin redistribución automática: quedan «disponibles» en su categoría, el tutor los reasigna a mano y la asignatura no se cierra con puntos sin reasignar | Confirmar o sustituir al definir la redistribución | Módulo 12 |
| Coordinador en calificaciones (§12) | La Matriz de permisos lo deja «Por definir» (secciones C y D) | Por ahora el coordinador no accede a plantillas, planes, cierres ni publicación (opción más restrictiva) | Definir su papel | Módulo 12 |
| IP de la auditoría sin proxy de confianza (§16.3, §23 Despliegue) | La IP solo es fiable si Next está detrás de un proxy que la fije | Sin `PROXIES_DELANTE_DE_NEXT` no se reenvía la IP; se muestra como «IP informada» (D-330, D-344) | Definir el despliegue | Despliegue |
| ~~Cambios de configuración institucional (§3, §16.2)~~ | Resuelto el 07/12/2026 en el módulo 18: los cambios de datos y logotipo se auditan (D-372) | — | — | — |
| Coordinación y auditoría de calificaciones (§16, §12) | Depende del pendiente «Coordinador en calificaciones» | D-335: la coordinación no ve esos eventos (opción restrictiva, no resuelve el pendiente) | Resolver junto con el pendiente de calificaciones | Módulo 12 |
| Base de datos aparte para las pruebas | Las pruebas de integración escriben en la base local y la auditoría inalterable conserva sus filas | Las pruebas usan fechas pasadas para no ensuciar la consulta | Valorar una base de pruebas separada (`.env.test`) | Infraestructura |
| ~~Identidad institucional en los reportes PDF (§17.3, §3)~~ | Resuelto el 07/12/2026 en el módulo 18: comprobante y reportes llevan logotipo, nombre y unidad vigentes (D-370) | — | — | — |
| Límites de exportación (D-349) | 10 000 filas en Excel y 2 000 en PDF son límites técnicos provisionales | Por encima se pide acotar los filtros | Revisarlos con los objetivos de rendimiento (§23) | Rendimiento |
| ~~Colores institucionales (§3.3)~~ | Resuelto el 07/12/2026 (D-368, D-386): color principal y de acento en `/configuracion`; `globals.css` no cambia; el detalle es provisional (D-386) | — | — | — |
| Datos personales de las cuentas protegidas (§2.9) | §2.9 dice que las cuentas protegidas «únicamente permitirán modificar la contraseña mediante el procedimiento disponible» | D-425 (provisional) les deja editar teléfono, fecha de nacimiento, dirección y contactos de emergencia en «Mi perfil» | Confirmar con el usuario si se mantiene o pasan a solo lectura | Ronda de cierre (08/12/2026) |

## D. Detectadas durante la Fase 1 (frontend)
Surgieron al construir la navegación y las pantallas. No se resolvieron: el frontend las dejó pendientes o marcadas como ejemplo.

| Tema | Qué se encontró | Qué hizo el frontend | Acción | Se resuelve en |
|---|---|---|---|---|
| Calificaciones del coordinador | La matriz de permisos dice «Por definir» para plantillas, planes, cierre y publicación | La ruta `/calificaciones` solo se habilita al administrador | Definir su papel | Módulo 12 |
| ~~Grupos~~ | Resuelto con D-102…D-112 (02/12/2026): el coordinador y el administrador consultan; gestiona el tutor | — | — | — |
| ~~Reasignaciones~~ | Resuelto con D-084 (02/12/2026) para cursos y asignaturas: solo el administrador | — | — | — |
| Indicadores del panel ejecutivo | El v0.3 no los define | El panel muestra datos de demostración | Definir indicadores y fórmulas | Módulo 13 |
| Recordatorios | No hay anticipación definida | Se quitó del código la secuencia 15·10·5·3·1 | Definir | Módulo 14 |
| ~~Reglas de riesgo~~ | Resuelto el 07/12/2026 (D-389…D-399). El tamaño máximo (20 MB, D-049) y los tipos de archivo (§15.2, D-309) ya están fijados | El riesgo se calcula y se muestra por rol | — | — |
| ~~Nivel de riesgo visible para el estudiante~~ | Resuelto el 07/12/2026 con D-392 | «Mi curso» muestra progreso, nivel y orientación | — | — |
| Alcance del coordinador por programa | El backend limita a la coordinación a sus programas asignados; la demostración no filtra | Con backend, el coordinador ve solo los estudiantes de sus programas | Queda pendiente solo si cambia el modelo de asignación definitivo | Módulos 1 y 9 |
| Centro de notificaciones | Con backend hay contador y bandeja (módulo 14) | En modo demostración el botón sigue en «Próximamente» | Pendientes: prioridad, «marcar todas» y recordatorios | Módulo 14 |

## F. Futuro: reglas configurables por institución
> [!info] Aplazado por decisión del usuario el 07/12/2026
> Que estas reglas puedan configurarse por institución se aplaza a una fase futura; por ahora quedan como están o abiertas, sin inventar valores. El producto es una base adaptable (D-378), pero su configuración no se construye ahora.

Entran en esa fase:
- **P3, nota mínima por programa o asignatura:** hoy es 70 para todos (D-015).
- **P4, interruptor de coordinación:** el papel de la coordinación en calificaciones y el alcance de lo que ve del riesgo (D-354, D-424).
- **P5, recuperaciones:** hoy no existen y los avisos de riesgo no prometen opciones (D-424).
- **P1, reparto de puntos:** redistribución de ponderaciones y de los puntos liberados por una invalidación.
- **Indicadores del panel ejecutivo:** el v0.3 no los define.
- **Umbrales del riesgo y avisos:** hoy son los criterios v1 fijos (D-389…D-399); no hay módulo para editarlos (§13.4).

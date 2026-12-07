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
- ~~**Asignación de tutores:**~~ resuelto con D-084 (02/12/2026): asigna y reasigna el administrador; el coordinador hace el seguimiento.
- **Recordatorios:** §14 no define anticipación ni frecuencia. *(Módulo 14)*
- **Horario de envío de recordatorios:** sin definir. La zona horaria ya está definida (D-009). *(Módulo 14)*
- **Nivel de riesgo para el estudiante:** el v0.3 no dice si lo ve. *(Módulo 13)*
- **Cierre y publicación de calificaciones:** §12 solo menciona al administrador; falta definir el papel del coordinador. *(Módulo 12)*

## E. Detectadas durante la Fase 2 (backend)
> [!info] Resuelto el 02/12/2026
> D-142…D-159 (actividades, fase A) quedaron confirmadas. La entrega que cuenta cuando un estudiante cambió de grupo se resolvió con D-160.

Los tres pendientes del curso (Suspendida, ediciones En curso y nombre según el estado) se resolvieron con D-128…D-130 (02/12/2026).

| Tema | Qué se encontró | Qué se hizo | Acción | Se resuelve en |
|---|---|---|---|---|
| ~~Documentos adjuntos de la convocatoria (§5.3)~~ | Resuelto el 06/12/2026 en el módulo 15 (D-309…D-316, D-320…D-325): públicos y privados, con versiones y archivo lógico | — | — | — |
| Promedio final del curso (§12.8) | El reporte final pide un «Promedio final», pero el Documento no dice cómo se combinan las notas de las asignaturas (simple, ponderado por créditos u horas…) | El módulo 12 calcula solo la nota de cada asignatura; el promedio del curso se muestra «Pendiente de definición institucional» | Definir la regla de combinación | Módulo 12 |
| Puntos liberados por una invalidación (§12.3) | Mientras no se defina la redistribución (sección A), ¿qué pasa con los puntos que libera una evaluación invalidada? | Sin redistribución automática: quedan «disponibles» en su categoría, el tutor los reasigna a mano y la asignatura no se cierra con puntos sin reasignar | Confirmar o sustituir al definir la redistribución | Módulo 12 |
| Coordinador en calificaciones (§12) | La Matriz de permisos lo deja «Por definir» (secciones C y D) | Por ahora el coordinador no accede a plantillas, planes, cierres ni publicación (opción más restrictiva) | Definir su papel | Módulo 12 |
| IP de la auditoría sin proxy de confianza (§16.3, §23 Despliegue) | La IP solo es fiable si Next está detrás de un proxy que la fije | Sin `PROXIES_DELANTE_DE_NEXT` no se reenvía la IP; se muestra como «IP informada» (D-330, D-344) | Definir el despliegue | Despliegue |
| Cambios de configuración institucional (§3, §16.2) | La configuración general de §3 aún no existe en el backend | No se audita porque no hay qué auditar; la de notificaciones sí se audita | Auditar cuando se construya | Módulo 18 |
| Coordinación y auditoría de calificaciones (§16, §12) | Depende del pendiente «Coordinador en calificaciones» | D-335: la coordinación no ve esos eventos (opción restrictiva, no resuelve el pendiente) | Resolver junto con el pendiente de calificaciones | Módulo 12 |
| Base de datos aparte para las pruebas | Las pruebas de integración escriben en la base local y la auditoría inalterable conserva sus filas | Las pruebas usan fechas pasadas para no ensuciar la consulta | Valorar una base de pruebas separada (`.env.test`) | Infraestructura |
| Identidad institucional en los reportes PDF (§17.3, §3) | Los PDF no llevan logotipo ni nombre de la institución | Se generan con título e identificación del reporte, sin logotipo | Añadirlo cuando exista la configuración institucional | Módulo 18 |
| Límites de exportación (D-349) | 10 000 filas en Excel y 2 000 en PDF son límites técnicos provisionales | Por encima se pide acotar los filtros | Revisarlos con los objetivos de rendimiento (§23) | Rendimiento |
| Colores institucionales (§3.3) | CLAUDE.md prohíbe cambiar los colores sin que el usuario lo pida | Aplazado; propuesta en D-368 (sin tocar globals.css, contraste 4,5:1) | Confirmar con el usuario | Módulo 18 |

## D. Detectadas durante la Fase 1 (frontend)
Surgieron al construir la navegación y las pantallas. No se resolvieron: el frontend las dejó pendientes o marcadas como ejemplo.

| Tema | Qué se encontró | Qué hizo el frontend | Acción | Se resuelve en |
|---|---|---|---|---|
| Calificaciones del coordinador | La matriz de permisos dice «Por definir» para plantillas, planes, cierre y publicación | La ruta `/calificaciones` solo se habilita al administrador | Definir su papel | Módulo 12 |
| ~~Grupos~~ | Resuelto con D-102…D-112 (02/12/2026): el coordinador y el administrador consultan; gestiona el tutor | — | — | — |
| ~~Reasignaciones~~ | Resuelto con D-084 (02/12/2026) para cursos y asignaturas: solo el administrador | — | — | — |
| Indicadores del panel ejecutivo | El v0.3 no los define | El panel muestra datos de demostración | Definir indicadores y fórmulas | Módulo 13 |
| Recordatorios | No hay anticipación definida | Se quitó del código la secuencia 15·10·5·3·1 | Definir | Módulo 14 |
| Reglas de riesgo | Siguen pendientes (§23). El tamaño máximo (20 MB, D-049) y los tipos de archivo (§15.2, D-309) ya están fijados | El riesgo se muestra como «Pendiente de definición institucional» | Definir | Módulo 13 |
| Nivel de riesgo visible para el estudiante | El v0.3 no lo dice | «Mi curso» no lo muestra | Decidir | Módulo 13 |
| Alcance del coordinador por programa | La demostración no filtra por programas asignados | El coordinador ve todos los estudiantes | Definir el modelo de asignación | Módulos 1 y 9 |
| Centro de notificaciones | Pertenece a una fase posterior | El botón de notificaciones indica «Próximamente» y no muestra avisos | Conectarlo con los tipos y preferencias del v0.3 | Módulo 14 |

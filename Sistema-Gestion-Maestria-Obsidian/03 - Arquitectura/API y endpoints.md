# API y endpoints

Borrador, no contrato aprobado. Recursos derivados de los módulos del [[Documento_Maestro_Requisitos_App_Maestria]] v0.3.

| Recurso | Operaciones previstas |
|---|---|
| `/auth` | login, logout, sesión, registro público, verificación de correo, recuperación de contraseña |
| `/users`, `/roles`, `/assignments` | usuarios, roles y asignaciones académicas |
| `/institution` | datos institucionales, logotipo y tema |
| `/faculties`, `/programs`, `/periods` | estructura institucional; activar y desactivar programas solo administrador (D-024, D-029) |
| `/document-types` | catálogo de tipos de documento: lo edita solo el administrador; lo consultan quienes configuran convocatorias (D-023) |
| `/calls` | convocatorias y catálogo público (D-025). Acciones: transiciones manuales de estado, suspender (con motivo), reanudar, cancelar (con motivo) (D-026); cambiar el período adicional de revisión (D-028); duplicar (D-027) |
| `/applications` | postulaciones, documentos, revisiones y correcciones |
| `/admissions`, `/waitlist`, `/seat-offers` | decisiones de admisión, cupos (disponibles calculados, D-031), lista de espera y ofertas de vacante; anular oferta con motivo (D-032) |
| `/enrollments` | matrículas; retiro con motivo y fecha; comprobante PDF con código único y verificación (D-033). Implementado como `/matriculas`, `/mi-matricula` y `/verificacion` (ver abajo) |
| `/courses`, `/modules`, `/subjects`, `/groups` | estructura académica y grupos; duplicar cursos (D-027). Implementado como `/cursos`, `/modulos`, `/asignaturas` y `/mi-curso` (ver abajo); los grupos siguen pendientes |
| `/activities`, `/submissions` | actividades, entregas, intentos y calificación |
| `/assessments`, `/question-bank`, `/attempts` | evaluaciones en línea |
| `/grading` | plantillas, planes, cierre y publicación |
| `/follow-up`, `/risk` | contactos, compromisos y evaluaciones de riesgo |
| `/notifications` | notificaciones, tipos y preferencias |
| `/files` | carga, versiones y descarga autorizada |
| `/reports` | PDF y Excel |
| `/audit` | auditoría |

## Rutas implementadas
### Matrículas (§8, D-065 a D-075)
| Ruta | Rol | Descripción |
|---|---|---|
| `GET /matriculas/candidatas?convocatoriaId=` | Administrador; coordinador (sus programas) | Admitidas con cupo vigente y sin matrícula |
| `POST /matriculas` (`postulacionId`) | Ídem | Registra la matrícula y genera el comprobante PDF (D-067) |
| `GET /matriculas?convocatoriaId=&estado=` | Ídem | Lista; fuera de alcance responde 404 |
| `GET /matriculas/:id` | Ídem | Detalle con historial |
| `POST /matriculas/:id/retirar` (`motivo`) | Ídem | Retiro con motivo obligatorio (D-033, D-073) |
| `GET /matriculas/:id/comprobante` | Ídem | PDF; `Cache-Control: no-store` |
| `GET /mi-matricula` | Postulante/Estudiante | Sus matrículas |
| `GET /mi-matricula/:id/comprobante` | Postulante/Estudiante | PDF propio; lo ajeno es 404 |
| `GET /verificacion/matriculas/:codigo` | Público, sin sesión | Validez, estado, programa, convocatoria y fecha, sin datos personales (D-066, D-074); 20 solicitudes por minuto |

### Cursos, módulos y asignaturas (§9, D-076 a D-083)
No hay `POST /cursos` ni `DELETE`: el curso nace con la convocatoria (D-076) y no se borra. Duplicar la convocatoria (`POST /convocatorias/:id/duplicar`, solo administrador) copia también la estructura del curso, sin fechas, estudiantes ni tutores (D-079).

| Ruta | Rol | Descripción |
|---|---|---|
| `GET /cursos?programaId=&periodoId=&estado=` | Administrador; coordinador (sus programas) | Lista. `estado`: en_preparacion, en_curso, finalizado, suspendido o cancelado (derivado, D-077) |
| `GET /cursos/:id` | Ídem | Detalle con módulos y asignaturas |
| `PUT /cursos/:id` | Ídem | Edita nombre y descripción (D-078) |
| `POST /cursos/:id/modulos` | Ídem | Crea un módulo (`nombre`, `descripcion`, `orden`; sin orden va al final) |
| `POST /cursos/:id/asignaturas` | Ídem | Crea una asignatura (`moduloId` opcional; sin él es directa) |
| `PUT /modulos/:id` | Ídem | Edita nombre, descripción y orden |
| `POST /modulos/:id/quitar` | Ídem | Quita el módulo; responde 200 con el curso |
| `PUT /asignaturas/:id` | Ídem | Edita; con `moduloId` la mueve a un módulo y con `null` la deja directa |
| `POST /asignaturas/:id/quitar` | Ídem | Quita la asignatura; responde 200 con el curso |
| `GET /mi-curso` | Postulante/Estudiante | Cursos de sus matrículas **vigentes** con la estructura (D-082) |

Errores:
- **404:** curso, módulo o asignatura inexistente o fuera del alcance del coordinador.
- **400:** `nombre-vacio` (nombre en blanco), `modulo-invalido` (el módulo no existe o es de otro curso) y fallos de validación (longitudes, `orden` entre 0 y 100000, `estado` desconocido).
- **409:** `nombre-duplicado` (sin distinguir mayúsculas, D-081), `modulo-con-asignaturas` (D-081), `estructura-solo-lectura` (convocatoria Cerrada, Cancelada o Suspendida) y `estructura-bloqueada` (En curso: no se quita ni se mueve; D-080).
- Las ediciones de nombre y descripción del curso siguen las mismas reglas de estado; los límites con Suspendida y En curso están pendientes de confirmar (ver [[Decisiones pendientes]], sección E).

Definir DTOs, filtros, paginación, errores y autorización antes de desarrollar en paralelo.

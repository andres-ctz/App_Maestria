import { TEXTO_ESCALA } from "@/lib/config/calificaciones"
import type { Role } from "@/lib/types"

/**
 * Registro de rutas de la aplicación.
 *
 * Es la única fuente de verdad de qué rutas existen, qué roles pueden entrar y qué
 * pantallas son todavía provisionales. Lo usan el proxy, la navegación, las migas de
 * pan y las pruebas. No importa componentes de React para poder ejecutarse en el proxy.
 *
 * Permisos: se derivan de la Matriz de permisos (borrador del v0.3). Donde la matriz
 * dice «Por definir», la ruta NO se habilita para ese rol.
 */

export type EstadoRuta = "implementada" | "provisional"

export interface DefinicionRuta {
  id: string
  ruta: string
  titulo: string
  descripcion: string
  /** Roles con acceso. Vacío no es válido: toda ruta privada tiene al menos un rol. */
  roles: Role[]
  estado: EstadoRuta
  /** Ruta accesible sin sesión. */
  publica?: boolean
  /** Solo aplica al rol Postulante/Estudiante: la sección depende del estado de su cuenta. */
  requiere?: "matricula" | "postulacion"
  /** Módulo del Documento Maestro v0.3 (§1.4). */
  modulo?: string
  incluira?: string[]
  pendientes?: string[]
}

const TODOS: Role[] = ["admin", "coordinador", "tutor", "postulante"]
const GESTION: Role[] = ["admin", "coordinador"]

export const RUTAS: DefinicionRuta[] = [
  // ---------------------------------------------------------------- implementadas
  { id: "dashboard", ruta: "/dashboard", titulo: "Panel ejecutivo", descripcion: "Conteos reales de matrículas, postulaciones, entregas por revisar y compromisos vencidos; recuentos por nivel de riesgo; los indicadores ejecutivos siguen pendientes de definición institucional.", roles: GESTION, estado: "implementada", modulo: "13. Seguimiento académico y riesgos" },
  { id: "estudiantes", ruta: "/estudiantes", titulo: "Estudiantes y seguimiento", descripcion: "Seguimiento de los estudiantes matriculados: bitácora, compromisos y nivel de riesgo académico.", roles: GESTION, estado: "implementada", modulo: "13. Seguimiento académico y riesgos" },
  { id: "tutor", ruta: "/tutor", titulo: "Mis estudiantes", descripcion: "Seguimiento de los estudiantes de los cursos y asignaturas que tienes asignados: bitácora, compromisos y nivel de riesgo.", roles: ["tutor"], estado: "implementada", modulo: "13. Seguimiento académico y riesgos" },
  { id: "tutor-por-revisar", ruta: "/tutor/por-revisar", titulo: "Por revisar", descripcion: "Entregas de actividades y evaluaciones que esperan tu revisión, de las asignaturas que alcanzas.", roles: ["tutor"], estado: "implementada", modulo: "11. Evaluaciones en línea" },
  { id: "estudiante", ruta: "/estudiante", titulo: "Mi curso", descripcion: "Estado de tu matrícula, avance y próximas entregas.", roles: ["postulante"], requiere: "matricula", estado: "implementada", modulo: "7. Matrículas" },
  { id: "estudiante-actividades", ruta: "/estudiante/actividades", titulo: "Mis actividades", descripcion: "Consulta tus actividades y entrégalas antes del vencimiento.", roles: ["postulante"], requiere: "matricula", estado: "implementada", modulo: "10. Actividades y entregas" },
  { id: "sin-acceso", ruta: "/sin-acceso", titulo: "Sin acceso", descripcion: "No tienes permiso para ver esta sección.", roles: TODOS, estado: "implementada" },

  // ---------------------------------------------------------------- administración y gestión
  { id: "usuarios", ruta: "/usuarios", titulo: "Usuarios y roles", descripcion: "Cuentas de usuario, roles, activación y desactivación.", roles: ["admin"], estado: "implementada", modulo: "1. Usuarios, autenticación y permisos",
    incluira: ["Alta de cuentas institucionales", "Asignaciones de coordinadores a programas; las de tutores se gestionan en cada curso (D-084)"] },
  { id: "configuracion", ruta: "/configuracion", titulo: "Configuración institucional", descripcion: "Datos institucionales y logotipo que se muestran en la plataforma y en los documentos.", roles: ["admin"], estado: "implementada", modulo: "2. Gestión institucional y 18. Configuración institucional",
    incluira: ["Datos institucionales (nombre, unidad, contacto y texto para documentos) con control de versiones", "Logotipo con vista previa, sustitución y retiro", "Enlaces a la configuración inicial y a los tipos de notificación (en Notificaciones)", "Colores institucionales (primario y acento) con validación de contraste (D-386); el rediseño deriva gota, brillos y cáusticas de ese color (D-434)"] },
  { id: "configuracion-inicial", ruta: "/configuracion/inicial", titulo: "Configuración inicial", descripcion: "Lista de comprobación de lo mínimo que debe estar configurado antes de operar (v0.3 §18).", roles: ["admin"], estado: "implementada", modulo: "18. Configuración institucional",
    incluira: ["Cinco pasos con su estado y un enlace a cada pantalla", "Aviso en el panel mientras falte algo (solo informa, no bloquea)"] },
  { id: "configuracion-retencion", ruta: "/configuracion/retencion", titulo: "Retención de datos", descripcion: "Plazos de conservación por tipo de dato, vista previa de lo que se borraría y última ejecución de la tarea diaria.", roles: ["admin"], estado: "implementada", modulo: "18. Configuración institucional",
    incluira: ["Plazos por tipo de dato con «Conservar (sin plazo)» y valores sugeridos", "«Aplicar la retención» desactivada por defecto y con confirmación explícita", "Vista previa sin tocar datos y resultado de la última ejecución", "Lo que nunca se borra y los límites de la anonimización (D-412)"],
    pendientes: ["Tratamiento del personal en los pedidos de eliminación y purga de la auditoría (D-409): pendientes de decisión"] },
  { id: "facultades", ruta: "/facultades", titulo: "Facultades", descripcion: "Catálogo de facultades de la institución.", roles: ["admin"], estado: "implementada", modulo: "3. Facultades, programas y períodos",
    incluira: ["Facultades con código único", "Una facultad con programas activos no se puede desactivar"] },
  { id: "programas", ruta: "/programas", titulo: "Programas", descripcion: "Programas de maestría y su información académica.", roles: GESTION, estado: "implementada", modulo: "3. Facultades, programas y períodos",
    incluira: ["Programas con código institucional, facultad, modalidad y estado", "Información académica y duración"],
    pendientes: ["Quién crea y activa los programas (Decisiones pendientes, sección C)"] },
  { id: "periodos", ruta: "/periodos", titulo: "Períodos académicos", descripcion: "Períodos académicos y su relación con los programas.", roles: GESTION, estado: "implementada", modulo: "3. Facultades, programas y períodos",
    incluira: ["Períodos con código, fechas y estado", "Relación entre programas y períodos"] },
  { id: "convocatorias", ruta: "/convocatorias", titulo: "Convocatorias", descripcion: "Convocatorias por programa y período.", roles: GESTION, estado: "implementada", modulo: "4. Convocatorias",
    incluira: ["Fechas, cupos y estado de cada convocatoria", "Requisitos y documentos solicitados, configurables por convocatoria (el formulario de postulación tiene estructura fija)", "Documentos públicos y privados de la convocatoria, con versiones, archivado y descarga (PDF, Word, Excel, JPG, PNG y ZIP; hasta 20 MB)"] },
  { id: "tipos-documento", ruta: "/tipos-documento", titulo: "Tipos de documento", descripcion: "Catálogo de documentos que piden las convocatorias.", roles: ["admin"], estado: "implementada", modulo: "4. Convocatorias",
    incluira: ["Catálogo editable por el administrador (D-023)", "Un tipo inactivo no se puede pedir en convocatorias nuevas"] },
  { id: "postulaciones", ruta: "/postulaciones", titulo: "Postulaciones", descripcion: "Revisión de postulaciones y sus documentos.", roles: GESTION, estado: "implementada", modulo: "5. Postulaciones y documentos",
    incluira: ["Revisión documental por requisito", "Solicitudes de corrección", "Los ocho estados de la postulación del v0.3 (§6.3) y su historial"] },
  { id: "admisiones", ruta: "/admisiones", titulo: "Admisiones y lista de espera", descripcion: "Decisiones de admisión, cupos y lista de espera.", roles: GESTION, estado: "implementada", modulo: "6. Admisiones y listas de espera",
    incluira: ["Decisiones de admisión con responsable, fecha y observaciones", "Cupos de la convocatoria: asignados, reservados por ofertas y disponibles, sin doble asignación", "Lista de espera por fecha de validación", "Ofertas de vacante con plazo de respuesta: el postulante las acepta o rechaza (rechazar es desistir) y el coordinador las anula o ofrece la vacante a la siguiente persona"] },
  { id: "matriculas", ruta: "/matriculas", titulo: "Matrículas", descripcion: "Matrículas de los estudiantes admitidos.", roles: GESTION, estado: "implementada", modulo: "7. Matrículas",
    incluira: ["Matrícula registrada a mano desde una postulación admitida con cupo vigente", "Comprobante en PDF con código de verificación público (D-033)", "Retiro con motivo e historial de estados (D-035)"] },
  { id: "cursos", ruta: "/cursos", titulo: "Cursos y asignaturas", descripcion: "Cursos preparatorios, módulos y asignaturas.", roles: GESTION, estado: "implementada", modulo: "8. Cursos, módulos y asignaturas",
    incluira: ["Un curso por convocatoria, con módulos opcionales y asignaturas", "La estructura se edita según el estado del curso: libre antes de empezar, parcial En curso y de solo lectura al cerrar (D-080)"] },
  { id: "solicitudes-plazo", ruta: "/solicitudes-plazo", titulo: "Extensiones y reaperturas", descripcion: "Solicitudes de más plazo de los tutores para actividades y evaluaciones: aprobar o rechazar.", roles: GESTION, estado: "implementada", modulo: "10. Actividades y entregas",
    incluira: ["Bandeja de solicitudes de los programas que alcanzas, filtrable por estado", "Concesión directa desde la página de cada actividad o evaluación (reapertura, extensión o, en evaluaciones, más tiempo)"] },
  { id: "tutores", ruta: "/tutores", titulo: "Tutores y asignaciones", descripcion: "Consulta de los tutores asignados a los cursos.", roles: GESTION, estado: "implementada", modulo: "9. Tutores, coordinadores y grupos",
    incluira: ["Consulta de solo lectura del reporte «Tutores» con el alcance de tu rol (D-430)", "Las asignaciones se gestionan en el detalle de cada curso: el administrador las cambia y el coordinador las consulta (D-084)", "La exportación a Excel y PDF está en Reportes"] },
  { id: "calificaciones", ruta: "/calificaciones", titulo: "Calificaciones", descripcion: "Plantillas institucionales de calificación y cierre y publicación de calificaciones por curso.", roles: ["admin"], estado: "implementada", modulo: "12. Calificaciones y ponderaciones",
    incluira: [TEXTO_ESCALA, "Plantillas institucionales con categorías cuya suma es de cien puntos", "Activación y desactivación de plantillas", "Cierre y publicación de las calificaciones de todas las asignaturas de un curso"],
    pendientes: ["Si la nota mínima puede variar por programa o asignatura", "Detalle de la redistribución de ponderaciones (v0.3 §23)", "Papel del coordinador en el cierre y la publicación (la matriz de permisos dice «Por definir»)"] },
  { id: "auditoria", ruta: "/auditoria", titulo: "Auditoría y trazabilidad", descripcion: "Registro de las operaciones importantes del sistema.", roles: GESTION, estado: "implementada", modulo: "16. Auditoría",
    incluira: ["Consulta de eventos con filtros por fecha, categoría, acción, recurso, programa y usuario", "Detalle con los valores anterior y nuevo", "Alcance global para el administrador y por programa para el coordinador"],
    pendientes: ["Retención de los registros (v0.3 §23)", "Papel del coordinador en calificaciones"] },
  { id: "reportes", ruta: "/reportes", titulo: "Reportes", descripcion: "Reportes de admisión, académicos y de seguimiento según tu alcance.", roles: TODOS, requiere: "matricula", estado: "implementada", modulo: "17. Reportes y exportaciones",
    incluira: ["Quince reportes agrupados por tema, con filtros, paginación y alcance según el rol (administración, coordinación y tutor)", "Exportación a Excel y PDF con los filtros aplicados, con registro en la auditoría (límites de 10 000 filas en Excel y 2 000 en PDF)", "El estudiante ve enlaces a su comprobante y a sus calificaciones publicadas"],
    pendientes: ["Papel de la coordinación en calificaciones"] },

  // ---------------------------------------------------------------- tutor
  { id: "tutor-cursos", ruta: "/tutor/cursos", titulo: "Mis cursos y asignaturas", descripcion: "Cursos y asignaturas que tienes asignados.", roles: ["tutor"], estado: "implementada", modulo: "8. Cursos, módulos y asignaturas",
    incluira: ["Consulta de los cursos y asignaturas asignados", "Estudiantes matriculados en cada uno"] },
  { id: "tutor-actividades", ruta: "/tutor/actividades", titulo: "Actividades", descripcion: "Crea y administra las actividades de tus asignaturas y consulta sus entregas.", roles: ["tutor"], estado: "implementada", modulo: "10. Actividades y entregas",
    incluira: ["Actividades individuales o por grupo, con fechas, instrucciones y adjuntos", "Entregas de los estudiantes con sus intentos y archivos, y quién falta por entregar", "Revisión, calificación y publicación de las entregas; extensiones y reaperturas de plazo"] },
  { id: "tutor-evaluaciones", ruta: "/tutor/evaluaciones", titulo: "Evaluaciones", descripcion: "Banco de preguntas y evaluaciones en línea de tus asignaturas.", roles: ["tutor"], estado: "implementada", modulo: "11. Evaluaciones en línea",
    incluira: ["Banco de preguntas por asignatura y tema, con versiones", "Evaluaciones con tiempo e intentos, preguntas cerradas y nota automática provisional", "Preguntas abiertas, revisión y publicación de calificaciones"] },
  { id: "tutor-calificaciones", ruta: "/tutor/calificaciones", titulo: "Calificaciones", descripcion: "Plan de calificación y ponderaciones de tus asignaturas.", roles: ["tutor"], estado: "implementada", modulo: "12. Calificaciones y ponderaciones",
    incluira: [TEXTO_ESCALA, "Plan de calificación de cada asignatura dentro de la plantilla institucional", "Ponderación de actividades y evaluaciones por categoría", "Calificaciones provisionales de los estudiantes y condiciones para el cierre", "Con el cierre o la publicación hechos por la administración, el plan queda en solo lectura"],
    pendientes: ["Redistribución automática de puntos liberados (v0.3 §23)"] },
  { id: "tutor-grupos", ruta: "/tutor/grupos", titulo: "Grupos", descripcion: "Grupos de estudiantes de tus asignaturas.", roles: ["tutor"], estado: "implementada", modulo: "9. Tutores, coordinadores y grupos",
    incluira: ["Grupos de estudiantes por asignatura", "Solo el tutor mueve estudiantes entre grupos"] },

  // ---------------------------------------------------------------- postulante / estudiante
  { id: "postulante-postulaciones", ruta: "/postulante/postulaciones", titulo: "Mis postulaciones", descripcion: "Estado de tus postulaciones y de tus documentos.", roles: ["postulante"], requiere: "postulacion", estado: "implementada", modulo: "5. Postulaciones y documentos",
    incluira: ["Estado de cada postulación", "Carga y corrección de documentos", "Resultado de la admisión"] },
  { id: "estudiante-evaluaciones", ruta: "/estudiante/evaluaciones", titulo: "Evaluaciones", descripcion: "Evaluaciones disponibles en tus asignaturas.", roles: ["postulante"], requiere: "matricula", estado: "implementada", modulo: "11. Evaluaciones en línea",
    incluira: ["Evaluaciones disponibles y su ventana de fechas", "Rendición en línea con temporizador y revisión según la configuración de cada evaluación"] },
  { id: "estudiante-calificaciones", ruta: "/estudiante/calificaciones", titulo: "Calificaciones", descripcion: "Calificaciones publicadas de tus asignaturas.", roles: ["postulante"], requiere: "matricula", estado: "implementada", modulo: "12. Calificaciones y ponderaciones",
    incluira: [TEXTO_ESCALA, "Calificaciones publicadas por asignatura", "Promedio final y resultado del curso (Aprobado / No aprobado) cuando se publican todas las asignaturas", "Reporte final en PDF del curso"] },

  // ---------------------------------------------------------------- transversales
  { id: "notificaciones", ruta: "/notificaciones", titulo: "Notificaciones", descripcion: "Tus notificaciones, tus preferencias por canal y, para administración, la configuración y el historial de envíos.", roles: TODOS, estado: "implementada", modulo: "14. Notificaciones",
    incluira: ["Notificaciones internas de la plataforma", "Preferencias por categoría y canal, dentro de lo que habilita la institución", "Configuración institucional por categoría y historial de envíos (administración)", "Notificaciones internas y correos simulados en el entorno local; no se envían correos reales en esta etapa"],
    pendientes: ["Recordatorios de plazo: anticipación y frecuencia (pendiente de definición institucional)"] },
  { id: "perfil", ruta: "/perfil", titulo: "Mi perfil", descripcion: "Tus datos personales y de contacto.", roles: TODOS, estado: "implementada", modulo: "1. Usuarios, autenticación y permisos",
    incluira: ["Nombres, apellidos, identificación y correo de solo lectura", "Teléfono, fecha de nacimiento y dirección editables", "Hasta tres contactos de emergencia (D-425)"] },

  // ---------------------------------------------------------------- públicas
  { id: "portada", ruta: "/", titulo: "Portada", descripcion: "Presentación de la institución, convocatorias abiertas y recorrido para postular.", roles: [], estado: "implementada", publica: true, modulo: "4. Convocatorias",
    incluira: ["Portada pública con la oferta y las convocatorias reales", "Recorrido interactivo de la postulación"] },
  { id: "login", ruta: "/login", titulo: "Iniciar sesión", descripcion: "Accede a tu cuenta.", roles: [], estado: "implementada", publica: true },
  { id: "registro", ruta: "/registro", titulo: "Registro de postulantes", descripcion: "Crea tu cuenta de postulante.", roles: [], estado: "implementada", publica: true, modulo: "1. Usuarios, autenticación y permisos",
    incluira: ["Registro público solo para postulantes", "Verificación del correo electrónico"] },
  { id: "recuperar-contrasena", ruta: "/recuperar-contrasena", titulo: "Recuperar contraseña", descripcion: "Restablece tu contraseña.", roles: [], estado: "implementada", publica: true, modulo: "1. Usuarios, autenticación y permisos",
    incluira: ["Recuperación de la contraseña por el propio usuario", "El administrador no puede ver ni fijar contraseñas ajenas"] },
  { id: "nueva-contrasena", ruta: "/nueva-contrasena", titulo: "Crear contraseña", descripcion: "Crea tu contraseña con el enlace que recibiste por correo.", roles: [], estado: "implementada", publica: true, modulo: "1. Usuarios, autenticación y permisos" },
  { id: "verificar-correo", ruta: "/verificar-correo", titulo: "Verificar correo", descripcion: "Confirma tu correo electrónico.", roles: [], estado: "implementada", publica: true, modulo: "1. Usuarios, autenticación y permisos",
    incluira: ["Confirmación del correo del postulante después del registro"] },
  { id: "catalogo", ruta: "/catalogo", titulo: "Convocatorias disponibles", descripcion: "Catálogo público de convocatorias.", roles: [], estado: "implementada", publica: true, modulo: "4. Convocatorias",
    incluira: ["Catálogo público de convocatorias", "Detalle de requisitos y documentos públicos"] },
  { id: "verificar", ruta: "/verificar", titulo: "Verificar comprobante", descripcion: "Comprueba un comprobante de matrícula con su código.", roles: [], estado: "implementada", publica: true, modulo: "7. Matrículas",
    incluira: ["Verificación pública del comprobante: solo validez, estado, programa, convocatoria y fecha, sin datos personales"] },
]

/**
 * Rutas privadas con un parámetro (`/cursos/<id>`). No son comodines: solo se acepta un único segmento con
 * el formato de un identificador. La ruta base (`/cursos`) sigue en `RUTAS`; el acceso es el de la base.
 */
const RUTAS_CON_PARAMETRO: { prefijo: string; segmento: RegExp; definicion: Omit<DefinicionRuta, "ruta"> }[] = [
  {
    prefijo: "/reportes/",
    segmento: /^[a-z][a-z-]{0,40}$/,
    definicion: { id: "reportes-detalle", titulo: "Reporte", descripcion: "Un reporte con sus filtros, alcance y paginación.", roles: ["admin", "coordinador", "tutor"], estado: "implementada", modulo: "17. Reportes y exportaciones" },
  },
  {
    prefijo: "/auditoria/",
    segmento: /^[A-Za-z0-9_-]{1,40}$/,
    definicion: { id: "auditoria-detalle", titulo: "Evento de auditoría", descripcion: "Detalle de un evento con sus valores anterior y nuevo.", roles: GESTION, estado: "implementada", modulo: "16. Auditoría" },
  },
  {
    prefijo: "/cursos/",
    segmento: /^[A-Za-z0-9_-]{1,40}$/,
    definicion: { id: "cursos-detalle", titulo: "Curso", descripcion: "Datos del curso y su estructura de módulos y asignaturas.", roles: GESTION, estado: "implementada", modulo: "8. Cursos, módulos y asignaturas" },
  },
  {
    prefijo: "/tutor/cursos/",
    segmento: /^[A-Za-z0-9_-]{1,40}$/,
    definicion: { id: "tutor-cursos-detalle", titulo: "Curso", descripcion: "Estructura del curso y estudiantes matriculados, según tu asignación.", roles: ["tutor"], estado: "implementada", modulo: "8. Cursos, módulos y asignaturas" },
  },
  {
    prefijo: "/tutor/actividades/",
    segmento: /^[A-Za-z0-9_-]{1,40}$/,
    definicion: { id: "tutor-actividades-asignatura", titulo: "Actividades de la asignatura", descripcion: "Actividades de una asignatura que tienes asignada.", roles: ["tutor"], estado: "implementada", modulo: "10. Actividades y entregas" },
  },
  {
    prefijo: "/tutor/actividades/",
    segmento: /^[A-Za-z0-9_-]{1,40}\/[A-Za-z0-9_-]{1,40}$/,
    definicion: { id: "tutor-actividades-detalle", titulo: "Actividad", descripcion: "Datos de la actividad, sus adjuntos, entregas e historial.", roles: ["tutor"], estado: "implementada", modulo: "10. Actividades y entregas" },
  },
  {
    prefijo: "/cursos/",
    segmento: /^[A-Za-z0-9_-]{1,40}\/actividades\/[A-Za-z0-9_-]{1,40}$/,
    definicion: { id: "cursos-actividad-detalle", titulo: "Actividad", descripcion: "Consulta de una actividad del curso y sus entregas.", roles: GESTION, estado: "implementada", modulo: "10. Actividades y entregas" },
  },
  {
    prefijo: "/estudiante/actividades/",
    segmento: /^[A-Za-z0-9_-]{1,40}$/,
    definicion: { id: "estudiante-actividades-detalle", titulo: "Actividad", descripcion: "Instrucciones, adjuntos e intentos de una actividad de tu curso.", roles: ["postulante"], requiere: "matricula", estado: "implementada", modulo: "10. Actividades y entregas" },
  },
  {
    prefijo: "/tutor/evaluaciones/",
    segmento: /^[A-Za-z0-9_-]{1,40}$/,
    definicion: { id: "tutor-evaluaciones-asignatura", titulo: "Evaluaciones de la asignatura", descripcion: "Evaluaciones de una asignatura que tienes asignada.", roles: ["tutor"], estado: "implementada", modulo: "11. Evaluaciones en línea" },
  },
  {
    prefijo: "/tutor/evaluaciones/",
    segmento: /^[A-Za-z0-9_-]{1,40}\/banco$/,
    definicion: { id: "tutor-evaluaciones-banco", titulo: "Banco de preguntas", descripcion: "Temas, preguntas y versiones del banco de una asignatura.", roles: ["tutor"], estado: "implementada", modulo: "11. Evaluaciones en línea" },
  },
  {
    prefijo: "/tutor/evaluaciones/",
    segmento: /^[A-Za-z0-9_-]{1,40}\/[A-Za-z0-9_-]{1,40}$/,
    definicion: { id: "tutor-evaluaciones-detalle", titulo: "Evaluación", descripcion: "Configuración, preguntas e intentos de una evaluación y estadísticas.", roles: ["tutor"], estado: "implementada", modulo: "11. Evaluaciones en línea" },
  },
  {
    prefijo: "/tutor/evaluaciones/",
    segmento: /^[A-Za-z0-9_-]{1,40}\/[A-Za-z0-9_-]{1,40}\/intentos\/[A-Za-z0-9_-]{1,40}$/,
    definicion: { id: "tutor-evaluaciones-intento", titulo: "Intento de evaluación", descripcion: "Respuestas de un estudiante en un intento.", roles: ["tutor"], estado: "implementada", modulo: "11. Evaluaciones en línea" },
  },
  {
    prefijo: "/cursos/",
    segmento: /^[A-Za-z0-9_-]{1,40}\/evaluaciones$/,
    definicion: { id: "cursos-evaluaciones", titulo: "Evaluaciones del curso", descripcion: "Consulta de las evaluaciones del curso.", roles: GESTION, estado: "implementada", modulo: "11. Evaluaciones en línea" },
  },
  {
    prefijo: "/cursos/",
    segmento: /^[A-Za-z0-9_-]{1,40}\/evaluaciones\/[A-Za-z0-9_-]{1,40}$/,
    definicion: { id: "cursos-evaluacion-detalle", titulo: "Evaluación", descripcion: "Consulta de una evaluación del curso, sus intentos y estadísticas.", roles: GESTION, estado: "implementada", modulo: "11. Evaluaciones en línea" },
  },
  {
    prefijo: "/cursos/",
    segmento: /^[A-Za-z0-9_-]{1,40}\/evaluaciones\/[A-Za-z0-9_-]{1,40}\/intentos\/[A-Za-z0-9_-]{1,40}$/,
    definicion: { id: "cursos-evaluacion-intento", titulo: "Intento de evaluación", descripcion: "Consulta de las respuestas de un intento.", roles: GESTION, estado: "implementada", modulo: "11. Evaluaciones en línea" },
  },
  {
    prefijo: "/estudiante/evaluaciones/",
    segmento: /^[A-Za-z0-9_-]{1,40}$/,
    definicion: { id: "estudiante-evaluaciones-detalle", titulo: "Evaluación", descripcion: "Ventana de fechas, reglas e intentos de una evaluación de tu curso.", roles: ["postulante"], requiere: "matricula", estado: "implementada", modulo: "11. Evaluaciones en línea" },
  },
  {
    prefijo: "/estudiante/evaluaciones/",
    segmento: /^[A-Za-z0-9_-]{1,40}\/intentos\/[A-Za-z0-9_-]{1,40}$/,
    definicion: { id: "estudiante-evaluaciones-intento", titulo: "Intento de evaluación", descripcion: "Rendición y revisión de tu intento.", roles: ["postulante"], requiere: "matricula", estado: "implementada", modulo: "11. Evaluaciones en línea" },
  },
  {
    prefijo: "/tutor/calificaciones/",
    segmento: /^[A-Za-z0-9_-]{1,40}$/,
    definicion: { id: "tutor-calificaciones-asignatura", titulo: "Plan de calificación", descripcion: "Plan de calificación y ponderaciones de una asignatura que tienes asignada.", roles: ["tutor"], estado: "implementada", modulo: "12. Calificaciones y ponderaciones" },
  },
  {
    prefijo: "/calificaciones/asignaturas/",
    segmento: /^[A-Za-z0-9_-]{1,40}$/,
    definicion: { id: "calificaciones-asignatura", titulo: "Plan de calificación", descripcion: "Plan de calificación de una asignatura: plantilla, cierre, reapertura, publicación e historial de versiones.", roles: ["admin"], estado: "implementada", modulo: "12. Calificaciones y ponderaciones" },
  },
  {
    prefijo: "/tutor/estudiantes/",
    segmento: /^[A-Za-z0-9_-]{1,40}$/,
    definicion: { id: "tutor-estudiantes-detalle", titulo: "Seguimiento del estudiante", descripcion: "Bitácora, compromisos y riesgo de un estudiante de tus cursos.", roles: ["tutor"], estado: "implementada", modulo: "13. Seguimiento académico y riesgos" },
  },
  {
    prefijo: "/tutor/grupos/",
    segmento: /^[A-Za-z0-9_-]{1,40}$/,
    definicion: { id: "tutor-grupos-detalle", titulo: "Grupos de la asignatura", descripcion: "Conjuntos de grupos de una asignatura que tienes asignada.", roles: ["tutor"], estado: "implementada", modulo: "9. Tutores, coordinadores y grupos" },
  },
]

function buscarRutaConParametro(ruta: string): DefinicionRuta | undefined {
  const r = RUTAS_CON_PARAMETRO.find((p) => ruta.startsWith(p.prefijo) && p.segmento.test(ruta.slice(p.prefijo.length)))
  return r && { ...r.definicion, ruta }
}

/**
 * Prefijos públicos explícitos. No son comodines: solo se acepta el resto de la ruta con el formato exacto indicado:
 * un código de comprobante (`/verificar/<código>`) o la descarga de un documento del catálogo
 * (`/descargas/catalogo/<convocatoria>/<documento>`, D-314) o el logotipo institucional (`/descargas/institucion/logotipo`, D-363). Ni `/verificar` sola ni `/verificarX` ni rutas más
 * profundas quedan cubiertas por esta lista.
 */
const PREFIJOS_PUBLICOS: { prefijo: string; segmento: RegExp }[] = [
  { prefijo: "/verificar/", segmento: /^[A-Za-z0-9-]{1,64}$/ },
  { prefijo: "/descargas/catalogo/", segmento: /^[A-Za-z0-9_-]{1,40}\/[A-Za-z0-9_-]{1,40}$/ },
  // Logotipo institucional (§3.1, D-363): lo ven el login y el catálogo, sin sesión. Solo esa ruta exacta; la `v` va en la consulta.
  { prefijo: "/descargas/institucion/", segmento: /^logotipo$/ },
]

function coincidePrefijoPublico(ruta: string): boolean {
  return PREFIJOS_PUBLICOS.some((p) => ruta.startsWith(p.prefijo) && p.segmento.test(ruta.slice(p.prefijo.length)))
}

export function normalizarRuta(pathname: string): string {
  const limpia = pathname.split("?")[0].split("#")[0]
  return limpia.length > 1 && limpia.endsWith("/") ? limpia.slice(0, -1) : limpia
}

export function buscarRuta(pathname: string): DefinicionRuta | undefined {
  const ruta = normalizarRuta(pathname)
  return RUTAS.find((r) => r.ruta === ruta) ?? buscarRutaConParametro(ruta)
}

export function esRutaPublica(pathname: string): boolean {
  const ruta = normalizarRuta(pathname)
  return ruta === "/salir" || RUTAS.some((r) => r.publica && r.ruta === ruta) || coincidePrefijoPublico(ruta)
}

/** Títulos para las migas de pan: el último segmento de cada ruta registrada. */
export const titulosPorSegmento: Record<string, string> = {
  ...Object.fromEntries(RUTAS.filter((r) => r.ruta !== "/").map((r) => [r.ruta.split("/").filter(Boolean).pop() as string, r.titulo])),
  tutor: "Mis estudiantes",
  estudiante: "Mi curso",
  postulante: "Postulante",
}

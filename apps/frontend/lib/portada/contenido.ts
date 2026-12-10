/**
 * Contenido de muestra de la portada pública «/».
 *
 * Todo lo de este archivo es texto de relleno hasta que la institución lo personalice (D-443): presentación,
 * valores, programas de ejemplo, el recorrido de postulación, testimonios y preguntas frecuentes. Los nombres de
 * personas son ficticios. El nombre, la unidad y el logotipo salen de la configuración institucional, y las
 * convocatorias, los cupos y los programas con convocatoria salen del catálogo real; aquí no se inventan cifras.
 */

export const portadaHero = {
  titular: "Tu maestría empieza con una buena preparación",
  frase:
    "Elige una convocatoria abierta, sube tus documentos en línea y sigue tu postulación hasta la matrícula, todo en un mismo lugar.",
}

/** Presentación de la institución; `nombre` es el de la configuración institucional. */
export function presentacionInstitucion(nombre: string) {
  return {
    titulo: "Un curso preparatorio pensado para que llegues bien a la maestría",
    parrafos: [
      `${nombre} reúne en un solo sitio sus cursos preparatorios: convocatorias con fechas y cupos claros, requisitos publicados y una postulación que se sigue paso a paso.`,
      "Cada curso combina contenidos, actividades y evaluaciones en línea con el acompañamiento de un tutor, para que llegues al inicio de la maestría con las bases que necesitas.",
    ],
  }
}

export type IconoValor = "tutoria" | "hibrida" | "seguimiento"

export const valores: { icono: IconoValor; titulo: string; texto: string }[] = [
  {
    icono: "tutoria",
    titulo: "Acompañamiento tutorial",
    texto: "Un tutor revisa tus entregas, responde tus dudas y te indica cómo mejorar antes de la siguiente actividad.",
  },
  {
    icono: "hibrida",
    titulo: "Modalidad a tu medida",
    texto: "Programas presenciales, híbridos o en línea, según lo que publique cada convocatoria.",
  },
  {
    icono: "seguimiento",
    titulo: "Seguimiento en línea",
    texto: "Consulta tus calificaciones, tus entregas y tus avisos sin salir de la plataforma.",
  },
]

export interface ProgramaMuestra {
  codigo: string
  nombre: string
  facultad: string
  modalidad: string
  duracion: string
}

/** Programas de ejemplo; solo se muestran si el catálogo aún no tiene ninguno. */
export const programasMuestra: ProgramaMuestra[] = [
  { codigo: "MGP", nombre: "Maestría en Gestión Pública", facultad: "Facultad de Ciencias Sociales", modalidad: "Híbrida", duracion: "12 semanas" },
  { codigo: "MIS", nombre: "Maestría en Ingeniería de Software", facultad: "Facultad de Ingeniería", modalidad: "Presencial", duracion: "8 semanas" },
  { codigo: "MED", nombre: "Maestría en Educación", facultad: "Facultad de Humanidades", modalidad: "Virtual", duracion: "10 semanas" },
]

export interface PasoRecorrido {
  id: string
  /** Etiqueta breve para el riel (cabe en una cápsula). */
  corto: string
  titulo: string
  haces: string
  necesitas: string[]
  tarda: string
  /** Acción del paso, si la hay. */
  enlace?: { texto: string; href: string }
}

export const DOCUMENTOS_TIPICOS = ["Documento de identidad", "Título de tercer nivel", "Hoja de vida"]

/** El camino real de una postulación: cada convocatoria define sus propios documentos y plazos. */
export const pasosRecorrido: PasoRecorrido[] = [
  {
    id: "cuenta",
    corto: "Cuenta",
    titulo: "Crea tu cuenta",
    haces: "Registras tus datos básicos y eliges una contraseña. Solo tienes que hacerlo una vez.",
    necesitas: ["Un correo al que tengas acceso", "Tu nombre y tu número de identificación"],
    tarda: "Unos 2 minutos",
  },
  {
    id: "correo",
    corto: "Correo",
    titulo: "Confirma tu correo",
    haces: "Te enviamos un mensaje con un botón de confirmación. Al pulsarlo, tu cuenta queda activa.",
    necesitas: ["Acceso a tu bandeja de entrada", "Revisar la carpeta de no deseados si no llega"],
    tarda: "Menos de 1 minuto",
  },
  {
    id: "convocatoria",
    corto: "Convocatoria",
    titulo: "Elige una convocatoria",
    haces: "Compara las convocatorias abiertas, mira sus fechas, cupos y requisitos, y postula a la que te interese.",
    necesitas: ["Revisar el plazo de cierre", "Leer los requisitos de la convocatoria"],
    tarda: "El tiempo que quieras tomarte",
    enlace: { texto: "Ver convocatorias", href: "#convocatorias" },
  },
  {
    id: "documentos",
    corto: "Documentos",
    titulo: "Completa tus datos y sube tus documentos",
    haces: "Llenas tu postulación y subes cada documento pedido. Puedes guardar y volver cuando quieras antes del cierre.",
    necesitas: DOCUMENTOS_TIPICOS,
    tarda: "Entre 15 y 30 minutos",
  },
  {
    id: "revision",
    corto: "Revisión",
    titulo: "Tu postulación se revisa",
    haces: "La coordinación revisa tus documentos. Si algo hay que corregir, te lo indica y puedes volver a enviarlo.",
    necesitas: ["Atender los avisos de la plataforma y del correo", "Corregir lo que se indique dentro del plazo"],
    tarda: "Según el calendario de la convocatoria",
  },
  {
    id: "admision",
    corto: "Admisión",
    titulo: "Conoces el resultado",
    haces: "La coordinación publica si fuiste admitido o admitida. Lo ves en tu cuenta y te llega un aviso.",
    necesitas: ["Entrar a tu cuenta para ver el resultado"],
    tarda: "Según el calendario de la convocatoria",
  },
  {
    id: "matricula",
    corto: "Matrícula",
    titulo: "Te matriculas y empiezas",
    haces: "La coordinación registra tu matrícula en el curso. Descargas tu comprobante, que cualquiera puede verificar con su código.",
    necesitas: ["Estar admitido o admitida", "Guardar tu comprobante"],
    tarda: "Según el calendario de la convocatoria",
    enlace: { texto: "Verificar un comprobante", href: "/verificar" },
  },
]

export interface Testimonio {
  nombre: string
  detalle: string
  texto: string
}

/** Testimonios de ejemplo con nombres ficticios. */
export const testimonios: Testimonio[] = [
  {
    nombre: "Camila Andrade",
    detalle: "Postulante de ejemplo, Gestión Pública",
    texto: "Pude ver los requisitos antes de empezar y subir mis documentos con calma. Cuando me pidieron corregir uno, supe exactamente cuál era.",
  },
  {
    nombre: "Diego Montalvo",
    detalle: "Estudiante de ejemplo, Ingeniería de Software",
    texto: "El tutor revisaba mis entregas y me decía qué mejorar. Llegué al inicio de la maestría con el ritmo que necesitaba.",
  },
  {
    nombre: "Valeria Cevallos",
    detalle: "Postulante de ejemplo, Educación",
    texto: "Lo que más agradecí fue no tener que preguntar en qué estaba mi postulación: siempre se veía el estado y los avisos llegaban al correo.",
  },
  {
    nombre: "Esteban Ruiz",
    detalle: "Estudiante de ejemplo, Gestión Pública",
    texto: "Consultar mis calificaciones y mis entregas desde el celular me ahorró idas a la oficina. Todo estaba en un solo lugar.",
  },
]

export interface Pregunta {
  pregunta: string
  respuesta: string
}

export const preguntas: Pregunta[] = [
  {
    pregunta: "¿Hasta cuándo puedo postular?",
    respuesta: "Cada convocatoria muestra su fecha de cierre y cuántos días faltan. Pasada esa fecha ya no se puede enviar la postulación, así que conviene empezar con tiempo.",
  },
  {
    pregunta: "¿Qué documentos necesito?",
    respuesta: "Los típicos son el documento de identidad, el título de tercer nivel y la hoja de vida, pero cada convocatoria publica su lista exacta. Puedes verla con «Ver requisitos» antes de crear tu cuenta.",
  },
  {
    pregunta: "¿Puedo corregir un documento después de enviarlo?",
    respuesta: "Si la coordinación detecta algo que corregir, tu postulación pasa a «Pendiente de corrección» y la plataforma te indica qué documento cambiar. Lo subes de nuevo y vuelve a revisión.",
  },
  {
    pregunta: "¿Cómo sé si fui admitido o admitida?",
    respuesta: "El resultado aparece en tu cuenta y recibes un aviso. Mientras tanto puedes consultar en cualquier momento el estado de tu postulación.",
  },
  {
    pregunta: "¿Cómo me matriculo una vez admitido?",
    respuesta: "Si eres admitido o admitida, la coordinación registra tu matrícula en el curso. Desde tu cuenta descargas el comprobante, que lleva un código único.",
  },
  {
    pregunta: "¿Cómo se verifica un comprobante de matrícula?",
    respuesta: "Cualquier persona puede escribir el código del comprobante en la página «Verificar comprobante» y comprobar si es válido, sin iniciar sesión. Solo se muestra el programa, la convocatoria, el estado y la fecha, nunca datos personales.",
  },
]

/** Etiquetas legibles de los campos que guardan los eventos de auditoría (valorAnterior / valorNuevo). */
const DICCIONARIO: Record<string, string> = {
  titulo: "Título",
  descripcion: "Descripción",
  orden: "Orden",
  estado: "Estado",
  nombre: "Nombre",
  codigo: "Código",
  correo: "Correo",
  roles: "Roles",
  origen: "Origen",
  fechaInicio: "Fecha de inicio",
  fechaFin: "Fecha de fin",
  motivo: "Motivo",
  cupos: "Cupos",
  visibilidad: "Visibilidad",
  version: "Versión",
  tamano: "Tamaño",
  obligatorio: "Obligatorio",
  variosArchivos: "Varios archivos",
  indicaciones: "Indicaciones",
  tipoDocumento: "Tipo de documento",
  requisitos: "Requisitos",
  sesionesRevocadas: "Sesiones revocadas",
  documentoId: "Documento",
  archivoId: "Archivo",
  versionId: "Versión (identificador)",
  requisitoId: "Requisito",
  convocatoriaId: "Convocatoria",
  postulacionId: "Postulación",
  origenId: "Origen (identificador)",
  archivadoPorId: "Archivado por",
  motivoArchivo: "Motivo del archivo",
}

/** Etiqueta del campo: diccionario o, si no está, la clave en camelCase/snake_case como texto con mayúscula inicial. */
export function etiquetaCampo(clave: string): string {
  if (Object.hasOwn(DICCIONARIO, clave)) return DICCIONARIO[clave]
  const texto = clave
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_\-.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
  return texto ? texto.charAt(0).toUpperCase() + texto.slice(1) : clave
}

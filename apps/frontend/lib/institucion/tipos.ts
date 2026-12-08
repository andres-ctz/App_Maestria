/**
 * Configuración institucional (§3, §18; D-360…D-377): tipos, lectura defensiva de las respuestas del backend y
 * validación del formulario. Sin dependencias de servidor, para usarse también en el navegador.
 */
import { institucion as predeterminada } from "@/lib/config/institucion"
import { colorONulo, SIN_COLORES, type ColoresInstitucion } from "@/lib/institucion/tema"

export interface LogotipoApi {
  ancho: number
  alto: number
  /** Cambia con cada logotipo: la URL con `?v=` es inmutable. */
  version: number
}

export interface ConfiguracionPublica {
  version: number
  nombre: string
  unidad: string | null
  contacto: { correo: string | null; telefono: string | null; direccion: string | null; sitioWeb: string | null }
  logotipo: LogotipoApi | null
  /** #rrggbb o nulo (tema predeterminado, D-386). */
  colores: ColoresInstitucion
}

export interface FechaHoraApi {
  iso: string
  /** DD/MM/AAAA HH:mm en la zona horaria configurada. */
  texto: string
}

export interface ConfiguracionAdministracion extends ConfiguracionPublica {
  textoDocumentos: string | null
  informacionConfirmada: boolean
  confirmadaEn: FechaHoraApi | null
  actualizadoEn: FechaHoraApi
  actualizadoPor: string | null
}

export interface PasoConfiguracionInicial {
  clave: string
  etiqueta: string
  completo: boolean
  cantidad: number | null
  ruta: string
}

export interface ConfiguracionInicialApi {
  completo: boolean
  pasos: PasoConfiguracionInicial[]
}

/** Valores de `lib/config/institucion.ts` cuando no hay backend o no responde (modo demostración y respaldo). */
export const CONFIGURACION_PREDETERMINADA: ConfiguracionPublica = {
  version: 0,
  nombre: predeterminada.nombre,
  unidad: predeterminada.unidad,
  contacto: { correo: null, telefono: null, direccion: null, sitioWeb: null },
  logotipo: null,
  colores: SIN_COLORES,
}

/** Ruta del frontend que reenvía el logotipo sin sesión. Solo acepta una versión entera positiva. */
export function urlLogotipo(version: number): string {
  return `/descargas/institucion/logotipo?v=${Math.trunc(version)}`
}

/** `v` de la ruta pública del logotipo: solo dígitos (hasta 9), sin ceros a la izquierda ni cero. */
export function versionLogotipoValida(v: unknown): v is string {
  return typeof v === "string" && /^[1-9]\d{0,8}$/.test(v)
}

const texto = (x: unknown): string | null => (typeof x === "string" && x.trim() !== "" ? x : null)
const objeto = (x: unknown): Record<string, unknown> | null => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null)
const entero = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x) && x > 0

function aLogotipo(x: unknown): LogotipoApi | null {
  const o = objeto(x)
  if (!o || !entero(o.ancho) || !entero(o.alto) || !entero(o.version)) return null
  return { ancho: o.ancho, alto: o.alto, version: o.version }
}

export function aConfiguracionPublica(x: unknown): ConfiguracionPublica | null {
  const o = objeto(x)
  if (!o || !entero(o.version) || typeof o.nombre !== "string" || o.nombre.trim() === "") return null
  const c = objeto(o.contacto) ?? {}
  return {
    version: o.version,
    nombre: o.nombre,
    unidad: texto(o.unidad),
    contacto: { correo: texto(c.correo), telefono: texto(c.telefono), direccion: texto(c.direccion), sitioWeb: texto(c.sitioWeb) },
    logotipo: aLogotipo(o.logotipo),
    colores: { principal: colorONulo(objeto(o.colores)?.principal), acento: colorONulo(objeto(o.colores)?.acento) },
  }
}

function aFecha(x: unknown): FechaHoraApi | null {
  const o = objeto(x)
  return o && typeof o.iso === "string" && typeof o.texto === "string" ? { iso: o.iso, texto: o.texto } : null
}

export function aConfiguracionAdministracion(x: unknown): ConfiguracionAdministracion | null {
  const base = aConfiguracionPublica(x)
  const o = objeto(x)
  const actualizadoEn = o && aFecha(o.actualizadoEn)
  if (!base || !o || !actualizadoEn || typeof o.informacionConfirmada !== "boolean") return null
  const por = objeto(o.actualizadoPor)
  return {
    ...base,
    textoDocumentos: texto(o.textoDocumentos),
    informacionConfirmada: o.informacionConfirmada,
    confirmadaEn: aFecha(o.confirmadaEn),
    actualizadoEn,
    actualizadoPor: por && typeof por.nombre === "string" ? por.nombre : null,
  }
}

export function aConfiguracionInicial(x: unknown): ConfiguracionInicialApi | null {
  const o = objeto(x)
  if (!o || typeof o.completo !== "boolean" || !Array.isArray(o.pasos)) return null
  const pasos: PasoConfiguracionInicial[] = []
  for (const p of o.pasos) {
    const q = objeto(p)
    if (!q || typeof q.clave !== "string" || typeof q.etiqueta !== "string" || typeof q.completo !== "boolean" || typeof q.ruta !== "string") return null
    // Solo rutas internas: el enlace sale de la API, pero se acota igual.
    if (!q.ruta.startsWith("/") || q.ruta.startsWith("//")) return null
    pasos.push({ clave: q.clave, etiqueta: q.etiqueta, completo: q.completo, cantidad: typeof q.cantidad === "number" ? q.cantidad : null, ruta: q.ruta })
  }
  return { completo: o.completo, pasos }
}

// ------------------------------------------------------------------ formulario (mismas reglas que el backend, D-362)
export interface DatosFormulario {
  nombre: string
  unidad: string
  correo: string
  telefono: string
  direccion: string
  sitioWeb: string
  textoDocumentos: string
}

export type CampoFormulario = keyof DatosFormulario
export type ErroresFormulario = Partial<Record<CampoFormulario, string>>

export const CAMPOS_FORMULARIO: CampoFormulario[] = ["nombre", "unidad", "correo", "telefono", "direccion", "sitioWeb", "textoDocumentos"]

export function formularioDesde(c: ConfiguracionAdministracion): DatosFormulario {
  return {
    nombre: c.nombre,
    unidad: c.unidad ?? "",
    correo: c.contacto.correo ?? "",
    telefono: c.contacto.telefono ?? "",
    direccion: c.contacto.direccion ?? "",
    sitioWeb: c.contacto.sitioWeb ?? "",
    textoDocumentos: c.textoDocumentos ?? "",
  }
}

const RE_CORREO = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/
const RE_TELEFONO = /^\+?[0-9 ()-]{7,20}$/

function sitioHttpsValido(valor: string): boolean {
  if (!/^https:\/\//i.test(valor)) return false
  try {
    const u = new URL(valor)
    return u.protocol === "https:" && u.hostname.includes(".") && !u.username && !u.password
  } catch {
    return false
  }
}

/** Las mismas reglas que `ActualizarDatosDto` del backend (el backend vuelve a validar). Recorta espacios. */
export function validarFormulario(datos: DatosFormulario): ErroresFormulario {
  const e: ErroresFormulario = {}
  const v = { ...datos }
  for (const c of CAMPOS_FORMULARIO) v[c] = datos[c].trim()
  if (v.nombre.length < 2) e.nombre = v.nombre === "" ? "Escribe el nombre de la institución." : "El nombre debe tener al menos 2 caracteres."
  else if (v.nombre.length > 150) e.nombre = "El nombre admite hasta 150 caracteres."
  if (v.unidad.length > 150) e.unidad = "La unidad admite hasta 150 caracteres."
  if (v.correo) {
    if (v.correo.length > 254) e.correo = "El correo admite hasta 254 caracteres."
    else if (!RE_CORREO.test(v.correo)) e.correo = "Escribe un correo válido."
  }
  if (v.telefono && !RE_TELEFONO.test(v.telefono)) e.telefono = "El teléfono admite de 7 a 20 caracteres: números, espacios, paréntesis, guiones y un «+» inicial."
  if (v.direccion.length > 300) e.direccion = "La dirección admite hasta 300 caracteres."
  if (v.sitioWeb) {
    if (v.sitioWeb.length > 300) e.sitioWeb = "El sitio web admite hasta 300 caracteres."
    else if (!sitioHttpsValido(v.sitioWeb)) e.sitioWeb = "El sitio web debe ser una dirección que empiece por https://."
  }
  if (v.textoDocumentos.length > 300) e.textoDocumentos = "El texto para documentos admite hasta 300 caracteres."
  return e
}

/** Cuerpo de `PUT /administracion/institucion/datos`: reemplazo completo, con los vacíos fuera. */
export function cuerpoDatos(version: number, datos: DatosFormulario) {
  const v = (s: string) => (s.trim() === "" ? undefined : s.trim())
  return {
    version,
    nombre: datos.nombre.trim(),
    unidad: v(datos.unidad),
    correo: v(datos.correo),
    telefono: v(datos.telefono),
    direccion: v(datos.direccion),
    sitioWeb: v(datos.sitioWeb),
    textoDocumentos: v(datos.textoDocumentos),
  }
}

// ------------------------------------------------------------------ logotipo (§3.2, D-364)
export const LOGOTIPO_MAX_MB = 2
export const LOGOTIPO_MAX_BYTES = LOGOTIPO_MAX_MB * 1024 * 1024
export const LOGOTIPO_EXTENSIONES = ["png", "jpg", "jpeg", "svg"] as const
export const LOGOTIPO_ACCEPT = ".png,.jpg,.jpeg,.svg,image/png,image/jpeg,image/svg+xml"

/** Comprobación previa en el navegador; el backend valida firma, contenido y antivirus. */
export function validarArchivoLogotipo(archivo: { name: string; size: number }): string | null {
  const ext = archivo.name.split(".").pop()?.toLowerCase() ?? ""
  if (!(LOGOTIPO_EXTENSIONES as readonly string[]).includes(ext)) return "El formato no es válido. Usa PNG, JPG, JPEG o SVG."
  if (archivo.size === 0) return "El archivo está vacío."
  if (archivo.size > LOGOTIPO_MAX_BYTES) return `El logotipo supera el tamaño máximo de ${LOGOTIPO_MAX_MB} MB.`
  return null
}

export const MENSAJE_VERSION_OBSOLETA = "Otro administrador cambió la configuración mientras la editabas. Recarga para ver la versión actual."

export function esVersionObsoleta(error: string): boolean {
  return error === "version-obsoleta"
}

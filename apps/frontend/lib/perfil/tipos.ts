/**
 * «Mi perfil» (§2.3, §2.7, D-425): tipos, adaptadores defensivos y validaciones. Sin dependencias de servidor.
 * Las reglas repiten las del backend para avisar antes de enviar; el backend vuelve a validar.
 */
import { LOCALE, ZONA_HORARIA } from "@/lib/config/region"

export const MAX_CONTACTOS = 3
export const MAX_DIRECCION = 300
export const MAX_NOMBRE_CONTACTO = 100
export const MAX_PARENTESCO = 60
export const MAX_CORREO = 254

/** Mismo formato de teléfono que el registro y el alta institucional (por ejemplo +593 99 123 4567). */
const TELEFONO = /^\+?[0-9][0-9 ()-]{6,19}$/
const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const FECHA_ISO = /^(\d{4})-(\d{2})-(\d{2})$/

export const MENSAJE_TELEFONO = "Escribe un número de teléfono válido, por ejemplo +593 99 123 4567."

export interface UsuarioPerfil {
  id: string
  nombres: string
  apellidos: string
  tipoIdentificacion: string
  numeroIdentificacion: string
  correo: string
  telefono: string
  /** AAAA-MM-DD o null. */
  fechaNacimiento: string | null
  direccion: string | null
  protegida: boolean
}

export interface ContactoEmergencia {
  id: string
  nombre: string
  parentesco: string | null
  telefono: string
  correo: string | null
}

export interface PerfilApi {
  usuario: UsuarioPerfil
  contactos: ContactoEmergencia[]
}

const esObjeto = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x)
const texto = (x: unknown): string => (typeof x === "string" ? x : "")
const textoONulo = (x: unknown): string | null => (typeof x === "string" && x.trim() ? x : null)

export function aContacto(x: unknown): ContactoEmergencia | null {
  if (!esObjeto(x) || typeof x.id !== "string" || !x.id) return null
  return { id: x.id, nombre: texto(x.nombre), parentesco: textoONulo(x.parentesco), telefono: texto(x.telefono), correo: textoONulo(x.correo) }
}

export function aPerfil(x: unknown): PerfilApi | null {
  if (!esObjeto(x) || !esObjeto(x.usuario)) return null
  const u = x.usuario
  if (typeof u.id !== "string" || !u.id) return null
  const fecha = typeof u.fechaNacimiento === "string" && FECHA_ISO.test(u.fechaNacimiento) ? u.fechaNacimiento : null
  return {
    usuario: {
      id: u.id,
      nombres: texto(u.nombres),
      apellidos: texto(u.apellidos),
      tipoIdentificacion: texto(u.tipoIdentificacion),
      numeroIdentificacion: texto(u.numeroIdentificacion),
      correo: texto(u.correo),
      telefono: texto(u.telefono),
      fechaNacimiento: fecha,
      direccion: textoONulo(u.direccion),
      protegida: u.protegida === true,
    },
    contactos: (Array.isArray(x.contactos) ? x.contactos : []).map(aContacto).filter((c): c is ContactoEmergencia => c !== null),
  }
}

/** AAAA-MM-DD → DD/MM/AAAA; cadena vacía si no es una fecha. */
export function fechaVista(iso: string | null): string {
  const m = iso ? FECHA_ISO.exec(iso) : null
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ""
}

const etiquetaTipoIdentificacion: Record<string, string> = { cedula: "Cédula", pasaporte: "Pasaporte" }
export const textoTipoIdentificacion = (t: string): string => etiquetaTipoIdentificacion[t] ?? "Identificación"

/** Fecha de hoy (AAAA-MM-DD) en la zona horaria institucional. */
export function hoyIso(ahora: Date = new Date()): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat(LOCALE, { timeZone: ZONA_HORARIA, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(ahora).map((x) => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day}`
}

function fechaExiste(iso: string): boolean {
  const m = FECHA_ISO.exec(iso)
  if (!m) return false
  const f = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  return f.getUTCFullYear() === Number(m[1]) && f.getUTCMonth() === Number(m[2]) - 1 && f.getUTCDate() === Number(m[3])
}

// ------------------------------------------------------------------ datos personales
export interface DatosPerfil {
  telefono: string
  /** Vacío = sin fecha. */
  fechaNacimiento: string
  direccion: string
}
export type ErroresPerfil = Partial<Record<keyof DatosPerfil, string>>

export function validarPerfil(d: DatosPerfil, hoy: string = hoyIso()): ErroresPerfil {
  const e: ErroresPerfil = {}
  if (!TELEFONO.test(d.telefono.trim())) e.telefono = MENSAJE_TELEFONO
  const f = d.fechaNacimiento.trim()
  if (f && !fechaExiste(f)) e.fechaNacimiento = "Escribe una fecha válida."
  else if (f && f > hoy) e.fechaNacimiento = "La fecha de nacimiento no puede ser futura."
  if (d.direccion.trim().length > MAX_DIRECCION) e.direccion = `La dirección admite hasta ${MAX_DIRECCION} caracteres.`
  return e
}

/** Cuerpo del PUT: solo los tres campos de la lista blanca; vacío → null. */
export const cuerpoPerfil = (d: DatosPerfil) => ({
  telefono: d.telefono.trim(),
  fechaNacimiento: d.fechaNacimiento.trim() || null,
  direccion: d.direccion.trim() || null,
})

export const formularioPerfil = (u: UsuarioPerfil): DatosPerfil => ({ telefono: u.telefono, fechaNacimiento: u.fechaNacimiento ?? "", direccion: u.direccion ?? "" })

// ------------------------------------------------------------------ contactos de emergencia
export interface DatosContacto {
  nombre: string
  parentesco: string
  telefono: string
  correo: string
}
export type ErroresContacto = Partial<Record<keyof DatosContacto, string>>

export function validarContacto(d: DatosContacto): ErroresContacto {
  const e: ErroresContacto = {}
  if (!d.nombre.trim()) e.nombre = "Escribe el nombre del contacto."
  else if (d.nombre.trim().length > MAX_NOMBRE_CONTACTO) e.nombre = `El nombre admite hasta ${MAX_NOMBRE_CONTACTO} caracteres.`
  if (d.parentesco.trim().length > MAX_PARENTESCO) e.parentesco = `El parentesco admite hasta ${MAX_PARENTESCO} caracteres.`
  if (!TELEFONO.test(d.telefono.trim())) e.telefono = MENSAJE_TELEFONO
  const c = d.correo.trim()
  if (c && (c.length > MAX_CORREO || !CORREO.test(c))) e.correo = "Escribe un correo electrónico válido."
  return e
}

export const cuerpoContacto = (d: DatosContacto) => ({
  nombre: d.nombre.trim(),
  parentesco: d.parentesco.trim() || null,
  telefono: d.telefono.trim(),
  correo: d.correo.trim() || null,
})

export const contactoVacio: DatosContacto = { nombre: "", parentesco: "", telefono: "", correo: "" }
export const formularioContacto = (c: ContactoEmergencia): DatosContacto => ({ nombre: c.nombre, parentesco: c.parentesco ?? "", telefono: c.telefono, correo: c.correo ?? "" })

/** Los identificadores que llegan a las acciones no son de fiar. */
export const idContactoValido = (x: unknown): x is string => typeof x === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(x)

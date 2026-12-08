import { enviarApi, llamarApi, type ResultadoApi } from "@/lib/api/servidor"
import { aContacto, aPerfil, cuerpoContacto, cuerpoPerfil, type ContactoEmergencia, type DatosContacto, type DatosPerfil, type PerfilApi } from "@/lib/perfil/tipos"

export * from "@/lib/perfil/tipos"

const id = encodeURIComponent
const MENSAJE_INESPERADO = "El servicio respondió algo inesperado."

function adaptar<U>(r: ResultadoApi<unknown>, f: (x: unknown) => U | null): ResultadoApi<U> {
  if (!r.ok) return r
  const datos = f(r.datos)
  return datos ? { ok: true, datos } : { ok: false, estado: 502, error: "respuesta-invalida", mensaje: MENSAJE_INESPERADO }
}

/** Datos de la persona con sesión (D-425): el backend la toma de la sesión, nunca de la URL. */
export const obtenerPerfil = async (): Promise<ResultadoApi<PerfilApi>> => adaptar(await llamarApi<unknown>("/mi-cuenta"), aPerfil)

export const guardarPerfil = async (d: DatosPerfil): Promise<ResultadoApi<PerfilApi>> => adaptar(await enviarApi<unknown>("/mi-cuenta", "PUT", cuerpoPerfil(d)), aPerfil)

export const crearContacto = async (d: DatosContacto): Promise<ResultadoApi<ContactoEmergencia>> =>
  adaptar(await enviarApi<unknown>("/mi-cuenta/contactos-emergencia", "POST", cuerpoContacto(d)), aContacto)

export const actualizarContacto = async (contactoId: string, d: DatosContacto): Promise<ResultadoApi<ContactoEmergencia>> =>
  adaptar(await enviarApi<unknown>(`/mi-cuenta/contactos-emergencia/${id(contactoId)}`, "PUT", cuerpoContacto(d)), aContacto)

export const quitarContacto = (contactoId: string) => enviarApi<unknown>(`/mi-cuenta/contactos-emergencia/${id(contactoId)}/quitar`, "POST")

import { NextResponse, type NextRequest } from "next/server"
import { puedeAcceder, rutaInicial, rutaPermitidaParaRol } from "@/lib/access"
import { COOKIE_ROL, COOKIE_SESION, COOKIE_SESION_BACKEND, modoAuth } from "@/lib/auth/constants"
import { resolverSesion } from "@/lib/auth/sesion"
import { buscarRuta, esRutaPublica } from "@/lib/modules"
import type { Role } from "@/lib/types"

const ROLES: readonly Role[] = ["admin", "coordinador", "tutor", "postulante"]

/**
 * Protección de rutas por sesión y rol.
 *
 * Es control de experiencia de usuario. En el modo backend la comprobación es optimista (existe el
 * token y el rol activo puede abrir la ruta): la sesión se valida contra la API en el layout de la
 * aplicación, y los permisos reales los aplica el backend.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  const ir = (destino: string) => NextResponse.redirect(new URL(destino, request.url))

  if (modoAuth() === "backend") {
    const token = request.cookies.get(COOKIE_SESION_BACKEND)?.value
    const rolCookie = request.cookies.get(COOKIE_ROL)?.value as Role | undefined
    // Sin rol válido se deja pasar con el token: el layout valida la sesión y usa el rol inicial.
    const rol = token && rolCookie && ROLES.includes(rolCookie) ? rolCookie : null
    // Sin sesión, «/» muestra la portada pública; con sesión lleva al panel del rol.
    if (pathname === "/") return rol ? ir(rutaInicial(rol)) : token ? ir("/login") : NextResponse.next()
    if (esRutaPublica(pathname)) return NextResponse.next()
    if (!token) return irAlLogin(request, pathname)
    if (!buscarRuta(pathname) || !rol) return NextResponse.next()
    return rutaPermitidaParaRol(pathname, rol) ? NextResponse.next() : ir("/sin-acceso")
  }

  const sesion = resolverSesion(request.cookies.get(COOKIE_SESION)?.value)
  if (pathname === "/") return sesion ? ir(rutaInicial(sesion.rolActivo, sesion.cuenta)) : NextResponse.next()

  // /login se puede abrir con sesión activa: en la demostración sirve para cambiar de cuenta.
  if (esRutaPublica(pathname)) return NextResponse.next()

  if (!sesion) return irAlLogin(request, pathname)

  // Las rutas que no existen siguen su curso normal hacia la página 404.
  if (!buscarRuta(pathname)) return NextResponse.next()

  if (!puedeAcceder(pathname, sesion.rolActivo, sesion.cuenta)) return ir("/sin-acceso")
  return NextResponse.next()
}

function irAlLogin(request: NextRequest, pathname: string) {
  const destino = new URL("/login", request.url)
  destino.searchParams.set("next", pathname)
  return NextResponse.redirect(destino)
}

export const config = {
  // `/subidas/` queda fuera: con el proxy activo Next copia el cuerpo de cada petición en memoria (tope de 10 MB) y recortaría
  // los envíos de archivos. Esos manejadores comprueban origen, sesión y rol por sí mismos (lib/actividades/reenvio.ts).
  matcher: ["/((?!_next/static|_next/image|favicon.ico|subidas/|.*\\..*).*)"],
}

import { NextResponse } from "next/server"
import { modoAuth } from "@/lib/auth/constants"
import { leerSesion } from "@/lib/auth/session"
import { contarNotificaciones } from "@/lib/notificaciones/api"

const SIN_CACHE = { "cache-control": "private, no-store" }

/**
 * Contador de notificaciones sin leer para el sondeo de la campana (D-303). Es un GET normal para no
 * entrar en la cola serie de las acciones de servidor. Reenvía la sesión al backend (lib/api/servidor);
 * sin backend o sin sesión responde 401.
 */
export async function GET() {
  if (modoAuth() !== "backend" || (await leerSesion()) === null) return NextResponse.json({ sinLeer: null }, { status: 401, headers: SIN_CACHE })
  const r = await contarNotificaciones()
  if (!r.ok) return NextResponse.json({ sinLeer: null }, { status: r.estado === 401 ? 401 : r.estado === 503 ? 503 : 502, headers: SIN_CACHE })
  return NextResponse.json({ sinLeer: r.datos }, { headers: SIN_CACHE })
}

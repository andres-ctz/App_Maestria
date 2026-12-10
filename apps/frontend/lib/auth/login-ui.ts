/** Lógica de presentación del acceso (sin llamadas a la API): iniciales, botón listo e inclinación de la tarjeta. */

/**
 * Iniciales para el avatar del correo escrito. Con un correo tipo `maria.herrera@…` salen dos letras («MH»); con
 * `mherrera@…` solo la primera («M»). Sin parte local válida devuelve una cadena vacía.
 */
export function inicialesDeCorreo(correo: string): string {
  const local = correo.trim().split("@")[0] ?? ""
  const partes = local
    .split(/[._\-+\s]+/)
    .map((p) => p.replace(/[^\p{L}\p{N}]/gu, ""))
    .filter(Boolean)
  const letras = partes.slice(0, 2).map((p) => [...p][0] ?? "")
  return letras.join("").toLocaleUpperCase("es")
}

/** El botón «Ingresar» se llena cuando hay correo y, si la contraseña se valida, también contraseña. */
export function botonListo({ correo, contrasena, exigeContrasena }: { correo: string; contrasena: string; exigeContrasena: boolean }): boolean {
  if (!correo.trim()) return false
  return exigeContrasena ? contrasena.length > 0 : true
}

export interface RectLike {
  left: number
  top: number
  width: number
  height: number
}

/**
 * Inclinación 3D (grados) según la posición del puntero dentro del rectángulo: el lado del puntero se hunde
 * (como si se pulsara la placa). Se acota a `max` aunque el puntero esté fuera. Sobre un rectángulo sin tamaño no inclina.
 */
export function inclinacionDe(x: number, y: number, rect: RectLike, max = 3.5): { rx: number; ry: number } {
  if (rect.width <= 0 || rect.height <= 0) return { rx: 0, ry: 0 }
  const nx = Math.min(1, Math.max(-1, ((x - rect.left) / rect.width) * 2 - 1))
  const ny = Math.min(1, Math.max(-1, ((y - rect.top) / rect.height) * 2 - 1))
  const redondea = (n: number) => Math.round(n * 100) / 100 + 0
  return { rx: redondea(-ny * max), ry: redondea(nx * max) }
}

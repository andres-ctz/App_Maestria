import { connection } from "next/server"
import { generarCssTema } from "@/lib/institucion/tema"
import { obtenerConfiguracionPublica } from "@/lib/institucion/publica"

/**
 * Colores institucionales (D-386): inyecta un `<style>` que sobrescribe las variables del tema. Sin colores guardados no renderiza nada
 * y se ve el tema predeterminado. El CSS sale de `generarCssTema`, que solo admite valores `#rrggbb` validados.
 */
export async function EstiloTema() {
  await connection()
  const css = generarCssTema((await obtenerConfiguracionPublica()).colores)
  if (!css) return null
  return <style id="tema-institucional" dangerouslySetInnerHTML={{ __html: css }} />
}

import { connection } from "next/server"
import { Brand } from "@/components/brand"
import { obtenerConfiguracionPublica } from "@/lib/institucion/publica"

/** Marca con la configuración vigente. `connection()` evita que el nombre quede fijado en la compilación. */
export async function BrandServidor() {
  await connection()
  return <Brand marca={await obtenerConfiguracionPublica()} />
}

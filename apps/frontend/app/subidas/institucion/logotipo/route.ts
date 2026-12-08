import { reenviarSubida } from "@/lib/actividades/reenvio"

/** Logotipo institucional (§3.2, D-364): un archivo de hasta 2 MB más la `version` leída. Solo administración. */
export async function POST(req: Request) {
  return reenviarSubida(req, "logotipo-institucional")
}

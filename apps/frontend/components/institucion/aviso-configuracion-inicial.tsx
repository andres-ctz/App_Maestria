import Link from "next/link"
import { ClipboardList } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { obtenerConfiguracionInicial } from "@/lib/institucion/api"

/** Aviso del panel del administrador mientras falte configurar algo (§18, D-374: solo informa, no bloquea). Si falla la consulta, no muestra nada. */
export async function AvisoConfiguracionInicial() {
  const r = await obtenerConfiguracionInicial()
  if (!r.ok || r.datos.completo) return null
  const faltan = r.datos.pasos.filter((p) => !p.completo)
  return (
    <Alert role="status">
      <ClipboardList />
      <AlertTitle>La configuración inicial está incompleta</AlertTitle>
      <AlertDescription>
        <p>
          Falta: {faltan.map((p) => p.etiqueta.toLowerCase()).join(", ")}. Puedes seguir trabajando; esto es solo un aviso.{" "}
          <Link href="/configuracion/inicial" className="font-medium underline underline-offset-2">
            Ver la lista de comprobación
          </Link>
        </p>
      </AlertDescription>
    </Alert>
  )
}

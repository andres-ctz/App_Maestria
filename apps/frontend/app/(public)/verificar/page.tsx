import type { Metadata } from "next"
import { FormularioVerificar } from "@/components/matriculas/formulario-verificar"

export const metadata: Metadata = { title: "Verificar comprobante" }

/** Formulario para teclear el código de un comprobante de matrícula (D-066). */
export default function VerificarPage() {
  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight text-balance">Verificar comprobante</h1>
        <p className="max-w-2xl text-muted-foreground text-pretty">
          Escribe el código que aparece en el comprobante de matrícula, o abre el código QR que trae, para comprobar que es auténtico.
        </p>
      </div>
      <FormularioVerificar />
    </>
  )
}

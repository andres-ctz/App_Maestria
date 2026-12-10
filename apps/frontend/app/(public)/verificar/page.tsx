import type { Metadata } from "next"
import { FormularioVerificar } from "@/components/matriculas/formulario-verificar"

export const metadata: Metadata = { title: "Verificar comprobante" }

/** Formulario para teclear el código de un comprobante de matrícula (D-066). */
export default function VerificarPage() {
  return (
    <div className="flex max-w-xl flex-col gap-6 pt-2 md:pt-6">
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-3xl leading-tight font-semibold tracking-tight text-balance md:text-4xl">Verificar comprobante</h1>
        <p className="max-w-2xl text-muted-foreground text-pretty">
          Escribe el código que aparece en el comprobante de matrícula, o abre el código QR que trae, para comprobar que es auténtico.
        </p>
      </div>
      <div className="esmerilado rounded-capa p-5 md:p-6">
        <FormularioVerificar />
      </div>
    </div>
  )
}

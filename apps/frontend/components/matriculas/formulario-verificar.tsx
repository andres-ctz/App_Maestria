"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { PATRON_CODIGO } from "@/lib/matriculas/tipos"

export function FormularioVerificar() {
  const router = useRouter()
  const [codigo, setCodigo] = useState("")
  // Se acepta con espacios alrededor; el backend ignora mayúsculas y guiones.
  const limpio = codigo.trim().replace(/\s+/g, "-")
  const valido = PATRON_CODIGO.test(limpio)

  return (
    <form
      className="flex max-w-md flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (valido) router.push(`/verificar/${encodeURIComponent(limpio)}`)
      }}
    >
      <Field>
        <FieldLabel htmlFor="codigo-verificacion">Código de verificación</FieldLabel>
        <Input
          id="codigo-verificacion"
          value={codigo}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={64}
          required
          aria-describedby="ayuda-codigo"
          onChange={(e) => setCodigo(e.target.value)}
        />
        <FieldDescription id="ayuda-codigo">Son letras y números en grupos de cuatro, separados por guiones.</FieldDescription>
      </Field>
      <div>
        <Button type="submit" disabled={!valido}>
          <Search data-icon="inline-start" />
          Verificar
        </Button>
      </div>
    </form>
  )
}

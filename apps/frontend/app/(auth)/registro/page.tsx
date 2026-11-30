import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { connection } from "next/server"
import { RegistroForm } from "@/components/auth/registro-form"
import { ModulePlaceholder } from "@/components/module-placeholder"
import { modoAuth } from "@/lib/auth/constants"
import { buscarRuta } from "@/lib/modules"

export const metadata: Metadata = { title: "Registro de postulantes" }

/** Registro público solo para postulantes (v0.3 §2.6). Requiere el backend: en demostración no hay cuentas nuevas. */
export default async function Page() {
  // El modo (backend o demostración) depende del entorno en ejecución, no del momento de compilar.
  await connection()
  if (modoAuth() === "backend") return <RegistroForm />
  const ruta = buscarRuta("/registro")
  if (!ruta) notFound()
  return <ModulePlaceholder ruta={ruta} volver={{ href: "/login", etiqueta: "Volver a iniciar sesión" }} />
}

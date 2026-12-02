import type { Metadata } from "next"
import { Info } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { PageHeader } from "@/components/page-header"
import { EntregasInbox } from "@/components/entregas/entregas-inbox"
import { requerirSesion } from "@/lib/auth/session"
import { entregas, estudiantes } from "@/lib/mock-data"

export const metadata: Metadata = { title: "Entregas por revisar" }

export default async function EntregasPage() {
  const { cuenta } = await requerirSesion()
  const mine = estudiantes.filter((e) => e.tutorId === cuenta.id)
  const ids = new Set(mine.map((e) => e.id))

  return (
    <>
      <PageHeader
        title="Entregas por revisar"
        description="Así se verá la bandeja de revisión. La revisión y la calificación de las entregas llegan después (D-141)."
      />
      <Alert role="note">
        <Info />
        <AlertTitle>Datos de ejemplo</AlertTitle>
        <AlertDescription>
          Esta bandeja es un ejemplo y todavía no revisa nada. Las entregas reales de tus estudiantes, con sus intentos y archivos, las ves en cada actividad, en Actividades.
        </AlertDescription>
      </Alert>
      <EntregasInbox initial={entregas.filter((e) => ids.has(e.estudianteId))} estudiantes={mine} />
    </>
  )
}

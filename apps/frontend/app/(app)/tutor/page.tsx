import type { Metadata } from "next"
import Link from "next/link"
import { BookOpen, Info } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { PageHeader } from "@/components/page-header"

export const metadata: Metadata = { title: "Mis estudiantes" }

/** Hasta el módulo de seguimiento (§13) no hay estudiantes por tutor: no existe un tutor personal por estudiante (D-087, D-097). */
export default function TutorPage() {
  return (
    <>
      <PageHeader
        title="Mis estudiantes"
        description="El seguimiento de tus estudiantes llegará con el módulo de seguimiento académico."
        actions={
          <Button render={<Link href="/tutor/cursos" />}>
            <BookOpen data-icon="inline-start" />
            Ver mis cursos
          </Button>
        }
      />
      <Alert>
        <Info />
        <AlertTitle>Seguimiento en preparación</AlertTitle>
        <AlertDescription>
          Los estudiantes no se reparten entre tutores: atiendes a los estudiantes matriculados en los cursos y asignaturas que tienes asignados. Consúltalos en «Mis cursos y asignaturas». El riesgo, la bitácora y los compromisos se activarán con el módulo de seguimiento.
        </AlertDescription>
      </Alert>
    </>
  )
}

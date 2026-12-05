"use client"

import Link from "next/link"
import { Scale } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Card } from "@/components/ui/card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import type { PlantillaApi } from "@/lib/calificaciones/tipos"
import type { CursoResumenApi } from "@/lib/cursos/tipos"
import { CierresPorCurso } from "./cierres-por-curso"
import { PlantillasPanel } from "./plantillas-panel"

export function CalificacionesAdmin({ plantillas, errorPlantillas, cursos, errorCursos }: { plantillas: PlantillaApi[] | null; errorPlantillas?: string; cursos: CursoResumenApi[] | null; errorCursos?: string }) {
  return (
    <Tabs defaultValue="plantillas">
      <TabsList className="h-auto w-full flex-wrap justify-start sm:w-fit">
        <TabsTrigger value="plantillas" className="min-h-11 px-4">Plantillas</TabsTrigger>
        <TabsTrigger value="planes" className="min-h-11 px-4">Planes por asignatura</TabsTrigger>
        <TabsTrigger value="cierres" className="min-h-11 px-4">Cierres por curso</TabsTrigger>
      </TabsList>
      <TabsContent value="plantillas" className="mt-4">
        {plantillas ? (
          <PlantillasPanel plantillas={plantillas} />
        ) : (
          <Alert variant="destructive">
            <AlertTitle>No se pudieron cargar las plantillas</AlertTitle>
            <AlertDescription>{errorPlantillas ?? "Inténtalo de nuevo más tarde."}</AlertDescription>
          </Alert>
        )}
      </TabsContent>
      <TabsContent value="planes" className="mt-4">
        <Card className="py-0">
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Scale />
              </EmptyMedia>
              <EmptyTitle>Planes de calificación por asignatura</EmptyTitle>
              <EmptyDescription>Abre un curso y usa «Plan de calificación» en la asignatura que quieras consultar. Allí puedes asignarle la plantilla (D-264); las ponderaciones las gestiona el tutor.</EmptyDescription>
            </EmptyHeader>
            <Button className="min-h-11" render={<Link href="/cursos" />}>
              Ir a los cursos
            </Button>
          </Empty>
        </Card>
      </TabsContent>
      <TabsContent value="cierres" className="mt-4">
        <CierresPorCurso cursos={cursos} error={errorCursos} />
      </TabsContent>
    </Tabs>
  )
}

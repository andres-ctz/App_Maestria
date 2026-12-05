"use client"

import { Clock } from "lucide-react"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Card } from "@/components/ui/card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type { PlantillaApi } from "@/lib/calificaciones/tipos"
import { PlantillasPanel } from "./plantillas-panel"

export function CalificacionesAdmin({ plantillas }: { plantillas: PlantillaApi[] }) {
  return (
    <Tabs defaultValue="plantillas">
      <TabsList className="h-auto w-full flex-wrap justify-start sm:w-fit">
        <TabsTrigger value="plantillas" className="min-h-11 px-4">Plantillas</TabsTrigger>
        <TabsTrigger value="cierres" className="min-h-11 px-4">Cierres por curso</TabsTrigger>
      </TabsList>
      <TabsContent value="plantillas" className="mt-4">
        <PlantillasPanel plantillas={plantillas} />
      </TabsContent>
      <TabsContent value="cierres" className="mt-4">
        <Card className="py-0">
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Clock />
              </EmptyMedia>
              <EmptyTitle>Disponible en una próxima fase</EmptyTitle>
              <EmptyDescription>El cierre, la reapertura y la publicación de calificaciones por curso se habilitarán cuando existan los planes de calificación de cada asignatura.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        </Card>
      </TabsContent>
    </Tabs>
  )
}

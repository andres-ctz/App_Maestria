"use client"

import { useEffect, useState } from "react"
import { Mail } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Separator } from "@/components/ui/separator"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { NotasProvisionales, SeccionIndicadores } from "@/components/seguimiento/indicadores"
import { ListaCompromisos, ListaRegistros } from "@/components/seguimiento/vistas"
import { NivelRiesgo, SeccionRiesgo } from "@/components/seguimiento/riesgo"
import { ToneBadge } from "@/components/status/status-badge"
import { cargarDetalleGestionAction } from "@/lib/seguimiento/actions"
import { enlacesGestion, etiquetaEstadoMatricula, nombreEstudiante, type DetalleSeguimientoApi, type FilaSeguimientoApi } from "@/lib/seguimiento/tipos"

export function EstudianteSheet({ fila, open, onOpenChange }: { fila: FilaSeguimientoApi | null; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl">{fila && <EstudianteDetail key={fila.matriculaId} fila={fila} />}</SheetContent>
    </Sheet>
  )
}

type Estado = { tipo: "cargando" } | { tipo: "error"; mensaje: string } | { tipo: "listo"; detalle: DetalleSeguimientoApi }

/** Ficha de solo lectura (D-278): GET /gestion/seguimiento/matriculas/:id. Gestión ve también las observaciones. */
function EstudianteDetail({ fila: f }: { fila: FilaSeguimientoApi }) {
  const [estado, setEstado] = useState<Estado>({ tipo: "cargando" })
  useEffect(() => {
    let vigente = true
    cargarDetalleGestionAction(f.matriculaId).then((r) => {
      if (vigente) setEstado(r.ok ? { tipo: "listo", detalle: r.detalle } : { tipo: "error", mensaje: r.mensaje })
    })
    return () => {
      vigente = false
    }
  }, [f.matriculaId])

  return (
    <>
      <SheetHeader className="border-b">
        <div className="flex items-center gap-3">
          <Avatar className="size-11">
            <AvatarFallback>{`${f.estudiante.nombres.charAt(0)}${f.estudiante.apellidos.charAt(0)}`.toUpperCase() || "?"}</AvatarFallback>
          </Avatar>
          <div className="flex min-w-0 flex-col">
            <SheetTitle className="break-words">{nombreEstudiante(f.estudiante)}</SheetTitle>
            <SheetDescription className="break-words">{[f.programa?.nombre, f.convocatoria?.nombre].filter(Boolean).join(" · ") || f.curso.nombre}</SheetDescription>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <NivelRiesgo riesgo={estado.tipo === "listo" ? estado.detalle.riesgo : f.riesgo} prefijo />
          {f.estado === "retirada" && <ToneBadge tone="warning">Matrícula retirada</ToneBadge>}
        </div>
      </SheetHeader>

      <Tabs defaultValue="bitacora" className="min-h-0 flex-1 gap-0">
        <div className="border-b px-4 py-2">
          <TabsList className="h-auto w-full">
            <TabsTrigger value="perfil" className="min-h-11">Resumen</TabsTrigger>
            <TabsTrigger value="bitacora" className="min-h-11">Bitácora</TabsTrigger>
            <TabsTrigger value="compromisos" className="min-h-11">Compromisos</TabsTrigger>
          </TabsList>
        </div>
        <ScrollArea className="min-h-0 flex-1">
          <TabsContent value="perfil" className="flex flex-col gap-4 p-4">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              <Dato label="Curso" value={f.curso.nombre} full />
              <Dato label="Estado del curso" value={f.curso.estadoEtiqueta || "—"} />
              <Dato label="Matrícula" value={etiquetaEstadoMatricula[f.estado] ?? f.estado} />
              {estado.tipo === "listo" && estado.detalle.matricula.matriculadaEn && <Dato label="Matriculado el" value={estado.detalle.matricula.matriculadaEn.texto} />}
              {estado.tipo === "listo" && estado.detalle.matricula.retiradaEn && <Dato label="Retirado el" value={estado.detalle.matricula.retiradaEn.texto} />}
            </dl>
            <Separator />
            <a href={`mailto:${f.estudiante.correo}`} className="inline-flex min-h-11 items-center gap-2 text-sm break-all hover:underline">
              <Mail className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              {f.estudiante.correo}
            </a>
            <Separator />
            <SeccionRiesgo riesgo={estado.tipo === "listo" ? estado.detalle.riesgo : f.riesgo} />
            <Separator />
            <section className="flex flex-col gap-3" aria-label="Indicadores">
              <h3 className="text-sm font-medium">Indicadores</h3>
              <Contenido estado={estado}>
                {(d) =>
                  d.indicadores ? (
                    <>
                      <SeccionIndicadores indicadores={d.indicadores} enlaces={enlacesGestion(f.curso.id)} />
                      <NotasProvisionales notas={d.notasProvisionales} />
                    </>
                  ) : (
                    <p className="text-sm text-muted-foreground">Los indicadores no están disponibles por ahora.</p>
                  )
                }
              </Contenido>
            </section>
          </TabsContent>

          <TabsContent value="bitacora" className="flex flex-col gap-3 p-4">
            <Contenido estado={estado}>{(d) => <ListaRegistros registros={d.registros} vacio="Sin registros de seguimiento." />}</Contenido>
          </TabsContent>
          <TabsContent value="compromisos" className="flex flex-col gap-3 p-4">
            <Contenido estado={estado}>{(d) => <ListaCompromisos compromisos={d.compromisos} vacio="Sin compromisos." />}</Contenido>
          </TabsContent>
        </ScrollArea>
      </Tabs>
    </>
  )
}

function Contenido({ estado, children }: { estado: Estado; children: (d: DetalleSeguimientoApi) => React.ReactNode }) {
  if (estado.tipo === "cargando")
    return (
      <p className="text-sm text-muted-foreground" role="status">
        Cargando…
      </p>
    )
  if (estado.tipo === "error")
    return (
      <Alert variant="destructive">
        <AlertTitle>No se pudo cargar el seguimiento</AlertTitle>
        <AlertDescription>{estado.mensaje}</AlertDescription>
      </Alert>
    )
  return <>{children(estado.detalle)}</>
}

function Dato({ label, value, full }: { label: string; value: string; full?: boolean }) {
  return (
    <div className={full ? "col-span-2 flex flex-col gap-0.5" : "flex flex-col gap-0.5"}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  )
}

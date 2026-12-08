"use client"

import Link from "next/link"
import { useRef, useState } from "react"
import { Ban, Check, Inbox, Plus, Users, X } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent } from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { EstadoCursoBadge } from "@/components/cursos/cursos-lista"
import { ConjuntosLista, type Dialogo } from "@/components/grupos/comunes"
import {
  DialogoAbrirInscripcion,
  DialogoAsignar,
  DialogoConfirmar,
  DialogoCrearConjunto,
  DialogoEditarConjunto,
  DialogoGrupo,
  DialogoMover,
  DialogoQuitar,
} from "@/components/grupos/dialogos-grupos"
import { nombrePersona, resumenReparto, type GruposDeAsignaturaApi, type IndiceTutorApi, type RepartoApi } from "@/lib/grupos/tipos"

/** Asignaturas que alcanza el tutor, por curso (D-103). */
export function TutorGruposIndice({ cursos }: { cursos: IndiceTutorApi["cursos"] }) {
  const conAsignaturas = cursos.filter((c) => c.asignaturas.length > 0)
  if (conAsignaturas.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Inbox />
          </EmptyMedia>
          <EmptyTitle>Todavía no tienes asignaturas</EmptyTitle>
          <EmptyDescription>Cuando el administrador te asigne a un curso o a una asignatura, podrás organizar sus grupos aquí.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <div className="flex flex-col gap-4">
      {conAsignaturas.map((c) => (
        <Card key={c.id}>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2">
              <h2 className="break-words">{c.nombre}</h2>
              <EstadoCursoBadge estado={c.estado} etiqueta={c.estadoEtiqueta} />
            </CardTitle>
            {c.soloLectura && <CardDescription>Solo lectura por el estado del curso.</CardDescription>}
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col divide-y rounded-lg border">
              {c.asignaturas.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <div className="flex min-w-0 flex-col">
                    <Link href={`/tutor/grupos/${encodeURIComponent(a.id)}`} className="rounded-sm text-sm font-medium break-words underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none">
                      {a.nombre}
                    </Link>
                    <span className="text-xs text-muted-foreground">{a.totalConjuntos === 0 ? "Sin conjuntos de grupos" : a.totalConjuntos === 1 ? "1 conjunto de grupos" : `${a.totalConjuntos} conjuntos de grupos`}</span>
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ))}
    </div>
  )
}

type Reparto = { conjunto: string; reparto: Pick<RepartoApi, "asignados" | "noUbicados"> }

/** Grupos de una asignatura: el tutor crea conjuntos, asigna, mueve y reparte; con solo lectura, solo consulta (D-112). */
export function TutorGruposAsignatura({ datos }: { datos: GruposDeAsignaturaApi }) {
  const { asignatura, curso, soloLectura, conjuntos } = datos
  // `ultimo` conserva el contenido durante la animación de cierre; `n` reinicia el formulario en cada apertura.
  const [abierto, setAbierto] = useState(false)
  const [ultimo, setUltimo] = useState<{ d: Dialogo; n: number } | null>(null)
  const [reparto, setReparto] = useState<Reparto | null>(null)
  const d = ultimo?.d ?? null

  // Foco al cerrar: vuelve al botón que abrió el diálogo; si la acción lo quitó o movió, al encabezado de la sección.
  const apertura = useRef<HTMLElement | null>(null)
  const encabezado = useRef<HTMLHeadingElement>(null)
  const volverAlEncabezado = useRef(false)
  const enfocarFinal = () => {
    const destino = !volverAlEncabezado.current && apertura.current?.isConnected ? apertura.current : encabezado.current
    volverAlEncabezado.current = false
    return destino
  }
  const abrir = (dialogo: Dialogo) => (e: React.MouseEvent<HTMLElement>) => {
    apertura.current = e.currentTarget
    setUltimo((u) => ({ d: dialogo, n: (u?.n ?? 0) + 1 }))
    setAbierto(true)
  }
  const cerrar = (huboCambio = false) => {
    volverAlEncabezado.current = huboCambio
    setAbierto(false)
  }
  const gestionar = soloLectura ? undefined : abrir

  return (
    <section aria-labelledby="titulo-grupos" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 id="titulo-grupos" ref={encabezado} tabIndex={-1} className="text-2xl font-semibold tracking-tight text-balance break-words outline-none">
            Grupos de {asignatura.nombre}
          </h1>
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <span className="break-words">{curso.nombre}</span>
            <EstadoCursoBadge estado={curso.estado} etiqueta={curso.estadoEtiqueta} />
          </p>
        </div>
        {!soloLectura && (
          <Button onClick={abrir({ tipo: "crear" })}>
            <Plus data-icon="inline-start" />
            Nuevo conjunto
          </Button>
        )}
      </div>

      {soloLectura && (
        <Alert>
          <Ban />
          <AlertTitle>Solo lectura</AlertTitle>
          <AlertDescription>Con el curso en estado «{curso.estadoEtiqueta}» solo puedes consultar los grupos, sus integrantes y el historial.</AlertDescription>
        </Alert>
      )}

      {/* Región viva siempre presente: el lector de pantalla anuncia el resultado del reparto cuando aparece. */}
      <div role="status" aria-live="polite" aria-atomic="true">
        {reparto && (
          <Alert role="none">
            <Check />
            <AlertTitle>Reparto de «{reparto.conjunto}»</AlertTitle>
            <AlertDescription className="flex flex-col gap-2">
              <span>{resumenReparto(reparto.reparto)}</span>
              {reparto.reparto.noUbicados.length > 0 && (
                <span className="break-words">Sin grupo: {reparto.reparto.noUbicados.map(nombrePersona).join(", ")}. Aumenta la capacidad o agrega un grupo y vuelve a repartir.</span>
              )}
              {reparto.reparto.asignados.length > 0 && (
                <details>
                  <summary className="cursor-pointer rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50">Ver quién quedó en cada grupo</summary>
                  <ul className="mt-1 flex flex-col gap-0.5">
                    {reparto.reparto.asignados.map((a) => (
                      <li key={a.matriculaId} className="break-words">
                        {nombrePersona(a)} → {a.grupo}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              <Button size="sm" variant="ghost" className="self-start" onClick={() => setReparto(null)}>
                <X data-icon="inline-start" />
                Cerrar resumen
              </Button>
            </AlertDescription>
          </Alert>
        )}
      </div>

      {conjuntos.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Users />
            </EmptyMedia>
            <EmptyTitle>Esta asignatura no tiene conjuntos de grupos</EmptyTitle>
            <EmptyDescription>{soloLectura ? "No hay nada que consultar por ahora." : "Crea un conjunto (por ejemplo, «Grupos del ensayo final») y define cuántos grupos tendrá."}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ConjuntosLista conjuntos={conjuntos} abrir={gestionar} nivel={2} />
      )}

      <Dialog open={abierto} onOpenChange={(o) => !o && cerrar()}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg" finalFocus={enfocarFinal}>
          {d?.tipo === "crear" && <DialogoCrearConjunto key={ultimo?.n} asignaturaId={asignatura.id} onCerrar={cerrar} />}
          {d?.tipo === "editarConjunto" && <DialogoEditarConjunto key={ultimo?.n} conjunto={d.conjunto} onCerrar={cerrar} />}
          {d?.tipo === "abrirInscripcion" && <DialogoAbrirInscripcion key={ultimo?.n} conjunto={d.conjunto} onCerrar={cerrar} />}
          {d?.tipo === "agregarGrupo" && <DialogoGrupo key={ultimo?.n} conjunto={d.conjunto} onCerrar={cerrar} />}
          {d?.tipo === "editarGrupo" && <DialogoGrupo key={ultimo?.n} conjunto={d.conjunto} grupo={d.grupo} onCerrar={cerrar} />}
          {d?.tipo === "asignar" && <DialogoAsignar key={ultimo?.n} conjunto={d.conjunto} persona={d.persona} onCerrar={cerrar} />}
          {d?.tipo === "mover" && <DialogoMover key={ultimo?.n} conjunto={d.conjunto} integrante={d.integrante} grupoActual={d.grupo} onCerrar={cerrar} />}
          {d?.tipo === "quitar" && <DialogoQuitar key={ultimo?.n} integrante={d.integrante} grupoActual={d.grupo} onCerrar={cerrar} />}
          {(d?.tipo === "cerrarInscripcion" ||
            d?.tipo === "repartir" ||
            d?.tipo === "borrarConjunto" ||
            d?.tipo === "borrarGrupo" ||
            d?.tipo === "archivarConjunto" ||
            d?.tipo === "restaurarConjunto" ||
            d?.tipo === "archivarGrupo" ||
            d?.tipo === "restaurarGrupo") && (
            <DialogoConfirmar key={ultimo?.n} dialogo={d} onCerrar={cerrar} onReparto={(r, conjunto) => setReparto({ conjunto, reparto: r })} />
          )}
        </DialogContent>
      </Dialog>
    </section>
  )
}

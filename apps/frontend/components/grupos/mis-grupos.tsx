"use client"

import { useRef, useState } from "react"
import { Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ToneBadge } from "@/components/status/status-badge"
import { ErrorForm, Pie, useEnvio } from "@/components/cursos/curso-detalle"
import { Correo } from "@/components/grupos/comunes"
import { unirseAction } from "@/lib/grupos/actions"
import { etiquetaModo, fechaDiaLegible, nombrePersona, textoPlazas, type ConjuntoEstudianteApi, type MisGruposApi } from "@/lib/grupos/tipos"

type Unirse = { conjunto: ConjuntoEstudianteApi; grupo: { id: string; nombre: string } }

/** «Mis grupos» de un curso en «Mi curso»: su grupo y compañeros y, con inscripción abierta, los grupos con plazas (D-110, D-118). */
export function MisGrupos({ curso }: { curso: MisGruposApi["cursos"][number] }) {
  // `ultimo` conserva el contenido durante la animación de cierre.
  const [abierto, setAbierto] = useState(false)
  const [ultimo, setUltimo] = useState<{ u: Unirse; n: number } | null>(null)
  // Foco al cerrar: si se unió, el botón desaparece; el foco va al encabezado de «Mis grupos».
  const encabezado = useRef<HTMLHeadingElement>(null)
  const apertura = useRef<HTMLElement | null>(null)
  const unido = useRef(false)
  const enfocarFinal = () => {
    const destino = !unido.current && apertura.current?.isConnected ? apertura.current : encabezado.current
    unido.current = false
    return destino
  }
  if (curso.asignaturas.length === 0) return null
  return (
    <section aria-labelledby={`grupos-${curso.id}`} className="flex flex-col gap-3">
      <h3 id={`grupos-${curso.id}`} ref={encabezado} tabIndex={-1} className="flex items-center gap-2 text-sm font-semibold outline-none">
        <Users className="size-4" aria-hidden />
        Mis grupos
      </h3>
      {curso.soloLectura && <p className="text-xs text-muted-foreground">Con el curso en estado «{curso.estadoEtiqueta}» los grupos son de solo consulta.</p>}
      <ul className="flex flex-col gap-3">
        {curso.asignaturas.map((a) => (
          <li key={a.id} className="flex flex-col gap-2 rounded-lg border p-3">
            <h4 className="text-sm font-medium break-words">{a.nombre}</h4>
            <ul className="flex flex-col gap-3">
              {a.conjuntos.map((c) => (
                <ConjuntoEstudiante
                  key={c.id}
                  c={c}
                  soloLectura={curso.soloLectura}
                  estadoCurso={curso.estadoEtiqueta}
                  alUnirse={(grupo, boton) => {
                    apertura.current = boton
                    setUltimo((x) => ({ u: { conjunto: c, grupo }, n: (x?.n ?? 0) + 1 }))
                    setAbierto(true)
                  }}
                />
              ))}
            </ul>
          </li>
        ))}
      </ul>
      <Dialog open={abierto} onOpenChange={setAbierto}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md" finalFocus={enfocarFinal}>
          {ultimo && (
            <DialogoUnirse
              key={ultimo.n}
              u={ultimo.u}
              onCerrar={(seUnio) => {
                unido.current = seUnio
                setAbierto(false)
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </section>
  )
}

function ConjuntoEstudiante({ c, soloLectura, estadoCurso, alUnirse }: { c: ConjuntoEstudianteApi; soloLectura: boolean; estadoCurso: string; alUnirse: (g: { id: string; nombre: string }, boton: HTMLElement) => void }) {
  const limite = c.fechaLimiteInscripcion ? fechaDiaLegible(c.fechaLimiteInscripcion) : null
  return (
    <li className="flex flex-col gap-2 rounded-md bg-muted/40 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <h5 className="text-sm font-medium break-words">{c.nombre}</h5>
        <ToneBadge tone="neutral">{etiquetaModo[c.modo]}</ToneBadge>
      </div>
      {c.descripcion && <p className="text-xs break-words text-muted-foreground">{c.descripcion}</p>}
      {c.miGrupo ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm">
            Estás en <strong className="font-semibold">{c.miGrupo.nombre}</strong>
            <span className="text-xs text-muted-foreground tabular-nums"> · {c.miGrupo.totalIntegrantes} de {c.miGrupo.capacidadMaxima} integrantes</span>
          </p>
          {c.miGrupo.companeros.length === 0 ? (
            <p className="text-xs text-muted-foreground">Por ahora no tienes compañeros en este grupo.</p>
          ) : (
            <>
              <p className="text-xs font-medium">{c.miGrupo.companeros.length === 1 ? "Tu compañero" : "Tus compañeros"}</p>
              <ul className="flex flex-col gap-1.5">
                {c.miGrupo.companeros.map((p) => (
                  <li key={p.correo} className="flex flex-col text-sm">
                    <span className="font-medium break-words">{nombrePersona(p)}</span>
                    <Correo correo={p.correo} />
                  </li>
                ))}
              </ul>
            </>
          )}
          {c.modo === "inscripcion" && <p className="text-xs text-muted-foreground">Solo el tutor puede cambiarte de grupo.</p>}
        </div>
      ) : c.puedeUnirse ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm">
            La inscripción está abierta{limite && <span className="tabular-nums"> hasta el {limite}</span>}. Elige un grupo con plazas.
          </p>
          {c.gruposDisponibles.length === 0 ? (
            <p className="text-xs text-muted-foreground">Ahora no hay grupos con plazas libres.</p>
          ) : (
            <ul className="flex flex-col divide-y rounded-md border bg-card">
              {c.gruposDisponibles.map((g) => (
                <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 p-2">
                  <span className="flex min-w-0 flex-col">
                    <span className="text-sm font-medium break-words">{g.nombre}</span>
                    <span className="text-xs text-muted-foreground">{textoPlazas(g.plazasLibres)}</span>
                  </span>
                  <Button size="sm" aria-label={`Unirme a ${g.nombre}`} onClick={(e) => alUnirse({ id: g.id, nombre: g.nombre }, e.currentTarget)}>
                    Unirme
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          {soloLectura
            ? `Con el curso en estado «${estadoCurso}» no puedes unirte ahora.`
            : c.modo === "manual"
            ? "Todavía no tienes grupo: lo asignará tu tutor."
            : c.inscripcionAbierta && c.inscripcionVencida
              ? `La inscripción venció el ${limite}. Tu tutor te asignará un grupo.`
              : "La inscripción está cerrada. Tu tutor te asignará un grupo."}
        </p>
      )}
    </li>
  )
}

function DialogoUnirse({ u, onCerrar }: { u: Unirse; onCerrar: (seUnio: boolean) => void }) {
  const { error, pendiente, enviar } = useEnvio(() => onCerrar(true))
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        enviar(() => unirseAction(u.grupo.id), `Te uniste a ${u.grupo.nombre}`)
      }}
    >
      <DialogHeader>
        <DialogTitle>Unirme a {u.grupo.nombre}</DialogTitle>
        <DialogDescription>
          Conjunto «{u.conjunto.nombre}». Después no podrás cambiarte ni salir por tu cuenta: solo tu tutor puede moverte.
        </DialogDescription>
      </DialogHeader>
      <ErrorForm mensaje={error} />
      <Pie pendiente={pendiente} etiqueta="Unirme" onVolver={() => onCerrar(false)} />
    </form>
  )
}

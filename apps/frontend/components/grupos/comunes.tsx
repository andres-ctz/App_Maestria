import { History, Mail, Pencil, Plus, Shuffle, Trash2, UserMinus, UserPlus, ArrowRightLeft, Lock, LockOpen } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ToneBadge } from "@/components/status/status-badge"
import {
  estadoInscripcion,
  etiquetaCausaFin,
  etiquetaModo,
  etiquetaOrigen,
  fechaInstante,
  nombrePersona,
  textoCapacidad,
  textoPlazas,
  type ConjuntoApi,
  type GrupoApi,
  type HistorialApi,
  type IntegranteApi,
  type SinGrupoApi,
} from "@/lib/grupos/tipos"

/** Diálogos que abre el tutor. Cada uno lleva lo necesario; el contenido se conserva durante la animación de cierre. */
export type Dialogo =
  | { tipo: "crear" }
  | { tipo: "editarConjunto"; conjunto: ConjuntoApi }
  | { tipo: "abrirInscripcion"; conjunto: ConjuntoApi }
  | { tipo: "cerrarInscripcion"; conjunto: ConjuntoApi }
  | { tipo: "repartir"; conjunto: ConjuntoApi }
  | { tipo: "borrarConjunto"; conjunto: ConjuntoApi }
  | { tipo: "agregarGrupo"; conjunto: ConjuntoApi }
  | { tipo: "editarGrupo"; grupo: GrupoApi; conjunto: ConjuntoApi }
  | { tipo: "borrarGrupo"; grupo: GrupoApi; conjunto: ConjuntoApi }
  | { tipo: "asignar"; persona: SinGrupoApi; conjunto: ConjuntoApi }
  | { tipo: "mover"; integrante: IntegranteApi; grupo: GrupoApi; conjunto: ConjuntoApi }
  | { tipo: "quitar"; integrante: IntegranteApi; grupo: GrupoApi }

export type Abrir = (d: Dialogo) => (e: React.MouseEvent<HTMLElement>) => void

const claseCorreo =
  "flex w-fit max-w-full items-center gap-1.5 rounded-sm text-xs break-all text-muted-foreground underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"

export function Correo({ correo }: { correo: string }) {
  return (
    <a href={`mailto:${correo}`} className={claseCorreo}>
      <Mail className="size-3.5 shrink-0" aria-hidden />
      {correo}
    </a>
  )
}

/**
 * Un conjunto de grupos con sus grupos, integrantes, estudiantes sin grupo e historial. Con `abrir` el tutor gestiona;
 * sin `abrir` (administrador, coordinador, o curso en solo lectura) es de solo consulta y no hay ningún botón.
 */
export function ConjuntoTarjeta({ conjunto: c, abrir, nivel = 3 }: { conjunto: ConjuntoApi; abrir?: Abrir; nivel?: 2 | 3 | 4 }) {
  // Los niveles internos siguen al del conjunto: grupos y «Sin grupo» van un nivel por debajo.
  const Titulo = `h${nivel}` as "h2" | "h3" | "h4"
  const Sub = `h${nivel + 1}` as "h3" | "h4" | "h5"
  const idTitulo = `conjunto-${c.id}`
  const sinGrupoTexto = c.sinGrupo.length === 1 ? "1 estudiante sin grupo" : `${c.sinGrupo.length} estudiantes sin grupo`
  return (
    <Card role="group" aria-labelledby={idTitulo}>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          <Titulo id={idTitulo} className="break-words">
            {c.nombre}
          </Titulo>
          <ToneBadge tone={c.modo === "inscripcion" ? "info" : "neutral"}>{etiquetaModo[c.modo]}</ToneBadge>
          {c.modo === "inscripcion" && <ToneBadge tone={c.inscripcionAbierta && !c.inscripcionVencida ? "success" : c.inscripcionAbierta ? "warning" : "neutral"}>{c.inscripcionAbierta ? (c.inscripcionVencida ? "Vencida" : "Abierta") : "Cerrada"}</ToneBadge>}
        </CardTitle>
        <CardDescription className="flex flex-col gap-1">
          {c.descripcion && <span className="break-words">{c.descripcion}</span>}
          <span className="tabular-nums">{estadoInscripcion(c)}</span>
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {abrir && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" aria-label={`Editar el conjunto ${c.nombre}`} onClick={abrir({ tipo: "editarConjunto", conjunto: c })}>
              <Pencil data-icon="inline-start" />
              Editar
            </Button>
            <Button size="sm" variant="outline" aria-label={`Agregar un grupo a ${c.nombre}`} onClick={abrir({ tipo: "agregarGrupo", conjunto: c })}>
              <Plus data-icon="inline-start" />
              Agregar grupo
            </Button>
            {c.modo === "inscripcion" &&
              (c.inscripcionAbierta ? (
                <Button size="sm" variant="outline" aria-label={`Cerrar la inscripción de ${c.nombre}`} onClick={abrir({ tipo: "cerrarInscripcion", conjunto: c })}>
                  <Lock data-icon="inline-start" />
                  Cerrar inscripción
                </Button>
              ) : (
                <Button size="sm" variant="outline" aria-label={`Abrir la inscripción de ${c.nombre}`} onClick={abrir({ tipo: "abrirInscripcion", conjunto: c })}>
                  <LockOpen data-icon="inline-start" />
                  Abrir inscripción
                </Button>
              ))}
            <Button size="sm" variant="outline" disabled={c.sinGrupo.length === 0} aria-label={`Repartir a los que faltan en ${c.nombre}`} onClick={abrir({ tipo: "repartir", conjunto: c })}>
              <Shuffle data-icon="inline-start" />
              Repartir a los que faltan
            </Button>
            <Button size="sm" variant="ghost" aria-label={`Borrar el conjunto ${c.nombre}`} onClick={abrir({ tipo: "borrarConjunto", conjunto: c })}>
              <Trash2 data-icon="inline-start" />
              Borrar
            </Button>
          </div>
        )}

        <ul className="grid gap-3 md:grid-cols-2">
          {c.grupos.map((g) => (
            <GrupoBloque key={g.id} g={g} c={c} abrir={abrir} Sub={Sub} />
          ))}
        </ul>

        <section aria-label={`Sin grupo en ${c.nombre}`} className="flex flex-col gap-2 rounded-lg border p-3">
          <Sub className="text-sm font-medium">Sin grupo ({c.sinGrupo.length})</Sub>
          {c.sinGrupo.length === 0 ? (
            <p className="text-xs text-muted-foreground">Todos los estudiantes vigentes tienen grupo en este conjunto.</p>
          ) : (
            <>
              <p className="sr-only">{sinGrupoTexto}</p>
              <ul className="flex flex-col divide-y">
                {c.sinGrupo.map((p) => (
                  <li key={p.matriculaId} className="flex flex-col gap-1 py-2 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 flex-col">
                      <span className="text-sm font-medium break-words">{nombrePersona(p)}</span>
                      <Correo correo={p.correo} />
                    </div>
                    {abrir && (
                      <Button size="sm" variant="outline" className="self-start" aria-label={`Asignar a ${nombrePersona(p)} a un grupo`} onClick={abrir({ tipo: "asignar", persona: p, conjunto: c })}>
                        <UserPlus data-icon="inline-start" />
                        Asignar a un grupo
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <HistorialPlegable historial={c.historial} />
      </CardContent>
    </Card>
  )
}

function GrupoBloque({ g, c, abrir, Sub }: { g: GrupoApi; c: ConjuntoApi; abrir?: Abrir; Sub: "h3" | "h4" | "h5" }) {
  return (
    <li className="flex min-w-0 flex-col gap-2 rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Sub className="text-sm font-medium break-words">{g.nombre}</Sub>
        {g.porDebajoDelMinimo && <ToneBadge tone="warning">Por debajo del mínimo</ToneBadge>}
        {g.plazasLibres === 0 && <ToneBadge tone="neutral">Lleno</ToneBadge>}
      </div>
      <p className="text-xs text-muted-foreground tabular-nums">
        {textoCapacidad(g)} · {textoPlazas(g.plazasLibres)}
      </p>
      {abrir && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" aria-label={`Editar el grupo ${g.nombre}`} onClick={abrir({ tipo: "editarGrupo", grupo: g, conjunto: c })}>
            <Pencil data-icon="inline-start" />
            Editar
          </Button>
          <Button size="sm" variant="ghost" aria-label={`Borrar el grupo ${g.nombre}`} onClick={abrir({ tipo: "borrarGrupo", grupo: g, conjunto: c })}>
            <Trash2 data-icon="inline-start" />
            Borrar
          </Button>
        </div>
      )}
      {g.integrantes.length === 0 ? (
        <p className="text-xs text-muted-foreground">Sin integrantes.</p>
      ) : (
        <ul className="flex flex-col divide-y rounded-md border">
          {g.integrantes.map((i) => (
            <li key={i.pertenenciaId} className="flex flex-col gap-1.5 p-2">
              <span className="text-sm font-medium break-words">{nombrePersona(i)}</span>
              <Correo correo={i.correo} />
              <p className="text-xs break-words text-muted-foreground tabular-nums">
                Desde {fechaInstante(i.desde)} · {etiquetaOrigen[i.origen]}
              </p>
              {i.motivo && (
                <p className="text-xs break-words">
                  <span className="text-muted-foreground">Motivo: </span>
                  {i.motivo}
                </p>
              )}
              {abrir && (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" disabled={c.grupos.length < 2} aria-label={`Mover a ${nombrePersona(i)} a otro grupo`} onClick={abrir({ tipo: "mover", integrante: i, grupo: g, conjunto: c })}>
                    <ArrowRightLeft data-icon="inline-start" />
                    Mover
                  </Button>
                  <Button size="sm" variant="ghost" aria-label={`Quitar a ${nombrePersona(i)} del grupo ${g.nombre}`} onClick={abrir({ tipo: "quitar", integrante: i, grupo: g })}>
                    <UserMinus data-icon="inline-start" />
                    Quitar
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}

/** Pertenencias que terminaron, con fechas, causa, motivos y quién las registró (D-108, D-122). */
export function HistorialPlegable({ historial }: { historial: HistorialApi[] }) {
  if (historial.length === 0) return null
  return (
    <details className="rounded-lg border p-3">
      <summary className="flex cursor-pointer items-center gap-2 rounded-sm text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
        <History className="size-4 shrink-0" aria-hidden />
        Historial de cambios ({historial.length})
      </summary>
      <ul className="mt-3 flex flex-col divide-y rounded-md border">
        {historial.map((h) => (
          <li key={h.id} className="flex flex-col gap-0.5 p-2 text-xs">
            <span className="text-sm font-medium break-words">
              {nombrePersona(h)} · {h.grupo}
            </span>
            <span className="text-muted-foreground tabular-nums">
              Del {fechaInstante(h.desde)} al {fechaInstante(h.hasta)} · {etiquetaCausaFin[h.causaFin]}
            </span>
            <span className="break-words text-muted-foreground">
              {etiquetaOrigen[h.origen]} · registrado por {h.registradoPor}
              {h.finalizadoPor && ` · cerrado por ${h.finalizadoPor}`}
            </span>
            {h.motivoInicio && (
              <span className="break-words">
                <span className="text-muted-foreground">Motivo de ingreso: </span>
                {h.motivoInicio}
              </span>
            )}
            {h.motivoFin && (
              <span className="break-words">
                <span className="text-muted-foreground">Motivo de salida: </span>
                {h.motivoFin}
              </span>
            )}
          </li>
        ))}
      </ul>
    </details>
  )
}

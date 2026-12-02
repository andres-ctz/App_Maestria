import { Eye, Info } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { ToneBadge } from "@/components/status/status-badge"
import { CorreoEnlace, EstadoEntregaBadge, ListaPersonas } from "@/components/actividades/comunes"
import { faltaEntregar, nombrePersona, textoIntentos, type EntregasDeActividadApi, type SujetoEntregaApi } from "@/lib/actividades/tipos"

/** Quién entregó, cuándo y cuántos intentos lleva, y quién falta (D-141). En el móvil es una lista, no una tabla. */
export function EntregasActividad({ entregas, onVer }: { entregas: EntregasDeActividadApi; onVer: (s: SujetoEntregaApi) => (e: React.MouseEvent<HTMLElement>) => void }) {
  const { totales, sujetos, sinGrupo, gruposPorDebajoDelMinimo, actividad } = entregas
  const entregaron = sujetos.filter((s) => !faltaEntregar(s))
  const faltan = sujetos.filter(faltaEntregar)
  const unidad = actividad.modalidad === "grupal" ? "grupos" : "estudiantes"
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm tabular-nums">
        <strong className="font-semibold">{totales.entregaron}</strong> de {totales.esperados} {unidad} {totales.entregaron === 1 ? "entregó" : "entregaron"} · {totales.faltan === 1 ? "falta 1" : `faltan ${totales.faltan}`}
      </p>

      {gruposPorDebajoDelMinimo.length > 0 && (
        <Alert role="note">
          <Info />
          <AlertDescription>
            <span>Grupos por debajo de su capacidad mínima (pueden entregar igual):</span>
            <ul className="mt-1 list-disc pl-4">
              {gruposPorDebajoDelMinimo.map((g) => (
                <li key={g.grupoId} className="break-words">
                  {g.nombre}: {g.totalIntegrantes} {g.totalIntegrantes === 1 ? "integrante" : "integrantes"} (mínimo {g.capacidadMinima})
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      {sinGrupo.length > 0 && (
        <Alert role="note">
          <Info />
          <AlertDescription>
            <span>Estudiantes sin grupo en este conjunto (no pueden entregar hasta tener uno):</span>
            <ul className="mt-1 list-disc pl-4">
              {sinGrupo.map((p) => (
                <li key={p.matriculaId} className="break-words">
                  {nombrePersona(p)}
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      <Grupo titulo="Entregaron" sujetos={entregaron} vacio="Todavía nadie entregó." onVer={onVer} />
      <Grupo titulo="Faltan por entregar" sujetos={faltan} vacio="No falta nadie." onVer={onVer} />
    </div>
  )
}

function Grupo({ titulo, sujetos, vacio, onVer }: { titulo: string; sujetos: SujetoEntregaApi[]; vacio: string; onVer: (s: SujetoEntregaApi) => (e: React.MouseEvent<HTMLElement>) => void }) {
  return (
    <section aria-label={titulo} className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">
        {titulo} ({sujetos.length})
      </h3>
      {sujetos.length === 0 ? (
        <p className="text-xs text-muted-foreground">{vacio}</p>
      ) : (
        <ul className="flex flex-col divide-y rounded-lg border">
          {sujetos.map((s) => (
            <li key={s.entregaId ?? s.matriculaId ?? s.grupoId ?? s.nombre} className="flex min-w-0 flex-col gap-2 p-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex min-w-0 flex-col gap-1">
                <span className="text-sm font-medium break-words">{s.nombre}</span>
                {s.correo && <CorreoEnlace correo={s.correo} />}
                {s.tipo === "grupo" && <ListaPersonas personas={s.integrantes} etiqueta={`Integrantes de ${s.nombre}`} />}
                <div className="flex flex-wrap items-center gap-1.5">
                  <EstadoEntregaBadge estado={s.estado} />
                  {s.retirado && <ToneBadge tone="neutral">Matrícula retirada</ToneBadge>}
                  {s.grupoArchivado && <ToneBadge tone="neutral">Grupo archivado</ToneBadge>}
                  <span className="text-xs text-muted-foreground tabular-nums">{textoIntentos(s.intentosUsados, s.intentosPermitidos)}</span>
                </div>
                {s.ultimoEnvio && (
                  <p className="text-xs break-words text-muted-foreground tabular-nums">
                    Último envío: intento {s.ultimoEnvio.numero}, el {s.ultimoEnvio.enviadoEn.texto}
                    {s.tipo === "grupo" ? ` · cargó ${nombrePersona(s.ultimoEnvio.enviadoPor)}` : ""}
                  </p>
                )}
              </div>
              {s.entregaId && (
                <Button size="sm" variant="outline" className="self-start" aria-label={`Ver la entrega de ${s.nombre}`} onClick={onVer(s)}>
                  <Eye data-icon="inline-start" />
                  Ver entrega
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

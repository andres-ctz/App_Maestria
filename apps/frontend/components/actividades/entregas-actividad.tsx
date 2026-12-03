import { Ban, Eye, Info, Send } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { ToneBadge } from "@/components/status/status-badge"
import { CorreoEnlace, EstadoEntregaBadge, ListaPersonas } from "@/components/actividades/comunes"
import { aprueba, faltaEntregar, nombrePersona, notaLegible, textoIntentos, type EntregasDeActividadApi, type SujetoEntregaApi } from "@/lib/actividades/tipos"

type Abrir = (s: SujetoEntregaApi) => (e: React.MouseEvent<HTMLElement>) => void

/**
 * Quién entregó, cuándo y cuántos intentos lleva, quién falta (D-141) y su nota (fase B). En el móvil es una lista, no una tabla.
 * `onPublicar` y `onSinEntrega` solo llegan si el tutor puede calificar.
 */
export function EntregasActividad({
  entregas,
  onVer,
  onPublicar,
  onSinEntrega,
}: {
  entregas: EntregasDeActividadApi
  onVer: Abrir
  onPublicar?: (e: React.MouseEvent<HTMLElement>) => void
  onSinEntrega?: (s: SujetoEntregaApi | null) => (e: React.MouseEvent<HTMLElement>) => void
}) {
  const { totales, sujetos, sinGrupo, gruposPorDebajoDelMinimo, actividad, calificaciones: cal } = entregas
  const faltanSinNota = sujetos.filter((s) => faltaEntregar(s) && !s.calificacion && !s.grupoArchivado && !s.retirado).length
  const sinCalificar = sujetos.filter((s) => !faltaEntregar(s) && !s.calificacion).length
  const sinEntregaHabilitado = !!onSinEntrega && cal.puedeRegistrarSinEntrega
  const entregaron = sujetos.filter((s) => !faltaEntregar(s))
  const faltan = sujetos.filter(faltaEntregar)
  const unidad = actividad.modalidad === "grupal" ? "grupos" : "estudiantes"
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm tabular-nums">
        <strong className="font-semibold">{totales.entregaron}</strong> de {totales.esperados} {unidad} {totales.entregaron === 1 ? "entregó" : "entregaron"} · {totales.faltan === 1 ? "falta 1" : `faltan ${totales.faltan}`}
      </p>

      <div className="flex flex-col gap-2 rounded-lg border p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">Calificaciones</span>
          <ToneBadge tone={cal.publicadasEn ? "success" : "neutral"}>{cal.publicadasEn ? `Publicadas el ${cal.publicadasEn.texto}` : "Sin publicar"}</ToneBadge>
          <span className="text-xs text-muted-foreground tabular-nums">
            {cal.calificadas} {cal.calificadas === 1 ? "calificada" : "calificadas"}
            {sinCalificar > 0 ? ` · ${sinCalificar} por calificar` : ""}
          </span>
        </div>
        {cal.avisoSoloLectura && <p className="text-xs text-muted-foreground">{cal.avisoSoloLectura}</p>}
        {!cal.publicadasEn && onPublicar && <p className="text-xs text-muted-foreground">Los estudiantes no ven las notas hasta que las publiques.</p>}
        {(onPublicar || sinEntregaHabilitado) && (
          <div className="flex flex-wrap gap-2">
            {onPublicar && cal.puedePublicar && (
              <Button size="sm" onClick={onPublicar}>
                <Send data-icon="inline-start" />
                Publicar calificaciones
              </Button>
            )}
            {sinEntregaHabilitado && faltanSinNota > 0 && (
              <Button size="sm" variant="outline" onClick={onSinEntrega!(null)}>
                <Ban data-icon="inline-start" />
                «Sin entrega» a quienes faltan ({faltanSinNota})
              </Button>
            )}
          </div>
        )}
      </div>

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
      <Grupo titulo="Faltan por entregar" sujetos={faltan} vacio="No falta nadie." onVer={onVer} onSinEntrega={sinEntregaHabilitado ? onSinEntrega : undefined} />
      {actividad.modalidad === "grupal" && sinGrupo.length > 0 && cal.calificadas > 0 && (
        <p className="text-xs text-muted-foreground">Los estudiantes sin grupo no tienen entrega posible y quedan sin calificación en esta actividad.</p>
      )}
    </div>
  )
}

function Grupo({ titulo, sujetos, vacio, onVer, onSinEntrega }: { titulo: string; sujetos: SujetoEntregaApi[]; vacio: string; onVer: Abrir; onSinEntrega?: (s: SujetoEntregaApi | null) => (e: React.MouseEvent<HTMLElement>) => void }) {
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
                  {s.plazo && (
                    <span className="text-xs text-muted-foreground tabular-nums">
                      Plazo: {s.plazo.texto}
                    </span>
                  )}
                  {s.plazoExtendido && <ToneBadge tone="info">Extendido</ToneBadge>}
                  <NotaSujeto s={s} />
                </div>
                {s.plazoExtendido && s.intentosUsados >= s.intentosPermitidos && <p className="text-xs break-words text-muted-foreground">Ya usó todos sus intentos: el plazo extendido no le da intentos adicionales.</p>}
                {s.ultimoEnvio && (
                  <p className="text-xs break-words text-muted-foreground tabular-nums">
                    Último envío: intento {s.ultimoEnvio.numero}, el {s.ultimoEnvio.enviadoEn.texto}
                    {s.tipo === "grupo" ? ` · cargó ${nombrePersona(s.ultimoEnvio.enviadoPor)}` : ""}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap gap-2 self-start">
                {s.entregaId && (s.intentosUsados > 0 || s.calificacion) && (
                  <Button size="sm" variant="outline" aria-label={`${s.intentosUsados > 0 && !s.calificacion ? "Calificar" : "Ver"} la entrega de ${s.nombre}`} onClick={onVer(s)}>
                    <Eye data-icon="inline-start" />
                    {s.intentosUsados > 0 && !s.calificacion ? "Ver y calificar" : "Ver entrega"}
                  </Button>
                )}
                {onSinEntrega && !s.calificacion && s.intentosUsados === 0 && !s.grupoArchivado && !s.retirado && (
                  <Button size="sm" variant="ghost" aria-label={`Registrar «Sin entrega» a ${s.nombre}`} onClick={onSinEntrega(s)}>
                    <Ban data-icon="inline-start" />
                    «Sin entrega»
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** Nota del sujeto en la lista: la resultante, con avisos de «Sin entrega» y de intento posterior. */
function NotaSujeto({ s }: { s: SujetoEntregaApi }) {
  const c = s.calificacion
  if (!c) return s.intentosUsados > 0 ? <ToneBadge tone="warning">Por calificar</ToneBadge> : null
  return (
    <>
      <ToneBadge tone={c.sinEntrega ? "neutral" : aprueba(c.nota) ? "success" : "warning"}>
        <span className="tabular-nums">{c.sinEntrega ? "Sin entrega · 0" : `Nota ${notaLegible(c.nota)}`}</span>
      </ToneBadge>
      {c.penalizacion > 0 && <span className="text-xs text-muted-foreground tabular-nums">(−{notaLegible(c.penalizacion)} de penalización)</span>}
      {c.hayIntentoPosterior && <ToneBadge tone="info">Intento nuevo</ToneBadge>}
    </>
  )
}

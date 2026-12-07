import Link from "next/link"
import { AlertTriangle, ShieldCheck } from "lucide-react"
import { ToneBadge } from "@/components/status/status-badge"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { hrefAuditoria } from "@/lib/auditoria/tipos"
import {
  CLAVES_CONTEO,
  ETIQUETA_CONTEO,
  ETIQUETA_RESULTADO,
  LIMITES_RETENCION,
  NUNCA_SE_BORRA,
  TONO_RESULTADO,
  type ConfiguracionRetencion,
  type Previsualizacion,
} from "@/lib/retencion/tipos"

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

/** Líneas de la vista previa: lo que se borraría hoy con los plazos guardados (D-413). */
export function lineasPrevisualizacion(p: Previsualizacion): { clave: string; texto: string }[] {
  const sin = "sin plazo, se conserva."
  const lineas: { clave: string; texto: string }[] = []
  lineas.push({
    clave: "documentos",
    texto: p.documentos ? `Documentos de postulaciones: ${plural(p.documentos.archivos, "archivo", "archivos")} de ${plural(p.documentos.postulaciones, "postulación", "postulaciones")}.` : `Documentos de postulaciones: ${sin}`,
  })
  lineas.push({ clave: "sueltos", texto: p.archivosSueltos !== null ? `Archivos sueltos de borradores descartados: ${p.archivosSueltos}.` : `Archivos sueltos de borradores descartados: ${sin}` })
  lineas.push({ clave: "anonimizaciones", texto: p.anonimizaciones !== null ? `Cuentas que se anonimizarían: ${p.anonimizaciones}.` : `Anonimización de cuentas: ${sin}` })
  lineas.push({ clave: "sesiones", texto: p.sesiones !== null ? `Sesiones que se borrarían: ${p.sesiones}.` : `Sesiones: ${sin}` })
  lineas.push({ clave: "enlaces", texto: p.enlacesCuenta !== null ? `Enlaces de cuenta usados o vencidos: ${p.enlacesCuenta}.` : `Enlaces de cuenta: ${sin}` })
  lineas.push({
    clave: "notificaciones",
    texto: p.notificaciones
      ? `Notificaciones: ${plural(p.notificaciones.notificaciones, "notificación", "notificaciones")}, ${plural(p.notificaciones.envios, "envío", "envíos")} y ${plural(p.notificaciones.eventos, "evento procesado", "eventos procesados")}.`
      : `Notificaciones: ${sin}`,
  })
  lineas.push({ clave: "auditoria", texto: p.auditoriaPlazoAnios !== null ? `Auditoría: plazo guardado de ${p.auditoriaPlazoAnios} años; en esta versión no se borra nada de ella.` : "Auditoría: no se borra en esta versión." })
  return lineas
}

export function VistaPrevia({ previsualizacion, mensajeError }: { previsualizacion: Previsualizacion | null; mensajeError?: string }) {
  if (!previsualizacion) {
    return (
      <Alert variant="destructive">
        <AlertTriangle />
        <AlertTitle>No se pudo calcular la vista previa</AlertTitle>
        <AlertDescription>{mensajeError ?? "Inténtalo de nuevo en unos minutos."}</AlertDescription>
      </Alert>
    )
  }
  return (
    <div className="flex flex-col gap-3">
      <p role="status" className="text-sm text-muted-foreground">
        Calculada el {previsualizacion.calculadaEn.texto} (hora de Ecuador) con los plazos guardados. {previsualizacion.aplicar ? "La retención está activada: esto se borrará en la próxima ejecución." : "La retención está desactivada: no se borra nada."} Esta consulta no modifica datos.
      </p>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
        {lineasPrevisualizacion(previsualizacion).map((l) => (
          <li key={l.clave}>{l.texto}</li>
        ))}
      </ul>
    </div>
  )
}

export function UltimaEjecucion({ configuracion }: { configuracion: ConfiguracionRetencion }) {
  const e = configuracion.ultimaEjecucion
  if (!e) {
    return <p className="text-sm text-muted-foreground">La tarea todavía no se ha ejecutado.</p>
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <ToneBadge tone={TONO_RESULTADO[e.resultado]}>{ETIQUETA_RESULTADO[e.resultado]}</ToneBadge>
        <span className="text-muted-foreground">
          Del {e.iniciadaEn.texto} al {e.terminadaEn.texto} (hora de Ecuador).
        </span>
      </div>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
        {CLAVES_CONTEO.map((c) => (
          <div key={c} className="flex items-baseline justify-between gap-3 border-b py-1">
            <dt className="text-muted-foreground">{ETIQUETA_CONTEO[c]}</dt>
            <dd className="tabular-nums font-medium">{e.conteos[c]}</dd>
          </div>
        ))}
      </dl>
      {e.errores.length > 0 && (
        <div role="alert" className="rounded-lg border border-destructive/50 p-3 text-sm text-destructive">
          <p className="font-medium">Errores de la ejecución</p>
          <ul className="mt-1 list-disc pl-5">
            {e.errores.map((m, i) => (
              <li key={i} className="break-words">
                {m}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-sm">
        <Link href={hrefAuditoria({ recurso: "configuracion_retencion" })} className="inline-flex min-h-11 items-center underline underline-offset-4">
          Ver en la auditoría los cambios y las ejecuciones de la retención
        </Link>
      </p>
    </div>
  )
}

export function QueNuncaSeBorra() {
  return (
    <div className="flex flex-col gap-4 text-sm">
      <div>
        <h3 className="flex items-center gap-2 font-medium">
          <ShieldCheck className="size-4" aria-hidden />
          Lo que la retención nunca borra
        </h3>
        <ul className="mt-2 list-disc pl-5">
          {NUNCA_SE_BORRA.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className="font-medium">Lo que la anonimización no alcanza</h3>
        <ul className="mt-2 list-disc pl-5">
          {LIMITES_RETENCION.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
      </div>
    </div>
  )
}

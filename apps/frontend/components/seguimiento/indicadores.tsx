import Link from "next/link"
import { AlertTriangle, CalendarClock, ClipboardX, FileX, Gauge } from "lucide-react"
import { Progress, ProgressLabel } from "@/components/ui/progress"
import { textoNota } from "@/lib/calificaciones/tipos"
import { ToneBadge } from "@/components/status/status-badge"
import { etiquetaMotivoSinNota, etiquetasIndicadores, type EnlacesIndicador, type FechaHoraApi, type IndicadoresApi, type NotaProvisionalApi, type ProgresoApi, type ResumenIndicadoresApi } from "@/lib/seguimiento/tipos"

/**
 * Indicadores factuales (§13.2, D-285): conteos y listas, sin umbrales ni colores. Cada dato se dice con
 * texto; el nivel de riesgo (D-389) se muestra aparte, en su propia sección.
 */

/** Conteos compactos de una fila de lista. Solo los que valen más de cero; sin ellos, «Sin alertas». */
export function ChipsIndicadores({ indicadores, compacto = false }: { indicadores: ResumenIndicadoresApi | null; compacto?: boolean }) {
  if (!indicadores) return <span className="text-sm text-muted-foreground">Indicadores no disponibles</span>
  const etiquetas = etiquetasIndicadores(indicadores)
  if (etiquetas.length === 0) return <span className="text-sm text-muted-foreground">Sin alertas</span>
  if (compacto) {
    // Una sola línea: el primer indicador y «+n»; el detalle completo está en la ficha.
    const resto = etiquetas.slice(1)
    return (
      <ul className="flex flex-nowrap items-center gap-1.5" aria-label="Indicadores">
        <li title={etiquetas[0]}>
          <ToneBadge tone="neutral" className="max-w-36 justify-start">
            <span className="truncate">{etiquetas[0]}</span>
          </ToneBadge>
        </li>
        {resto.length > 0 && (
          <li title={resto.join(", ")}>
            <ToneBadge tone="neutral" className="tabular-nums">
              +{resto.length}
              <span className="sr-only">: {resto.join(", ")}</span>
            </ToneBadge>
          </li>
        )}
      </ul>
    )
  }
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Indicadores">
      {etiquetas.map((t) => (
        <li key={t}>
          <ToneBadge tone="neutral" className="h-auto min-h-6 text-wrap whitespace-normal">
            {t}
          </ToneBadge>
        </li>
      ))}
    </ul>
  )
}

const fecha = (f: FechaHoraApi | null) => f?.texto ?? "Sin fecha"

function Medidor({ etiqueta, valor, total, texto }: { etiqueta: string; valor: number; total: number; texto: string }) {
  return (
    <li className="flex flex-col gap-1.5">
      {total > 0 ? (
        <Progress value={valor} max={total} aria-label={etiqueta} aria-valuetext={texto}>
          <ProgressLabel>{etiqueta}</ProgressLabel>
          <span className="ml-auto text-sm text-muted-foreground tabular-nums">{texto}</span>
        </Progress>
      ) : (
        <p className="flex flex-wrap justify-between gap-2 text-sm">
          <span className="font-medium">{etiqueta}</span>
          <span className="text-muted-foreground">{texto}</span>
        </p>
      )}
    </li>
  )
}

/** Progreso como texto y como medidor accesible (valor y total reales, sin porcentaje ni umbral). */
export function ProgresoIndicadores({ progreso: p, propio = false }: { progreso: ProgresoApi; propio?: boolean }) {
  const quien = propio ? "tus" : "las"
  return (
    <ul className="flex flex-col gap-3" aria-label="Progreso">
      <Medidor etiqueta="Actividades entregadas" valor={p.actividades.entregadas} total={p.actividades.total} texto={p.actividades.total > 0 ? `${p.actividades.entregadas} de ${p.actividades.total}` : "Sin actividades publicadas"} />
      <Medidor etiqueta="Evaluaciones rendidas" valor={p.evaluaciones.rendidas} total={p.evaluaciones.total} texto={p.evaluaciones.total > 0 ? `${p.evaluaciones.rendidas} de ${p.evaluaciones.total}` : "Sin evaluaciones publicadas"} />
      <Medidor etiqueta="Calificaciones publicadas" valor={p.calificaciones.calificados} total={p.calificaciones.ponderados} texto={p.calificaciones.ponderados > 0 ? `${p.calificaciones.calificados} de ${p.calificaciones.ponderados} en ${quien} ponderaciones` : "Sin ponderaciones en el plan"} />
    </ul>
  )
}

type Fila = { clave: string; titulo: string; href: string | null; detalle: string; marca?: string }

function Bloque({ titulo, cantidad, vacio, filas, icono: Icono, nivel = 4 }: { nivel?: 3 | 4; titulo: string; cantidad: number; vacio: string; filas: Fila[]; icono: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }> }) {
  const Encabezado = nivel === 3 ? "h3" : "h4"
  return (
    <section className="flex flex-col gap-2" aria-label={`${titulo}: ${cantidad}`}>
      <Encabezado className="flex items-center gap-2 text-sm font-medium">
        <Icono className="size-4 text-muted-foreground" aria-hidden />
        {titulo}
        <span className="text-muted-foreground tabular-nums">({cantidad})</span>
      </Encabezado>
      {filas.length === 0 ? (
        <p className="text-sm text-muted-foreground">{vacio}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {filas.map((f) => (
            <li key={f.clave} className="flex flex-col gap-0.5 rounded-lg border p-3 text-sm">
              <span className="flex flex-wrap items-center gap-2 font-medium break-words">
                {f.href ? (
                  <Link href={f.href} className="inline-flex min-h-11 items-center underline underline-offset-4">
                    {f.titulo}
                  </Link>
                ) : (
                  f.titulo
                )}
                {f.marca && <ToneBadge tone="neutral">{f.marca}</ToneBadge>}
              </span>
              <span className="text-xs break-words text-muted-foreground">{f.detalle}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/**
 * Indicadores de una matrícula con sus listas. `propio` es la vista del estudiante (lenguaje en segunda persona, sin lo
 * que no es suyo); `enlaces` lleva a la actividad o evaluación cuando el rol tiene ruta.
 */
/** `nivel` es el del encabezado de cada bloque: 3 cuando la sección ya cuelga de un h2 (sin saltar niveles). */
export function SeccionIndicadores({ indicadores: i, enlaces, propio = false, nivel = 4 }: { indicadores: IndicadoresApi; enlaces: EnlacesIndicador; propio?: boolean; nivel?: 3 | 4 }) {
  const t = (tercero: string, suyo: string) => (propio ? suyo : tercero)
  const prov = i.calificacionesBajoMinimo.provisionales
  return (
    <div className="flex flex-col gap-5">
      <ProgresoIndicadores progreso={i.progreso} propio={propio} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Bloque
          nivel={nivel}
          titulo={t("Actividades vencidas", "Actividades con plazo vencido")}
          cantidad={i.actividadesVencidas.cantidad}
          icono={ClipboardX}
          vacio={t("Ninguna.", "No tienes actividades con plazo vencido.")}
          filas={i.actividadesVencidas.items.map((a) => ({ clave: a.id, titulo: a.titulo, href: enlaces.actividad(a.id, a.asignatura.id), detalle: `${a.asignatura.nombre} · plazo: ${fecha(a.plazo)}` }))}
        />
        <Bloque
          nivel={nivel}
          titulo="Evaluaciones sin rendir"
          cantidad={i.evaluacionesSinRendir.cantidad}
          icono={FileX}
          vacio={t("Ninguna.", "No tienes evaluaciones sin rendir.")}
          filas={i.evaluacionesSinRendir.items.map((e) => ({ clave: e.id, titulo: e.titulo, href: enlaces.evaluacion(e.id, e.asignatura.id), detalle: `${e.asignatura.nombre} · cerró: ${fecha(e.cierre)} · ${e.motivo === "no-rendida" ? "marcada como no rendida" : "sin intentos"}` }))}
        />
        <Bloque
          nivel={nivel}
          titulo={t(`Calificaciones bajo el mínimo${prov > 0 ? ` (${prov} provisional${prov === 1 ? "" : "es"})` : ""}`, "Calificaciones por debajo de la nota mínima")}
          cantidad={i.calificacionesBajoMinimo.cantidad}
          icono={Gauge}
          vacio={t("Ninguna.", "Ninguna calificación publicada está por debajo de la nota mínima.")}
          filas={i.calificacionesBajoMinimo.items.map((c) => ({
            clave: `${c.tipo}-${c.id}`,
            titulo: c.titulo,
            href: c.tipo === "actividad" ? enlaces.actividad(c.id, c.asignatura.id) : enlaces.evaluacion(c.id, c.asignatura.id),
            detalle: `${c.asignatura.nombre} · ${c.tipo === "actividad" ? "actividad" : "evaluación"} · nota ${textoNota(String(c.nota))} (mínima ${textoNota(String(c.notaMinima))})`,
            marca: c.provisional ? "Provisional" : undefined,
          }))}
        />
        <Bloque
          nivel={nivel}
          titulo={t("Asignaturas no aprobadas", "Asignaturas con cierre por debajo del mínimo")}
          cantidad={i.asignaturasNoAprobadas.cantidad}
          icono={AlertTriangle}
          vacio={t("Ninguna.", "No hay asignaturas con cierre por debajo del mínimo.")}
          filas={i.asignaturasNoAprobadas.items.map((a) => ({ clave: `${a.asignatura.id}-${a.cierreNumero}`, titulo: a.asignatura.nombre, href: null, detalle: `Nota final ${a.notaFinal} (mínima ${a.notaMinima}) · cierre n.º ${a.cierreNumero}${a.publicadoEn ? ` · publicado el ${a.publicadoEn.texto}` : ""}` }))}
        />
        <Bloque
          nivel={nivel}
          titulo={t("Fechas límite pendientes", "Próximas fechas límite")}
          cantidad={i.fechasLimitePendientes.cantidad}
          icono={CalendarClock}
          vacio={t("Ninguna.", "No tienes fechas límite próximas.")}
          filas={i.fechasLimitePendientes.items.map((f) => ({
            clave: `${f.tipo}-${f.id}`,
            titulo: f.titulo,
            href: f.tipo === "actividad" ? enlaces.actividad(f.id, f.asignatura.id) : enlaces.evaluacion(f.id, f.asignatura.id),
            detalle: `${f.asignatura.nombre} · ${f.tipo === "actividad" ? "actividad" : "evaluación"} · hasta el ${fecha(f.fechaLimite)}`,
          }))}
        />
        <Bloque
          nivel={nivel}
          titulo={t("Compromisos vencidos", "Compromisos con fecha vencida")}
          cantidad={i.compromisosVencidos.cantidad}
          icono={AlertTriangle}
          vacio={t("Ninguno.", "No tienes compromisos vencidos.")}
          filas={i.compromisosVencidos.items.map((c) => ({ clave: c.id, titulo: c.descripcion || "Compromiso", href: null, detalle: `Fecha límite: ${c.fechaLimite.texto}` }))}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        {i.calculadoEn ? `Calculado el ${i.calculadoEn.texto}. ` : ""}
        {propio ? "Solo cuentan calificaciones ya publicadas." : "Son conteos de hechos, sin umbrales; el nivel de riesgo se muestra aparte."}
      </p>
    </div>
  )
}

/** Notas provisionales por asignatura: solo si llegan (tutor y administrador; el coordinador no las recibe). */
export function NotasProvisionales({ notas }: { notas: NotaProvisionalApi[] | null }) {
  if (!notas) return null
  return (
    <section className="flex flex-col gap-2" aria-label="Notas provisionales por asignatura">
      <h3 className="text-sm font-medium">Notas provisionales por asignatura</h3>
      {notas.length === 0 ? (
        <p className="text-sm text-muted-foreground">No hay asignaturas para calcular.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {notas.map((n) => (
            <li key={n.asignatura.id} className="flex flex-col gap-1 rounded-lg border p-3 text-sm">
              <span className="font-medium break-words">{n.asignatura.nombre}</span>
              {n.notaProvisional ? (
                <span>
                  Nota provisional {textoNota(n.notaProvisional)}
                  {n.notaMinima !== null && ` (mínima ${textoNota(String(n.notaMinima))})`} · {n.aprobado === null ? "sin resultado" : n.aprobado ? "alcanza la nota mínima" : "no alcanza la nota mínima"}
                </span>
              ) : (
                <span className="text-muted-foreground">Sin nota provisional: {n.motivoSinNota ? etiquetaMotivoSinNota[n.motivoSinNota] : "no hay datos suficientes."}</span>
              )}
              <span className="text-xs text-muted-foreground">Provisional: no es la nota final publicada.</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

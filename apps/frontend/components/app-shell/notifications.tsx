"use client"

import { useCallback, useEffect, useRef, useState, useTransition } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { Bell } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover"
import { ToneBadge } from "@/components/status/status-badge"
import { abrirNotificacionAction, contadorNotificacionesAction, recientesNotificacionesAction } from "@/lib/notificaciones/actions"
import { nombreCampana, textoCategoria, textoInsignia, type NotificacionApi } from "@/lib/notificaciones/tipos"

/** Sondeo del contador (D-303): cada 60 s y al recuperar el foco; no hay tiempo real. */
export const INTERVALO_SONDEO_MS = 60_000

/**
 * Botón de notificaciones (§14).
 *
 * Con backend: contador por sondeo, panel con las 5 más recientes y «Ver todas». Abrir una notificación
 * la marca leída y navega a su enlace. Sin backend (modo demostración) conserva el panel informativo
 * sin contador ni avisos inventados.
 */
export function Notifications({ conBackend = false }: { conBackend?: boolean }) {
  return conBackend ? <CampanaConBackend /> : <CampanaDemostracion />
}

function CampanaDemostracion() {
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="ghost" size="icon" aria-label="Notificaciones (próximamente)" title="Notificaciones · próximamente" />}>
        <Bell />
      </PopoverTrigger>
      {/* La anchura se limita al ancho de la pantalla para que no se salga en móviles. */}
      <PopoverContent align="end" className="w-72 max-w-[calc(100vw-1.5rem)]">
        <PopoverHeader>
          <div className="flex items-center gap-2">
            <PopoverTitle>Notificaciones</PopoverTitle>
            <ToneBadge tone="info">Próximamente</ToneBadge>
          </div>
          <PopoverDescription>Las notificaciones se muestran al iniciar sesión con la cuenta real del sistema. En el modo de demostración no hay avisos que mostrar.</PopoverDescription>
        </PopoverHeader>
      </PopoverContent>
    </Popover>
  )
}

function CampanaConBackend() {
  const pathname = usePathname()
  const [abierto, setAbierto] = useState(false)
  const [sinLeer, setSinLeer] = useState<number | null>(null)
  const [recientes, setRecientes] = useState<NotificacionApi[] | null>(null)
  const [cargando, setCargando] = useState(false)
  const [anuncio, setAnuncio] = useState("")
  const [pendiente, iniciar] = useTransition()
  const anterior = useRef<number | null>(null)

  /** Actualiza el contador; solo se anuncia a lectores de pantalla si sube respecto al valor ya conocido. */
  const actualizar = useCallback(async () => {
    const { sinLeer: n } = await contadorNotificacionesAction()
    if (n === null) return
    if (anterior.current !== null && n > anterior.current) setAnuncio(n === 1 ? "Tienes 1 notificación nueva." : `Tienes ${n} notificaciones sin leer.`)
    anterior.current = n
    setSinLeer(n)
  }, [])

  useEffect(() => {
    // El primer valor y el de cada cambio de ruta se piden fuera del render.
    const inicial = setTimeout(() => void actualizar(), 0)
    const reloj = setInterval(() => {
      if (document.visibilityState === "visible") void actualizar()
    }, INTERVALO_SONDEO_MS)
    const alEnfocar = () => {
      if (document.visibilityState === "visible") void actualizar()
    }
    window.addEventListener("focus", alEnfocar)
    document.addEventListener("visibilitychange", alEnfocar)
    return () => {
      clearTimeout(inicial)
      clearInterval(reloj)
      window.removeEventListener("focus", alEnfocar)
      document.removeEventListener("visibilitychange", alEnfocar)
    }
  }, [actualizar, pathname])

  function alCambiar(valor: boolean) {
    setAbierto(valor)
    if (!valor) return
    setCargando(true)
    void recientesNotificacionesAction().then((r) => {
      if (r.disponible) {
        setRecientes(r.recientes)
        if (r.sinLeer !== null) {
          anterior.current = r.sinLeer
          setSinLeer(r.sinLeer)
        }
      }
      setCargando(false)
    })
  }

  function abrir(n: NotificacionApi) {
    iniciar(async () => {
      const r = await abrirNotificacionAction(n.id)
      setAbierto(false)
      if (!r.ok) return
      void actualizar()
    })
  }

  const insignia = sinLeer === null ? "" : textoInsignia(sinLeer)
  return (
    <>
      <Popover open={abierto} onOpenChange={alCambiar}>
        <PopoverTrigger render={<Button variant="ghost" size="icon" className="relative" aria-label={nombreCampana(sinLeer)} title={nombreCampana(sinLeer)} />}>
          <Bell />
          {insignia && (
            <span aria-hidden className="absolute -top-0.5 -right-0.5 flex min-w-4.5 items-center justify-center rounded-full bg-destructive px-1 text-[0.625rem] leading-4.5 font-semibold text-white tabular-nums">
              {insignia}
            </span>
          )}
        </PopoverTrigger>
        <PopoverContent align="end" className="w-96 max-w-[calc(100vw-1.5rem)] gap-2 p-2">
          <PopoverHeader className="px-2 pt-1">
            <PopoverTitle>Notificaciones</PopoverTitle>
          </PopoverHeader>
          {cargando && recientes === null ? (
            <p className="px-2 py-3 text-sm text-muted-foreground">Cargando…</p>
          ) : recientes === null ? (
            <p className="px-2 py-3 text-sm text-muted-foreground">No se pudieron cargar las notificaciones. Inténtalo de nuevo más tarde.</p>
          ) : recientes.length === 0 ? (
            <p className="px-2 py-3 text-sm text-muted-foreground">No tienes notificaciones por ahora.</p>
          ) : (
            <ul className="flex flex-col">
              {recientes.map((n) => (
                <li key={n.id}>
                  <button
                    type="button"
                    disabled={pendiente}
                    onClick={() => abrir(n)}
                    className="flex min-h-11 w-full flex-col gap-0.5 rounded-lg px-2 py-2 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60"
                  >
                    <span className={n.leida ? "text-sm text-muted-foreground" : "text-sm font-semibold"}>{n.titulo}</span>
                    <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                      <span>{textoCategoria(n.categoria)}</span>
                      {n.creadaEn && <span className="tabular-nums">{n.creadaEn.texto}</span>}
                      <span className={n.leida ? "" : "font-medium text-primary"}>{n.leida ? "Leída" : "Sin leer"}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Button variant="outline" className="min-h-11" render={<Link href="/notificaciones" onClick={() => setAbierto(false)} />}>
            Ver todas
          </Button>
        </PopoverContent>
      </Popover>
      {/* Aviso discreto: solo cuando llegan notificaciones nuevas, nunca en cada sondeo. */}
      <span role="status" aria-live="polite" className="sr-only">
        {anuncio}
      </span>
    </>
  )
}

"use client"

import { useCallback, useEffect, useRef, useState, useTransition } from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { Bell } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover"
import { ToneBadge } from "@/components/status/status-badge"
import { abrirNotificacionAction, recientesNotificacionesAction } from "@/lib/notificaciones/actions"
import { consultarContador, crearSondeo, EVENTO_LEIDA, INTERVALO_SONDEO_MS } from "@/lib/notificaciones/sondeo"
import { nombreCampana, textoCategoria, textoInsignia, type NotificacionApi } from "@/lib/notificaciones/tipos"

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
      <PopoverTrigger render={<Button variant="ghost" size="icon" className="esmerilado size-10 rounded-full max-md:size-11" aria-label="Notificaciones (próximamente)" title="Notificaciones · próximamente" />}>
        <Bell />
      </PopoverTrigger>
      {/* La anchura se limita al ancho de la pantalla para que no se salga en móviles. */}
      <PopoverContent align="end" className="vidrio! w-72 max-w-[calc(100vw-1.5rem)] rounded-2xl">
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
  const router = useRouter()
  const [abierto, setAbierto] = useState(false)
  const [sinLeer, setSinLeer] = useState<number | null>(null)
  const [recientes, setRecientes] = useState<NotificacionApi[] | null>(null)
  const [cargando, setCargando] = useState(false)
  const [anuncio, setAnuncio] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [pendiente, iniciar] = useTransition()
  const anterior = useRef<number | null>(null)
  const sondeo = useRef<ReturnType<typeof crearSondeo> | null>(null)

  /** El anuncio se limpia antes de escribir el nuevo para que el lector de pantalla lo repita. */
  const anunciar = useCallback((texto: string) => {
    setAnuncio("")
    setTimeout(() => setAnuncio(texto), 50)
  }, [])

  /** Un único sondeo por campana; solo se anuncia si el contador sube respecto al valor ya conocido. */
  useEffect(() => {
    const s = crearSondeo({
      consultar: consultarContador,
      alRecibir: (n) => {
        if (anterior.current !== null && n > anterior.current) anunciar(n === 1 ? "Tienes 1 notificación nueva." : `Tienes ${n} notificaciones sin leer.`)
        anterior.current = n
        setSinLeer(n)
      },
      // Sesión caducada: el sondeo se detiene y se recarga la ruta; requerirSesion llevará a iniciar sesión.
      alCaducar: () => router.refresh(),
      visible: () => document.visibilityState === "visible",
      ahora: () => Date.now(),
    })
    sondeo.current = s
    const primero = setTimeout(() => void s.pedir(true), 0)
    const reloj = setInterval(() => void s.pedir(), INTERVALO_SONDEO_MS)
    const alVolver = () => void s.pedir()
    const alLeer = () => void s.pedir(true)
    window.addEventListener("focus", alVolver)
    document.addEventListener("visibilitychange", alVolver)
    window.addEventListener(EVENTO_LEIDA, alLeer)
    return () => {
      clearTimeout(primero)
      clearInterval(reloj)
      window.removeEventListener("focus", alVolver)
      document.removeEventListener("visibilitychange", alVolver)
      window.removeEventListener(EVENTO_LEIDA, alLeer)
      sondeo.current = null
    }
  }, [anunciar, router])

  // Al cambiar de ruta (p. ej. tras abrir una notificación con enlace) el panel se cierra y el contador se refresca.
  useEffect(() => {
    setAbierto(false)
    setError(null)
    setAviso(null)
    setRecientes(null)
    void sondeo.current?.pedir(true)
  }, [pathname])

  function cargarRecientes() {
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

  function alCambiar(valor: boolean) {
    setAbierto(valor)
    setError(null)
    setAviso(null)
    if (valor) cargarRecientes()
  }

  function abrir(n: NotificacionApi) {
    setError(null)
    setAviso(null)
    iniciar(async () => {
      // Con enlace, la acción redirige (la promesa no resuelve): el panel se cierra al cambiar la ruta.
      const r = await abrirNotificacionAction(n.id)
      if (!r.ok) {
        setError(r.mensaje)
        return
      }
      setAviso("Marcada como leída.")
      anunciar("Marcada como leída.")
      cargarRecientes()
      void sondeo.current?.pedir(true)
    })
  }

  const insignia = sinLeer === null ? "" : textoInsignia(sinLeer)
  return (
    <>
      <Popover open={abierto} onOpenChange={alCambiar}>
        <PopoverTrigger render={<Button variant="ghost" size="icon" className="esmerilado relative size-10 rounded-full max-md:size-11" aria-label={nombreCampana(sinLeer)} title={nombreCampana(sinLeer)} />}>
          <Bell />
          {insignia && (
            <span aria-hidden className="absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1.5 text-[0.6875rem] leading-5 font-semibold text-white tabular-nums">
              {insignia}
            </span>
          )}
        </PopoverTrigger>
        <PopoverContent align="end" className="vidrio! w-96 max-w-[calc(100vw-1.5rem)] gap-2 rounded-2xl p-2">
          <PopoverHeader className="px-2 pt-1">
            <PopoverTitle>Notificaciones</PopoverTitle>
          </PopoverHeader>
          {error && (
            <p role="alert" className="rounded-lg bg-destructive/10 px-2 py-2 text-sm text-destructive">
              {error}
            </p>
          )}
          {aviso && (
            <p role="status" className="px-2 text-sm text-muted-foreground">
              {aviso}
            </p>
          )}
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

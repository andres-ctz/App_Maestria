"use client"

import { ZONA_HORARIA, LOCALE } from "@/lib/config/region"
import { useEffect, useState, useTransition } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { toast } from "sonner"
import {
  FilterX,
  MailPlus,
  MoreHorizontal,
  Search,
  ShieldCheck,
  UserCheck,
  UserCog,
  Eraser,
  UserPlus,
  UserRoundX,
  UserX,
} from "lucide-react"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { ToneBadge } from "@/components/status/status-badge"
import { etiquetaRol } from "@/lib/access"
import type { Role } from "@/lib/types"
import type { CuentaAdmin } from "@/lib/usuarios/api"
import {
  actualizarRolesAction,
  asignacionesTutorVigentesAction,
  desactivarUsuarioAction,
  reactivarUsuarioAction,
  reenviarActivacionAction,
} from "@/lib/usuarios/actions"
import { AnonimizarDialog } from "@/components/usuarios/anonimizar-dialog"
import { NuevaCuentaDialog } from "@/components/usuarios/nueva-cuenta-dialog"

const ROLES: Role[] = ["admin", "coordinador", "tutor", "postulante"]

const descripcionRol: Record<Role, string> = {
  admin: "Acceso global y gestión institucional.",
  coordinador: "Gestiona los programas que tenga asignados.",
  tutor: "Gestiona los cursos, asignaturas y estudiantes asignados.",
  postulante: "Postula a convocatorias y participa en cursos con matrícula.",
}

const rolItems = [{ label: "Todos los roles", value: "todos" }, ...ROLES.map((r) => ({ label: etiquetaRol[r], value: r }))]

/** Fecha y hora en la zona horaria institucional (D-009), formato DD/MM/AAAA HH:mm. */
const formatoInstante = new Intl.DateTimeFormat(LOCALE, {
  timeZone: ZONA_HORARIA,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
})

function ultimoAcceso(valor: string | null) {
  return valor ? formatoInstante.format(new Date(valor)).replace(",", "") : "Nunca"
}

function iniciales(c: CuentaAdmin) {
  return `${c.nombres.charAt(0)}${c.apellidos.charAt(0)}`.toUpperCase()
}

export function UsuariosTabla({
  cuentas,
  total,
  pagina,
  tamano,
  correoPropio,
  soloLectura,
}: {
  cuentas: CuentaAdmin[]
  total: number
  pagina: number
  tamano: number
  /** Correo de la cuenta en sesión: no puede desactivarse ni quitarse el rol de administrador. */
  correoPropio: string
  /** Modo demostración: sin backend no hay acciones. */
  soloLectura: boolean
}) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [navegando, startNavegacion] = useTransition()

  const [busqueda, setBusqueda] = useState(params.get("busqueda") ?? "")
  const estado = params.get("estado") ?? "todos"
  const rol = params.get("rol") ?? "todos"

  const [editando, setEditando] = useState<CuentaAdmin | null>(null)
  const [desactivando, setDesactivando] = useState<CuentaAdmin | null>(null)
  const [reactivando, setReactivando] = useState<CuentaAdmin | null>(null)
  const [anonimizando, setAnonimizando] = useState<CuentaAdmin | null>(null)
  const [nuevaAbierta, setNuevaAbierta] = useState(false)
  const [, startReenvio] = useTransition()

  function reenviarActivacion(c: CuentaAdmin) {
    startReenvio(async () => {
      const r = await reenviarActivacionAction(c.id)
      if (r.ok) toast.success("Activación reenviada", { description: `Enviamos un enlace nuevo a ${c.correo}. El anterior ya no sirve.` })
      else toast.error("No se reenvió la activación", { description: r.mensaje })
    })
  }

  /** Los filtros viven en la URL: se pueden compartir y la página se filtra en el servidor. */
  function actualizarFiltros(cambios: Record<string, string | null>) {
    const siguiente = new URLSearchParams(params)
    if (!("pagina" in cambios)) siguiente.delete("pagina")
    for (const [clave, valor] of Object.entries(cambios)) {
      if (!valor || valor === "todos") siguiente.delete(clave)
      else siguiente.set(clave, valor)
    }
    startNavegacion(() => router.replace(`${pathname}${siguiente.size ? `?${siguiente}` : ""}`))
  }

  // Búsqueda con una pequeña espera para no recargar en cada tecla.
  useEffect(() => {
    if (busqueda === (params.get("busqueda") ?? "")) return
    const t = setTimeout(() => actualizarFiltros({ busqueda: busqueda.trim() || null }), 350)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busqueda])

  const hayFiltros = Boolean(params.get("busqueda") || params.get("estado") || params.get("rol"))
  const paginas = Math.max(1, Math.ceil(total / tamano))

  function limpiar() {
    setBusqueda("")
    startNavegacion(() => router.replace(pathname))
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
        <InputGroup className="xl:max-w-xs">
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar por nombre, correo o identificación"
            aria-label="Buscar cuentas"
          />
        </InputGroup>
        <ToggleGroup
          variant="outline"
          value={[estado]}
          onValueChange={(v) => actualizarFiltros({ estado: (v[0] as string) ?? "todos" })}
          aria-label="Filtrar por estado"
          className="flex-wrap"
        >
          <ToggleGroupItem value="todos">Todas</ToggleGroupItem>
          <ToggleGroupItem value="activo">Activas</ToggleGroupItem>
          <ToggleGroupItem value="inactivo">Desactivadas</ToggleGroupItem>
        </ToggleGroup>
        <div className="flex flex-wrap gap-2 xl:ml-auto">
          {!soloLectura && (
            <Button onClick={() => setNuevaAbierta(true)}>
              <UserPlus data-icon="inline-start" />
              Nueva cuenta
            </Button>
          )}
          <Select items={rolItems} value={rol} onValueChange={(v) => actualizarFiltros({ rol: (v as string) ?? "todos" })}>
            <SelectTrigger className="w-full sm:w-56" aria-label="Rol">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {rolItems.map((r) => (
                  <SelectItem key={r.value} value={r.value}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          {hayFiltros && (
            <Button variant="ghost" onClick={limpiar}>
              <FilterX data-icon="inline-start" />
              Limpiar
            </Button>
          )}
        </div>
      </div>

      <Card className="py-0" aria-busy={navegando}>
        {cuentas.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <UserRoundX />
              </EmptyMedia>
              <EmptyTitle>No hay cuentas con estos filtros</EmptyTitle>
              <EmptyDescription>Ajusta la búsqueda o limpia los filtros para ver todas las cuentas.</EmptyDescription>
            </EmptyHeader>
            {hayFiltros && (
              <EmptyContent>
                <Button variant="outline" onClick={limpiar}>
                  Limpiar filtros
                </Button>
              </EmptyContent>
            )}
          </Empty>
        ) : (
          <Table className={navegando ? "opacity-60 transition-opacity" : undefined}>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Cuenta</TableHead>
                <TableHead className="hidden lg:table-cell">Identificación</TableHead>
                <TableHead>Roles</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead className="hidden md:table-cell">Último acceso</TableHead>
                {!soloLectura && (
                  <TableHead className="w-12 pr-4">
                    <span className="sr-only">Acciones</span>
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {cuentas.map((c) => {
                const nombre = `${c.nombres} ${c.apellidos}`
                const propia = c.correo === correoPropio
                return (
                  <TableRow key={c.id}>
                    <TableCell className="pl-4">
                      <div className="flex items-center gap-3">
                        <Avatar className="size-8">
                          <AvatarFallback className="text-xs">{iniciales(c)}</AvatarFallback>
                        </Avatar>
                        <div className="flex min-w-0 flex-col">
                          <span className="truncate font-medium">
                            {nombre}
                            {propia && <span className="ml-1.5 text-xs font-normal text-muted-foreground">(tú)</span>}
                          </span>
                          <span className="truncate text-xs text-muted-foreground">{c.correo}</span>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="hidden tabular-nums text-muted-foreground lg:table-cell">
                      {c.identificacion}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1.5">
                        {c.roles.map((r) => (
                          <ToneBadge key={r} tone={r === "admin" ? "info" : "neutral"}>
                            {etiquetaRol[r]}
                          </ToneBadge>
                        ))}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1.5">
                        {c.anonimizadaEn ? (
                          <ToneBadge tone="neutral">Anonimizada</ToneBadge>
                        ) : (
                          <ToneBadge tone={c.estado === "activo" ? "success" : "danger"}>
                            {c.estado === "activo" ? "Activa" : "Desactivada"}
                          </ToneBadge>
                        )}
                        {c.activacionPendiente && <ToneBadge tone="warning">Activación pendiente</ToneBadge>}
                        {c.protegida && (
                          <ToneBadge tone="info">
                            <ShieldCheck data-icon="inline-start" />
                            Protegida
                          </ToneBadge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="hidden tabular-nums text-muted-foreground md:table-cell">
                      {ultimoAcceso(c.ultimoAccesoEn)}
                    </TableCell>
                    {!soloLectura && (
                      <TableCell className="pr-4">
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={<Button variant="ghost" size="icon-sm" aria-label={`Acciones para ${nombre}`} />}
                          >
                            <MoreHorizontal />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-52">
                            <DropdownMenuGroup>
                              <DropdownMenuItem onClick={() => setEditando(c)}>
                                <UserCog />
                                Editar roles
                              </DropdownMenuItem>
                              {c.activacionPendiente && c.estado === "activo" && (
                                <DropdownMenuItem onClick={() => reenviarActivacion(c)}>
                                  <MailPlus />
                                  Reenviar activación
                                </DropdownMenuItem>
                              )}
                              {c.estado === "activo" ? (
                                <DropdownMenuItem
                                  variant="destructive"
                                  disabled={c.protegida || propia}
                                  onClick={() => setDesactivando(c)}
                                >
                                  <UserX />
                                  Desactivar cuenta
                                </DropdownMenuItem>
                              ) : (
                                !c.anonimizadaEn && (
                                  <DropdownMenuItem onClick={() => setReactivando(c)}>
                                    <UserCheck />
                                    Reactivar cuenta
                                  </DropdownMenuItem>
                                )
                              )}
                              {!c.anonimizadaEn && (
                                <DropdownMenuItem variant="destructive" onClick={() => setAnonimizando(c)}>
                                  <Eraser />
                                  Anonimizar por pedido
                                </DropdownMenuItem>
                              )}
                            </DropdownMenuGroup>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    )}
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {total === 0
            ? "Sin resultados"
            : `Mostrando ${(pagina - 1) * tamano + 1}–${(pagina - 1) * tamano + cuentas.length} de ${total} cuentas`}
        </p>
        {paginas > 1 && (
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={pagina <= 1 || navegando}
              onClick={() => actualizarFiltros({ pagina: String(pagina - 1) })}
            >
              Anterior
            </Button>
            <span className="text-xs tabular-nums text-muted-foreground">
              Página {pagina} de {paginas}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={pagina >= paginas || navegando}
              onClick={() => actualizarFiltros({ pagina: String(pagina + 1) })}
            >
              Siguiente
            </Button>
          </div>
        )}
      </div>

      {!soloLectura && <NuevaCuentaDialog open={nuevaAbierta} onOpenChange={setNuevaAbierta} />}
      <RolesDialog cuenta={editando} propia={editando?.correo === correoPropio} onClose={() => setEditando(null)} />
      <DesactivarDialog cuenta={desactivando} onClose={() => setDesactivando(null)} />
      <ReactivarDialog cuenta={reactivando} onClose={() => setReactivando(null)} />
      {!soloLectura && <AnonimizarDialog cuenta={anonimizando} onClose={() => setAnonimizando(null)} />}
    </div>
  )
}

/** Consulta (una vez por cuenta) cuántas asignaciones de tutor vigentes tiene; `id` nulo = no hace falta. */
function useAsignacionesTutorVigentes(id: string | null) {
  const [resultado, setResultado] = useState<{ id: string; total: number | null } | null>(null)
  useEffect(() => {
    if (!id) return
    let activo = true
    asignacionesTutorVigentesAction(id)
      .then((total) => activo && setResultado({ id, total }))
      .catch(() => activo && setResultado({ id, total: null }))
    return () => {
      activo = false
      setResultado(null)
    }
  }, [id])
  const listo = id !== null && resultado?.id === id
  return { total: listo ? resultado.total : null, comprobando: id !== null && !listo }
}

/** Contenedor siempre montado para que los lectores de pantalla anuncien el aviso cuando aparece. */
function AvisoAsignaciones({ comprobando, texto }: { comprobando: boolean; texto: string | null }) {
  const contenido = comprobando ? "Comprobando asignaciones…" : texto
  return (
    <div role="status" className={contenido ? "rounded-xl border border-warning/50 bg-warning/15 p-3 text-sm" : undefined}>
      {contenido}
    </div>
  )
}

function RolesDialog({ cuenta, propia, onClose }: { cuenta: CuentaAdmin | null; propia: boolean; onClose: () => void }) {
  const [seleccion, setSeleccion] = useState<Role[]>([])
  const [guardando, startGuardado] = useTransition()
  // D-092: quitar el rol tutor finaliza sus asignaciones vigentes; se avisa antes, sin bloquear.
  const quitaTutor = Boolean(cuenta && cuenta.roles.includes("tutor") && !seleccion.includes("tutor"))
  const { total: vigentes, comprobando } = useAsignacionesTutorVigentes(cuenta && cuenta.roles.includes("tutor") ? cuenta.id : null)

  useEffect(() => {
    if (cuenta) setSeleccion(cuenta.roles)
  }, [cuenta])

  // El rol de administrador no se puede quitar a una cuenta protegida (§2.9) ni a la cuenta propia.
  const adminFijo = Boolean(cuenta && cuenta.roles.includes("admin") && (cuenta.protegida || propia))
  const sinCambios =
    !cuenta || (seleccion.length === cuenta.roles.length && seleccion.every((r) => cuenta.roles.includes(r)))

  function alternar(rol: Role, marcado: boolean) {
    setSeleccion((prev) => (marcado ? [...new Set([...prev, rol])] : prev.filter((r) => r !== rol)))
  }

  function guardar() {
    if (!cuenta) return
    startGuardado(async () => {
      const r = await actualizarRolesAction(cuenta.id, seleccion)
      if (r.ok) {
        toast.success("Roles actualizados", { description: `${cuenta.nombres} ${cuenta.apellidos}` })
        onClose()
      } else {
        toast.error("No se actualizaron los roles", { description: r.mensaje })
      }
    })
  }

  return (
    <Dialog open={Boolean(cuenta)} onOpenChange={(o) => !o && !guardando && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Editar roles</DialogTitle>
          <DialogDescription>
            {cuenta ? `${cuenta.nombres} ${cuenta.apellidos} · ${cuenta.correo}` : ""}
          </DialogDescription>
        </DialogHeader>
        <FieldSet>
          <FieldLegend variant="label">Roles de la cuenta</FieldLegend>
          <FieldDescription>
            Los permisos dependen del rol y no se ajustan por persona. Las asignaciones a programas y cursos se gestionan
            aparte.
          </FieldDescription>
          {ROLES.map((r) => {
            const bloqueado = r === "admin" && adminFijo
            return (
              <Field key={r} orientation="horizontal">
                <Checkbox
                  id={`rol-${r}`}
                  checked={seleccion.includes(r)}
                  disabled={bloqueado || guardando}
                  onCheckedChange={(v) => alternar(r, Boolean(v))}
                />
                <div className="flex flex-col gap-0.5">
                  <FieldLabel htmlFor={`rol-${r}`}>{etiquetaRol[r]}</FieldLabel>
                  <FieldDescription>
                    {bloqueado
                      ? cuenta?.protegida
                        ? "Las cuentas protegidas conservan siempre este rol."
                        : "No puedes quitarte tu propio rol de administrador."
                      : descripcionRol[r]}
                  </FieldDescription>
                </div>
              </Field>
            )
          })}
        </FieldSet>
        <AvisoAsignaciones
          comprobando={comprobando && quitaTutor}
          texto={quitaTutor && vigentes !== null && vigentes > 0 ? vigentes === 1 ? "Se finalizará 1 asignación de tutor vigente; queda en el historial." : `Se finalizarán ${vigentes} asignaciones de tutor vigentes; quedan en el historial.` : null}
        />
        {seleccion.length === 0 && (
          <p className="text-sm text-destructive" role="alert">
            La cuenta debe tener al menos un rol.
          </p>
        )}
        <DialogFooter>
          <DialogClose render={<Button variant="outline" disabled={guardando} />}>Cancelar</DialogClose>
          <Button onClick={guardar} disabled={guardando || sinCambios || seleccion.length === 0 || (quitaTutor && comprobando)}>
            {guardando ? "Guardando…" : "Guardar roles"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function DesactivarDialog({ cuenta, onClose }: { cuenta: CuentaAdmin | null; onClose: () => void }) {
  const [motivo, setMotivo] = useState("")
  const [guardando, startGuardado] = useTransition()
  // D-092: avisa cuántas asignaciones de tutor vigentes tiene la cuenta; no bloquea la desactivación.
  const { total: vigentes, comprobando } = useAsignacionesTutorVigentes(cuenta && cuenta.roles.includes("tutor") ? cuenta.id : null)

  useEffect(() => {
    if (cuenta) setMotivo("")
  }, [cuenta])

  function confirmar() {
    if (!cuenta) return
    startGuardado(async () => {
      const r = await desactivarUsuarioAction(cuenta.id, motivo)
      if (r.ok) {
        toast.success("Cuenta desactivada", {
          description: `${cuenta.nombres} ${cuenta.apellidos} ya no puede iniciar sesión.`,
        })
        onClose()
      } else {
        toast.error("No se desactivó la cuenta", { description: r.mensaje })
      }
    })
  }

  return (
    <AlertDialog open={Boolean(cuenta)} onOpenChange={(o) => !o && !guardando && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            ¿Desactivar la cuenta de {cuenta?.nombres} {cuenta?.apellidos}?
          </AlertDialogTitle>
          <AlertDialogDescription>
            No podrá iniciar sesión y se cerrarán sus sesiones abiertas. Su historial se conserva y la cuenta se puede
            reactivar después.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AvisoAsignaciones
          comprobando={comprobando}
          texto={
            vigentes !== null && vigentes > 0
              ? vigentes === 1 ? "Esta cuenta tiene 1 asignación de tutor vigente. Seguirá vigente, pero mientras la cuenta esté desactivada no aparecerá como tutor en «Mi curso». Puedes finalizarla en el detalle del curso." : `Esta cuenta tiene ${vigentes} asignaciones de tutor vigentes. Seguirán vigentes, pero mientras la cuenta esté desactivada no aparecerá como tutor en «Mi curso». Puedes finalizarlas en el detalle de cada curso.`
              : null
          }
        />
        <Field>
          <FieldLabel htmlFor="motivo-desactivacion">Motivo (opcional)</FieldLabel>
          <Textarea
            id="motivo-desactivacion"
            value={motivo}
            maxLength={500}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Queda registrado en la auditoría"
          />
        </Field>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={guardando}>Cancelar</AlertDialogCancel>
          <Button variant="destructive" onClick={confirmar} disabled={guardando || comprobando}>
            {guardando ? "Desactivando…" : "Desactivar cuenta"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

function ReactivarDialog({ cuenta, onClose }: { cuenta: CuentaAdmin | null; onClose: () => void }) {
  const [guardando, startGuardado] = useTransition()

  function confirmar() {
    if (!cuenta) return
    startGuardado(async () => {
      const r = await reactivarUsuarioAction(cuenta.id)
      if (r.ok) {
        toast.success("Cuenta reactivada", {
          description: `${cuenta.nombres} ${cuenta.apellidos} puede volver a iniciar sesión.`,
        })
        onClose()
      } else {
        toast.error("No se reactivó la cuenta", { description: r.mensaje })
      }
    })
  }

  return (
    <AlertDialog open={Boolean(cuenta)} onOpenChange={(o) => !o && !guardando && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            ¿Reactivar la cuenta de {cuenta?.nombres} {cuenta?.apellidos}?
          </AlertDialogTitle>
          <AlertDialogDescription>
            Podrá volver a iniciar sesión con sus roles actuales. Las asignaciones suspendidas o finalizadas no se
            restauran.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={guardando}>Cancelar</AlertDialogCancel>
          <Button onClick={confirmar} disabled={guardando}>
            {guardando ? "Reactivando…" : "Reactivar cuenta"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

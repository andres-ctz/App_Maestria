import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { AlertTriangle, FlaskConical } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { PageHeader } from "@/components/page-header"
import { AvisoConfiguracionInicial } from "@/components/institucion/aviso-configuracion-inicial"
import { UsuariosTabla } from "@/components/usuarios/usuarios-tabla"
import { puedeAcceder } from "@/lib/access"
import { modoAuth } from "@/lib/auth/constants"
import { requerirSesion } from "@/lib/auth/session"
import { usuarios as usuariosDemo } from "@/lib/mock-data"
import type { Role } from "@/lib/types"
import { listarUsuarios, type CuentaAdmin } from "@/lib/usuarios/api"

export const metadata: Metadata = { title: "Usuarios y roles" }

type Busqueda = { busqueda?: string; rol?: string; estado?: string; pagina?: string }

const ROLES: readonly Role[] = ["admin", "coordinador", "tutor", "postulante"]
const TAMANO_DEMO = 20

/** Cuentas de demostración en el formato de la tabla, solo para el modo sin backend (lectura). */
function cuentasDemo(): CuentaAdmin[] {
  return usuariosDemo.map((u) => {
    const [nombres, ...resto] = u.nombre.replace(/^(Dra?\.|Mg\.)\s+/, "").split(" ")
    return {
      id: u.id,
      nombres,
      apellidos: resto.join(" "),
      correo: u.email,
      identificacion: "—",
      telefono: "",
      roles: u.roles,
      estado: u.estado,
      protegida: Boolean(u.protegida),
      correoVerificado: true,
      activacionPendiente: false,
      ultimoAccesoEn: null,
      anonimizadaEn: null,
    }
  })
}

export default async function UsuariosPage({ searchParams }: { searchParams: Promise<Busqueda> }) {
  const sesion = await requerirSesion()
  if (!puedeAcceder("/usuarios", sesion.rolActivo, sesion.cuenta)) redirect("/sin-acceso")

  const q = await searchParams
  const filtros = {
    busqueda: q.busqueda?.slice(0, 100),
    rol: ROLES.includes(q.rol as Role) ? (q.rol as Role) : undefined,
    estado: q.estado === "activo" || q.estado === "inactivo" ? q.estado : undefined,
    pagina: Math.max(1, Number.parseInt(q.pagina ?? "1", 10) || 1),
  } as const

  const backend = modoAuth() === "backend"
  const resultado = backend
    ? await listarUsuarios(filtros)
    : ({ ok: true, datos: { usuarios: cuentasDemo(), total: usuariosDemo.length, pagina: 1, tamano: TAMANO_DEMO } } as const)

  return (
    <>
      <PageHeader
        title="Usuarios y roles"
        description="Crea cuentas institucionales, asigna roles y desactiva o reactiva cuentas sin perder su historial. Cada cambio queda en la auditoría."
      />
      {backend && sesion.rolActivo === "admin" && <AvisoConfiguracionInicial />}
      {!backend && (
        <Alert>
          <FlaskConical />
          <AlertTitle>Modo demostración</AlertTitle>
          <AlertDescription>
            Se muestran las cuentas de ejemplo en solo lectura. Para gestionar roles y estados, conecta el backend
            (AUTH_BACKEND_URL).
          </AlertDescription>
        </Alert>
      )}
      {resultado.ok ? (
        <UsuariosTabla
          cuentas={resultado.datos.usuarios}
          total={resultado.datos.total}
          pagina={resultado.datos.pagina}
          tamano={resultado.datos.tamano}
          correoPropio={sesion.cuenta.email}
          soloLectura={!backend}
        />
      ) : (
        <Alert variant="destructive">
          <AlertTriangle />
          <AlertTitle>No se pudieron cargar las cuentas</AlertTitle>
          <AlertDescription>{resultado.mensaje}</AlertDescription>
        </Alert>
      )}
    </>
  )
}

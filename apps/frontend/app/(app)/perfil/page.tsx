import type { Metadata } from "next"
import { Info } from "lucide-react"
import { ContactosEmergencia } from "@/components/perfil/contactos-emergencia"
import { FormularioPerfil } from "@/components/perfil/formulario-perfil"
import { PageHeader } from "@/components/page-header"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { requerirSesion } from "@/lib/auth/session"
import { ErrorCarga, prepararPagina } from "@/lib/institucional/pagina"
import { obtenerPerfil, textoTipoIdentificacion, type UsuarioPerfil } from "@/lib/perfil/api"

export const metadata: Metadata = { title: "Mi perfil" }

function Dato({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
      <dd className="text-sm break-words">{valor}</dd>
    </div>
  )
}

/** Mi perfil (§2.3, §2.7; D-425): cualquier rol con sesión edita solo teléfono, fecha de nacimiento, dirección y contactos de emergencia. */
export default async function PerfilPage() {
  const contexto = await prepararPagina("/perfil")

  // Modo demostración: sin backend no hay nada que guardar; se muestran los datos de la cuenta de demostración.
  if (!contexto) {
    const { cuenta } = await requerirSesion()
    return (
      <>
        <PageHeader title="Mi perfil" description="Tus datos personales y de contacto." />
        <Alert role="status">
          <Info />
          <AlertTitle>Modo demostración</AlertTitle>
          <AlertDescription>Estos datos son de una cuenta ficticia y solo se pueden consultar. La edición del perfil requiere conexión con el servicio.</AlertDescription>
        </Alert>
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Datos de la cuenta</h2>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-4 sm:grid-cols-2">
              <Dato etiqueta="Nombre" valor={cuenta.nombre} />
              <Dato etiqueta="Correo electrónico" valor={cuenta.email} />
            </dl>
          </CardContent>
        </Card>
      </>
    )
  }

  const r = await obtenerPerfil()
  if (!r.ok) {
    return (
      <>
        <PageHeader title="Mi perfil" description="Tus datos personales y de contacto." />
        <ErrorCarga mensaje={r.mensaje} />
      </>
    )
  }
  const { usuario, contactos } = r.datos
  return (
    <>
      <PageHeader title="Mi perfil" description="Tus datos personales y de contacto. Los contactos de emergencia se usan solo en caso de necesidad." />
      <div className="grid min-w-0 grid-cols-1 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Datos de la cuenta</h2>
            </CardTitle>
            <CardDescription>Estos datos no se editan aquí. Si hay un error, pide la corrección al equipo técnico.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <DatosIdentidad usuario={usuario} />
            {usuario.protegida && <p className="text-sm text-muted-foreground">Tu cuenta es protegida: el correo electrónico no cambia.</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Datos de contacto</h2>
            </CardTitle>
            <CardDescription>Los campos marcados con * son obligatorios.</CardDescription>
          </CardHeader>
          <CardContent>
            {/* Se vuelve a montar si cambian los datos guardados (recarga o cambio hecho en otra pestaña). */}
            <FormularioPerfil key={JSON.stringify([usuario.telefono, usuario.fechaNacimiento, usuario.direccion])} usuario={usuario} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Contactos de emergencia</h2>
            </CardTitle>
            <CardDescription>Personas a las que se puede avisar si lo necesitas.</CardDescription>
          </CardHeader>
          <CardContent>
            <ContactosEmergencia contactos={contactos} />
          </CardContent>
        </Card>
      </div>
    </>
  )
}

function DatosIdentidad({ usuario: u }: { usuario: UsuarioPerfil }) {
  return (
    <dl className="grid gap-4 sm:grid-cols-2">
      <Dato etiqueta="Nombres" valor={u.nombres} />
      <Dato etiqueta="Apellidos" valor={u.apellidos} />
      <Dato etiqueta={textoTipoIdentificacion(u.tipoIdentificacion)} valor={u.numeroIdentificacion} />
      <Dato etiqueta="Correo electrónico" valor={u.correo} />
    </dl>
  )
}

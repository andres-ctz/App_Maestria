import type { Metadata } from "next"
import { PageHeader } from "@/components/page-header"
import { ProgramasTabla } from "@/components/institucional/programas-tabla"
import { listarFacultades, listarPeriodos, listarProgramas } from "@/lib/institucional/api"
import { ErrorCarga, Provisional, prepararPagina } from "@/lib/institucional/pagina"
import { listarUsuarios } from "@/lib/usuarios/api"

export const metadata: Metadata = { title: "Programas" }

export default async function ProgramasPage() {
  const contexto = await prepararPagina("/programas")
  if (!contexto) return <Provisional ruta="/programas" />
  const { puedeEditar, sesion } = contexto

  const [programas, facultades, periodos, coordinadores] = await Promise.all([
    listarProgramas(),
    puedeEditar ? listarFacultades() : null,
    puedeEditar ? listarPeriodos() : null,
    puedeEditar ? listarUsuarios({ rol: "coordinador", estado: "activo" }) : null,
  ])

  return (
    <>
      <PageHeader
        title="Programas"
        description={
          puedeEditar
            ? "Programas de maestría, sus períodos y su coordinación. Solo el administrador los crea, activa y desactiva."
            : "Programas que tienes asignados como coordinador. Puedes editar sus datos."
        }
      />
      {programas.ok ? (
        <ProgramasTabla
          programas={programas.datos}
          facultades={facultades?.ok ? facultades.datos : []}
          periodos={periodos?.ok ? periodos.datos : []}
          coordinadores={
            coordinadores?.ok
              ? coordinadores.datos.usuarios.map((c) => ({ id: c.id, nombre: `${c.nombres} ${c.apellidos}`, correo: c.correo }))
              : []
          }
          puedeEditar={puedeEditar}
          puedeEditarDatos={puedeEditar || sesion.rolActivo === "coordinador"}
        />
      ) : (
        <ErrorCarga mensaje={programas.mensaje} />
      )}
    </>
  )
}

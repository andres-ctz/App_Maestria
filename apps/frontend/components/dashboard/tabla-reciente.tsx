import Link from "next/link"
import { SegmentadoEnlaces } from "@/components/filtros/segmentado-enlaces"
import { ToneBadge } from "@/components/status/status-badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { diaLegible } from "@/lib/actividades/tipos"
import { etiquetaEstadoPostulacion, tonoEstadoPostulacion, type PostulacionResumenApi } from "@/lib/postulaciones/tipos"
import { nombreEstudiante, textoRiesgo, tonoRiesgo, type FilaSeguimientoApi } from "@/lib/seguimiento/tipos"

export type VistaReciente = "postulaciones" | "riesgo"

export const FILAS_RECIENTES = 6

const vacio = (texto: string) => <p className="px-5 py-8 text-center text-sm text-muted-foreground">{texto}</p>

/** Tabla densa del panel: postulaciones recientes o estudiantes en riesgo alto, con filtro segmentado en la URL. */
export function TablaReciente({
  vista,
  postulaciones,
  riesgo,
}: {
  vista: VistaReciente
  postulaciones: PostulacionResumenApi[] | null
  riesgo: FilaSeguimientoApi[] | null
}) {
  return (
    <section aria-labelledby="reciente-panel" className="esmerilado min-w-0 rounded-capa pb-2">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 pb-2 md:px-5">
        <h2 id="reciente-panel" className="text-base font-medium">
          {vista === "postulaciones" ? "Postulaciones recientes" : "Estudiantes en riesgo alto"}
        </h2>
        <SegmentadoEnlaces
          etiqueta="Vista de la tabla"
          opciones={[
            { href: "/dashboard?vista=postulaciones", etiqueta: "Postulaciones", activa: vista === "postulaciones" },
            { href: "/dashboard?vista=riesgo", etiqueta: "En riesgo", activa: vista === "riesgo" },
          ]}
        />
      </div>
      {vista === "postulaciones" ? (
        postulaciones === null ? (
          vacio("No se pudieron cargar las postulaciones.")
        ) : postulaciones.length === 0 ? (
          vacio("Todavía no hay postulaciones enviadas.")
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4 md:pl-5">Postulante</TableHead>
                <TableHead className="hidden md:table-cell">Convocatoria</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead className="hidden text-right sm:table-cell md:pr-5">Enviada</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {postulaciones.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="pl-4 font-medium md:pl-5">
                    <Link href="/postulaciones" className="hover:underline">
                      {p.postulante.nombres} {p.postulante.apellidos}
                    </Link>
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">{p.convocatoria.nombre}</TableCell>
                  <TableCell>
                    <ToneBadge tone={tonoEstadoPostulacion[p.estado]}>{etiquetaEstadoPostulacion[p.estado]}</ToneBadge>
                  </TableCell>
                  <TableCell className="hidden text-right text-muted-foreground tabular-nums sm:table-cell md:pr-5">{p.enviadaEn ? diaLegible(p.enviadaEn) : "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )
      ) : riesgo === null ? (
        vacio("No se pudo cargar el seguimiento.")
      ) : riesgo.length === 0 ? (
        vacio("No hay estudiantes en riesgo alto.")
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4 md:pl-5">Estudiante</TableHead>
              <TableHead className="hidden md:table-cell">Curso</TableHead>
              <TableHead>Riesgo</TableHead>
              <TableHead className="text-right md:pr-5">Vencidos</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {riesgo.map((f) => (
              <TableRow key={f.matriculaId}>
                <TableCell className="pl-4 font-medium md:pl-5">
                  <Link href="/estudiantes?riesgo=alto" className="hover:underline">
                    {nombreEstudiante(f.estudiante)}
                  </Link>
                </TableCell>
                <TableCell className="hidden text-muted-foreground md:table-cell">{f.curso.nombre}</TableCell>
                <TableCell>
                  <ToneBadge tone={tonoRiesgo(f.riesgo?.nivel)}>{textoRiesgo(f.riesgo)}</ToneBadge>
                </TableCell>
                <TableCell className="text-right tabular-nums md:pr-5">{f.conteos.compromisosVencidos}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  )
}

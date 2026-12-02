import { Users } from "lucide-react"
import { ConjuntoTarjeta } from "@/components/grupos/comunes"
import type { GruposDeCursoApi } from "@/lib/grupos/tipos"

/** Grupos del curso para el administrador y el coordinador: solo consulta, con historial y motivos (D-103, D-122). */
export function GruposCurso({ datos }: { datos: GruposDeCursoApi }) {
  return (
    <section aria-labelledby="titulo-grupos-curso" className="flex flex-col gap-4">
      <h2 id="titulo-grupos-curso" className="flex items-center gap-2 text-lg font-semibold tracking-tight">
        <Users className="size-5" aria-hidden />
        Grupos
      </h2>
      <p className="text-xs text-muted-foreground">Solo consulta: los grupos los gestionan los tutores de cada asignatura. Aquí ves integrantes, historial y motivos.</p>
      {datos.asignaturas.length === 0 ? (
        <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">Ninguna asignatura de este curso tiene conjuntos de grupos.</p>
      ) : (
        datos.asignaturas.map((a) => (
          <div key={a.id} className="flex flex-col gap-3">
            <h3 className="font-medium break-words">{a.nombre}</h3>
            <ul className="flex flex-col gap-4">
              {a.conjuntos.map((c) => (
                <li key={c.id}>
                  <ConjuntoTarjeta conjunto={c} nivel={4} />
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </section>
  )
}

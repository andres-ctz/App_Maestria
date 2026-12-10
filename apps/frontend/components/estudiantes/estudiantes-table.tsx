"use client"

import { useMemo, useState } from "react"
import { usePathname, useRouter } from "next/navigation"
import { Eye, FilterX, Search, UserRoundX } from "lucide-react"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { EstudianteSheet } from "@/components/estudiantes/estudiante-sheet"
import { ChipsIndicadores } from "@/components/seguimiento/indicadores"
import { Paginacion } from "@/components/seguimiento/paginacion"
import { VencidosInsignia } from "@/components/seguimiento/tutor-estudiantes"
import { EstadoCursoBadge } from "@/components/cursos/cursos-lista"
import { NivelRiesgo, OPCIONES_FILTRO_RIESGO } from "@/components/seguimiento/riesgo"
import { ToneBadge } from "@/components/status/status-badge"
import { etiquetaEstadoMatricula, hayVencidos, nombreEstudiante, textoRango, tieneAlertas, type FilaSeguimientoApi, type NivelFiltroRiesgo } from "@/lib/seguimiento/tipos"

export interface OpcionesGestion {
  programas: { id: string; nombre: string }[]
  convocatorias: { id: string; nombre: string; programaId: string }[]
  cursos: { id: string; nombre: string; convocatoriaId: string }[]
}
export interface FiltrosGestionVista {
  programaId: string
  convocatoriaId: string
  cursoId: string
  incluirRetiradas: boolean
  riesgo: NivelFiltroRiesgo | ""
}
const TODOS = "todos"
const iniciales = (f: FilaSeguimientoApi) => `${f.estudiante.nombres.charAt(0)}${f.estudiante.apellidos.charAt(0)}`.toUpperCase() || "?"

/** Estudiantes y seguimiento (gestión, solo lectura, D-278). Filtro por nivel de riesgo en el servidor (D-415). */
export function EstudiantesTable({ filas, opciones, filtros, initialQuery = "", pagina }: { filas: FilaSeguimientoApi[]; opciones: OpcionesGestion; filtros: FiltrosGestionVista; initialQuery?: string; pagina: { numero: number; total: number; tamano: number } }) {
  const router = useRouter()
  const ruta = usePathname()
  const [query, setQuery] = useState(initialQuery)
  const [selected, setSelected] = useState<FilaSeguimientoApi | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [soloAlertas, setSoloAlertas] = useState(false)

  const convocatorias = opciones.convocatorias.filter((c) => !filtros.programaId || c.programaId === filtros.programaId)
  const cursos = opciones.cursos.filter((c) => !filtros.convocatoriaId || c.convocatoriaId === filtros.convocatoriaId)
  const itemsPrograma = [{ value: TODOS, label: "Todos los programas" }, ...opciones.programas.map((p) => ({ value: p.id, label: p.nombre }))]
  const itemsConvocatoria = [{ value: TODOS, label: "Todas las convocatorias" }, ...convocatorias.map((c) => ({ value: c.id, label: c.nombre }))]
  const itemsCurso = [{ value: TODOS, label: "Todos los cursos" }, ...cursos.map((c) => ({ value: c.id, label: c.nombre }))]

  function aplicar(cambio: Partial<FiltrosGestionVista>) {
    // Al subir de nivel, los filtros de abajo dejan de valer.
    const f = { ...filtros, ...cambio }
    if (cambio.programaId !== undefined) (f.convocatoriaId = ""), (f.cursoId = "")
    if (cambio.convocatoriaId !== undefined) f.cursoId = ""
    const p = new URLSearchParams()
    if (f.programaId) p.set("programaId", f.programaId)
    if (f.convocatoriaId) p.set("convocatoriaId", f.convocatoriaId)
    if (f.cursoId) p.set("cursoId", f.cursoId)
    if (f.incluirRetiradas) p.set("incluirRetiradas", "true")
    if (f.riesgo) p.set("riesgo", f.riesgo)
    router.push(p.size ? `${ruta}?${p}` : ruta)
  }
  const elegir = (v: unknown) => (typeof v === "string" && v !== TODOS ? v : "")
  const elegirNivel = (v: unknown): NivelFiltroRiesgo | "" => (v === "alto" || v === "medio" || v === "bajo" || v === "sin-calcular" ? v : "")

  const filtradas = useMemo(() => {
    const q = query.trim().toLowerCase()
    const base = soloAlertas ? filas.filter((f) => tieneAlertas(f.indicadores, f.conteos)) : filas
    return q ? base.filter((f) => nombreEstudiante(f.estudiante).toLowerCase().includes(q) || f.estudiante.correo.toLowerCase().includes(q)) : base
  }, [filas, query, soloAlertas])

  const hayFiltros = Boolean(query || soloAlertas || filtros.programaId || filtros.convocatoriaId || filtros.cursoId || filtros.incluirRetiradas || filtros.riesgo)
  function limpiar() {
    setQuery("")
    setSoloAlertas(false)
    if (filtros.programaId || filtros.convocatoriaId || filtros.cursoId || filtros.incluirRetiradas || filtros.riesgo) router.push(ruta)
  }
  function abrir(f: FilaSeguimientoApi) {
    setSelected(f)
    setSheetOpen(true)
  }

  const selector = (etiqueta: string, items: { value: string; label: string }[], valor: string, onChange: (v: string) => void) => (
    <Select items={items} value={valor || TODOS} onValueChange={(v) => onChange(elegir(v))}>
      <SelectTrigger className="min-h-11 w-full sm:w-56" aria-label={etiqueta}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {items.map((c) => (
            <SelectItem key={c.value} value={c.value}>
              {c.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 xl:flex-row xl:flex-wrap xl:items-center">
        <InputGroup className="min-h-11 xl:max-w-xs">
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar por nombre o correo" aria-label="Buscar estudiantes" />
        </InputGroup>
        {selector("Programa", itemsPrograma, filtros.programaId, (v) => aplicar({ programaId: v }))}
        {selector("Convocatoria", itemsConvocatoria, filtros.convocatoriaId, (v) => aplicar({ convocatoriaId: v }))}
        {selector("Curso", itemsCurso, filtros.cursoId, (v) => aplicar({ cursoId: v }))}
        <Select items={OPCIONES_FILTRO_RIESGO} value={filtros.riesgo || TODOS} onValueChange={(v) => aplicar({ riesgo: elegirNivel(v) })}>
          <SelectTrigger className="min-h-11 w-full sm:w-56" aria-label="Nivel de riesgo">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {OPCIONES_FILTRO_RIESGO.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" className="size-5" checked={filtros.incluirRetiradas} onChange={(e) => aplicar({ incluirRetiradas: e.target.checked })} />
          Incluir matrículas retiradas
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" className="size-5" checked={soloAlertas} onChange={(e) => setSoloAlertas(e.target.checked)} />
          Solo con alertas
        </label>
        {hayFiltros && (
          <Button variant="ghost" className="min-h-11" onClick={limpiar}>
            <FilterX data-icon="inline-start" />
            Limpiar
          </Button>
        )}
      </div>

      {filtradas.length === 0 ? (
        <Card className="py-0">
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <UserRoundX />
              </EmptyMedia>
              <EmptyTitle>No hay estudiantes con estos filtros</EmptyTitle>
              <EmptyDescription>{filas.length === 0 && !hayFiltros ? "Todavía no hay estudiantes matriculados en cursos." : "Ajusta la búsqueda o limpia los filtros."}</EmptyDescription>
            </EmptyHeader>
            {hayFiltros && (
              <EmptyContent>
                <Button variant="outline" className="min-h-11" onClick={limpiar}>
                  Limpiar filtros
                </Button>
              </EmptyContent>
            )}
          </Empty>
        </Card>
      ) : (
        <>
          <ul className="flex flex-col gap-3 md:hidden" aria-label="Estudiantes">
            {filtradas.map((f) => (
              <li key={f.matriculaId} className="flex flex-col gap-2 rounded-xl border p-3">
                <span className="font-medium break-words">{nombreEstudiante(f.estudiante)}</span>
                <span className="text-xs break-all text-muted-foreground">{f.estudiante.correo}</span>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="break-words">{f.curso.nombre}</span>
                  <EstadoCursoBadge estado={f.curso.estado} etiqueta={f.curso.estadoEtiqueta} />
                  {f.estado === "retirada" && <ToneBadge tone="warning">{etiquetaEstadoMatricula.retirada}</ToneBadge>}
                </div>
                <dl className="grid grid-cols-2 gap-2 text-sm">
                  <div>
                    <dt className="text-xs text-muted-foreground">Registros</dt>
                    <dd className="tabular-nums">{f.conteos.registros}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Pendientes</dt>
                    <dd className="tabular-nums">{f.conteos.compromisosPendientes}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Vencidos</dt>
                    <dd>
                      <VencidosInsignia n={f.conteos.compromisosVencidos} />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">Riesgo</dt>
                    <dd>
                      <NivelRiesgo riesgo={f.riesgo} />
                    </dd>
                  </div>
                </dl>
                <ChipsIndicadores indicadores={f.indicadores} />
                <Button variant="outline" className="min-h-11" onClick={() => abrir(f)}>
                  <Eye data-icon="inline-start" />
                  Ver ficha de {nombreEstudiante(f.estudiante)}
                </Button>
              </li>
            ))}
          </ul>
          <Card className="hidden py-0 md:block">
            <Table className="[&_td+td:not(:last-child)]:px-2 [&_th+th:not(:last-child)]:px-2">
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Estudiante</TableHead>
                  <TableHead className="hidden 2xl:table-cell">Convocatoria</TableHead>
                  <TableHead>Curso</TableHead>
                  <TableHead className="text-right">Registros</TableHead>
                  <TableHead className="text-right">Pendientes</TableHead>
                  <TableHead>Vencidos</TableHead>
                  <TableHead>Indicadores</TableHead>
                  <TableHead>Riesgo</TableHead>
                  <TableHead className="pr-4">
                    <span className="sr-only">Acciones</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtradas.map((f) => (
                  <TableRow key={f.matriculaId} className={hayVencidos(f.conteos) ? "bg-destructive/5" : undefined}>
                    <TableCell className="pl-4">
                      <div className="flex items-center gap-3">
                        <Avatar className="size-8">
                          <AvatarFallback className="text-xs">{iniciales(f)}</AvatarFallback>
                        </Avatar>
                        <div className="flex min-w-0 flex-col">
                          <span className="font-medium">{nombreEstudiante(f.estudiante)}</span>
                          <span className="text-xs text-muted-foreground">{f.estudiante.correo}</span>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground 2xl:table-cell">{f.convocatoria?.nombre ?? "—"}</TableCell>
                    <TableCell className="max-w-52">
                      <div className="flex items-center gap-2">
                        <span className="min-w-0 truncate" title={f.curso.nombre}>
                          {f.curso.nombre}
                        </span>
                        <EstadoCursoBadge estado={f.curso.estado} etiqueta={f.curso.estadoEtiqueta} />
                        {f.estado === "retirada" && <ToneBadge tone="warning">{etiquetaEstadoMatricula.retirada}</ToneBadge>}
                      </div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{f.conteos.registros}</TableCell>
                    <TableCell className="text-right tabular-nums">{f.conteos.compromisosPendientes}</TableCell>
                    <TableCell>
                      <VencidosInsignia n={f.conteos.compromisosVencidos} />
                    </TableCell>
                    <TableCell>
                      <ChipsIndicadores indicadores={f.indicadores} compacto />
                    </TableCell>
                    <TableCell>
                      <NivelRiesgo riesgo={f.riesgo} />
                    </TableCell>
                    <TableCell className="pr-4">
                      <Button variant="outline" size="sm" className="min-h-8" aria-label={`Ver ficha de ${nombreEstudiante(f.estudiante)}`} onClick={() => abrir(f)}>
                        <Eye data-icon="inline-start" />
                        <span className="hidden 2xl:inline">Ver ficha</span>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </>
      )}
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {textoRango(pagina.numero, pagina.total, pagina.tamano, filas.length)}
        {filtradas.length !== filas.length ? ` · ${filtradas.length} de esta página coinciden con la búsqueda` : ""}
      </p>
      <Paginacion ruta={ruta} filtros={filtros} pagina={pagina.numero} total={pagina.total} tamano={pagina.tamano} />

      <EstudianteSheet fila={selected} open={sheetOpen} onOpenChange={setSheetOpen} />
    </div>
  )
}

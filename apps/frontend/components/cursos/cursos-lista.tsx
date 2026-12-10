"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { Inbox } from "lucide-react"
import { Card } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ToneBadge } from "@/components/status/status-badge"
import { etiquetaEstadoCurso, rangoFechasCurso, tonoEstadoCurso, type CursoResumenApi, type EstadoCursoApi } from "@/lib/cursos/tipos"

const TODOS = "todos"

function opciones(todos: string, items: { value: string; label: string }[]) {
  return [{ value: TODOS, label: todos }, ...items]
}

function unicos(cursos: CursoResumenApi[], tomar: (c: CursoResumenApi) => { id: string; nombre: string }) {
  const mapa = new Map<string, string>()
  for (const c of cursos) mapa.set(tomar(c).id, tomar(c).nombre)
  return [...mapa].map(([value, label]) => ({ value, label }))
}

export function EstadoCursoBadge({ estado, etiqueta }: { estado: EstadoCursoApi; etiqueta: string }) {
  return <ToneBadge tone={tonoEstadoCurso[estado]}>{etiqueta}</ToneBadge>
}

/** Lista de cursos (§9): tabla en escritorio y tarjetas en móvil, con filtros por estado, programa y período. */
export function CursosLista({ cursos }: { cursos: CursoResumenApi[] }) {
  const [estado, setEstado] = useState(TODOS)
  const [programa, setPrograma] = useState(TODOS)
  const [periodo, setPeriodo] = useState(TODOS)

  const estados = useMemo(
    () => opciones("Todos los estados", (Object.keys(etiquetaEstadoCurso) as EstadoCursoApi[]).map((e) => ({ value: e, label: etiquetaEstadoCurso[e] }))),
    [],
  )
  const programas = useMemo(() => opciones("Todos los programas", unicos(cursos, (c) => c.programa)), [cursos])
  const periodos = useMemo(() => opciones("Todos los períodos", unicos(cursos, (c) => c.periodo)), [cursos])
  const filas = cursos.filter((c) => (estado === TODOS || c.estado === estado) && (programa === TODOS || c.programa.id === programa) && (periodo === TODOS || c.periodo.id === periodo))

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Filtro etiqueta="Estado" items={estados} valor={estado} onCambio={setEstado} />
        {programas.length > 2 && <Filtro etiqueta="Programa" items={programas} valor={programa} onCambio={setPrograma} />}
        {periodos.length > 2 && <Filtro etiqueta="Período" items={periodos} valor={periodo} onCambio={setPeriodo} />}
      </div>

      {filas.length === 0 ? (
        <Card className="py-0">
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Inbox />
              </EmptyMedia>
              <EmptyTitle>{cursos.length === 0 ? "Todavía no hay cursos" : "Ningún curso coincide con los filtros"}</EmptyTitle>
              <EmptyDescription>
                {cursos.length === 0 ? "Cada convocatoria crea su curso automáticamente; aparecerá aquí." : "Cambia o quita algún filtro para ver más cursos."}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        </Card>
      ) : (
        <>
          <ul className="flex flex-col gap-3 md:hidden">
            {filas.map((c) => (
              <li key={c.id} className="flex flex-col gap-2 rounded-tarjeta esmerilado p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <Link href={`/cursos/${encodeURIComponent(c.id)}`} className="font-medium break-words underline-offset-4 hover:underline focus-visible:underline">
                    {c.nombre}
                  </Link>
                  <EstadoCursoBadge estado={c.estado} etiqueta={c.estadoEtiqueta} />
                </div>
                <p className="text-xs break-words text-muted-foreground">
                  {c.programa.nombre} · {c.periodo.nombre}
                </p>
                <p className="text-sm tabular-nums">{rangoFechasCurso(c.fechaInicio, c.fechaFin)}</p>
                <p className="text-xs text-muted-foreground">
                  {c.totalModulos} {c.totalModulos === 1 ? "módulo" : "módulos"} · {c.totalAsignaturas} {c.totalAsignaturas === 1 ? "asignatura" : "asignaturas"}
                </p>
              </li>
            ))}
          </ul>
          <Card className="hidden py-0 md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Curso</TableHead>
                  <TableHead>Período</TableHead>
                  <TableHead>Fechas</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead className="text-right">Módulos</TableHead>
                  <TableHead className="pr-4 text-right">Asignaturas</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filas.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="pl-4 whitespace-normal">
                      <Link href={`/cursos/${encodeURIComponent(c.id)}`} className="font-medium underline-offset-4 hover:underline focus-visible:underline">
                        {c.nombre}
                      </Link>
                      <p className="text-xs text-muted-foreground">{c.programa.nombre}</p>
                    </TableCell>
                    <TableCell className="text-sm whitespace-normal">{c.periodo.nombre}</TableCell>
                    <TableCell className="text-sm tabular-nums">{rangoFechasCurso(c.fechaInicio, c.fechaFin)}</TableCell>
                    <TableCell>
                      <EstadoCursoBadge estado={c.estado} etiqueta={c.estadoEtiqueta} />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{c.totalModulos}</TableCell>
                    <TableCell className="pr-4 text-right tabular-nums">{c.totalAsignaturas}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </>
      )}
      <p className="text-xs text-muted-foreground" aria-live="polite">
        Mostrando {filas.length} de {cursos.length} cursos.
      </p>
    </div>
  )
}

function Filtro({ etiqueta, items, valor, onCambio }: { etiqueta: string; items: { value: string; label: string }[]; valor: string; onCambio: (v: string) => void }) {
  return (
    <Select items={items} value={valor} onValueChange={(v) => onCambio((v as string) ?? TODOS)}>
      <SelectTrigger className="w-full" aria-label={`Filtrar por ${etiqueta.toLowerCase()}`}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {items.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

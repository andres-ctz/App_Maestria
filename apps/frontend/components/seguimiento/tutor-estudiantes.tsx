"use client"

import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { AlertTriangle, Eye, Inbox } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { EstadoCursoBadge } from "@/components/cursos/cursos-lista"
import { ToneBadge } from "@/components/status/status-badge"
import { ChipsIndicadores } from "@/components/seguimiento/indicadores"
import { NivelRiesgo, OPCIONES_FILTRO_RIESGO } from "@/components/seguimiento/riesgo"
import { etiquetaEstadoMatricula, hayVencidos, nombreEstudiante, tieneAlertas, type FilaSeguimientoApi, type NivelFiltroRiesgo } from "@/lib/seguimiento/tipos"

export interface OpcionesFiltroTutor {
  cursos: { id: string; nombre: string; asignaturas: { id: string; nombre: string }[] }[]
}
const TODOS = "todos"

export function VencidosInsignia({ n }: { n: number }) {
  return n > 0 ? (
    <ToneBadge tone="danger">
      <AlertTriangle aria-hidden />
      {n === 1 ? "1 vencido" : `${n} vencidos`}
    </ToneBadge>
  ) : (
    <span className="text-sm text-muted-foreground">Ninguno</span>
  )
}

/** «Mis estudiantes»: filas reales del backend con filtros por curso y asignatura; tarjetas en pantallas angostas. */
export function TutorEstudiantes({ filas: todas, opciones, cursoId, asignaturaId, incluirRetiradas, riesgo }: { filas: FilaSeguimientoApi[]; opciones: OpcionesFiltroTutor; cursoId: string; asignaturaId: string; incluirRetiradas: boolean; riesgo: NivelFiltroRiesgo | "" }) {
  const router = useRouter()
  const ruta = usePathname()
  const [soloAlertas, setSoloAlertas] = useState(false)
  const filas = soloAlertas ? todas.filter((f) => tieneAlertas(f.indicadores, f.conteos)) : todas
  const asignaturas = opciones.cursos.filter((c) => !cursoId || c.id === cursoId).flatMap((c) => c.asignaturas)
  const itemsCurso = [{ value: TODOS, label: "Todos los cursos" }, ...opciones.cursos.map((c) => ({ value: c.id, label: c.nombre }))]
  const itemsAsignatura = [{ value: TODOS, label: "Todas las asignaturas" }, ...asignaturas.map((a) => ({ value: a.id, label: a.nombre }))]

  function aplicar(cambio: { cursoId?: string; asignaturaId?: string; incluirRetiradas?: boolean; riesgo?: NivelFiltroRiesgo | "" }) {
    const p = new URLSearchParams()
    const c = cambio.cursoId ?? cursoId
    // Al cambiar de curso, la asignatura elegida deja de valer.
    const a = cambio.cursoId !== undefined ? "" : (cambio.asignaturaId ?? asignaturaId)
    if (c) p.set("cursoId", c)
    if (a) p.set("asignaturaId", a)
    if (cambio.incluirRetiradas ?? incluirRetiradas) p.set("incluirRetiradas", "true")
    const n = cambio.riesgo ?? riesgo
    if (n) p.set("riesgo", n)
    router.push(p.size ? `${ruta}?${p}` : ruta)
  }
  const elegir = (v: unknown) => (typeof v === "string" && v !== TODOS ? v : "")
  const hayFiltros = Boolean(cursoId || asignaturaId || incluirRetiradas || soloAlertas || riesgo)
  const elegirNivel = (v: unknown): NivelFiltroRiesgo | "" => (v === "alto" || v === "medio" || v === "bajo" || v === "sin-calcular" ? v : "")

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
        <Select items={itemsCurso} value={cursoId || TODOS} onValueChange={(v) => aplicar({ cursoId: elegir(v) })}>
          <SelectTrigger className="min-h-11 w-full sm:w-64" aria-label="Filtrar por curso">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {itemsCurso.map((c) => (
                <SelectItem key={c.value} value={c.value}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <Select items={itemsAsignatura} value={asignaturaId || TODOS} onValueChange={(v) => aplicar({ asignaturaId: elegir(v) })}>
          <SelectTrigger className="min-h-11 w-full sm:w-64" aria-label="Filtrar por asignatura">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {itemsAsignatura.map((a) => (
                <SelectItem key={a.value} value={a.value}>
                  {a.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <Select items={OPCIONES_FILTRO_RIESGO} value={riesgo || TODOS} onValueChange={(v) => aplicar({ riesgo: elegirNivel(v) })}>
          <SelectTrigger className="min-h-11 w-full sm:w-56" aria-label="Filtrar por nivel de riesgo">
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
          <input type="checkbox" className="size-5" checked={incluirRetiradas} onChange={(e) => aplicar({ incluirRetiradas: e.target.checked })} />
          Incluir matrículas retiradas
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" className="size-5" checked={soloAlertas} onChange={(e) => setSoloAlertas(e.target.checked)} />
          Solo con alertas
        </label>
        {hayFiltros && (
          <Button variant="ghost" className="min-h-11" onClick={() => { setSoloAlertas(false); router.push(ruta) }}>
            Limpiar filtros
          </Button>
        )}
      </div>

      {filas.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Inbox />
            </EmptyMedia>
            <EmptyTitle>No hay estudiantes para mostrar</EmptyTitle>
            <EmptyDescription>{hayFiltros ? "Ningún estudiante coincide con estos filtros." : "Cuando haya estudiantes matriculados en los cursos y asignaturas que tienes asignados, aparecerán aquí."}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <ul className="flex flex-col gap-3 md:hidden" aria-label="Estudiantes">
            {filas.map((f) => (
              <li key={f.matriculaId} className="flex flex-col gap-2 rounded-lg border p-3">
                <div className="flex flex-col">
                  <span className="font-medium break-words">{nombreEstudiante(f.estudiante)}</span>
                  <span className="text-xs break-all text-muted-foreground">{f.estudiante.correo}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="break-words">{f.curso.nombre}</span>
                  <EstadoCursoBadge estado={f.curso.estado} etiqueta={f.curso.estadoEtiqueta} />
                  {f.estado === "retirada" && <ToneBadge tone="warning">{etiquetaEstadoMatricula.retirada}</ToneBadge>}
                </div>
                <dl className="grid grid-cols-[repeat(auto-fit,minmax(6.5rem,1fr))] gap-2 text-sm">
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
                <Button variant="outline" className="min-h-11" render={<Link href={`/tutor/estudiantes/${encodeURIComponent(f.matriculaId)}`} />}>
                  <Eye data-icon="inline-start" />
                  Ver seguimiento de {nombreEstudiante(f.estudiante)}
                </Button>
              </li>
            ))}
          </ul>
          <Card className="hidden py-0 md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Estudiante</TableHead>
                  <TableHead>Curso</TableHead>
                  <TableHead className="text-right">Registros</TableHead>
                  <TableHead className="text-right">Compromisos pendientes</TableHead>
                  <TableHead>Vencidos</TableHead>
                  <TableHead>Riesgo</TableHead>
                  <TableHead>Indicadores</TableHead>
                  <TableHead className="pr-4">
                    <span className="sr-only">Acciones</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filas.map((f) => (
                  <TableRow key={f.matriculaId} className={hayVencidos(f.conteos) ? "bg-destructive/5" : undefined}>
                    <TableCell className="pl-4">
                      <div className="flex min-w-0 flex-col">
                        <span className="font-medium">{nombreEstudiante(f.estudiante)}</span>
                        <span className="text-xs text-muted-foreground">{f.estudiante.correo}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-2">
                        <span>{f.curso.nombre}</span>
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
                      <NivelRiesgo riesgo={f.riesgo} />
                    </TableCell>
                    <TableCell className="max-w-64">
                      <ChipsIndicadores indicadores={f.indicadores} />
                    </TableCell>
                    <TableCell className="pr-4">
                      <Button variant="outline" className="min-h-11" render={<Link href={`/tutor/estudiantes/${encodeURIComponent(f.matriculaId)}`} aria-label={`Ver seguimiento de ${nombreEstudiante(f.estudiante)}`} />}>
                        <Eye data-icon="inline-start" />
                        Ver seguimiento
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
        {filas.length === 1 ? "1 estudiante" : `${filas.length} estudiantes`}{soloAlertas ? ` con alertas (de ${todas.length})` : ""}
      </p>
    </div>
  )
}

import { Badge } from "@/components/ui/badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { BotonCopiar } from "@/components/auditoria/boton-copiar"
import { etiquetaCampo } from "@/lib/auditoria/campos"
import { diferencias, programaVista, type EventoDetalleApi, type FilaDiferencia, type ValorVista } from "@/lib/auditoria/tipos"

function Valor({ v, campo, lado }: { v: ValorVista; campo: string; lado: string }) {
  if (v.tipo === "texto") return <span className="break-words whitespace-pre-wrap">{v.texto}</span>
  return (
    <pre tabIndex={0} aria-label={`${lado} de ${campo}`} className="max-h-64 overflow-x-auto overflow-y-auto rounded-xl bg-muted/50 p-2 text-xs">
      {v.texto}
    </pre>
  )
}

/** Tabla Campo | Anterior | Nuevo. Los campos que cambiaron llevan la marca «Cambió»; los iguales van plegados. */
export function TablaDiferencias({ anterior, nuevo }: { anterior: unknown; nuevo: unknown }) {
  const filas = diferencias(anterior, nuevo)
  if (filas.length === 0) return <p className="text-sm text-muted-foreground">Este evento no guardó valores anteriores ni nuevos.</p>
  const cambiadas = filas.filter((f) => f.cambio)
  const iguales = filas.filter((f) => !f.cambio)
  const tabla = (items: FilaDiferencia[], etiqueta: string) => (
    <div className="rounded-tarjeta esmerilado">
      <Table>
        <caption className="sr-only">{etiqueta}</caption>
        <TableHeader>
          <TableRow>
            <TableHead scope="col">Campo</TableHead>
            <TableHead scope="col">Anterior</TableHead>
            <TableHead scope="col">Nuevo</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((f) => (
            <TableRow key={f.campo}>
              <TableCell className="align-top font-medium whitespace-normal break-words">
                {etiquetaCampo(f.campo)}
                <code className="block text-xs font-normal text-muted-foreground">{f.campo}</code>
                {f.cambio && (
                  <Badge variant="outline" className="ml-2">
                    Cambió
                  </Badge>
                )}
              </TableCell>
              <TableCell className="max-w-72 align-top whitespace-normal">
                <Valor v={f.anterior} campo={f.campo} lado="Valor anterior" />
              </TableCell>
              <TableCell className="max-w-72 align-top whitespace-normal">
                <Valor v={f.nuevo} campo={f.campo} lado="Valor nuevo" />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
  return (
    <div className="flex flex-col gap-4">
      {cambiadas.length > 0 ? tabla(cambiadas, "Campos que cambiaron") : <p className="text-sm text-muted-foreground">Ningún campo cambió de valor.</p>}
      {iguales.length > 0 && (
        <details className="group">
          <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium">
            Campos sin cambios ({iguales.length})
          </summary>
          <div className="mt-2">{tabla(iguales, "Campos sin cambios")}</div>
        </details>
      )}
    </div>
  )
}

export function ProgramaEvento({ p }: { p: EventoDetalleApi["programa"] }) {
  const v = programaVista(p)
  if (v.tipo === "ninguno") return <>—</>
  if (v.tipo === "texto") return <>{v.texto}</>
  return (
    <>
      Programa eliminado <code className="text-xs text-muted-foreground">{v.id}</code>
    </>
  )
}

function Dato({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs font-medium text-muted-foreground">{titulo}</dt>
      <dd className="text-sm break-words">{children}</dd>
    </div>
  )
}

export function CabeceraEvento({ evento: e }: { evento: EventoDetalleApi }) {
  return (
    <dl className="grid gap-4 rounded-tarjeta esmerilado p-4 sm:grid-cols-2">
      <Dato titulo="Acción">
        <span className="font-medium">{e.accionEtiqueta}</span> <span className="text-muted-foreground">({e.categoriaEtiqueta})</span>
      </Dato>
      <Dato titulo="Fecha y hora (Ecuador)">
        <span className="tabular-nums">{e.fecha.texto}</span>
      </Dato>
      <Dato titulo="Usuario">{e.actor ? `${e.actor.nombre} · ${e.actor.correo}` : "Sistema"}</Dato>
      <Dato titulo="Recurso">{e.recursoEtiqueta}</Dato>
      <Dato titulo="Identificador del recurso">
        {e.recursoId ? (
          <span className="flex flex-wrap items-center gap-2">
            <code className="break-all">{e.recursoId}</code>
            <BotonCopiar texto={e.recursoId} etiqueta={`Copiar el identificador ${e.recursoId}`} />
          </span>
        ) : (
          "—"
        )}
      </Dato>
      <Dato titulo="Programa">
        <ProgramaEvento p={e.programa} />
      </Dato>
      <Dato titulo="Motivo">{e.motivo ?? "—"}</Dato>
      {"direccionIp" in e && <Dato titulo="IP informada">{e.direccionIp ?? "—"}</Dato>}
      {"agenteUsuario" in e && <Dato titulo="Agente de usuario">{e.agenteUsuario ?? "—"}</Dato>}
    </dl>
  )
}

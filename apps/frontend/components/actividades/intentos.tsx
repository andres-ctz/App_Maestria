import { ListaArchivos, ListaPersonas, TextoLargo } from "@/components/actividades/comunes"
import { nombrePersona, urlDescargaIntento, type IntentoApi, type ModalidadApi } from "@/lib/actividades/tipos"

/**
 * Intentos de una entrega, del más antiguo al más reciente, con sus archivos, quién cargó y, en las actividades grupales,
 * la fotografía de los integrantes al enviar. Un intento enviado no se edita (D-136).
 */
export function IntentosLista({ intentos, modalidad, nivel = 3 }: { intentos: IntentoApi[]; modalidad: ModalidadApi; nivel?: 3 | 4 }) {
  const Titulo = `h${nivel}` as "h3" | "h4"
  if (intentos.length === 0) return <p className="text-sm text-muted-foreground">Todavía no hay intentos enviados.</p>
  return (
    <ol className="flex flex-col gap-3">
      {intentos.map((i) => (
        <li key={i.id} className="flex min-w-0 flex-col gap-2 rounded-lg border p-3">
          <Titulo className="text-sm font-medium">Intento {i.numero}</Titulo>
          <p className="text-xs break-words text-muted-foreground tabular-nums">
            Enviado el {i.enviadoEn.texto} por {nombrePersona(i.enviadoPor)}
            {modalidad === "grupal" ? " (integrante del grupo)" : ""}. Plazo aplicado: {i.plazoAplicado.texto}.
          </p>
          {i.comentario && (
            <div className="flex flex-col gap-0.5">
              <span className="text-xs text-muted-foreground">Comentario</span>
              <TextoLargo>{i.comentario}</TextoLargo>
            </div>
          )}
          <ListaArchivos archivos={i.archivos} urlDe={(a) => urlDescargaIntento(i.id, a.archivoId)} etiqueta={`Archivos del intento ${i.numero}`} />
          {modalidad === "grupal" && (
            <div className="flex flex-col gap-0.5">
              <span className="text-xs text-muted-foreground">Integrantes del grupo al enviar</span>
              {i.integrantes.length === 0 ? <span className="text-xs text-muted-foreground">Sin registro.</span> : <ListaPersonas personas={i.integrantes} etiqueta={`Integrantes del intento ${i.numero}`} />}
            </div>
          )}
        </li>
      ))}
    </ol>
  )
}

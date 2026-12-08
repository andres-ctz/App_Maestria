import { llamarApi } from "@/lib/api/servidor"
import { parametrosAuditoria, type CatalogoAuditoriaApi, type EventoDetalleApi, type FiltroAuditoria, type PaginaAuditoriaApi } from "@/lib/auditoria/tipos"

export * from "@/lib/auditoria/tipos"

export const catalogoAuditoria = () => llamarApi<CatalogoAuditoriaApi>("/auditoria/catalogo")

export function listarAuditoria(filtro: FiltroAuditoria) {
  const q = parametrosAuditoria(filtro).toString()
  return llamarApi<PaginaAuditoriaApi>(`/auditoria${q ? `?${q}` : ""}`)
}

export const detalleAuditoria = (id: string) => llamarApi<{ evento: EventoDetalleApi }>(`/auditoria/${encodeURIComponent(id)}`)

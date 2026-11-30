import { enviarApi, llamarApi } from "@/lib/api/servidor"
import type { DecisionApi, MiOfertaApi, OfertaApi, ResultadoAdmisionApi, ResumenAdmisionesApi } from "@/lib/admisiones/tipos"

export * from "@/lib/admisiones/tipos"

/** Llamadas de admisiones, lista de espera y ofertas (§7). Solo servidor: llevan la sesión del usuario. */

const id = encodeURIComponent

// ------------------------------------------------------------------ gestión
export const obtenerResumenAdmisiones = (convocatoriaId: string) =>
  llamarApi<{ admisiones: ResumenAdmisionesApi }>(`/admisiones/convocatorias/${id(convocatoriaId)}`)
export const decidirAdmision = (postulacionId: string, resultado: ResultadoAdmisionApi, observaciones?: string) =>
  enviarApi(`/admisiones/postulaciones/${id(postulacionId)}/decision`, "POST", { resultado, ...(observaciones ? { observaciones } : {}) })
export const listarDecisiones = (postulacionId: string) =>
  llamarApi<{ decisiones: DecisionApi[] }>(`/admisiones/postulaciones/${id(postulacionId)}/decisiones`)
export const ofrecerVacante = (postulacionId: string, fechaLimite: string, motivoSalto?: string) =>
  enviarApi<{ oferta: OfertaApi }>(`/admisiones/postulaciones/${id(postulacionId)}/ofertas`, "POST", { fechaLimite, ...(motivoSalto ? { motivoSalto } : {}) })
export const anularOferta = (ofertaId: string, motivo: string) => enviarApi(`/admisiones/ofertas/${id(ofertaId)}/anular`, "POST", { motivo })

// ------------------------------------------------------------------ postulante
export const listarMisOfertas = () => llamarApi<MiOfertaApi[]>("/mis-ofertas")
export const aceptarOferta = (ofertaId: string) => enviarApi(`/mis-ofertas/${id(ofertaId)}/aceptar`, "POST")
export const rechazarOferta = (ofertaId: string) => enviarApi(`/mis-ofertas/${id(ofertaId)}/rechazar`, "POST")

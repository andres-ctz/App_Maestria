import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import type { EstadoCumplimiento, EstadoPostulacion, EstadoRevision } from "@/lib/types"

type Tone = "success" | "warning" | "danger" | "neutral" | "info" | "agua"

/** Cápsulas pastel: texto ≥4,5:1 sobre su fondo en claro y en oscuro (medido en la fase 3). */
const toneClass: Record<Tone, string> = {
  info: "bg-[#E3E9FA] text-[#23408E] dark:bg-[#7E9BEA]/20 dark:text-[#C4D2FA]",
  agua: "bg-[#E1F5F2] text-[#0F6B61] dark:bg-[#7ADBD0]/18 dark:text-[#A8EDE5]",
  warning: "bg-[#FCEBD6] text-[#8A4B0B] dark:bg-[#F2B35E]/20 dark:text-[#F7D3A0]",
  success: "bg-[#E2F3E6] text-[#1E6B34] dark:bg-[#62C27A]/20 dark:text-[#B3E6C0]",
  danger: "bg-[#FBE4E1] text-[#9B2A22] dark:bg-[#F0807A]/20 dark:text-[#F8C1BD]",
  neutral: "bg-foreground/[0.07] text-muted-foreground",
}

export function ToneBadge({ tone, children, className }: { tone: Tone; children: React.ReactNode; className?: string }) {
  return (
    <Badge variant="outline" className={cn("border-transparent font-semibold", toneClass[tone], className)}>
      {children}
    </Badge>
  )
}

/** Los ocho estados de la postulación del v0.3 §6.3, confirmados por el equipo (D-016). */
const postulacionMap: Record<EstadoPostulacion, { label: string; tone: Tone }> = {
  borrador: { label: "Borrador", tone: "neutral" },
  recibida: { label: "Recibida", tone: "info" },
  "en-revision": { label: "En revisión", tone: "agua" },
  "pendiente-correccion": { label: "Pendiente de corrección", tone: "warning" },
  validada: { label: "Validada", tone: "success" },
  admitida: { label: "Admitida", tone: "success" },
  "no-admitida": { label: "No admitida", tone: "danger" },
  "en-lista-de-espera": { label: "En lista de espera", tone: "warning" },
}

export function PostulacionBadge({ estado }: { estado: EstadoPostulacion }) {
  const s = postulacionMap[estado]
  return <ToneBadge tone={s.tone}>{s.label}</ToneBadge>
}

const cumplimientoMap: Record<EstadoCumplimiento, { label: string; tone: Tone }> = {
  "al-dia": { label: "Al día", tone: "success" },
  atrasado: { label: "Atrasado", tone: "danger" },
  "sin-entregas": { label: "Sin entregas", tone: "neutral" },
}

export function CumplimientoBadge({ estado }: { estado: EstadoCumplimiento }) {
  const s = cumplimientoMap[estado]
  return <ToneBadge tone={s.tone}>{s.label}</ToneBadge>
}

const revisionMap: Record<EstadoRevision | "entregado", { label: string; tone: Tone }> = {
  pendiente: { label: "Pendiente de revisión", tone: "warning" },
  "en-correccion": { label: "En corrección", tone: "info" },
  aprobado: { label: "Aprobado", tone: "success" },
  rechazado: { label: "Rechazado", tone: "danger" },
  entregado: { label: "Entregado", tone: "info" },
}

export function RevisionBadge({ estado }: { estado: EstadoRevision | "entregado" }) {
  const s = revisionMap[estado]
  return <ToneBadge tone={s.tone}>{s.label}</ToneBadge>
}

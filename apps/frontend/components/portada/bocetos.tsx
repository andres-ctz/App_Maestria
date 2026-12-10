import { Check, FileText, Mail, MessageSquareText } from "lucide-react"
import { cn } from "@/lib/utils"

/**
 * Mini-bocetos ilustrativos de cada paso del recorrido, dibujados con CSS. Son decorativos (aria-hidden) y usan solo los
 * tokens del tema; ningún dato es real.
 */

const marco = "relative flex h-full min-h-56 w-full flex-col justify-center gap-3 rounded-tarjeta bg-background/60 p-5 shadow-[inset_0_0_0_1px_var(--border)]"
const linea = "h-2.5 rounded-full bg-foreground/12"
const boton = "flex h-9 items-center justify-center rounded-capsula bg-linear-to-b from-(--gota-inicio) to-(--gota-fin) text-xs font-semibold text-primary-foreground dark:from-(--gota-liquido-inicio) dark:to-(--gota-liquido-fin) dark:text-(--gota-texto)"

function Campo({ etiqueta, ancho = "w-full" }: { etiqueta: string; ancho?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-muted-foreground">{etiqueta}</span>
      <div className={cn("flex h-9 items-center rounded-capsula bg-card px-3 shadow-[inset_0_0_0_1px_var(--input)]", ancho)}>
        <div className={cn(linea, "w-1/2")} />
      </div>
    </div>
  )
}

function BocetoCuenta() {
  return (
    <div className={marco}>
      <Campo etiqueta="Nombres y apellidos" />
      <Campo etiqueta="Correo electrónico" />
      <Campo etiqueta="Contraseña" ancho="w-4/5" />
      <div className={cn(boton, "mt-1")}>Crear mi cuenta</div>
    </div>
  )
}

function BocetoCorreo() {
  return (
    <div className={cn(marco, "items-stretch")}>
      <div className="flex items-center gap-3 rounded-tarjeta bg-card p-4 shadow-1">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/12 text-primary">
          <Mail className="size-5" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <span className="text-sm font-semibold">Confirma tu correo</span>
          <div className={cn(linea, "w-full")} />
          <div className={cn(linea, "w-2/3")} />
        </div>
      </div>
      <div className="relative mx-auto w-48">
        <div className={cn(boton, "portada-aro relative rounded-capsula")}>Confirmar correo</div>
      </div>
    </div>
  )
}

function BocetoConvocatoria() {
  const filas = [
    { nombre: "Curso preparatorio · Presencial", dias: "25", elegida: false },
    { nombre: "Curso preparatorio · Híbrido", dias: "8", elegida: true },
    { nombre: "Curso preparatorio · Virtual", dias: "40", elegida: false },
  ]
  return (
    <div className={marco}>
      {filas.map((f) => (
        <div
          key={f.nombre}
          className={cn(
            "flex items-center gap-3 rounded-tarjeta px-3.5 py-3 text-sm",
            f.elegida ? "bg-primary/12 shadow-[inset_0_0_0_1.5px_var(--primary)]" : "bg-card shadow-[inset_0_0_0_1px_var(--border)]",
          )}
        >
          <span className="font-display text-xl leading-none font-semibold cifras">{f.dias}</span>
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate font-medium">{f.nombre}</span>
            <span className="text-xs text-muted-foreground">días para el cierre</span>
          </span>
          {f.elegida && <Check className="portada-marca size-5 text-primary" />}
        </div>
      ))}
    </div>
  )
}

function BocetoDocumentos() {
  const documentos = ["Documento de identidad", "Título de tercer nivel", "Hoja de vida"]
  return (
    <div className={marco}>
      {documentos.map((d, i) => (
        <div key={d} className="flex items-center gap-3 rounded-tarjeta bg-card px-3.5 py-3 shadow-[inset_0_0_0_1px_var(--border)]">
          <FileText className="size-5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{d}</span>
          <span
            className="portada-marca flex size-6 shrink-0 items-center justify-center rounded-full bg-success text-success-foreground"
            style={{ "--retraso": `${250 + i * 380}ms` } as React.CSSProperties}
          >
            <Check className="size-3.5" strokeWidth={3} />
          </span>
        </div>
      ))}
      <div className="flex items-center gap-2 pt-1">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-foreground/10">
          <div className="h-full w-full rounded-full bg-primary" />
        </div>
        <span className="text-xs font-medium text-muted-foreground cifras">3 de 3</span>
      </div>
    </div>
  )
}

function BocetoRevision() {
  return (
    <div className={marco}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold">Tu postulación</span>
        <span className="rounded-capsula bg-[#FCEBD6] px-2.5 py-1 text-xs font-semibold text-[#8A4B0B] dark:bg-[#F2B35E]/20 dark:text-[#F7D3A0]">Pendiente de corrección</span>
      </div>
      <div className="flex items-start gap-3 rounded-tarjeta bg-card p-3.5 shadow-[inset_0_0_0_1px_var(--border)]">
        <MessageSquareText className="mt-0.5 size-5 shrink-0 text-primary" />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <span className="text-sm font-medium">Sube el título de tercer nivel legible</span>
          <div className={cn(linea, "w-full")} />
          <div className={cn(linea, "w-3/5")} />
        </div>
      </div>
      <div className={cn(boton, "w-44 self-end")}>Subir de nuevo</div>
    </div>
  )
}

function BocetoAdmision() {
  return (
    <div className={cn(marco, "items-center text-center")}>
      <div className="portada-aro relative flex size-16 items-center justify-center rounded-full bg-success text-success-foreground">
        <Check className="portada-marca size-8" strokeWidth={3} />
      </div>
      <span className="text-lg font-semibold">Admitida o admitido</span>
      <span className="max-w-56 text-sm text-muted-foreground">Ya puedes ver el resultado en tu cuenta.</span>
    </div>
  )
}

function BocetoMatricula() {
  return (
    <div className={marco}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold">Comprobante de matrícula</span>
        <span className="flex size-6 items-center justify-center rounded-full bg-success text-success-foreground">
          <Check className="portada-marca size-3.5" strokeWidth={3} />
        </span>
      </div>
      <div className="flex flex-col gap-2 rounded-tarjeta bg-card p-4 shadow-[inset_0_0_0_1px_var(--border)]">
        <div className={cn(linea, "w-3/4")} />
        <div className={cn(linea, "w-1/2")} />
        <div className={cn(linea, "w-2/3")} />
      </div>
      <p className="font-mono text-sm tracking-wider text-muted-foreground">ABCD-EFGH-JKMN-PQRS</p>
    </div>
  )
}

const bocetos = [BocetoCuenta, BocetoCorreo, BocetoConvocatoria, BocetoDocumentos, BocetoRevision, BocetoAdmision, BocetoMatricula]

export function BocetoPaso({ indice }: { indice: number }) {
  const Boceto = bocetos[indice] ?? BocetoCuenta
  return (
    <div aria-hidden="true" className="h-full">
      <Boceto />
    </div>
  )
}

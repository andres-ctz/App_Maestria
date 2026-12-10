import { cn } from "@/lib/utils"

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn("animate-pulse rounded-xl bg-foreground/[0.08] sin-movimiento:animate-none", className)}
      {...props}
    />
  )
}

export { Skeleton }

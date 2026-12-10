"use client"

import * as React from "react"
import { Toggle as TogglePrimitive } from "@base-ui/react/toggle"
import { ToggleGroup as ToggleGroupPrimitive } from "@base-ui/react/toggle-group"
import { type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

import { Gota, useGota } from "@/components/ui/gota"
import { toggleVariants } from "@/components/ui/toggle"

const ToggleGroupContext = React.createContext<
  VariantProps<typeof toggleVariants> & {
    orientation?: "horizontal" | "vertical"
    conGota?: boolean
  }
>({
  size: "default",
  variant: "default",
  orientation: "horizontal",
  conGota: true,
})

/**
 * Filtro segmentado: la selección es la gota (D-437). Base UI marca el pulsado con
 * `aria-pressed` y `data-pressed`; `useGota` mide ese elemento. Con `multiple` no hay
 * una única selección que seguir, así que cada pulsado se tiñe por sí mismo.
 */
function ToggleGroup({
  className,
  variant,
  size,
  orientation = "horizontal",
  children,
  ...props
}: ToggleGroupPrimitive.Props &
  VariantProps<typeof toggleVariants> & {
    orientation?: "horizontal" | "vertical"
  }) {
  const conGota = !props.multiple
  const ref = useGota<HTMLDivElement>({ eje: orientation })
  return (
    <ToggleGroupPrimitive
      ref={conGota ? ref : undefined}
      data-slot="toggle-group"
      data-variant={variant}
      data-size={size}
      data-orientation={orientation}
      className={cn(
        "group/toggle-group w-fit flex-row items-center gap-0 rounded-full bg-foreground/[0.06] p-[3px] data-vertical:flex-col data-vertical:items-stretch",
        "flex",
        conGota && "contenedor-gota",
        className
      )}
      {...props}
    >
      <ToggleGroupContext.Provider
        value={{ variant, size, orientation, conGota }}
      >
        {conGota && <Gota />}
        {children}
      </ToggleGroupContext.Provider>
    </ToggleGroupPrimitive>
  )
}

function ToggleGroupItem({
  className,
  children,
  variant = "default",
  size = "default",
  ...props
}: TogglePrimitive.Props & VariantProps<typeof toggleVariants>) {
  const context = React.useContext(ToggleGroupContext)

  return (
    <TogglePrimitive
      data-slot="toggle-group-item"
      data-variant={context.variant || variant}
      data-size={context.size || size}
      className={cn(
        toggleVariants({
          variant: "default",
          size: context.size || size,
        }),
        "relative shrink-0 border-0 text-muted-foreground hover:bg-transparent hover:text-foreground focus:z-10 focus-visible:z-10 data-[size=default]:h-[30px] data-[size=sm]:h-6 data-[size=lg]:h-9",
        context.conGota
          ? "aria-pressed:bg-transparent aria-pressed:text-primary-foreground aria-pressed:hover:text-primary-foreground"
          : "aria-pressed:bg-primary aria-pressed:text-primary-foreground",
        className
      )}
      {...props}
    >
      {children}
    </TogglePrimitive>
  )
}

export { ToggleGroup, ToggleGroupItem }

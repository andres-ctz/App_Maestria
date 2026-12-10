"use client"

import { Fragment, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command"
import { Command } from "@/components/ui/command"
import { useSesion } from "@/components/providers/sesion-provider"
import { construirNavegacion } from "@/lib/navigation"

/** Navegación entre los módulos a los que el rol puede entrar. No busca personas ni datos: aún no hay una API de búsqueda. */
export function GlobalSearch() {
  const { role, user } = useSesion()
  const secciones = construirNavegacion(role, user)
  const [open, setOpen] = useState(false)
  const router = useRouter()

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault()
        setOpen((o) => !o)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  const go = (href: string) => {
    setOpen(false)
    router.push(href)
  }

  return (
    <>
      <Button
        variant="ghost"
        aria-label="Ir a un módulo"
        className="esmerilado size-10 shrink-0 rounded-full px-0 text-muted-foreground max-sm:size-11 sm:w-56 sm:min-w-0 sm:shrink sm:justify-start sm:px-4 lg:w-80"
        onClick={() => setOpen(true)}
      >
        <Search data-icon="inline-start" />
        <span className="hidden flex-1 text-left sm:inline">Ir a…</span>
        <Kbd className="hidden sm:inline-flex">⌘K</Kbd>
      </Button>
      <CommandDialog open={open} onOpenChange={setOpen} title="Ir a un módulo" description="Busca un módulo de la aplicación por su nombre">
        <Command>
          <CommandInput placeholder="Ir a un módulo…" />
          <CommandList>
            <CommandEmpty>Sin resultados.</CommandEmpty>
            {secciones.map((sec, i) => (
              <Fragment key={sec.label}>
                {i > 0 && <CommandSeparator />}
                <CommandGroup heading={sec.label}>
                  {sec.items.map((it) => (
                    <CommandItem key={it.href} value={`${it.title} ${sec.label}`} onSelect={() => go(it.href)}>
                      <it.icon />
                      <span className="truncate">{it.title}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </Fragment>
            ))}
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  )
}

"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { FileText, GraduationCap, Search, UserRound } from "lucide-react"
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
import { entregas, getPrograma, estudiantes, programas } from "@/lib/mock-data"

export function GlobalSearch() {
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
        variant="outline"
        className="min-w-0 flex-1 justify-start text-muted-foreground sm:w-64 sm:flex-none"
        onClick={() => setOpen(true)}
      >
        <Search data-icon="inline-start" />
        <span className="flex-1 text-left">Buscar…</span>
        <Kbd className="hidden sm:inline-flex">⌘K</Kbd>
      </Button>
      <CommandDialog
        open={open}
        onOpenChange={setOpen}
        title="Búsqueda global"
        description="Busca estudiantes, programas y entregas"
      >
        <Command>
          <CommandInput placeholder="Buscar estudiantes, programas, entregas…" />
          <CommandList>
            <CommandEmpty>Sin resultados.</CommandEmpty>
            <CommandGroup heading="Estudiantes">
              {estudiantes.map((p) => (
                <CommandItem
                  key={p.id}
                  value={`${p.nombre} ${p.identificacion.numero} ${p.email}`}
                  onSelect={() => go(`/estudiantes?q=${encodeURIComponent(p.nombre)}`)}
                >
                  <UserRound />
                  <span className="truncate">{p.nombre}</span>
                  <span className="ml-auto truncate text-xs text-muted-foreground">
                    {getPrograma(p.programaId)?.nombre.replace("Maestría en ", "")}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandSeparator />
            <CommandGroup heading="Programas">
              {programas.map((p) => (
                <CommandItem key={p.id} value={p.nombre} onSelect={() => go("/programas")}>
                  <GraduationCap />
                  {p.nombre}
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandSeparator />
            <CommandGroup heading="Entregas">
              {entregas.map((e) => (
                <CommandItem
                  key={e.id}
                  value={`${e.titulo} ${e.versiones[0].archivo}`}
                  onSelect={() => go("/tutor/por-revisar")}
                >
                  <FileText />
                  <span className="truncate">{e.versiones[0].archivo}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  )
}

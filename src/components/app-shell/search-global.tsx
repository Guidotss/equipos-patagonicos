'use client'

import { Search } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@/components/ui/input-group'
import { unsavedChanges } from './unsaved-changes'

export function FormSearchGlobal({
  value = '',
  onLeave,
}: {
  value?: string
  /** Al confirmar «Salir sin guardar», antes de navegar (el diálogo de búsqueda del celular se cierra). */
  onLeave?: () => void
}) {
  return (
    <form
      action="/buscar"
      method="get"
      role="search"
      aria-label="Búsqueda global"
      className="w-full"
      onSubmit={(event) => {
        // Sin cambios sin guardar, el envío sigue como siempre (GET a /buscar). Con cambios, primero se confirma.
        if (!unsavedChanges.hasUnsavedChanges()) return
        event.preventDefault()
        const query = new FormData(event.currentTarget).get('q')
        unsavedChanges.requestLeave(
          `/buscar?${new URLSearchParams({ q: typeof query === 'string' ? query : '' })}`,
          onLeave,
        )
      }}
    >
      <InputGroup>
        <InputGroupInput
          name="q"
          type="search"
          defaultValue={value}
          maxLength={200}
          placeholder="Buscar en el sistema…"
          aria-label="Buscar en todo el sistema"
          required
        />
        <InputGroupAddon align="inline-end">
          <InputGroupButton type="submit" size="icon-xs" aria-label="Buscar">
            <Search aria-hidden />
          </InputGroupButton>
        </InputGroupAddon>
      </InputGroup>
    </form>
  )
}

export function SearchGlobal({ compact = false }: { compact?: boolean }) {
  const [open, setOpen] = useState(false)
  if (!compact) return <FormSearchGlobal />
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Abrir búsqueda global">
          <Search aria-hidden />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Buscar en todo el sistema</DialogTitle>
          <DialogDescription>
            Razón social, CUIT, cotización o número de documento.
          </DialogDescription>
        </DialogHeader>
        <FormSearchGlobal onLeave={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  )
}

'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useTransition } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { announceNavigation } from './navigation-event'
import { describeLost, unsavedChanges } from './unsaved-changes'
import { useLeaveRequest } from './use-unsaved-changes'

/** El diálogo modal que queda abierto debajo de este (`own`), el de más arriba si hay varios; null si no hay. */
function dialogUnderneath(own: EventTarget | null): HTMLElement | null {
  const open = Array.from(
    document.querySelectorAll<HTMLElement>(
      '[role="dialog"], [role="alertdialog"]',
    ),
  ).filter(
    (dialog) =>
      dialog !== own &&
      dialog.dataset.state !== 'closed' &&
      !(own instanceof Node && dialog.contains(own)),
  )
  return open.at(-1) ?? null
}

/**
 * «¿Salir sin guardar?»: lo abren un link o la búsqueda global cuando hay cambios sin guardar (ver unsaved-changes).
 * El foco arranca en «Seguir editando», que cierra (igual que Escape) y devuelve el foco al último campo que se
 * estaba editando. «Salir sin guardar» descarta los cambios y navega al destino sin volver a preguntar.
 */
export function UnsavedChangesDialog() {
  const router = useRouter()
  const request = useLeaveRequest()
  // Lo que se muestra mientras el diálogo se cierra con su animación, cuando el pedido ya no está.
  const [shown, setShown] = useState(request)
  if (request && request !== shown) setShown(request)
  const stay = useRef<HTMLButtonElement>(null)
  const lastField = useRef<HTMLElement | null>(null)
  // Lo que tenía el foco al abrirse el aviso (por ejemplo, el buscador del diálogo de búsqueda del celular).
  const openedFrom = useRef<HTMLElement | null>(null)
  const leaving = useRef(false)
  const [navigating, startNavigation] = useTransition()

  // El último campo editable que tuvo el foco antes del clic: ahí vuelve «Seguir editando».
  useEffect(() => {
    function remember(event: FocusEvent) {
      const target = event.target
      if (
        target instanceof HTMLElement &&
        target.matches('input, textarea, select, [contenteditable="true"]') &&
        !target.closest('[role="dialog"]')
      )
        lastField.current = target
    }
    document.addEventListener('focusin', remember)
    return () => document.removeEventListener('focusin', remember)
  }, [])

  // Si la página de antes sigue montada cuando termina la navegación (cambió solo el ?query), sus cambios vuelven a
  // contar.
  useEffect(() => {
    if (!navigating) unsavedChanges.clearDiscarded()
  }, [navigating])

  function leave() {
    const current = unsavedChanges.getLeaveRequest()
    if (!current) return
    leaving.current = true
    unsavedChanges.discard()
    unsavedChanges.closeLeaveRequest()
    current.onLeave?.()
    announceNavigation(current.href)
    startNavigation(() => router.push(current.href))
  }

  return (
    <Dialog
      open={request !== null}
      onOpenChange={(open) => {
        if (!open) unsavedChanges.closeLeaveRequest()
      }}
    >
      <DialogContent
        showCloseButton={false}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          leaving.current = false
          openedFrom.current =
            document.activeElement instanceof HTMLElement
              ? document.activeElement
              : null
          stay.current?.focus()
        }}
        onCloseAutoFocus={(event) => {
          if (leaving.current) return
          // Si queda abierto otro diálogo (la búsqueda del celular), el campo de la página está tapado por él: lo
          // escrito entraría ahí sin verse. El foco vuelve a ese diálogo, a lo que lo tenía al abrirse el aviso.
          const underneath = dialogUnderneath(event.currentTarget)
          if (underneath) {
            event.preventDefault()
            const origin = openedFrom.current
            if (origin?.isConnected && underneath.contains(origin))
              origin.focus()
            else underneath.focus()
            return
          }
          const field = lastField.current
          if (field?.isConnected && !field.matches(':disabled')) {
            event.preventDefault()
            field.focus()
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>¿Salir sin guardar?</DialogTitle>
          <DialogDescription>
            {describeLost(shown?.lost ?? [])}
          </DialogDescription>
        </DialogHeader>
        {/* En el celular, «Seguir editando» va arriba (lo más a mano) y «Salir sin guardar» abajo: el footer de shadcn
            apila al revés y dejaba primero el botón rojo que descarta el trabajo. */}
        <DialogFooter className="flex-col sm:flex-row">
          <Button
            ref={stay}
            type="button"
            variant="outline"
            onClick={() => unsavedChanges.closeLeaveRequest()}
          >
            Seguir editando
          </Button>
          <Button
            type="button"
            onClick={leave}
            className="bg-destructive text-white hover:bg-destructive/90 focus-visible:ring-destructive/30"
          >
            Salir sin guardar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

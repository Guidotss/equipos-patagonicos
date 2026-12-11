'use client'

import { useRouter } from 'next/navigation'
import { announceNavigation } from '@/components/app-shell/navigation-event'
import { TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'

/** La fila amplía el blanco del clic; el enlace real conserva navegación por teclado y acciones del navegador. */
export function RowListing({
  href,
  className,
  ...props
}: React.ComponentProps<'tr'> & { href: string }) {
  const router = useRouter()
  return (
    <TableRow
      {...props}
      className={cn(
        'cursor-pointer hover:bg-accent/30 focus-within:bg-accent/30',
        className,
      )}
      onClick={(evento) => {
        props.onClick?.(evento)
        if (
          evento.defaultPrevented ||
          evento.button !== 0 ||
          evento.metaKey ||
          evento.ctrlKey ||
          evento.shiftKey ||
          evento.altKey
        )
          return
        const destination = evento.target
        // Los portales de los menús/dialogos propagan el evento React, aunque no están dentro de la fila en el DOM.
        if (
          !(destination instanceof Node) ||
          !evento.currentTarget.contains(destination)
        )
          return
        if (
          destination instanceof Element &&
          destination.closest(
            'a, button, input, select, textarea, [role="button"], [role="menuitem"]',
          )
        )
          return
        if (window.getSelection()?.toString()) return
        announceNavigation(href)
        router.push(href)
      }}
    />
  )
}

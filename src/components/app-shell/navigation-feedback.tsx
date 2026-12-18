'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { announceNavigation, onNavigationStart } from './navigation-event'
import { leaveDestination, unsavedChanges } from './unsaved-changes'
import { UnsavedChangesDialog } from './unsaved-changes-dialog'

/** Los clics que frenó el aviso de cambios sin guardar: no anuncian navegación. */
const intercepted = new WeakSet<Event>()

export function NavigationFeedback({
  children,
  fallback,
}: {
  children: React.ReactNode
  fallback: React.ReactNode
}) {
  const pathname = usePathname()
  const [pendingFrom, setPendingFrom] = useState<string | null>(null)
  const pending = pendingFrom === pathname

  useEffect(() => {
    const timeout = window.setTimeout(() => setPendingFrom(null), 0)
    return () => window.clearTimeout(timeout)
  }, [pathname])

  useEffect(() => {
    return onNavigationStart(() => setPendingFrom(window.location.pathname))
  }, [])

  // Con cambios sin guardar, un clic en un link que saca de la página se frena antes de que lo vea next/link (que no
  // navega si el clic ya viene cancelado) y abre «¿Salir sin guardar?». Va en captura para llegar antes que el
  // onClick del link. El botón Atrás del navegador no pasa por acá (limitación aceptada, ver unsaved-changes).
  useEffect(() => {
    function confirmLeave(event: MouseEvent) {
      if (!unsavedChanges.hasUnsavedChanges()) return
      if (!(event.target instanceof Element)) return
      const link = event.target.closest('a[href]')
      if (!(link instanceof HTMLAnchorElement)) return
      const destination = leaveDestination(
        event,
        {
          href: link.href,
          target: link.target,
          download: link.hasAttribute('download'),
        },
        window.location.href,
      )
      if (!destination) return
      event.preventDefault()
      intercepted.add(event)
      unsavedChanges.requestLeave(destination)
    }

    document.addEventListener('click', confirmLeave, true)
    return () => document.removeEventListener('click', confirmLeave, true)
  }, [])

  useEffect(() => {
    function handleClick(event: MouseEvent) {
      if (
        intercepted.has(event) ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        !(event.target instanceof Element)
      )
        return

      const link = event.target.closest('a[href]')
      if (!(link instanceof HTMLAnchorElement) || link.hasAttribute('download'))
        return
      if (link.target && link.target !== '_self') return

      announceNavigation(link.href)
    }

    document.addEventListener('click', handleClick)
    return () => document.removeEventListener('click', handleClick)
  }, [])

  useEffect(() => {
    if (!pendingFrom) return
    const timeout = window.setTimeout(() => {
      setPendingFrom((current) => (current === pendingFrom ? null : current))
    }, 12000)
    return () => window.clearTimeout(timeout)
  }, [pendingFrom])

  return (
    <>
      {pending ? fallback : children}
      <UnsavedChangesDialog />
    </>
  )
}

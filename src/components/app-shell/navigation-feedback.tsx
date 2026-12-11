'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'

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
    function handleClick(event: MouseEvent) {
      if (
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

      const destination = new URL(link.href)
      const current = new URL(window.location.href)
      if (
        destination.origin !== current.origin ||
        destination.pathname === current.pathname
      )
        return

      setPendingFrom(current.pathname)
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

  return pending ? fallback : children
}

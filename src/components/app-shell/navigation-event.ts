const navigationStartEvent = 'app:navigation-start'

export function announceNavigation(href: string) {
  const current = new URL(window.location.href)
  const destination = new URL(href, current)
  if (
    destination.origin !== current.origin ||
    destination.pathname === current.pathname
  )
    return

  window.dispatchEvent(new Event(navigationStartEvent))
}

export function onNavigationStart(listener: () => void) {
  window.addEventListener(navigationStartEvent, listener)
  return () => window.removeEventListener(navigationStartEvent, listener)
}

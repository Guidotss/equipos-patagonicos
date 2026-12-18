/**
 * Registro de cambios sin guardar. Cada formulario con cambios se anota (useUnsavedChanges, o ActionsForm por su
 * cuenta) y el shell lo consulta antes de salir de la página: NavigationFeedback intercepta los clics en links y la
 * búsqueda global su envío, y los dos abren el diálogo «¿Salir sin guardar?». Mientras haya alguno anotado, cerrar o
 * recargar la pestaña pide confirmación al navegador (beforeunload).
 *
 * Las navegaciones programáticas (router.push/replace después de guardar) no pasan por acá: no se frenan.
 * Limitación aceptada: el botón Atrás del navegador no se intercepta. App Router no ofrece cómo frenar un popstate
 * sin romper el historial, y beforeunload solo cubre cerrar, recargar o salir del sitio.
 */

/** Lo que se pierde cuando una fuente no dice qué es. Completa «Si salís ahora, perdés …». */
export const DEFAULT_LOST = 'los cambios que no guardaste'

export type LeaveRequest = {
  /** Ruta relativa del destino ('/clientes?q=x'). */
  href: string
  /** Qué se pierde, una frase por formulario (sin repetir). */
  lost: string[]
  /** Lo que hace quien pidió salir al confirmar, antes de navegar (p. ej. cerrar el diálogo de búsqueda). */
  onLeave?: () => void
}

type BeforeUnloadTarget = {
  addEventListener(type: 'beforeunload', listener: (event: Event) => void): void
  removeEventListener(
    type: 'beforeunload',
    listener: (event: Event) => void,
  ): void
}

export function createUnsavedChangesRegistry({
  target = null,
}: { target?: BeforeUnloadTarget | null } = {}) {
  const sources = new Map<symbol, string | undefined>()
  /** Las fuentes que el usuario ya decidió descartar con «Salir sin guardar»: no vuelven a preguntar. */
  const discarded = new Set<symbol>()
  const listeners = new Set<() => void>()
  let request: LeaveRequest | null = null
  let listening = false

  function active() {
    return [...sources].filter(([key]) => !discarded.has(key))
  }

  function onBeforeUnload(event: Event) {
    if (active().length === 0) return
    event.preventDefault()
    // Los navegadores que no conocen preventDefault en beforeunload piden un returnValue.
    ;(event as BeforeUnloadEvent).returnValue = ''
  }

  // El listener se agrega solo mientras hay cambios: un beforeunload fijo le saca al navegador la caché de ida y
  // vuelta (bfcache) en todas las páginas.
  function syncListener() {
    const should = sources.size > 0
    if (!target || should === listening) return
    listening = should
    if (should) target.addEventListener('beforeunload', onBeforeUnload)
    else target.removeEventListener('beforeunload', onBeforeUnload)
  }

  function notify() {
    for (const listener of listeners) listener()
  }

  function lost() {
    return [...new Set(active().map(([, what]) => what || DEFAULT_LOST))]
  }

  return {
    /** Anota (o actualiza) una fuente con cambios. `what` dice qué se pierde: «los cambios del cliente». */
    set(key: symbol, what?: string) {
      sources.set(key, what)
      syncListener()
    },
    /** La fuente quedó sin cambios o se desmontó. */
    remove(key: symbol) {
      sources.delete(key)
      discarded.delete(key)
      syncListener()
    },
    hasUnsavedChanges() {
      return active().length > 0
    },
    lost,
    /** «Salir sin guardar»: las fuentes de ahora no vuelven a preguntar mientras sigan montadas. */
    discard() {
      for (const key of sources.keys()) discarded.add(key)
    },
    /** Terminó la navegación: si alguna fuente descartada sigue montada (misma página), vuelve a contar. */
    clearDiscarded() {
      discarded.clear()
    },
    requestLeave(href: string, onLeave?: () => void) {
      request = { href, lost: lost(), onLeave }
      notify()
    },
    closeLeaveRequest() {
      if (!request) return
      request = null
      notify()
    },
    getLeaveRequest() {
      return request
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    /** Para las pruebas: el mismo listener que se registra en window. */
    handleBeforeUnload: onBeforeUnload,
  }
}

export const unsavedChanges = createUnsavedChangesRegistry({
  target: typeof window === 'undefined' ? null : window,
})

export type LinkClick = Pick<
  MouseEvent,
  'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'defaultPrevented'
>

export type LinkTarget = {
  /** El href resuelto (HTMLAnchorElement.href). */
  href: string
  /** El atributo target ('' si no tiene). */
  target: string
  download: boolean
}

/**
 * Adónde lleva el clic en un link, como ruta relativa, cuando hay que confirmar la salida; null cuando el clic no
 * saca al usuario de esta página en esta pestaña: botón secundario o del medio, con modificadores (abre otra pestaña o
 * ventana), target distinto de _self, descarga, otro origen (ahí avisa beforeunload) o el mismo destino (solo cambia
 * el #hash o es la misma URL). Tampoco si otro ya canceló el clic.
 */
export function leaveDestination(
  click: LinkClick,
  link: LinkTarget,
  currentHref: string,
): string | null {
  if (
    click.defaultPrevented ||
    click.button !== 0 ||
    click.metaKey ||
    click.ctrlKey ||
    click.shiftKey ||
    click.altKey
  )
    return null
  if (link.download || (link.target !== '' && link.target !== '_self'))
    return null
  const current = new URL(currentHref)
  let destination: URL
  try {
    destination = new URL(link.href, current)
  } catch {
    return null
  }
  if (destination.origin !== current.origin) return null
  if (
    destination.pathname === current.pathname &&
    destination.search === current.search
  )
    return null
  return destination.pathname + destination.search + destination.hash
}

/** «Si salís ahora, perdés los cambios del cliente y la cotización.» */
export function describeLost(lost: string[]) {
  const items = lost.length ? lost : [DEFAULT_LOST]
  return `Si salís ahora, perdés ${new Intl.ListFormat('es', { type: 'conjunction' }).format(items)}.`
}

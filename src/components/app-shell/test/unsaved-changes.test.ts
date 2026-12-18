import { describe, expect, it, vi } from 'vitest'
import {
  createUnsavedChangesRegistry,
  DEFAULT_LOST,
  describeLost,
  leaveDestination,
  type LinkClick,
  type LinkTarget,
} from '../unsaved-changes'

function fakeWindow() {
  const listeners = new Set<(event: Event) => void>()
  return {
    listeners,
    addEventListener: vi.fn((_: string, listener: (event: Event) => void) => {
      listeners.add(listener)
    }),
    removeEventListener: vi.fn(
      (_: string, listener: (event: Event) => void) => {
        listeners.delete(listener)
      },
    ),
  }
}

function beforeUnload() {
  const event = { preventDefault: vi.fn(), returnValue: undefined } as {
    preventDefault: ReturnType<typeof vi.fn>
    returnValue: unknown
  }
  return event
}

describe('registro de cambios sin guardar', () => {
  it('cuenta las fuentes anotadas y deja de contarlas al sacarlas', () => {
    const registry = createUnsavedChangesRegistry()
    const cliente = Symbol('cliente')
    const cotizacion = Symbol('cotizacion')
    expect(registry.hasUnsavedChanges()).toBe(false)
    registry.set(cliente, 'los cambios del cliente')
    registry.set(cotizacion)
    expect(registry.hasUnsavedChanges()).toBe(true)
    expect(registry.lost()).toEqual(['los cambios del cliente', DEFAULT_LOST])
    registry.remove(cliente)
    registry.remove(cotizacion)
    expect(registry.hasUnsavedChanges()).toBe(false)
  })

  it('actualizar el detalle de una fuente no la duplica, y los detalles iguales se dicen una vez', () => {
    const registry = createUnsavedChangesRegistry()
    const op = Symbol('op')
    registry.set(op, 'la orden de pago a medio cargar')
    registry.set(op, 'la orden de pago a medio cargar, con 1 medio de pago')
    registry.set(Symbol('otro'))
    registry.set(Symbol('otro más'))
    expect(registry.lost()).toEqual([
      'la orden de pago a medio cargar, con 1 medio de pago',
      DEFAULT_LOST,
    ])
  })

  it('escucha beforeunload solo mientras hay cambios, y ahí lo cancela', () => {
    const target = fakeWindow()
    const registry = createUnsavedChangesRegistry({ target })
    const key = Symbol('form')
    expect(target.addEventListener).not.toHaveBeenCalled()

    registry.set(key)
    registry.set(key, 'otra descripción')
    expect(target.addEventListener).toHaveBeenCalledTimes(1)
    const event = beforeUnload()
    for (const listener of target.listeners) listener(event as never)
    expect(event.preventDefault).toHaveBeenCalled()
    expect(event.returnValue).toBe('')

    registry.remove(key)
    expect(target.removeEventListener).toHaveBeenCalledTimes(1)
    expect(target.listeners.size).toBe(0)
  })

  it('«Salir sin guardar» descarta las fuentes de ese momento: no vuelven a preguntar ni a frenar el cierre', () => {
    const registry = createUnsavedChangesRegistry()
    const key = Symbol('form')
    registry.set(key)
    registry.discard()
    expect(registry.hasUnsavedChanges()).toBe(false)
    const event = beforeUnload()
    registry.handleBeforeUnload(event as never)
    expect(event.preventDefault).not.toHaveBeenCalled()

    // Una fuente que aparece después sí cuenta.
    const nueva = Symbol('nueva')
    registry.set(nueva)
    expect(registry.hasUnsavedChanges()).toBe(true)
    registry.remove(nueva)

    // Si la página siguió montada al terminar la navegación, vuelve a contar.
    registry.clearDiscarded()
    expect(registry.hasUnsavedChanges()).toBe(true)
  })

  it('una fuente descartada que se saca y se vuelve a anotar cuenta de nuevo', () => {
    const registry = createUnsavedChangesRegistry()
    const key = Symbol('form')
    registry.set(key)
    registry.discard()
    registry.remove(key)
    registry.set(key)
    expect(registry.hasUnsavedChanges()).toBe(true)
  })

  it('el pedido de salida lleva el destino, lo que se pierde y avisa a los suscriptos', () => {
    const registry = createUnsavedChangesRegistry()
    const listener = vi.fn()
    const unsubscribe = registry.subscribe(listener)
    const onLeave = vi.fn()
    registry.set(Symbol('form'), 'la cotización nueva')

    registry.requestLeave('/clientes', onLeave)
    expect(registry.getLeaveRequest()).toEqual({
      href: '/clientes',
      lost: ['la cotización nueva'],
      onLeave,
    })
    expect(listener).toHaveBeenCalledTimes(1)

    registry.closeLeaveRequest()
    registry.closeLeaveRequest()
    expect(registry.getLeaveRequest()).toBeNull()
    expect(listener).toHaveBeenCalledTimes(2)

    unsubscribe()
    registry.requestLeave('/')
    expect(listener).toHaveBeenCalledTimes(2)
  })
})

describe('leaveDestination', () => {
  const ACTUAL = 'http://localhost:3000/cotizaciones/nueva?plantilla=1'
  const click: LinkClick = {
    button: 0,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    defaultPrevented: false,
  }
  const link = (href: string, extra: Partial<LinkTarget> = {}): LinkTarget => ({
    href,
    target: '',
    download: false,
    ...extra,
  })

  it('un clic primario a otra página del sitio se confirma, con la ruta relativa', () => {
    expect(
      leaveDestination(click, link('http://localhost:3000/'), ACTUAL),
    ).toBe('/')
    expect(
      leaveDestination(
        click,
        link('http://localhost:3000/clientes?q=acme#contactos'),
        ACTUAL,
      ),
    ).toBe('/clientes?q=acme#contactos')
    expect(leaveDestination(click, link('/clientes'), ACTUAL)).toBe('/clientes')
    expect(
      leaveDestination(click, link('/clientes', { target: '_self' }), ACTUAL),
    ).toBe('/clientes')
  })

  it('la misma página con otra query también sale', () => {
    expect(leaveDestination(click, link('/cotizaciones/nueva'), ACTUAL)).toBe(
      '/cotizaciones/nueva',
    )
  })

  it('no frena los clics con modificadores ni los de otro botón: abren otra pestaña o ventana', () => {
    for (const modifier of [
      'metaKey',
      'ctrlKey',
      'shiftKey',
      'altKey',
    ] as const)
      expect(
        leaveDestination({ ...click, [modifier]: true }, link('/'), ACTUAL),
      ).toBeNull()
    expect(leaveDestination({ ...click, button: 1 }, link('/'), ACTUAL)).toBe(
      null,
    )
    expect(leaveDestination({ ...click, button: 2 }, link('/'), ACTUAL)).toBe(
      null,
    )
  })

  it('no frena target=_blank, las descargas ni los clics que otro ya canceló', () => {
    expect(
      leaveDestination(click, link('/', { target: '_blank' }), ACTUAL),
    ).toBeNull()
    expect(
      leaveDestination(click, link('/x.pdf', { download: true }), ACTUAL),
    ).toBeNull()
    expect(
      leaveDestination({ ...click, defaultPrevented: true }, link('/'), ACTUAL),
    ).toBeNull()
  })

  it('no frena el mismo destino: la misma URL o solo otro #hash', () => {
    expect(leaveDestination(click, link(ACTUAL), ACTUAL)).toBeNull()
    expect(leaveDestination(click, link(`${ACTUAL}#items`), ACTUAL)).toBeNull()
    expect(
      leaveDestination(click, link('#items'), `${ACTUAL}#textos`),
    ).toBeNull()
  })

  it('no frena otro origen (ahí avisa beforeunload) ni un href que no se entiende', () => {
    expect(
      leaveDestination(click, link('https://www.afip.gob.ar/'), ACTUAL),
    ).toBeNull()
    expect(
      leaveDestination(click, link('mailto:compras@acme.com.ar'), ACTUAL),
    ).toBeNull()
    expect(leaveDestination(click, link('http://['), ACTUAL)).toBeNull()
  })
})

describe('describeLost', () => {
  it('arma la frase con lo que se pierde', () => {
    expect(describeLost(['los cambios del cliente'])).toBe(
      'Si salís ahora, perdés los cambios del cliente.',
    )
    expect(
      describeLost([
        'los cambios del cliente',
        'la cotización nueva',
        'el remito a medio cargar',
      ]),
    ).toBe(
      'Si salís ahora, perdés los cambios del cliente, la cotización nueva y el remito a medio cargar.',
    )
    expect(describeLost([])).toBe(`Si salís ahora, perdés ${DEFAULT_LOST}.`)
  })
})

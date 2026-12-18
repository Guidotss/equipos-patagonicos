import { describe, expect, it } from 'vitest'
import { documentLostWork } from '../document-lost-work'

describe('documentLostWork', () => {
  it('en un alta nombra el documento a medio cargar', () => {
    expect(
      documentLostWork({
        type: 'orden_pago',
        saved: false,
        newInstruments: 0,
        newFiles: 0,
      }),
    ).toBe('la orden de pago a medio cargar')
    expect(
      documentLostWork({
        type: 'remito',
        saved: false,
        newInstruments: 0,
        newFiles: 0,
      }),
    ).toBe('el remito a medio cargar')
    // Todavía sin tipo elegido.
    expect(
      documentLostWork({
        type: '',
        saved: false,
        newInstruments: 0,
        newFiles: 0,
      }),
    ).toBe('el documento a medio cargar')
  })

  it('en uno guardado habla de sus cambios', () => {
    expect(
      documentLostWork({
        type: 'factura',
        saved: true,
        newInstruments: 0,
        newFiles: 0,
      }),
    ).toBe('los cambios de la factura')
    expect(
      documentLostWork({
        type: 'remito',
        saved: true,
        newInstruments: 0,
        newFiles: 0,
      }),
    ).toBe('los cambios del remito')
  })

  it('en uno guardado con el tipo cambiado nombra lo guardado y el cambio de tipo', () => {
    expect(
      documentLostWork({
        type: 'remito',
        savedType: 'factura',
        saved: true,
        newInstruments: 0,
        newFiles: 0,
      }),
    ).toBe('los cambios de la factura (incluido el cambio a remito)')
    expect(
      documentLostWork({
        type: 'orden_pago',
        savedType: 'remito',
        saved: true,
        newInstruments: 1,
        newFiles: 1,
      }),
    ).toBe(
      'los cambios del remito (incluido el cambio a orden de pago), con 1 medio de pago y 1 archivo subido',
    )
    // Sin cambio de tipo, igual que siempre.
    expect(
      documentLostWork({
        type: 'factura',
        savedType: 'factura',
        saved: true,
        newInstruments: 0,
        newFiles: 0,
      }),
    ).toBe('los cambios de la factura')
  })

  it('suma los medios de pago y los archivos nuevos, en singular o plural', () => {
    expect(
      documentLostWork({
        type: 'orden_pago',
        saved: false,
        newInstruments: 2,
        newFiles: 1,
      }),
    ).toBe(
      'la orden de pago a medio cargar, con 2 medios de pago y 1 archivo subido',
    )
    expect(
      documentLostWork({
        type: 'orden_pago',
        saved: true,
        newInstruments: 1,
        newFiles: 0,
      }),
    ).toBe('los cambios de la orden de pago, con 1 medio de pago')
    expect(
      documentLostWork({
        type: 'factura',
        saved: false,
        newInstruments: 0,
        newFiles: 3,
      }),
    ).toBe('la factura a medio cargar, con 3 archivos subidos')
  })
})

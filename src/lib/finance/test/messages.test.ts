import { describe, expect, it } from 'vitest'
import { SETTLED_ON_DATE_ERROR } from '../labels'
import { financialErrorMessage } from '../messages'

describe('mensajes de las reglas financieras de la base', () => {
  it('traduce al glosario los textos de SQL más frecuentes al guardar una orden de pago', () => {
    expect(
      financialErrorMessage(
        'Los medios no anulados deben sumar el importe de la orden de pago',
      ),
    ).toBe('Los medios de pago tienen que sumar el monto de la orden de pago.')
    expect(
      financialErrorMessage(
        'Las aplicaciones superan el medio o requieren clasificar el importe heredado',
      ),
    ).toBe(
      'Los destinos de un medio suman más que su importe, o un cobro anterior sin clasificar tiene destino. Revisá «Destino del cobro».',
    )
    expect(
      financialErrorMessage(
        'El cobro y las reservas superan el monto de la factura',
      ),
    ).toBe(
      'Los pagos aplicados a una factura, acreditados o por acreditar, superan su monto.',
    )
    expect(
      financialErrorMessage(
        'Indicá una fecha efectiva de cobro válida, que no sea futura',
      ),
    ).toBe(SETTLED_ON_DATE_ERROR)
  })

  it('deja tal cual cualquier otro texto, también uno parecido', () => {
    expect(financialErrorMessage('Cliente inválido')).toBe('Cliente inválido')
    expect(
      financialErrorMessage(
        'Los medios no anulados deben sumar el importe de la orden de pago.',
      ),
    ).toBe('Los medios no anulados deben sumar el importe de la orden de pago.')
    expect(financialErrorMessage('constructor')).toBe('constructor')
  })
})

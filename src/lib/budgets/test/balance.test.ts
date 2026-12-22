import { describe, expect, it } from 'vitest'
import {
  isPaymentOnlyUnresolved,
  paymentOrderInstruction,
  unresolvedBalanceText,
} from '../balance'

const counts = {
  linked_unallocated_instrument_count: 0,
  linked_unallocated_invoice_count: 0,
  linked_unallocated_payment_count: 0,
}

describe('saldo indeterminado de un trabajo', () => {
  it('lo atribuye a un pago sin asignar solo si quedan medios sin trabajo y nada más', () => {
    expect(
      isPaymentOnlyUnresolved({
        ...counts,
        linked_unallocated_instrument_count: 1,
      }),
    ).toBe(true)
    expect(
      isPaymentOnlyUnresolved({
        ...counts,
        linked_unallocated_instrument_count: 1,
        linked_unallocated_invoice_count: 1,
      }),
    ).toBe(false)
    expect(
      isPaymentOnlyUnresolved({
        ...counts,
        linked_unallocated_instrument_count: 2,
        linked_unallocated_payment_count: 1,
      }),
    ).toBe(false)
    expect(isPaymentOnlyUnresolved(counts)).toBe(false)
    expect(
      isPaymentOnlyUnresolved({
        linked_unallocated_instrument_count: null,
        linked_unallocated_invoice_count: null,
        linked_unallocated_payment_count: null,
      }),
    ).toBe(false)
  })

  it('usa el mismo texto en la ficha y en la lista', () => {
    expect(unresolvedBalanceText(true)).toBe('Pago pendiente de asignar')
    expect(unresolvedBalanceText(false)).toBe('Saldo pendiente de distribución')
  })
})

describe('qué hacer con una orden de pago sin asignar', () => {
  const sentence = (parts: { before: string; after: string }) =>
    `${parts.before}OP-1${parts.after}`

  it('nombra el botón del atajo: darle destino a lo que no lo tenía no pide motivo', () => {
    expect(
      sentence(
        paymentOrderInstruction({
          action: 'Aplicar todo a la factura FA 0001-00000001',
          reason: false,
        }),
      ),
    ).toBe(
      'Abrí la orden de pago OP-1 y tocá «Aplicar todo a la factura FA 0001-00000001» en «Destino del cobro». Después guardá.',
    )
    expect(
      sentence(
        paymentOrderInstruction({
          action: 'Aplicar todo al trabajo N° 101 como pago sin factura',
          reason: false,
        }),
      ),
    ).toBe(
      'Abrí la orden de pago OP-1 y tocá «Aplicar todo al trabajo N° 101 como pago sin factura» en «Destino del cobro». Después guardá.',
    )
  })

  it('sin atajo, dice qué elegir a mano y avisa el motivo cuando la base lo va a pedir', () => {
    expect(
      sentence(paymentOrderInstruction({ action: null, reason: false })),
    ).toBe(
      'Abrí la orden de pago OP-1 y, en «Destino del cobro», elegí a qué trabajo y factura va cada medio. Después guardá.',
    )
    expect(sentence(paymentOrderInstruction(undefined))).toBe(
      'Abrí la orden de pago OP-1 y, en «Destino del cobro», elegí a qué trabajo y factura va cada medio. Después guardá.',
    )
    expect(
      sentence(paymentOrderInstruction({ action: null, reason: true })),
    ).toBe(
      'Abrí la orden de pago OP-1 y, en «Destino del cobro», elegí a qué trabajo y factura va cada medio. Después escribí un motivo y guardá.',
    )
  })

  it('un cobro anterior al sistema sin clasificar se clasifica primero en «Medios de pago»: cambia el medio y pide motivo', () => {
    expect(
      sentence(
        paymentOrderInstruction({ action: null, reason: true, classify: true }),
      ),
    ).toBe(
      'Abrí la orden de pago OP-1 y, en «Medios de pago», elegí qué medio fue el cobro anterior sin clasificar y su fecha. Después, en «Destino del cobro», elegí a qué trabajo y factura va cada medio, escribí un motivo y guardá.',
    )
    expect(
      sentence(
        paymentOrderInstruction({
          action: null,
          reason: true,
          classify: true,
          duplicate: 'OP-2',
        }),
      ),
    ).toBe(
      'Abrí la orden de pago OP-1 y, en «Medios de pago», elegí qué medio fue el cobro anterior sin clasificar y su fecha. Después, en «Destino del cobro», elegí a qué trabajo y factura va cada medio, escribí un motivo y guardá. La orden de pago OP-2 tiene los mismos medios e importes: fijate que no sea el mismo pago cargado dos veces.',
    )
  })

  it('avisa si otra orden puede ser el mismo pago, con atajo o sin él', () => {
    expect(
      sentence(
        paymentOrderInstruction({
          action: 'Aplicar todo a la factura FA 0001-00000001',
          reason: false,
          duplicate: 'OP-2',
        }),
      ),
    ).toBe(
      'Abrí la orden de pago OP-1 y tocá «Aplicar todo a la factura FA 0001-00000001» en «Destino del cobro». Después guardá. La orden de pago OP-2 tiene los mismos medios e importes: fijate que no sea el mismo pago cargado dos veces.',
    )
    expect(
      sentence(
        paymentOrderInstruction({
          action: null,
          reason: false,
          duplicate: 'OP-2',
        }),
      ),
    ).toBe(
      'Abrí la orden de pago OP-1 y, en «Destino del cobro», elegí a qué trabajo y factura va cada medio. Después guardá. La orden de pago OP-2 tiene los mismos medios e importes: fijate que no sea el mismo pago cargado dos veces.',
    )
  })
})

import { describe, expect, it } from 'vitest'
import { isPaymentOnlyUnresolved, unresolvedBalanceText } from '../balance'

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

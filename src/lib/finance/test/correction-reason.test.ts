import { describe, expect, it } from 'vitest'
import type { PaymentAllocation } from '../contracts'
import {
  instrumentChangeRequiresReason,
  keepsSavedDestination,
} from '../correction-reason'

const saved: PaymentAllocation = {
  id: 'saved',
  instrumentId: 'transfer',
  budgetId: 'work',
  invoiceId: null,
  amount: '60.00',
}

describe('motivo de corrección del cobro', () => {
  it('lo piden los medios que ya cuentan y los cobros anteriores al sistema', () => {
    expect(
      instrumentChangeRequiresReason({ kind: 'transfer', status: 'confirmed' }),
    ).toBe(true)
    expect(
      instrumentChangeRequiresReason({ kind: 'check', status: 'cleared' }),
    ).toBe(true)
    expect(
      instrumentChangeRequiresReason({
        kind: 'legacy_unidentified',
        status: 'legacy_unclassified',
      }),
    ).toBe(true)
    expect(
      instrumentChangeRequiresReason({ kind: 'check', status: 'pending' }),
    ).toBe(false)
    expect(
      instrumentChangeRequiresReason({ kind: 'transfer', status: 'pending' }),
    ).toBe(false)
  })

  it('un destino guardado se conserva en la misma fila, igual o con más importe', () => {
    expect(keepsSavedDestination(saved, [saved])).toBe(true)
    expect(keepsSavedDestination(saved, [{ ...saved, amount: '60' }])).toBe(
      true,
    )
    expect(keepsSavedDestination(saved, [{ ...saved, amount: '100,00' }])).toBe(
      true,
    )
    // Las filas nuevas no lo afectan.
    expect(
      keepsSavedDestination(saved, [
        saved,
        { ...saved, id: 'new', invoiceId: 'invoice', amount: '40.00' },
      ]),
    ).toBe(true)
  })

  it('quitarlo, redirigirlo o achicarlo no lo conserva', () => {
    for (const draft of [
      [],
      [{ ...saved, id: 'other' }],
      [{ ...saved, instrumentId: 'cash' }],
      [{ ...saved, budgetId: 'other-work' }],
      [{ ...saved, invoiceId: 'invoice' }],
      [{ ...saved, amount: '59.99' }],
      [{ ...saved, amount: '6,0,0' }],
    ])
      expect(keepsSavedDestination(saved, draft), JSON.stringify(draft)).toBe(
        false,
      )
    // Sin ID no hay forma de saber que es la misma fila.
    expect(
      keepsSavedDestination({ ...saved, id: undefined }, [
        { ...saved, id: undefined },
      ]),
    ).toBe(false)
  })
})

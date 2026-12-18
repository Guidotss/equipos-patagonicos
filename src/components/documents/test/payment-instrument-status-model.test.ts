import { describe, expect, it } from 'vitest'
import type { PaymentInstrument } from '@/lib/finance/contracts'
import {
  instrumentActionCopy,
  instrumentActionError,
  instrumentActions,
  instrumentActionStatus,
  instrumentPhrase,
} from '../payment-instrument-status-model'

const check: PaymentInstrument = {
  id: 'check',
  kind: 'check',
  status: 'pending',
  amount: '500000.00',
  receivedOn: null,
  dueOn: null,
  settledOn: null,
  reference: '12345678',
  bank: 'Banco Nación',
}

describe('acciones inmediatas sobre un medio guardado', () => {
  it('ofrece acreditar y rechazar un cheque por acreditar, y solo revertir después', () => {
    expect(instrumentActions(check)).toEqual(['settle', 'reject'])
    expect(instrumentActions({ ...check, status: 'cleared' })).toEqual([
      'revert',
    ])
    expect(instrumentActions({ ...check, status: 'rejected' })).toEqual([
      'revert',
    ])
    expect(instrumentActions({ ...check, status: 'voided' })).toEqual([])
  })

  it('una transferencia se acredita y solo se revierte si era programada', () => {
    const transfer = { ...check, kind: 'transfer' as const }
    expect(instrumentActions(transfer)).toEqual(['settle'])
    expect(instrumentActions({ ...transfer, status: 'confirmed' })).toEqual([])
    expect(
      instrumentActions({
        ...transfer,
        status: 'confirmed',
        dueOn: '2024-06-20',
      }),
    ).toEqual(['revert'])
    expect(
      instrumentActions({ ...check, kind: 'withholding', status: 'confirmed' }),
    ).toEqual([])
  })

  it('graba el mismo estado que la ficha', () => {
    expect(instrumentActionStatus('settle', 'check')).toBe('cleared')
    expect(instrumentActionStatus('settle', 'transfer')).toBe('confirmed')
    expect(instrumentActionStatus('reject', 'check')).toBe('rejected')
    expect(instrumentActionStatus('revert', 'check')).toBe('pending')
  })

  it('pregunta por el cheque concreto: número e importe', () => {
    expect(instrumentPhrase(check)).toBe(
      'el cheque N° 12345678 de $ 500.000,00',
    )
    expect(instrumentPhrase({ ...check, reference: ' ' })).toBe(
      'el cheque de $ 500.000,00',
    )
    expect(
      instrumentPhrase({ ...check, kind: 'transfer', amount: '80000' }),
    ).toBe('la transferencia de $ 80.000,00')
    const reject = instrumentActionCopy('reject', check)
    expect(reject.question).toBe(
      '¿Rechazar el cheque N° 12345678 de $ 500.000,00?',
    )
    expect(reject.detail).toMatch(/^Se descuenta del cobro/)
    expect(reject).toMatchObject({
      trigger: 'Rechazar cheque',
      field: 'Motivo del rechazo',
      confirm: 'Confirmar rechazo',
      tone: 'peligro',
    })
    expect(instrumentActionCopy('settle', check)).toMatchObject({
      trigger: 'Acreditar cheque',
      question: '¿Acreditar el cheque N° 12345678 de $ 500.000,00?',
      field: 'Fecha de acreditación',
      confirm: 'Confirmar acreditación',
    })
    expect(
      instrumentActionCopy('settle', { ...check, kind: 'transfer' }).trigger,
    ).toBe('Acreditar transferencia')
    expect(
      instrumentActionCopy('revert', { ...check, status: 'cleared' }),
    ).toMatchObject({
      trigger: 'Revertir estado',
      question:
        '¿Volver el cheque N° 12345678 de $ 500.000,00 a por acreditar?',
      field: 'Motivo de la reversión',
      confirm: 'Confirmar reversión',
    })
  })

  it('pide fecha válida y no futura para acreditar, y motivo para rechazar o revertir', () => {
    const today = '2024-06-20'
    expect(instrumentActionError('settle', '', today)).toMatch(
      /que no sea futura/,
    )
    expect(instrumentActionError('settle', '2099-12-31', today)).toMatch(
      /que no sea futura/,
    )
    expect(instrumentActionError('settle', '2024-06-20', today)).toBeNull()
    expect(instrumentActionError('reject', '  ', today)).toBe(
      'Indicá el motivo del rechazo.',
    )
    expect(instrumentActionError('reject', 'Sin fondos', today)).toBeNull()
    expect(instrumentActionError('revert', '', today)).toBe(
      'Indicá el motivo de la reversión.',
    )
    expect(instrumentActionError('revert', 'x'.repeat(2001), today)).toMatch(
      /hasta 2000/,
    )
  })
})

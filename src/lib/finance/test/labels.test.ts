import { describe, expect, it } from 'vitest'
import {
  PAYMENT_KIND_LABELS,
  paymentInstrumentLabel,
  paymentInstrumentLabels,
  paymentStatusLabel,
  paymentStatusOptionLabel,
  settledOnLabel,
} from '../labels'

describe('nombres de medios y estados de cobro', () => {
  it('llama «Acreditado» al dinero cobrado y «Confirmada» a la retención', () => {
    expect(paymentStatusLabel('cash', 'confirmed')).toBe('Acreditado')
    expect(paymentStatusLabel('transfer', 'confirmed')).toBe('Acreditado')
    expect(paymentStatusLabel('check', 'cleared')).toBe('Acreditado')
    expect(paymentStatusLabel('withholding', 'confirmed')).toBe('Confirmada')
  })

  it('deja los cheques y las transferencias pendientes «Por acreditar»', () => {
    expect(paymentStatusLabel('check', 'pending')).toBe('Por acreditar')
    expect(paymentStatusLabel('transfer', 'pending')).toBe('Por acreditar')
  })

  it('nombra los cobros anteriores al sistema y sus estados', () => {
    expect(PAYMENT_KIND_LABELS.legacy_unidentified).toBe(
      'Cobro anterior al sistema',
    )
    expect(paymentStatusLabel('legacy_unidentified', 'legacy_recognized')).toBe(
      'Reconocido',
    )
    expect(
      paymentStatusLabel('legacy_unidentified', 'legacy_unclassified'),
    ).toBe('Sin clasificar')
  })

  it('rotula la fecha según el medio', () => {
    expect(settledOnLabel('cash')).toBe('Fecha de acreditación')
    expect(settledOnLabel('transfer')).toBe('Fecha de acreditación')
    expect(settledOnLabel('check')).toBe('Fecha de acreditación')
    expect(settledOnLabel('withholding')).toBe('Fecha de la retención')
  })

  it('ofrece «Inmediata» o «Programada» solo en una transferencia nueva', () => {
    expect(paymentStatusOptionLabel('transfer', 'confirmed', true)).toBe(
      'Inmediata',
    )
    expect(paymentStatusOptionLabel('transfer', 'pending', true)).toBe(
      'Programada',
    )
    expect(paymentStatusOptionLabel('transfer', 'confirmed', false)).toBe(
      'Acreditado',
    )
    expect(paymentStatusOptionLabel('transfer', 'pending', false)).toBe(
      'Por acreditar',
    )
    expect(paymentStatusOptionLabel('check', 'pending', true)).toBe(
      'Por acreditar',
    )
    expect(paymentStatusOptionLabel('withholding', 'confirmed', true)).toBe(
      'Confirmada',
    )
  })
})

describe('rótulo de cada medio de pago', () => {
  const base = { reference: '', bank: '', amount: '' }

  it('nombra el cheque por su número, su banco y su importe', () => {
    expect(
      paymentInstrumentLabel(
        {
          ...base,
          kind: 'check',
          reference: ' 12345678 ',
          bank: 'Banco Nación',
          amount: '500000.00',
        },
        { isNew: false, position: 1 },
      ),
    ).toBe('Cheque N° 12345678 · Banco Nación · $ 500.000,00')
    expect(
      paymentInstrumentLabel(
        { ...base, kind: 'check', reference: 'N° 987', amount: '1.950.000,00' },
        { isNew: true, position: 2 },
      ),
    ).toBe('Cheque N° 987 · $ 1.950.000,00')
  })

  it('llama «Cheque nuevo» al que todavía no tiene número y usa la posición sin importe', () => {
    expect(
      paymentInstrumentLabel(
        { ...base, kind: 'check', amount: '120000' },
        { isNew: true, position: 3 },
      ),
    ).toBe('Cheque nuevo · $ 120.000,00')
    expect(
      paymentInstrumentLabel(
        { ...base, kind: 'check', amount: '12,' },
        { isNew: true, position: 2 },
      ),
    ).toBe('Cheque nuevo · medio 2')
    expect(
      paymentInstrumentLabel(
        { ...base, kind: 'check', amount: '0' },
        { isNew: false, position: 4 },
      ),
    ).toBe('Cheque · medio 4')
  })

  it('nombra el resto de los medios por su tipo e importe, sin banco ni número', () => {
    expect(
      paymentInstrumentLabel(
        { ...base, kind: 'withholding', amount: '100000.00' },
        { isNew: false, position: 2 },
      ),
    ).toBe('Retención · $ 100.000,00')
    expect(
      paymentInstrumentLabel(
        {
          kind: 'transfer',
          reference: 'OP-77',
          bank: 'Galicia',
          amount: '80000',
        },
        { isNew: true, position: 1 },
      ),
    ).toBe('Transferencia · $ 80.000,00')
    expect(
      paymentInstrumentLabel(
        { ...base, kind: 'legacy_unidentified', amount: '10.00' },
        { isNew: false, position: 1 },
      ),
    ).toBe('Cobro anterior al sistema · $ 10,00')
  })

  it('suma la posición solo a los rótulos repetidos, y el mismo id da siempre el mismo rótulo', () => {
    const instruments = [
      { ...base, id: 'a', kind: 'check' as const, amount: '40' },
      { ...base, id: 'b', kind: 'check' as const, amount: '40,00' },
      {
        ...base,
        id: 'c',
        kind: 'check' as const,
        reference: 'CHEQUE-LISTA',
        amount: '40',
      },
      { ...base, id: 'd', kind: 'withholding' as const, amount: '20' },
    ]
    const labels = paymentInstrumentLabels(instruments, new Set())
    expect([...labels.values()]).toEqual([
      'Cheque nuevo · $ 40,00 · medio 1',
      'Cheque nuevo · $ 40,00 · medio 2',
      'Cheque N° CHEQUE-LISTA · $ 40,00',
      'Retención · $ 20,00',
    ])
    expect(paymentInstrumentLabels(instruments, new Set(['a'])).get('a')).toBe(
      'Cheque · $ 40,00',
    )
  })
})

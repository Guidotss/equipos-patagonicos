import { describe, expect, it } from 'vitest'
import {
  PAYMENT_KIND_LABELS,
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

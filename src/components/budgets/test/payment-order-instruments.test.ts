import { describe, expect, it } from 'vitest'
import {
  paymentInstrumentStatus,
  paymentOrderInstrumentRows,
} from '../payment-order-instruments-model'
import type { PaymentInstrument } from '@/lib/finance/contracts'

const check: PaymentInstrument = {
  id: '11111111-1111-4111-8111-111111111111',
  kind: 'check',
  status: 'pending',
  amount: '4702543.40',
  receivedOn: null,
  dueOn: '2026-12-04',
  settledOn: null,
  reference: '205779',
  bank: 'Banco Patagonia',
}

const withholding: PaymentInstrument = {
  id: '22222222-2222-4222-8222-222222222222',
  kind: 'withholding',
  status: 'confirmed',
  amount: '863456.60',
  receivedOn: null,
  dueOn: null,
  settledOn: '2026-12-05',
  reference: '',
  bank: '',
}

describe('paymentOrderInstrumentRows', () => {
  it('shows active payment details in stable order without duplicate instruments', () => {
    expect(
      paymentOrderInstrumentRows([check, withholding, check], false),
    ).toEqual([
      {
        id: check.id,
        kind: 'Cheque',
        reference: 'Banco Patagonia · 205779',
        amount: '$ 4.702.543,40',
        receivedDate: null,
        date: 'Vence 04/12/2026',
        status: 'Por acreditar',
        tone: 'aviso',
        canManage: true,
      },
      {
        id: withholding.id,
        kind: 'Retención',
        reference: null,
        amount: '$ 863.456,60',
        receivedDate: null,
        date: null,
        status: 'Retenida 05/12/2026',
        tone: 'exito',
        canManage: false,
      },
    ])
  })

  it('shows voided orders as read-only history, including their instrument state', () => {
    expect(paymentOrderInstrumentRows([check], true)).toEqual([
      {
        id: check.id,
        kind: 'Cheque',
        reference: 'Banco Patagonia · 205779',
        amount: '$ 4.702.543,40',
        receivedDate: null,
        date: 'Vence 04/12/2026',
        status: 'Por acreditar',
        tone: 'aviso',
        canManage: false,
      },
    ])
  })

  it('muestra el dinero cobrado como «Acreditado» con su fecha, sea efectivo, transferencia o cheque', () => {
    expect(
      paymentInstrumentStatus({
        kind: 'cash',
        status: 'confirmed',
        settledOn: '2026-12-05',
      }),
    ).toBe('Acreditado 05/12/2026')
    expect(
      paymentInstrumentStatus({
        kind: 'transfer',
        status: 'confirmed',
        settledOn: '2026-12-06',
      }),
    ).toBe('Acreditado 06/12/2026')
    expect(
      paymentInstrumentStatus({
        kind: 'check',
        status: 'cleared',
        settledOn: '2026-12-07',
      }),
    ).toBe('Acreditado 07/12/2026')
    expect(
      paymentInstrumentStatus({
        kind: 'cash',
        status: 'confirmed',
        settledOn: null,
      }),
    ).toBe('Acreditado')
  })

  it('deja la retención «Confirmada» y su fecha como «Retenida»', () => {
    expect(
      paymentInstrumentStatus({
        kind: 'withholding',
        status: 'confirmed',
        settledOn: null,
      }),
    ).toBe('Confirmada')
    expect(paymentInstrumentStatus(withholding)).toBe('Retenida 05/12/2026')
  })

  it('una transferencia programada queda «Por acreditar» con su fecha programada', () => {
    const [row] = paymentOrderInstrumentRows(
      [{ ...check, kind: 'transfer', reference: '', bank: '' }],
      false,
    )
    expect(row).toMatchObject({
      kind: 'Transferencia',
      status: 'Por acreditar',
      tone: 'aviso',
      date: 'Programada 04/12/2026',
      canManage: false,
    })
  })

  it('nombra los cobros anteriores al sistema y no muestra fechas en un medio anulado', () => {
    const legacy = {
      ...withholding,
      kind: 'legacy_unidentified' as const,
      settledOn: null,
    }
    expect(
      paymentOrderInstrumentRows(
        [
          { ...legacy, status: 'legacy_recognized' },
          {
            ...legacy,
            id: '33333333-3333-4333-8333-333333333333',
            status: 'legacy_unclassified',
          },
        ],
        false,
      ).map(({ kind, status, tone }) => ({ kind, status, tone })),
    ).toEqual([
      {
        kind: 'Cobro anterior al sistema',
        status: 'Reconocido',
        tone: 'exito',
      },
      {
        kind: 'Cobro anterior al sistema',
        status: 'Sin clasificar',
        tone: 'neutro',
      },
    ])
    expect(
      paymentInstrumentStatus({
        kind: 'check',
        status: 'voided',
        settledOn: '2026-12-07',
      }),
    ).toBe('Anulado')
  })
})

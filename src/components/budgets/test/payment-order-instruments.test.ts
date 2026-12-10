import { describe, expect, it } from 'vitest'
import { paymentOrderInstrumentRows } from '../payment-order-instruments-model'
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
        settledDate: null,
        status: 'Pendiente',
        canManage: true,
      },
      {
        id: withholding.id,
        kind: 'Retención',
        reference: null,
        amount: '$ 863.456,60',
        receivedDate: null,
        date: null,
        settledDate: 'Efectiva 05/12/2026',
        status: 'Confirmada',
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
        settledDate: null,
        status: 'Pendiente',
        canManage: false,
      },
    ])
  })

  it('uses a masculine confirmation for cash', () => {
    expect(
      paymentOrderInstrumentRows(
        [{ ...withholding, kind: 'cash', status: 'confirmed' }],
        false,
      )[0].status,
    ).toBe('Confirmado')
  })
})

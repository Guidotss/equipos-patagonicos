import { describe, expect, it } from 'vitest'
import type { DocumentContext } from '@/lib/documents/screens'
import type {
  DocumentFinance,
  PaymentInstrument,
} from '@/lib/finance/contracts'
import { suggestPaymentAllocations } from '../payment-allocation-suggestion'

const makeInstrument = (
  id: string,
  kind: PaymentInstrument['kind'],
  amount: string,
): PaymentInstrument => ({
  id,
  kind,
  status: kind === 'check' ? 'pending' : 'confirmed',
  amount,
  receivedOn: null,
  dueOn: null,
  settledOn: kind === 'check' ? null : '2026-11-20',
  reference: '',
  bank: '',
})

const check = makeInstrument('check', 'check', '80.00')
const withholding = makeInstrument('withholding', 'withholding', '20.00')
const finance: DocumentFinance = {
  invoiceAllocations: [],
  paymentInstruments: [check, withholding],
  paymentAllocations: [],
}
const context = {
  facturas: [
    {
      id: 'invoice',
      numero: '',
      tipo_comprobante: 'FA',
      exact_available: '100.00',
    },
  ],
  documentos: [
    { id: 'invoice', tipo: 'factura', deleted_at: null },
    { id: 'current', tipo: 'orden_pago', deleted_at: null },
  ],
  financeByDocument: {
    invoice: {
      invoiceAllocations: [
        {
          budgetId: 'budget',
          amount: '100.00',
          historicalSettledAmount: '0.00',
        },
      ],
      paymentInstruments: [],
      paymentAllocations: [],
    },
    current: finance,
  },
} as unknown as DocumentContext

describe('sugerencia de destinos de pago', () => {
  it('identifica una factura única y reparte cada medio por su importe', () => {
    expect(
      suggestPaymentAllocations(context, ['budget'], finance, 'current'),
    ).toEqual({
      kind: 'ready',
      invoiceId: 'invoice',
      allocations: [
        {
          instrumentId: 'check',
          budgetId: 'budget',
          invoiceId: 'invoice',
          amount: '80.00',
        },
        {
          instrumentId: 'withholding',
          budgetId: 'budget',
          invoiceId: 'invoice',
          amount: '20.00',
        },
      ],
    })
  })

  it('se detiene ante otra orden con los mismos medios e importes', () => {
    const duplicate = {
      ...context,
      documentos: [
        ...context.documentos,
        { id: 'other', tipo: 'orden_pago', deleted_at: null },
      ],
      financeByDocument: {
        ...context.financeByDocument,
        other: {
          ...finance,
          paymentInstruments: [
            { ...check, id: 'other-check', status: 'cleared' },
            { ...withholding, id: 'other-withholding' },
          ],
        },
      },
    } as unknown as DocumentContext
    expect(
      suggestPaymentAllocations(duplicate, ['budget'], finance, 'current'),
    ).toEqual({ kind: 'duplicate' })
    expect(
      suggestPaymentAllocations(
        {
          ...duplicate,
          documentos: duplicate.documentos.map((document) =>
            document.id === 'other'
              ? { ...document, deleted_at: '2026-12-01T14:00:00Z' }
              : document,
          ),
        },
        ['budget'],
        finance,
        'current',
      ).kind,
    ).toBe('ready')
  })

  it('no supone una factura cuando hay varias posibles o falta capacidad', () => {
    const second = {
      ...context,
      documentos: [
        ...context.documentos,
        { id: 'second', tipo: 'factura', deleted_at: null },
      ],
      facturas: [...context.facturas, { ...context.facturas[0], id: 'second' }],
      financeByDocument: {
        ...context.financeByDocument,
        second: context.financeByDocument.invoice,
      },
    } as DocumentContext
    expect(
      suggestPaymentAllocations(second, ['budget'], finance, 'current'),
    ).toEqual({ kind: 'unavailable' })
    expect(
      suggestPaymentAllocations(
        {
          ...context,
          facturas: [{ ...context.facturas[0], exact_available: '99.99' }],
        },
        ['budget'],
        finance,
        'current',
      ),
    ).toEqual({ kind: 'unavailable' })
  })
})
